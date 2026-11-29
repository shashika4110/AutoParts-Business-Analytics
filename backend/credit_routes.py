"""Database-backed customer receivables, credit analytics, and report exports."""

from __future__ import annotations

import csv
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
from io import BytesIO, StringIO
from zoneinfo import ZoneInfo

from flask import Blueprint, Response, g, jsonify, request
from openpyxl import Workbook
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import joinedload, selectinload

from auth import roles_required
from business_services import BusinessError
from extensions import db
from models.catalog import Customer
from models.sales import Payment, Sale

credit_bp = Blueprint("credit", __name__, url_prefix="/api/credit")
LKR_ZERO = Decimal("0.00")
LOCAL_ZONE = ZoneInfo("Asia/Colombo")
OVERDUE_DAYS = 30


def _parse_filters() -> dict:
    filters = {
        "start_date": request.args.get("start_date", "").strip(),
        "end_date": request.args.get("end_date", "").strip(),
        "customer": request.args.get("customer", "").strip().casefold(),
        "status": request.args.get("status", "all").strip().lower(),
        "min_outstanding": request.args.get("min_outstanding", "").strip(),
        "max_outstanding": request.args.get("max_outstanding", "").strip(),
        "overdue_period": request.args.get("overdue_period", "all").strip().lower(),
        "sort": request.args.get("sort", "balance_desc").strip().lower(),
    }
    parsed_dates = {}
    for field in ("start_date", "end_date"):
        value = filters[field]
        if not value:
            continue
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise BusinessError(f"{field} must use YYYY-MM-DD format") from exc
        if parsed.isoformat() != value:
            raise BusinessError(f"{field} must use YYYY-MM-DD format")
        parsed_dates[field] = parsed
    if parsed_dates.get("start_date") and parsed_dates.get("end_date"):
        if parsed_dates["start_date"] > parsed_dates["end_date"]:
            raise BusinessError("start_date must be on or before end_date")
    if filters["status"] not in {"all", "paid", "partially_paid", "unpaid"}:
        raise BusinessError("status must be all, paid, partially_paid, or unpaid")
    if filters["overdue_period"] not in {"all", "0-7", "8-30", "31-60", "60+"}:
        raise BusinessError("Unsupported overdue_period")
    if filters["sort"] not in {"balance_desc", "oldest"}:
        raise BusinessError("sort must be balance_desc or oldest")
    for field in ("min_outstanding", "max_outstanding"):
        value = filters[field]
        if value:
            try:
                amount = Decimal(value)
            except InvalidOperation as exc:
                raise BusinessError(f"{field} must be a valid amount") from exc
            if not amount.is_finite() or amount < 0:
                raise BusinessError(f"{field} must be zero or greater")
            filters[field] = amount
        else:
            filters[field] = None
    if (
        filters["min_outstanding"] is not None
        and filters["max_outstanding"] is not None
        and filters["min_outstanding"] > filters["max_outstanding"]
    ):
        raise BusinessError("min_outstanding cannot exceed max_outstanding")
    return filters


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _business_date(value: datetime) -> date:
    return _as_utc(value).astimezone(LOCAL_ZONE).date()


def _all_sales() -> list[Sale]:
    query = Sale.query.options(
        joinedload(Sale.customer),
        selectinload(Sale.payments).joinedload(Payment.received_by_user),
    ).filter(Sale.status == "completed")
    if g.current_user.role.name != "owner":
        query = query.filter(Sale.created_by == g.current_user.id)
    return query.order_by(Sale.sale_date.desc(), Sale.id.desc()).all()


def _paid(sale: Sale) -> Decimal:
    return sum(
        (payment.amount_lkr for payment in sale.payments if payment.status == "recorded"),
        start=LKR_ZERO,
    ).quantize(Decimal("0.01"))


def _status(sale: Sale, paid: Decimal | None = None) -> str:
    amount_paid = _paid(sale) if paid is None else paid
    if amount_paid <= 0:
        return "unpaid"
    if amount_paid >= sale.total_amount_lkr:
        return "paid"
    return "partially_paid"


def _balance(sale: Sale, paid: Decimal | None = None) -> Decimal:
    amount_paid = _paid(sale) if paid is None else paid
    return max((sale.total_amount_lkr - amount_paid).quantize(Decimal("0.01")), LKR_ZERO)


def _days_overdue(sale: Sale, today: date) -> int:
    return max((today - (_business_date(sale.sale_date) + timedelta(days=OVERDUE_DAYS))).days, 0)


def _invoice_json(sale: Sale, today: date) -> dict:
    paid = _paid(sale)
    balance = _balance(sale, paid)
    sale_day = _business_date(sale.sale_date)
    age_days = max((today - sale_day).days, 0)
    return {
        "id": sale.id,
        "invoice_number": sale.invoice_number,
        "invoice_date": sale_day.isoformat(),
        "customer_id": sale.customer_id,
        "customer_code": sale.customer.customer_code,
        "customer_name": sale.customer.name,
        "contact_number": sale.customer.contact_number,
        "original_amount_lkr": float(sale.total_amount_lkr),
        "amount_paid_lkr": float(paid),
        "remaining_balance_lkr": float(balance),
        "payment_status": _status(sale, paid),
        "age_days": age_days if balance > 0 else 0,
        "days_overdue": _days_overdue(sale, today) if balance > 0 else 0,
        "data_origin": sale.data_origin,
    }


def _risk_for_customer(sales: list[Sale], today: date) -> dict:
    outstanding = LKR_ZERO
    max_overdue = 0
    late_paid_invoices = 0
    open_invoice_count = 0
    for sale in sales:
        paid = _paid(sale)
        balance = _balance(sale, paid)
        if balance > 0:
            outstanding += balance
            open_invoice_count += 1
            max_overdue = max(max_overdue, _days_overdue(sale, today))
        elif paid > 0 and sale.payments:
            last_paid_day = max(_business_date(payment.payment_date) for payment in sale.payments if payment.status == "recorded")
            if last_paid_day > _business_date(sale.sale_date) + timedelta(days=OVERDUE_DAYS):
                late_paid_invoices += 1

    reasons = []
    if max_overdue > 60:
        reasons.append(f"An invoice is {max_overdue} days past the 30-day due date")
    if outstanding >= Decimal("250000"):
        reasons.append(f"Outstanding balance is LKR {outstanding:,.2f} (high threshold: LKR 250,000)")
    if late_paid_invoices >= 2:
        reasons.append(f"{late_paid_invoices} previous invoices were paid more than 30 days after sale")
    if reasons:
        return {"risk": "high", "reasons": reasons, "max_overdue_days": max_overdue}

    if max_overdue > 0:
        reasons.append(f"An outstanding invoice is {max_overdue} days past the 30-day due date")
    if late_paid_invoices:
        reasons.append(f"{late_paid_invoices} previous invoice was paid more than 30 days after sale")
    if outstanding > 0 and (max_overdue > 0 or late_paid_invoices):
        return {"risk": "medium", "reasons": reasons, "max_overdue_days": max_overdue}
    if outstanding > 0:
        reasons.append("Outstanding invoices are within the 30-day payment term")
    else:
        reasons.append("No outstanding invoices or qualifying late-payment history")
    return {"risk": "low", "reasons": reasons, "max_overdue_days": max_overdue}


def _select_sales(filters: dict, all_sales: list[Sale]) -> list[Sale]:
    start = date.fromisoformat(filters["start_date"]) if filters["start_date"] else None
    end = date.fromisoformat(filters["end_date"]) if filters["end_date"] else None
    selected = []
    for sale in all_sales:
        sale_date = _business_date(sale.sale_date)
        customer = sale.customer
        search_match = not filters["customer"] or filters["customer"] in " ".join(
            [customer.name, customer.customer_code, customer.contact_number or ""]
        ).casefold()
        if start and sale_date < start or end and sale_date > end or not search_match:
            continue
        selected.append(sale)
    return selected


def _build_summary(filters: dict) -> dict:
    all_sales = _all_sales()
    selected = _select_sales(filters, all_sales)
    today = datetime.now(LOCAL_ZONE).date()

    selected_by_invoice = {sale.id: sale for sale in selected}
    filtered_sales = []
    open_invoices = []
    for sale in selected:
        item = _invoice_json(sale, today)
        balance = Decimal(str(item["remaining_balance_lkr"]))
        if filters["status"] != "all" and item["payment_status"] != filters["status"]:
            continue
        if filters["min_outstanding"] is not None and balance < filters["min_outstanding"]:
            continue
        if filters["max_outstanding"] is not None and balance > filters["max_outstanding"]:
            continue
        days = item["days_overdue"]
        period = filters["overdue_period"]
        if balance <= 0 and period != "all":
            continue
        if period == "0-7" and not 0 <= days <= 7:
            continue
        if period == "8-30" and not 8 <= days <= 30:
            continue
        if period == "31-60" and not 31 <= days <= 60:
            continue
        if period == "60+" and days <= 60:
            continue
        filtered_sales.append(sale)
        if balance > 0:
            open_invoices.append(item)

    status_counts = {"paid": 0, "partially_paid": 0, "unpaid": 0}
    for sale in filtered_sales:
        status_counts[_status(sale)] += 1

    today_start = datetime.combine(today, time.min, tzinfo=LOCAL_ZONE).astimezone(timezone.utc)
    tomorrow_start = datetime.combine(today + timedelta(days=1), time.min, tzinfo=LOCAL_ZONE).astimezone(timezone.utc)
    today_sales = all_sales
    if filters["customer"]:
        today_sales = [
            sale for sale in all_sales
            if filters["customer"] in " ".join(
                [
                    sale.customer.name,
                    sale.customer.customer_code,
                    sale.customer.contact_number or "",
                ]
            ).casefold()
        ]
    collected_today = sum(
        (
            payment.amount_lkr
            for sale in today_sales
            for payment in sale.payments
            if payment.status == "recorded" and today_start <= _as_utc(payment.payment_date) < tomorrow_start
        ),
        start=LKR_ZERO,
    )

    customers_grouped: dict[int, dict] = {}
    for invoice in open_invoices:
        customer_id = invoice["customer_id"]
        entry = customers_grouped.setdefault(customer_id, {
            "id": customer_id,
            "customer_id": invoice["customer_code"],
            "customer_name": invoice["customer_name"],
            "contact_number": invoice["contact_number"],
            "total_purchase_amount_lkr": Decimal("0.00"),
            "total_amount_paid_lkr": Decimal("0.00"),
            "outstanding_balance_lkr": Decimal("0.00"),
            "oldest_unpaid_invoice_date": invoice["invoice_date"],
            "unpaid_invoice_count": 0,
        })
        sale = selected_by_invoice[invoice["id"]]
        paid = _paid(sale)
        balance = _balance(sale, paid)
        entry["total_purchase_amount_lkr"] += sale.total_amount_lkr
        entry["total_amount_paid_lkr"] += paid
        entry["outstanding_balance_lkr"] += balance
        entry["unpaid_invoice_count"] += 1
        entry["oldest_unpaid_invoice_date"] = min(entry["oldest_unpaid_invoice_date"], invoice["invoice_date"])

    for customer_id, entry in customers_grouped.items():
        customer_sales = [sale for sale in selected if sale.customer_id == customer_id]
        entry["total_purchase_amount_lkr"] = sum(
            (sale.total_amount_lkr for sale in customer_sales),
            start=LKR_ZERO,
        )
        entry["total_amount_paid_lkr"] = sum(
            (_paid(sale) for sale in customer_sales),
            start=LKR_ZERO,
        )

    all_customer_sales: dict[int, list[Sale]] = {}
    for sale in all_sales:
        all_customer_sales.setdefault(sale.customer_id, []).append(sale)
    customer_rows = []
    for row in customers_grouped.values():
        risk = _risk_for_customer(all_customer_sales.get(row["id"], []), today)
        customer_rows.append({
            key: (float(value) if isinstance(value, Decimal) else value)
            for key, value in row.items()
            if not key.startswith("_")
        } | {"risk": risk["risk"], "risk_reasons": risk["reasons"]})
    if filters["sort"] == "oldest":
        customer_rows.sort(key=lambda row: (row["oldest_unpaid_invoice_date"], -row["outstanding_balance_lkr"]))
    else:
        customer_rows.sort(key=lambda row: row["outstanding_balance_lkr"], reverse=True)

    selected_open_total = sum(
        (Decimal(str(row["remaining_balance_lkr"])) for row in open_invoices),
        start=LKR_ZERO,
    )
    selected_overdue = [
        row for row in open_invoices if row["days_overdue"] > 0
    ]
    total_overdue = sum(
        (Decimal(str(row["remaining_balance_lkr"])) for row in selected_overdue),
        start=LKR_ZERO,
    )

    age_counts = {"0-7": LKR_ZERO, "8-30": LKR_ZERO, "31-60": LKR_ZERO, "60+": LKR_ZERO}
    for row in open_invoices:
        days = row["age_days"]
        if days <= 7:
            age_counts["0-7"] += Decimal(str(row["remaining_balance_lkr"]))
        elif days <= 30:
            age_counts["8-30"] += Decimal(str(row["remaining_balance_lkr"]))
        elif days <= 60:
            age_counts["31-60"] += Decimal(str(row["remaining_balance_lkr"]))
        else:
            age_counts["60+"] += Decimal(str(row["remaining_balance_lkr"]))

    today_month = today.strftime("%Y-%m")
    month_credit_sales = LKR_ZERO
    month_same_month_collections = LKR_ZERO
    monthly: dict[str, dict[str, Decimal]] = {}
    for sale in filtered_sales:
        sale_day = _business_date(sale.sale_date)
        month = sale_day.strftime("%Y-%m")
        monthly.setdefault(month, {"credit_sales": LKR_ZERO, "payments_collected": LKR_ZERO})
        month_collected_at_issue = sum(
            (
                payment.amount_lkr for payment in sale.payments
                if payment.status == "recorded" and _business_date(payment.payment_date) == sale_day
            ),
            start=LKR_ZERO,
        )
        extended_credit = max(sale.total_amount_lkr - month_collected_at_issue, LKR_ZERO)
        monthly[month]["credit_sales"] += extended_credit
        if month == today_month:
            month_credit_sales += extended_credit
            month_same_month_collections += sum(
                (
                    payment.amount_lkr for payment in sale.payments
                    if payment.status == "recorded"
                    and _business_date(payment.payment_date) > sale_day
                    and _business_date(payment.payment_date).strftime("%Y-%m") == today_month
                ),
                start=LKR_ZERO,
            )
        for payment in sale.payments:
            if payment.status != "recorded" or _business_date(payment.payment_date) <= sale_day:
                continue
            payment_month = _business_date(payment.payment_date).strftime("%Y-%m")
            monthly.setdefault(payment_month, {"credit_sales": LKR_ZERO, "payments_collected": LKR_ZERO})
            monthly[payment_month]["payments_collected"] += payment.amount_lkr

    payments_this_month = sum(
        (
            payment.amount_lkr
            for sale in filtered_sales
            for payment in sale.payments
            if payment.status == "recorded"
            and _business_date(payment.payment_date).strftime("%Y-%m") == today_month
        ),
        start=LKR_ZERO,
    )
    collection_rate = (
        float((month_same_month_collections / month_credit_sales * 100).quantize(Decimal("0.01")))
        if month_credit_sales > 0 else 0.0
    )

    months = []
    year, month_num = today.year, today.month
    for _ in range(12):
        months.append(f"{year:04d}-{month_num:02d}")
        month_num -= 1
        if month_num == 0:
            year -= 1
            month_num = 12
    months.reverse()
    monthly_credit_vs_payments = [
        {
            "month": month,
            "credit_sales": float(monthly.get(month, {}).get("credit_sales", LKR_ZERO)),
            "payments_collected": float(monthly.get(month, {}).get("payments_collected", LKR_ZERO)),
        }
        for month in months
    ]

    monthly_balance = []
    for month in months:
        year_value, month_value = map(int, month.split("-"))
        next_month = date(year_value + (month_value == 12), 1 if month_value == 12 else month_value + 1, 1)
        month_end = next_month - timedelta(days=1)
        balance_at_month_end = LKR_ZERO
        for sale in filtered_sales:
            if _business_date(sale.sale_date) > month_end:
                continue
            paid_by_date = sum(
                (
                    payment.amount_lkr for payment in sale.payments
                    if payment.status == "recorded" and _business_date(payment.payment_date) <= month_end
                ),
                start=LKR_ZERO,
            )
            balance_at_month_end += max(sale.total_amount_lkr - paid_by_date, LKR_ZERO)
        monthly_balance.append({"month": month, "outstanding": float(balance_at_month_end)})

    outstanding_by_customer = [
        {
            "id": row["id"],
            "customer_id": row["customer_id"],
            "customer_name": row["customer_name"],
            "outstanding": row["outstanding_balance_lkr"],
        }
        for row in customer_rows[:20]
    ]
    top_customers = outstanding_by_customer[:10]
    collection_performance = []
    for row in customer_rows:
        sales = [sale for sale in filtered_sales if sale.customer_id == row["id"]]
        invoiced = sum((sale.total_amount_lkr for sale in sales), start=LKR_ZERO)
        received = sum((_paid(sale) for sale in sales), start=LKR_ZERO)
        collection_performance.append({
            "id": row["id"],
            "customer_id": row["customer_id"],
            "customer_name": row["customer_name"],
            "collection_rate": float((received / invoiced * 100).quantize(Decimal("0.01"))) if invoiced else 0.0,
            "collected": float(received),
        })
    collection_performance.sort(key=lambda row: row["collection_rate"])

    return {
        "summary": {
            "total_outstanding_lkr": float(selected_open_total),
            "customers_with_balances": len(customers_grouped),
            "partially_paid_invoices": status_counts["partially_paid"],
            "unpaid_invoices": status_counts["unpaid"],
            "payments_collected_today_lkr": float(collected_today),
            "total_overdue_lkr": float(total_overdue),
            "overdue_invoices": len(selected_overdue),
            "credit_sales_this_month_lkr": float(month_credit_sales),
            "payments_collected_this_month_lkr": float(payments_this_month),
            "collection_rate": collection_rate,
            "due_days_rule": OVERDUE_DAYS,
        },
        "customers": customer_rows,
        "invoices": open_invoices,
        "status_distribution": [
            {"status": status, "count": count}
            for status, count in status_counts.items()
        ],
        "outstanding_by_customer": outstanding_by_customer,
        "top_customers": top_customers,
        "aging": [{"period": key, "outstanding": float(value)} for key, value in age_counts.items()],
        "monthly_credit_vs_payments": monthly_credit_vs_payments,
        "monthly_outstanding": monthly_balance,
        "collection_performance": collection_performance[:10],
        "filters": {
            key: str(value) if isinstance(value, Decimal) else value
            for key, value in filters.items()
        },
    }


@credit_bp.get("")
@roles_required("owner", "staff")
def credit_summary():
    return jsonify(_build_summary(_parse_filters()))


@credit_bp.get("/customers/<int:customer_id>")
@roles_required("owner", "staff")
def customer_credit_detail(customer_id: int):
    customer = db.session.get(Customer, customer_id)
    if customer is None:
        return jsonify({"error": "Customer not found"}), 404
    today = datetime.now(LOCAL_ZONE).date()
    sales_query = Sale.query.options(
        selectinload(Sale.payments).joinedload(Payment.received_by_user)
    ).filter_by(customer_id=customer_id, status="completed")
    if g.current_user.role.name != "owner":
        sales_query = sales_query.filter(Sale.created_by == g.current_user.id)
    sales = sales_query.order_by(Sale.sale_date.desc(), Sale.id.desc()).all()
    invoices = [_invoice_json(sale, today) for sale in sales]
    open_invoices = [invoice for invoice in invoices if invoice["remaining_balance_lkr"] > 0]
    paid_invoices = [invoice for invoice in invoices if invoice["remaining_balance_lkr"] == 0]
    payment_history = []
    for sale in sales:
        for payment in sale.payments:
            if payment.status != "recorded":
                continue
            payment_history.append({
                "id": payment.id,
                "invoice_number": sale.invoice_number,
                "payment_date": _as_utc(payment.payment_date).astimezone(LOCAL_ZONE).isoformat(),
                "amount_lkr": float(payment.amount_lkr),
                "payment_method": payment.payment_method,
                "reference_number": payment.reference_number,
                "recorded_by": payment.received_by_user.full_name if payment.received_by_user else "Unknown",
            })
    payment_history.sort(key=lambda payment: payment["payment_date"], reverse=True)
    total_amount = sum((sale.total_amount_lkr for sale in sales), start=LKR_ZERO)
    total_paid = sum((_paid(sale) for sale in sales), start=LKR_ZERO)
    total_outstanding = sum((_balance(sale) for sale in sales), start=LKR_ZERO)
    risk = _risk_for_customer(sales, today)
    return jsonify({
        "customer": {
            "id": customer.id,
            "customer_code": customer.customer_code,
            "name": customer.name,
            "customer_type": customer.customer_type,
            "contact_number": customer.contact_number,
            "email": customer.email,
            "city": customer.city,
            "district": customer.district,
            "province": customer.province,
        },
        "summary": {
            "total_purchase_amount_lkr": float(total_amount),
            "total_amount_paid_lkr": float(total_paid),
            "outstanding_balance_lkr": float(total_outstanding),
            "open_invoice_count": len(open_invoices),
        },
        "risk": risk,
        "open_invoices": open_invoices,
        "paid_invoices": paid_invoices,
        "payment_history": payment_history,
    })


@credit_bp.get("/export/<export_format>")
@roles_required("owner", "staff")
def export_credit_report(export_format: str):
    if export_format not in {"csv", "xlsx", "pdf"}:
        return jsonify({"error": "Export format must be csv, xlsx, or pdf"}), 400
    data = _build_summary(_parse_filters())
    columns = [
        ("Customer ID", "customer_id"),
        ("Customer Name", "customer_name"),
        ("Contact Number", "contact_number"),
        ("Total Purchase Amount (LKR)", "total_purchase_amount_lkr"),
        ("Total Amount Paid (LKR)", "total_amount_paid_lkr"),
        ("Outstanding Balance (LKR)", "outstanding_balance_lkr"),
        ("Oldest Unpaid Invoice Date", "oldest_unpaid_invoice_date"),
        ("Number of Unpaid Invoices", "unpaid_invoice_count"),
        ("Risk", "risk"),
        ("Risk Reasons", "risk_reasons"),
    ]
    filename = f"customer_outstanding_report.{export_format}"
    if export_format == "csv":
        output = StringIO()
        writer = csv.writer(output)
        writer.writerow([label for label, _key in columns])
        for row in data["customers"]:
            writer.writerow([
                "; ".join(row[key]) if isinstance(row[key], list) else row[key]
                for _label, key in columns
            ])
        return Response(
            output.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": f"attachment; filename={filename}"},
        )

    if export_format == "xlsx":
        workbook = Workbook()
        worksheet = workbook.active
        worksheet.title = "Customer Outstanding"
        worksheet.append([label for label, _key in columns])
        for row in data["customers"]:
            worksheet.append([
                "; ".join(row[key]) if isinstance(row[key], list) else row[key]
                for _label, key in columns
            ])
        worksheet.freeze_panes = "A2"
        worksheet.auto_filter.ref = worksheet.dimensions
        for column_cells in worksheet.columns:
            width = min(max(max(len(str(cell.value or "")) for cell in column_cells) + 2, 12), 40)
            worksheet.column_dimensions[column_cells[0].column_letter].width = width
        output = BytesIO()
        workbook.save(output)
        return Response(
            output.getvalue(),
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f"attachment; filename={filename}"},
        )

    output = BytesIO()
    document = SimpleDocTemplate(
        output,
        pagesize=landscape(A4),
        rightMargin=10 * mm,
        leftMargin=10 * mm,
        topMargin=10 * mm,
        bottomMargin=10 * mm,
    )
    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle("CreditCell", parent=styles["BodyText"], fontSize=7, leading=8, alignment=TA_LEFT)
    table_data = [[Paragraph(label, cell_style) for label, _key in columns]]
    for row in data["customers"]:
        table_data.append([
            Paragraph(
                "; ".join(row[key]) if isinstance(row[key], list) else str(row[key] if row[key] is not None else ""),
                cell_style,
            )
            for _label, key in columns
        ])
    widths = [25 * mm, 34 * mm, 25 * mm, 27 * mm, 27 * mm, 27 * mm, 25 * mm, 20 * mm, 17 * mm, 40 * mm]
    report_table = Table(table_data, colWidths=widths, repeatRows=1)
    report_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dbeafe")),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3),
    ]))
    document.build([
        Paragraph("Customer Outstanding Balances", styles["Title"]),
        Paragraph(
            f"Outstanding: LKR {data['summary']['total_outstanding_lkr']:,.2f} · "
            f"Overdue rule: more than {OVERDUE_DAYS} days",
            styles["Normal"],
        ),
        Spacer(1, 5 * mm),
        report_table,
    ])
    return Response(
        output.getvalue(),
        mimetype="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )

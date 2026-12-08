
"""Database-backed analytics services for AutoParts."""

from __future__ import annotations

import csv
from collections import defaultdict
from datetime import date
from io import StringIO

from sqlalchemy import func

from extensions import db
from models import (
    Category,
    Customer,
    Inventory,
    Product,
    Sale,
    SaleItem,
    Supplier,
    Purchase,
    PurchaseItem,
)


def money(value):
    return round(float(value or 0), 2)


def parse_date(value):
    return date.fromisoformat(value) if value else None


def filtered_sales(start_date=None, end_date=None):
    query = Sale.query.filter(
        Sale.status.in_(["completed", "partially_returned", "returned"])
    )

    start = parse_date(start_date)
    end = parse_date(end_date)

    if start:
        query = query.filter(func.date(Sale.sale_date) >= start)

    if end:
        query = query.filter(func.date(Sale.sale_date) <= end)

    return query.order_by(Sale.sale_date.desc()).all()


def sale_item_rows(start_date=None, end_date=None):
    query = (
        db.session.query(SaleItem, Sale, Product, Category, Customer)
        .join(Sale, SaleItem.sale_id == Sale.id)
        .join(Product, SaleItem.product_id == Product.id)
        .join(Category, Product.category_id == Category.id)
        .join(Customer, Sale.customer_id == Customer.id)
        .filter(
            Sale.status.in_(
                ["completed", "partially_returned", "returned"]
            )
        )
    )

    start = parse_date(start_date)
    end = parse_date(end_date)

    if start:
        query = query.filter(func.date(Sale.sale_date) >= start)

    if end:
        query = query.filter(func.date(Sale.sale_date) <= end)

    return query.order_by(Sale.sale_date.desc()).all()


def product_identifier(product):
    return product.product_code


def customer_identifier(customer):
    return customer.customer_code


def supplier_identifier(supplier):
    return supplier.supplier_code


# ---------------------------------------------------------
# OVERVIEW
# ---------------------------------------------------------

def overview(start_date=None, end_date=None):

    sales = filtered_sales(start_date, end_date)
    rows = sale_item_rows(start_date, end_date)

    revenue = money(sum(
        float(s.total_amount_lkr or 0) for s in sales
    ))

    profit = money(sum(
        float(item.gross_profit_lkr or 0)
        for item, *_ in rows
    ))

    products_sold = sum(
        int(item.quantity or 0)
        for item, *_ in rows
    )

    margin = round(profit / revenue * 100, 2) if revenue else 0

    monthly = defaultdict(float)
    categories = defaultdict(float)

    for sale in sales:
        month = sale.sale_date.strftime("%Y-%m")
        monthly[month] += float(sale.total_amount_lkr or 0)

    for item, sale, product, category, customer in rows:
        categories[category.name] += float(item.line_total_lkr or 0)

    monthly_revenue = [
        {"month": key, "revenue": money(value)}
        for key, value in sorted(monthly.items())
    ]

    sales_by_category = [
        {"category": key, "revenue": money(value)}
        for key, value in sorted(
            categories.items(),
            key=lambda x: x[1],
            reverse=True,
        )
    ]

    recent_sales = []

    for item, sale, product, category, customer in rows[:12]:
        recent_sales.append({
            "sale_date": sale.sale_date.strftime("%Y-%m-%d"),
            "invoice_number": sale.invoice_number,
            "product_name": product.name,
            "customer_name": customer.name,
            "customer_type": customer.customer_type.title(),
            "quantity": int(item.quantity),
            "total_amount": money(item.line_total_lkr),
        })

    wholesale_revenue = sum(
        float(s.total_amount_lkr or 0)
        for s in sales
        if s.sale_type == "wholesale"
    )

    wholesale_orders = sum(
        1 for s in sales if s.sale_type == "wholesale"
    )

    wholesale_share = (
        round(wholesale_revenue / revenue * 100, 1)
        if revenue else 0
    )

    sold_ids = {item.product_id for item, *_ in rows}

    unsold_query = Product.query.filter(
        Product.is_active.is_(True)
    )

    if sold_ids:
        unsold_query = unsold_query.filter(
            ~Product.id.in_(sold_ids)
        )

    never_sold_count = unsold_query.count()

    low_stock_count = Inventory.query.filter(
        Inventory.current_stock <= Inventory.minimum_stock_level
    ).count()

    insights = []

    if wholesale_share:
        insights.append({
            "title": "Wholesale drives revenue concentration",
            "detail": (
                f"Wholesale invoices represent {wholesale_share}% "
                f"of revenue from {wholesale_orders} orders."
            ),
        })

    if sales_by_category:
        top = sales_by_category[0]
        insights.append({
            "title": f"{top['category']} leads category mix",
            "detail": (
                f"This category contributed {top['revenue']:,.2f} LKR."
            ),
        })

    if never_sold_count:
        insights.append({
            "title": "Catalogue includes unsold products",
            "detail": (
                f"{never_sold_count} active products had no sales "
                "in the selected date range."
            ),
        })

    insights.append({
        "title": "Inventory risk is live",
        "detail": (
            f"{low_stock_count} products are at or below minimum stock."
        ),
    })

    return {
        "kpis": {
            "total_revenue": revenue,
            "total_profit": profit,
            "total_orders": len(sales),
            "products_sold": products_sold,
            "profit_margin": margin,
        },
        "monthly_revenue": monthly_revenue,
        "sales_by_category": sales_by_category,
        "recent_sales": recent_sales,
        "insights": insights,
    }


# ---------------------------------------------------------
# SALES ANALYTICS
# ---------------------------------------------------------

def sales_analytics(start_date=None, end_date=None):

    rows = sale_item_rows(start_date, end_date)

    daily = defaultdict(lambda: {
        "revenue": 0, "quantity": 0
    })

    monthly = defaultdict(lambda: {
        "revenue": 0, "profit": 0
    })

    brands = defaultdict(lambda: {
        "revenue": 0, "quantity": 0
    })

    categories = defaultdict(lambda: {
        "revenue": 0, "quantity": 0
    })

    channels = defaultdict(lambda: {
        "revenue": 0,
        "profit": 0,
        "orders": set(),
        "quantity": 0,
    })

    products = {}

    for item, sale, product, category, customer in rows:

        day = sale.sale_date.strftime("%Y-%m-%d")
        month = sale.sale_date.strftime("%Y-%m")
        brand = product.brand or "Unknown"
        category_name = category.name or "Unknown"
        channel = customer.customer_type.title()

        amount = float(item.line_total_lkr or 0)
        item_profit = float(item.gross_profit_lkr or 0)
        quantity = int(item.quantity or 0)

        daily[day]["revenue"] += amount
        daily[day]["quantity"] += quantity

        monthly[month]["revenue"] += amount
        monthly[month]["profit"] += item_profit

        brands[brand]["revenue"] += amount
        brands[brand]["quantity"] += quantity

        categories[category_name]["revenue"] += amount
        categories[category_name]["quantity"] += quantity

        channels[channel]["revenue"] += amount
        channels[channel]["profit"] += item_profit
        channels[channel]["orders"].add(sale.id)
        channels[channel]["quantity"] += quantity

        if product.id not in products:
            products[product.id] = {
                "product_id": product.product_code,
                "product_name": product.name,
                "brand": product.brand,
                "category": category_name,
                "revenue": 0,
                "quantity": 0,
                "profit": 0,
            }

        products[product.id]["revenue"] += amount
        products[product.id]["quantity"] += quantity
        products[product.id]["profit"] += item_profit

    daily_result = [
        {
            "day": key,
            "revenue": money(value["revenue"]),
            "quantity": value["quantity"],
        }
        for key, value in sorted(daily.items())
    ]

    monthly_result = [
        {
            "month": key,
            "revenue": money(value["revenue"]),
            "profit": money(value["profit"]),
        }
        for key, value in sorted(monthly.items())
    ]

    brand_result = [
        {
            "brand": key,
            "revenue": money(value["revenue"]),
            "quantity": value["quantity"],
        }
        for key, value in sorted(
            brands.items(),
            key=lambda x: x[1]["revenue"],
            reverse=True,
        )
    ]

    category_result = [
        {
            "category": key,
            "revenue": money(value["revenue"]),
            "quantity": value["quantity"],
        }
        for key, value in sorted(
            categories.items(),
            key=lambda x: x[1]["revenue"],
            reverse=True,
        )
    ]

    channel_result = [
        {
            "customer_type": key,
            "revenue": money(value["revenue"]),
            "profit": money(value["profit"]),
            "orders": len(value["orders"]),
            "quantity": value["quantity"],
        }
        for key, value in channels.items()
    ]

    product_list = list(products.values())

    for item in product_list:
        item["revenue"] = money(item["revenue"])
        item["profit"] = money(item["profit"])

    top_products = sorted(
        product_list,
        key=lambda x: x["revenue"],
        reverse=True,
    )[:10]

    slow_movers = sorted(
        product_list,
        key=lambda x: (x["quantity"], x["revenue"]),
    )[:10]

    sold_ids = {item.product_id for item, *_ in rows}

    catalogue = Product.query.filter(
        Product.is_active.is_(True)
    ).all()

    never_sold = [
        {
            "product_id": product.product_code,
            "product_name": product.name,
            "brand": product.brand,
            "category": product.category.name if product.category else "",
            "retail_price_lkr": money(product.retail_price_lkr),
        }
        for product in catalogue
        if product.id not in sold_ids
    ]

    return {
        "daily": daily_result,
        "monthly": monthly_result,
        "by_brand": brand_result,
        "by_category": category_result,
        "retail_vs_wholesale": channel_result,
        "top_products": top_products,
        "slow_movers": slow_movers,
        "never_sold": never_sold,
    }


# ---------------------------------------------------------
# PRODUCTS
# ---------------------------------------------------------

def product_catalog(search=None, category=None, brand=None):

    products = Product.query.filter(
        Product.is_active.is_(True)
    ).all()

    rows = sale_item_rows()

    stats = defaultdict(lambda: {
        "units_sold": 0,
        "revenue": 0,
        "profit": 0,
    })

    for item, sale, product, *_ in rows:
        stats[product.id]["units_sold"] += int(item.quantity)
        stats[product.id]["revenue"] += float(item.line_total_lkr or 0)
        stats[product.id]["profit"] += float(item.gross_profit_lkr or 0)

    result = []

    for product in products:

        category_name = product.category.name if product.category else ""

        if search:
            text = search.lower()
            searchable = " ".join([
                product.name or "",
                product.product_code or "",
                product.part_number or "",
                product.brand or "",
            ]).lower()

            if text not in searchable:
                continue

        if category and category_name != category:
            continue

        if brand and product.brand != brand:
            continue

        values = stats[product.id]

        revenue = money(values["revenue"])
        profit = money(values["profit"])
        units = values["units_sold"]

        retail_price = float(product.retail_price_lkr or 0)
        unit_cost = float(product.unit_cost_lkr or 0)

        result.append({
            "product_id": product.product_code,
            "product_name": product.name,
            "category": category_name,
            "brand": product.brand,
            "part_number": product.part_number,
            "compatible_vehicle_make": product.compatible_vehicle_make,
            "vehicle_model": product.vehicle_model,
            "unit_cost_lkr": money(unit_cost),
            "retail_price_lkr": money(retail_price),
            "wholesale_price_lkr": money(product.wholesale_price_lkr),
            "units_sold": units,
            "revenue": revenue,
            "profit": profit,
            "profit_margin": (
                round(profit / revenue * 100, 2) if revenue else 0
            ),
            "unit_margin_retail": (
                round((retail_price - unit_cost) / retail_price * 100, 2)
                if retail_price else 0
            ),
            "never_sold": units == 0,
        })

    result.sort(key=lambda x: x["revenue"], reverse=True)

    all_products = Product.query.filter(
        Product.is_active.is_(True)
    ).all()

    return {
        "items": result,
        "categories": sorted({
            p.category.name for p in all_products if p.category
        }),
        "brands": sorted({
            p.brand for p in all_products if p.brand
        }),
        "never_sold_count": sum(
            1 for p in result if p["never_sold"]
        ),
    }


# ---------------------------------------------------------
# INVENTORY
# ---------------------------------------------------------

def inventory_view():

    inventory_rows = (
        db.session.query(Inventory, Product, Category)
        .join(Product, Inventory.product_id == Product.id)
        .join(Category, Product.category_id == Category.id)
        .all()
    )

    items = []
    low_stock = []

    total_units = 0
    inventory_value = 0

    for stock, product, category in inventory_rows:

        current = int(stock.current_stock or 0)
        minimum = int(stock.minimum_stock_level or 0)
        maximum = int(stock.maximum_stock_level or 0)
        cost = float(stock.weighted_average_cost_lkr or 0)

        value = current * cost
        is_low = current <= minimum

        item = {
            "product_id": product.product_code,
            "product_name": product.name,
            "category": category.name,
            "brand": product.brand,
            "current_stock": current,
            "minimum_stock_level": minimum,
            "maximum_stock_level": maximum,
            "unit_cost_lkr": money(cost),
            "inventory_value": money(value),
            "is_low_stock": is_low,
            "reorder_qty": max(maximum - current, 0) if is_low else 0,
            "last_updated_date": (
                stock.updated_at.strftime("%Y-%m-%d")
                if stock.updated_at else None
            ),
        }

        items.append(item)
        total_units += current
        inventory_value += value

        if is_low:
            low_stock.append(item)

    items.sort(
        key=lambda x: x["inventory_value"],
        reverse=True,
    )

    low_stock.sort(key=lambda x: x["current_stock"])

    reorder = [
        {
            "product_id": item["product_id"],
            "product_name": item["product_name"],
            "current_stock": item["current_stock"],
            "minimum_stock_level": item["minimum_stock_level"],
            "maximum_stock_level": item["maximum_stock_level"],
            "reorder_qty": item["reorder_qty"],
            "unit_cost_lkr": item["unit_cost_lkr"],
        }
        for item in low_stock
    ]

    return {
        "summary": {
            "sku_count": len(items),
            "total_units": total_units,
            "low_stock_count": len(low_stock),
            "inventory_value": money(inventory_value),
        },
        "items": items,
        "low_stock": low_stock,
        "reorder": reorder,
    }


# ---------------------------------------------------------
# CUSTOMERS
# ---------------------------------------------------------

def customer_view(
    customer_type=None,
    search=None,
    start_date=None,
    end_date=None,
):

    rows = sale_item_rows(start_date, end_date)

    stats = defaultdict(lambda: {
        "revenue": 0,
        "profit": 0,
        "orders": set(),
        "quantity": 0,
    })

    for item, sale, product, category, customer in rows:
        stats[customer.id]["revenue"] += float(item.line_total_lkr or 0)
        stats[customer.id]["profit"] += float(item.gross_profit_lkr or 0)
        stats[customer.id]["orders"].add(sale.id)
        stats[customer.id]["quantity"] += int(item.quantity)

    customers = Customer.query.all()
    result = []

    for customer in customers:

        if customer_type and customer.customer_type != customer_type.lower():
            continue

        if search:
            text = search.lower()
            searchable = " ".join([
                customer.name or "",
                customer.customer_code or "",
                customer.contact_number or "",
                customer.city or "",
            ]).lower()

            if text not in searchable:
                continue

        values = stats[customer.id]

        result.append({
            "customer_id": customer.customer_code,
            "customer_name": customer.name,
            "customer_type": customer.customer_type.title(),
            "contact_number": customer.contact_number,
            "email": customer.email,
            "city": customer.city,
            "district": customer.district,
            "province": customer.province,
            "registration_date": (
                customer.registered_at.isoformat()
                if customer.registered_at else None
            ),
            "revenue": money(values["revenue"]),
            "profit": money(values["profit"]),
            "orders": len(values["orders"]),
            "quantity": values["quantity"],
        })

    result.sort(key=lambda x: x["revenue"], reverse=True)

    segmentation_map = defaultdict(int)

    for customer in customers:
        segmentation_map[customer.customer_type.title()] += 1

    segmentation = [
        {"customer_type": key, "customers": value}
        for key, value in segmentation_map.items()
    ]

    city_stats = defaultdict(lambda: {
        "revenue": 0, "customers": set()
    })

    province_stats = defaultdict(lambda: {
        "revenue": 0, "customers": set()
    })

    for customer in customers:
        values = stats[customer.id]

        if customer.city:
            city_stats[customer.city]["revenue"] += values["revenue"]
            city_stats[customer.city]["customers"].add(customer.id)

        if customer.province:
            province_stats[customer.province]["revenue"] += values["revenue"]
            province_stats[customer.province]["customers"].add(customer.id)

    by_city = [
        {
            "city": key,
            "revenue": money(value["revenue"]),
            "customers": len(value["customers"]),
        }
        for key, value in city_stats.items()
    ]

    by_city.sort(key=lambda x: x["revenue"], reverse=True)

    by_province = [
        {
            "province": key,
            "revenue": money(value["revenue"]),
            "customers": len(value["customers"]),
        }
        for key, value in province_stats.items()
    ]

    by_province.sort(key=lambda x: x["revenue"], reverse=True)

    return {
        "items": result,
        "segmentation": segmentation,
        "top_customers": result[:10],
        "by_city": by_city[:12],
        "by_province": by_province,
    }


# ---------------------------------------------------------
# SUPPLIERS
# ---------------------------------------------------------

def supplier_view():

    suppliers = Supplier.query.filter(
        Supplier.is_active.is_(True)
    ).all()

    purchase_rows = (
        db.session.query(Purchase, PurchaseItem, Supplier, Product)
        .join(PurchaseItem, PurchaseItem.purchase_id == Purchase.id)
        .join(Supplier, Purchase.supplier_id == Supplier.id)
        .join(Product, PurchaseItem.product_id == Product.id)
        .filter(Purchase.status == "received")
        .all()
    )

    performance = defaultdict(lambda: {
        "purchase_orders": set(),
        "quantity": 0,
        "total_cost": 0,
    })

    for purchase, item, supplier, product in purchase_rows:
        values = performance[supplier.id]
        values["purchase_orders"].add(purchase.id)
        values["quantity"] += int(item.quantity_received or 0)
        values["total_cost"] += float(item.line_total_lkr or 0)

    result = []

    for supplier in suppliers:

        values = performance[supplier.id]

        result.append({
            "supplier_id": supplier.supplier_code,
            "supplier_name": supplier.name,
            "supplier_type": supplier.supplier_type,
            "company_name": supplier.company_name,
            "contact_person": supplier.contact_person,
            "contact_number": supplier.contact_number,
            "email": supplier.email,
            "city": supplier.city,
            "province": supplier.province,
            "payment_terms": supplier.payment_terms,
            "purchase_orders": len(values["purchase_orders"]),
            "quantity": values["quantity"],
            "total_cost": money(values["total_cost"]),
        })

    result.sort(key=lambda x: x["total_cost"], reverse=True)

    return {
        "items": result,
        "performance": result,
    }


# ---------------------------------------------------------
# REPORTS
# ---------------------------------------------------------

def reports(report_type, start_date=None, end_date=None):

    rows = sale_item_rows(start_date, end_date)

    monthly = defaultdict(lambda: {
        "revenue": 0,
        "profit": 0,
        "quantity": 0,
    })

    product_stats = defaultdict(lambda: {
        "quantity": 0,
        "revenue": 0,
        "profit": 0,
    })

    channel_stats = defaultdict(lambda: {
        "revenue": 0,
        "orders": set(),
        "quantity": 0,
    })

    for item, sale, product, category, customer in rows:

        month = sale.sale_date.strftime("%Y-%m")
        revenue = float(item.line_total_lkr or 0)
        profit = float(item.gross_profit_lkr or 0)
        quantity = int(item.quantity or 0)

        monthly[month]["revenue"] += revenue
        monthly[month]["profit"] += profit
        monthly[month]["quantity"] += quantity

        product_stats[product.id]["quantity"] += quantity
        product_stats[product.id]["revenue"] += revenue
        product_stats[product.id]["profit"] += profit

        channel = customer.customer_type.title()
        channel_stats[channel]["revenue"] += revenue
        channel_stats[channel]["orders"].add(sale.id)
        channel_stats[channel]["quantity"] += quantity

    result = []

    if report_type == "profit":

        for month, values in sorted(monthly.items()):

            revenue = money(values["revenue"])
            profit = money(values["profit"])

            result.append({
                "month": month,
                "revenue": revenue,
                "profit": profit,
                "quantity": values["quantity"],
                "margin": (
                    round(profit / revenue * 100, 2)
                    if revenue else 0
                ),
            })

    elif report_type == "products":

        for product_id, values in product_stats.items():

            product = db.session.get(Product, product_id)

            if not product:
                continue

            revenue = money(values["revenue"])
            profit = money(values["profit"])

            result.append({
                "product_id": product.product_code,
                "product_name": product.name,
                "category": (
                    product.category.name if product.category else ""
                ),
                "brand": product.brand,
                "quantity": values["quantity"],
                "revenue": revenue,
                "profit": profit,
                "margin": (
                    round(profit / revenue * 100, 2)
                    if revenue else 0
                ),
            })

        result.sort(key=lambda x: x["revenue"], reverse=True)

    else:

        for channel, values in channel_stats.items():
            result.append({
                "month": "Selected period",
                "customer_type": channel,
                "revenue": money(values["revenue"]),
                "orders": len(values["orders"]),
                "quantity": values["quantity"],
            })

    return {
        "report_type": report_type,
        "rows": result,
    }


# ---------------------------------------------------------
# CSV EXPORT
# ---------------------------------------------------------

def export_csv(report_type, start_date=None, end_date=None):

    payload = reports(report_type, start_date, end_date)
    rows = payload["rows"]

    buffer = StringIO()

    if rows:
        writer = csv.DictWriter(
            buffer,
            fieldnames=list(rows[0].keys()),
        )
        writer.writeheader()
        writer.writerows(rows)

    filename = f"autoparts_{report_type}_report.csv"

    return filename, buffer.getvalue()

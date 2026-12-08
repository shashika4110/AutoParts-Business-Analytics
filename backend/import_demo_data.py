
"""Safely import synthetic demo CSV data into PostgreSQL."""

import argparse
import csv
from collections import defaultdict
from datetime import date, datetime, time, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from app import app
from extensions import db
from models import (
    Category, Customer, Inventory, Product, Supplier,
    Sale, SaleItem, Purchase, PurchaseItem,
)
from models.identity import User


BASE_DIR = Path(__file__).resolve().parent.parent / "dataset"
ORIGIN = "synthetic_demo"
CENT = Decimal("0.01")


def read_csv(filename):
    path = BASE_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"Missing CSV: {path}")

    with path.open("r", encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def money(value):
    return Decimal(str(value or "0")).quantize(
        CENT, rounding=ROUND_HALF_UP
    )


def parse_date(value):
    return datetime.combine(
        date.fromisoformat(value),
        time.min,
        tzinfo=timezone.utc,
    )


def as_bool(value):
    return str(value).strip().lower() in ("true", "1", "yes")


def ensure_empty():
    models = [
        Product, Customer, Supplier, Inventory,
        Sale, Purchase,
    ]

    existing = {
        model.__tablename__: model.query.count()
        for model in models
    }

    if any(existing.values()):
        raise RuntimeError(
            "Database already contains business records. "
            f"Import cancelled: {existing}"
        )


def import_data():
    print("Reading CSV files...")

    products_csv = read_csv("products.csv")
    customers_csv = read_csv("customers.csv")
    suppliers_csv = read_csv("suppliers.csv")
    inventory_csv = read_csv("inventory.csv")
    purchases_csv = read_csv("purchases.csv")
    sales_csv = read_csv("sales.csv")

    print("CSV files loaded.")

    # Validate existing database
    ensure_empty()

    owner = User.query.filter_by(id=1, is_active=True).first()

    if owner is None or owner.role.name != "owner":
        raise RuntimeError("Active owner account ID 1 was not found.")

    # 1. Categories
    print("Importing categories...")

    category_names = sorted({
        row["category"].strip()
        for row in products_csv
    })

    categories = {}

    for name in category_names:
        category = Category(name=name, is_active=True)
        db.session.add(category)
        categories[name] = category

    db.session.flush()

    # 2. Products
    print("Importing products...")

    products = {}

    for row in products_csv:
        code = row["product_id"].strip()
        category_name = row["category"].strip()

        product = Product(
            product_code=code,
            name=row["product_name"].strip(),
            category_id=categories[category_name].id,
            brand=row["brand"].strip(),
            compatible_vehicle_make=row["compatible_vehicle_make"].strip(),
            part_number=row["part_number"].strip(),
            unit_cost_lkr=money(row["unit_cost_lkr"]),
            retail_price_lkr=money(row["retail_price_lkr"]),
            wholesale_price_lkr=money(row["wholesale_price_lkr"]),
            reorder_level=int(row["reorder_level"]),
            is_active=as_bool(row["is_active"]),
            data_origin=ORIGIN,
        )

        db.session.add(product)
        products[code] = product

    db.session.flush()

    # 3. Customers
    print("Importing customers...")

    customers = {}

    for row in customers_csv:
        code = row["customer_id"].strip()

        customer_type = row["customer_type"].strip().lower()

        if customer_type not in ("retail", "wholesale"):
            raise ValueError(f"Invalid customer type: {customer_type}")

        customer = Customer(
            customer_code=code,
            name=row["customer_name"].strip(),
            customer_type=customer_type,
            contact_number=None,
            city=row["city"].strip(),
            district=row["district"].strip(),
            province=row["province"].strip(),
            registered_at=date.fromisoformat(row["registration_date"]),
            data_origin=ORIGIN,
        )

        db.session.add(customer)
        customers[code] = customer

    db.session.flush()

    # 4. Suppliers
    print("Importing suppliers...")

    suppliers = {}

    for row in suppliers_csv:
        code = row["supplier_id"].strip()

        supplier = Supplier(
            supplier_code=code,
            name=row["supplier_name"].strip(),
            contact_person=row["contact_person"].strip(),
            city=row["city"].strip(),
            district=row["district"].strip(),
            province=row["province"].strip(),
            supplier_type=row["supplier_type"].strip(),
            payment_terms=row["payment_terms"].strip(),
            registered_at=date.fromisoformat(row["registration_date"]),
            data_origin=ORIGIN,
            is_active=True,
        )

        db.session.add(supplier)
        suppliers[code] = supplier

    db.session.flush()

    # 5. Inventory snapshots
    print("Importing inventory...")

    for row in inventory_csv:
        product_code = row["product_id"].strip()
        product = products[product_code]

        minimum = int(row["minimum_stock_level"])
        maximum = int(row["maximum_stock_level"])
        current = int(row["current_stock"])

        if maximum < minimum:
            raise ValueError(
                f"Maximum stock is below minimum for {product_code}"
            )

        db.session.add(
            Inventory(
                product_id=product.id,
                current_stock=current,
                minimum_stock_level=minimum,
                maximum_stock_level=maximum,
                weighted_average_cost_lkr=product.unit_cost_lkr,
            )
        )

    db.session.flush()

    # 6. Purchases
    print("Importing purchases...")

    for row in purchases_csv:
        purchase_code = row["purchase_id"].strip()
        supplier_code = row["supplier_id"].strip()
        product_code = row["product_id"].strip()

        quantity = int(row["quantity_purchased"])
        unit_cost = money(row["unit_cost"])
        line_total = money(row["total_purchase_cost"])

        if quantity <= 0 or line_total != money(quantity * unit_cost):
            raise ValueError(
                f"Invalid purchase amount: {purchase_code}"
            )

        purchase = Purchase(
            purchase_number=purchase_code,
            supplier_id=suppliers[supplier_code].id,
            purchase_date=parse_date(row["purchase_date"]),
            status="received",
            subtotal_lkr=line_total,
            discount_lkr=Decimal("0.00"),
            total_cost_lkr=line_total,
            created_by=owner.id,
            data_origin=ORIGIN,
        )

        db.session.add(purchase)
        db.session.flush()

        db.session.add(
            PurchaseItem(
                purchase_id=purchase.id,
                product_id=products[product_code].id,
                quantity_ordered=quantity,
                quantity_received=quantity,
                unit_cost_lkr=unit_cost,
                discount_lkr=Decimal("0.00"),
                line_total_lkr=line_total,
            )
        )

    db.session.flush()

    # 7. Sales: group rows by invoice number
    print("Grouping sales by invoice...")

    invoice_groups = defaultdict(list)

    for row in sales_csv:
        invoice_groups[row["invoice_number"].strip()].append(row)

    print(f"Found {len(invoice_groups)} unique invoices.")

    print("Importing sales and sale items...")

    for invoice_number, rows in invoice_groups.items():
        first = rows[0]

        customer_code = first["customer_id"].strip()
        customer = customers[customer_code]

        sale_date = first["sale_date"].strip()

        subtotal = Decimal("0.00")
        discount_total = Decimal("0.00")
        total = Decimal("0.00")

        line_data = []

        for row in rows:
            if row["customer_id"].strip() != customer_code:
                raise ValueError(
                    f"Different customers in invoice {invoice_number}"
                )

            if row["sale_date"].strip() != sale_date:
                raise ValueError(
                    f"Different dates in invoice {invoice_number}"
                )

            product_code = row["product_id"].strip()
            quantity = int(row["quantity"])

            if quantity <= 0:
                raise ValueError(f"Invalid quantity in {invoice_number}")

            unit_price = money(row["unit_price"])
            unit_cost = money(row["unit_cost"])
            discount_rate = money(row["discount"])
            discount = money(quantity * unit_price * discount_rate)

            line_total = money(row["total_amount"])
            profit = money(row["profit"])

            calculated = money(quantity * unit_price - discount)

            if line_total != calculated:
                raise ValueError(
                    f"Sales amount mismatch in {invoice_number}"
                )

            subtotal += money(quantity * unit_price)
            discount_total += discount
            total += line_total

            line_data.append((
                products[product_code],
                quantity,
                unit_price,
                unit_cost,
                discount,
                line_total,
                profit,
            ))

        if money(subtotal - discount_total) != money(total):
            raise ValueError(
                f"Invoice total mismatch: {invoice_number}"
            )

        sale = Sale(
            invoice_number=invoice_number,
            customer_id=customer.id,
            created_by=owner.id,
            sale_date=parse_date(sale_date),
            sale_type=customer.customer_type,
            status="completed",
            subtotal_lkr=money(subtotal),
            discount_lkr=money(discount_total),
            total_amount_lkr=money(total),
            data_origin=ORIGIN,
        )

        db.session.add(sale)
        db.session.flush()

        for (
            product, quantity, unit_price, unit_cost,
            discount, line_total, profit
        ) in line_data:

            db.session.add(
                SaleItem(
                    sale_id=sale.id,
                    product_id=product.id,
                    quantity=quantity,
                    unit_price_lkr=unit_price,
                    unit_cost_lkr=unit_cost,
                    discount_lkr=discount,
                    line_total_lkr=line_total,
                    gross_profit_lkr=profit,
                )
            )

    db.session.flush()

    print("\nAll records passed validation.")

    print("\nExpected imported records:")
    print(f"Categories: {len(categories)}")
    print(f"Products: {len(products)}")
    print(f"Customers: {len(customers)}")
    print(f"Suppliers: {len(suppliers)}")
    print(f"Inventory: {len(inventory_csv)}")
    print(f"Purchases: {len(purchases_csv)}")
    print(f"Purchase items: {len(purchases_csv)}")
    print(f"Sales invoices: {len(invoice_groups)}")
    print(f"Sale items: {len(sales_csv)}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--commit",
        action="store_true",
        help="Save imported records permanently.",
    )
    args = parser.parse_args()

    with app.app_context():
        try:
            import_data()

            if args.commit:
                db.session.commit()
                print("\nSUCCESS: Demo data imported and committed.")
            else:
                db.session.rollback()
                print("\nDRY RUN SUCCESS: No database changes saved.")
                print("Run with --commit to perform the actual import.")

        except Exception as error:
            db.session.rollback()
            print(f"\nIMPORT FAILED: {error}")
            raise


if __name__ == "__main__":
    main()

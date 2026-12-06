"""Validate the existing synthetic CSV datasets without changing any files."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATASET_DIR = ROOT / "dataset"
DATE_START = pd.Timestamp("2024-01-01")
DATE_END = pd.Timestamp("2026-10-31")

EXPECTED_ROWS = {
    "products": 150,
    "customers": 300,
    "suppliers": 20,
    "sales": 5000,
    "inventory": 150,
    "purchases": 500,
}

REQUIRED_COLUMNS = {
    "products": {
        "product_id", "product_name", "category", "brand", "compatible_vehicle_make",
        "part_number", "unit_cost_lkr", "retail_price_lkr", "wholesale_price_lkr",
        "reorder_level", "is_active",
    },
    "customers": {
        "customer_id", "customer_name", "customer_type", "city", "district", "province",
        "registration_date",
    },
    "suppliers": {
        "supplier_id", "supplier_name", "contact_person", "city", "district", "province",
        "supplier_type", "payment_terms", "registration_date",
    },
    "sales": {
        "sale_id", "invoice_number", "sale_date", "product_id", "customer_id", "quantity",
        "unit_price", "unit_cost", "discount", "total_amount", "profit",
    },
    "inventory": {
        "inventory_id", "product_id", "current_stock", "minimum_stock_level",
        "maximum_stock_level", "last_updated_date",
    },
    "purchases": {
        "purchase_id", "purchase_date", "supplier_id", "product_id",
        "quantity_purchased", "unit_cost", "total_purchase_cost",
    },
}


def _require(condition: bool, message: str, errors: list[str]) -> None:
    if not condition:
        errors.append(message)


def main() -> None:
    errors: list[str] = []
    frames: dict[str, pd.DataFrame] = {}

    for name, expected_rows in EXPECTED_ROWS.items():
        path = DATASET_DIR / f"{name}.csv"
        _require(path.is_file(), f"Missing dataset file: {path}", errors)
        if not path.is_file():
            continue

        frame = pd.read_csv(path)
        frames[name] = frame
        missing_columns = REQUIRED_COLUMNS[name] - set(frame.columns)
        _require(not missing_columns, f"{name}.csv missing columns: {sorted(missing_columns)}", errors)
        _require(len(frame) == expected_rows, f"{name}.csv has {len(frame)} rows; expected {expected_rows}", errors)
        _require(not frame.empty, f"{name}.csv is empty", errors)

    if len(frames) != len(EXPECTED_ROWS) or errors:
        raise SystemExit("\n".join(errors))

    unique_keys = {
        "products": ["product_id"],
        "customers": ["customer_id"],
        "suppliers": ["supplier_id"],
        "sales": ["sale_id"],
        "inventory": ["inventory_id", "product_id"],
        "purchases": ["purchase_id"],
    }
    for name, keys in unique_keys.items():
        frame = frames[name]
        for key in keys:
            _require(frame[key].notna().all(), f"{name}.{key} contains blank values", errors)
            _require(frame[key].is_unique, f"{name}.{key} contains duplicate values", errors)

    products = frames["products"]
    customers = frames["customers"]
    suppliers = frames["suppliers"]
    sales = frames["sales"]
    inventory = frames["inventory"]
    purchases = frames["purchases"]

    product_ids = set(products["product_id"])
    customer_ids = set(customers["customer_id"])
    supplier_ids = set(suppliers["supplier_id"])
    _require(set(sales["product_id"]).issubset(product_ids), "sales.csv references unknown product IDs", errors)
    _require(set(sales["customer_id"]).issubset(customer_ids), "sales.csv references unknown customer IDs", errors)
    _require(set(purchases["product_id"]).issubset(product_ids), "purchases.csv references unknown product IDs", errors)
    _require(set(purchases["supplier_id"]).issubset(supplier_ids), "purchases.csv references unknown supplier IDs", errors)
    _require(set(inventory["product_id"]) == product_ids, "inventory.csv must contain exactly one row per product", errors)

    _require(
        customers["customer_type"].isin(["Retail", "Wholesale"]).all(),
        "customers.csv contains an unsupported customer_type",
        errors,
    )
    for name, frame, columns in (
        ("products", products, ["unit_cost_lkr", "retail_price_lkr", "wholesale_price_lkr"]),
        ("sales", sales, ["unit_price", "unit_cost", "discount", "total_amount", "profit"]),
        ("purchases", purchases, ["unit_cost", "total_purchase_cost"]),
    ):
        for column in columns:
            values = pd.to_numeric(frame[column], errors="coerce")
            frame[column] = values
            _require(values.notna().all(), f"{name}.{column} contains invalid numbers", errors)
            _require(values.map(lambda value: pd.notna(value) and abs(value) != float("inf")).all(),
                     f"{name}.{column} contains non-finite numbers", errors)

    expected_sales_total = (sales["unit_price"] * sales["quantity"] * (1 - sales["discount"])).round(2)
    expected_sales_profit = (sales["total_amount"] - sales["unit_cost"] * sales["quantity"]).round(2)
    expected_purchase_total = (purchases["unit_cost"] * purchases["quantity_purchased"]).round(2)
    _require((sales["total_amount"] - expected_sales_total).abs().le(0.02).all(),
             "sales.csv totals do not reconcile with unit price, quantity, and discount", errors)
    _require((sales["profit"] - expected_sales_profit).abs().le(0.02).all(),
             "sales.csv profit does not reconcile with revenue and unit cost", errors)
    _require((purchases["total_purchase_cost"] - expected_purchase_total).abs().le(0.02).all(),
             "purchases.csv totals do not reconcile with unit cost and quantity", errors)

    _require((products[["unit_cost_lkr", "retail_price_lkr", "wholesale_price_lkr"]] >= 0).all().all(),
             "products.csv contains negative prices or costs", errors)
    _require((sales["quantity"] > 0).all(), "sales.csv contains non-positive quantities", errors)
    _require((sales["discount"].between(0, 1, inclusive="left")).all(),
             "sales.csv discount must be a fraction from 0 up to (but not including) 1", errors)
    _require((sales["total_amount"] >= 0).all(), "sales.csv contains negative totals", errors)
    _require((purchases["quantity_purchased"] > 0).all(), "purchases.csv contains non-positive quantities", errors)
    _require((purchases["unit_cost"] >= 0).all(), "purchases.csv contains negative costs", errors)
    _require((inventory["current_stock"] >= 0).all(), "inventory.csv contains negative stock", errors)
    _require((inventory["minimum_stock_level"] <= inventory["maximum_stock_level"]).all(),
             "inventory.csv minimum stock exceeds maximum stock", errors)

    for name, frame, date_column in (
        ("sales", sales, "sale_date"),
        ("purchases", purchases, "purchase_date"),
        ("inventory", inventory, "last_updated_date"),
        ("customers", customers, "registration_date"),
        ("suppliers", suppliers, "registration_date"),
    ):
        dates = pd.to_datetime(frame[date_column], errors="coerce")
        _require(dates.notna().all(), f"{name}.{date_column} contains invalid dates", errors)
        if dates.notna().all():
            _require(
                dates.between(DATE_START, DATE_END).all(),
                f"{name}.{date_column} contains dates outside {DATE_START.date()}–{DATE_END.date()}",
                errors,
            )

    if errors:
        raise SystemExit("Dataset validation failed:\n- " + "\n- ".join(errors))

    print("Dataset validation passed (read-only):")
    for name, frame in frames.items():
        print(f"  {name}.csv: {len(frame):,} rows")
    print(f"  Foreign keys, unique IDs, required columns, values, and dates are valid.")


if __name__ == "__main__":
    main()

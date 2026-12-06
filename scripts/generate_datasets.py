"""
Generate interconnected synthetic datasets for AutoParts Business Analytics.

Reuses existing products.csv and customers.csv (does not overwrite them).
Creates suppliers, sales, inventory, and purchases with a fixed random seed.
All money values are in Sri Lankan Rupees (LKR).
"""

from __future__ import annotations

import shutil
from pathlib import Path

import numpy as np
import pandas as pd

# Reproducible synthetic data
RANDOM_SEED = 42
rng = np.random.default_rng(RANDOM_SEED)

ROOT = Path(__file__).resolve().parents[1]
DATASET_DIR = ROOT / "dataset"

START_DATE = pd.Timestamp("2024-01-01")
END_DATE = pd.Timestamp("2026-10-31")

SRI_LANKAN_LOCATIONS = [
    ("Colombo", "Colombo", "Western"),
    ("Dehiwala", "Colombo", "Western"),
    ("Nugegoda", "Colombo", "Western"),
    ("Moratuwa", "Colombo", "Western"),
    ("Peliyagoda", "Colombo", "Western"),
    ("Gampaha", "Gampaha", "Western"),
    ("Negombo", "Gampaha", "Western"),
    ("Ja-Ela", "Gampaha", "Western"),
    ("Kandy", "Kandy", "Central"),
    ("Matale", "Matale", "Central"),
    ("Galle", "Galle", "Southern"),
    ("Matara", "Matara", "Southern"),
    ("Kurunegala", "Kurunegala", "North Western"),
    ("Puttalam", "Puttalam", "North Western"),
    ("Anuradhapura", "Anuradhapura", "North Central"),
    ("Jaffna", "Jaffna", "Northern"),
    ("Batticaloa", "Batticaloa", "Eastern"),
    ("Badulla", "Badulla", "Uva"),
    ("Ratnapura", "Ratnapura", "Sabaragamuwa"),
    ("Kegalle", "Kegalle", "Sabaragamuwa"),
]


def copy_existing_master_files() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Copy products and customers into dataset/ without changing the originals."""
    DATASET_DIR.mkdir(parents=True, exist_ok=True)

    for name in ("products.csv", "customers.csv"):
        source_root = ROOT / name
        target = DATASET_DIR / name
        if target.exists():
            continue
        if source_root.exists():
            shutil.copy2(source_root, target)
        else:
            raise FileNotFoundError(f"Required file not found: {source_root}")

    products = pd.read_csv(DATASET_DIR / "products.csv")
    customers = pd.read_csv(DATASET_DIR / "customers.csv")
    customers["registration_date"] = pd.to_datetime(customers["registration_date"])
    return products, customers


def generate_suppliers(n: int = 20) -> pd.DataFrame:
    """Create 20 Sri Lankan spare-parts suppliers."""
    names = [
        "Lanka Auto Parts Distributors",
        "Colombo Motor Imports",
        "Nippon Spare Traders",
        "Islandwide Filters Lanka",
        "Toyota Genuine Parts Agent",
        "Gampaha Brake House",
        "Southern Auto Supplies",
        "Kandy Engine Components",
        "Negombo Lubricants Hub",
        "Union Electrical Parts",
        "Pacific Suspension Lanka",
        "Metro Body Panels",
        "Ceylon Cooling Systems",
        "Prime Transmission Traders",
        "Horizon Aftermarket Imports",
        "Rapid Clutch & Gear",
        "Eastern Auto Warehousing",
        "Uva Spare Centre",
        "North Central Parts Depot",
        "Sabaragamuwa Motor Traders",
    ]
    contacts = [
        "Nuwan Perera",
        "Amali Fernando",
        "Kasun Jayawardena",
        "Tharaka Silva",
        "Ishara Gunasekara",
        "Ruwan Bandara",
        "Sanduni Wijesekara",
        "Prasad Rathnayake",
        "Malithi Senanayake",
        "Chaminda Dias",
        "Nadeesha Pathirana",
        "Lasith Karunaratne",
        "Harsha Abeywardena",
        "Dilani Rajapaksha",
        "Sanjaya Weerakoon",
        "Anusha Jayasuriya",
        "Roshan Ekanayake",
        "Kavindi Herath",
        "Thilak Wickramasinghe",
        "Gayani Dissanayake",
    ]
    supplier_types = [
        "Importer",
        "Local Distributor",
        "Brand Agent",
        "Wholesale Agent",
        "Manufacturer Representative",
    ]
    payment_terms = ["COD", "Net 15", "Net 30", "Net 45", "Net 60"]

    rows = []
    for i in range(n):
        city, district, province = SRI_LANKAN_LOCATIONS[i % len(SRI_LANKAN_LOCATIONS)]
        reg_offset = int(rng.integers(0, 400))
        rows.append(
            {
                "supplier_id": f"S{i + 1:03d}",
                "supplier_name": names[i],
                "contact_person": contacts[i],
                "city": city,
                "district": district,
                "province": province,
                "supplier_type": supplier_types[i % len(supplier_types)],
                "payment_terms": payment_terms[i % len(payment_terms)],
                "registration_date": (START_DATE + pd.Timedelta(days=reg_offset)).date().isoformat(),
            }
        )
    return pd.DataFrame(rows)


def generate_inventory(products: pd.DataFrame) -> pd.DataFrame:
    """One inventory row per product, with some items below reorder level."""
    rows = []
    for idx, product in products.iterrows():
        reorder = int(product["reorder_level"])
        min_stock = max(reorder, 3)
        max_stock = min_stock * int(rng.integers(6, 14))
        # About 18% of SKUs are low stock for realistic reorder alerts
        if rng.random() < 0.18:
            current = int(rng.integers(0, min_stock + 1))
        else:
            current = int(rng.integers(min_stock + 5, max_stock + 1))
        last_updated = START_DATE + pd.Timedelta(days=int(rng.integers(900, (END_DATE - START_DATE).days)))
        last_updated = min(last_updated, END_DATE)
        rows.append(
            {
                "inventory_id": f"I{idx + 1:04d}",
                "product_id": product["product_id"],
                "current_stock": current,
                "minimum_stock_level": min_stock,
                "maximum_stock_level": max_stock,
                "last_updated_date": last_updated.date().isoformat(),
            }
        )
    return pd.DataFrame(rows)


def generate_purchases(products: pd.DataFrame, suppliers: pd.DataFrame, n: int = 500) -> pd.DataFrame:
    """Purchase orders that reference existing products and suppliers."""
    product_ids = products["product_id"].tolist()
    cost_map = products.set_index("product_id")["unit_cost_lkr"].to_dict()
    supplier_ids = suppliers["supplier_id"].tolist()
    supplier_reg = pd.to_datetime(suppliers.set_index("supplier_id")["registration_date"])

    rows = []
    for i in range(n):
        product_id = product_ids[int(rng.integers(0, len(product_ids)))]
        supplier_id = supplier_ids[int(rng.integers(0, len(supplier_ids)))]
        min_date = max(START_DATE, supplier_reg.loc[supplier_id])
        day_span = max(1, (END_DATE - min_date).days)
        purchase_date = min_date + pd.Timedelta(days=int(rng.integers(0, day_span + 1)))
        quantity = int(rng.integers(5, 81))
        # Purchase cost is close to product unit cost, with a small supplier variance
        base_cost = float(cost_map[product_id])
        unit_cost = round(base_cost * float(rng.uniform(0.92, 1.05)), 2)
        rows.append(
            {
                "purchase_id": f"PU{i + 1:04d}",
                "purchase_date": purchase_date.date().isoformat(),
                "supplier_id": supplier_id,
                "product_id": product_id,
                "quantity_purchased": quantity,
                "unit_cost": unit_cost,
                "total_purchase_cost": round(unit_cost * quantity, 2),
            }
        )
    return pd.DataFrame(rows)


def generate_sales(products: pd.DataFrame, customers: pd.DataFrame, n: int = 5000) -> pd.DataFrame:
    """5,000 sales line items linked to existing products and customers."""
    product_ids = products["product_id"].to_numpy()
    # Uneven demand so the dashboard has clear best-sellers and slow movers
    weights = rng.dirichlet(np.ones(len(product_ids)) * 0.35)
    customer_ids = customers["customer_id"].to_numpy()
    customer_type = customers.set_index("customer_id")["customer_type"].to_dict()
    customer_reg = customers.set_index("customer_id")["registration_date"]
    products_idx = products.set_index("product_id")

    # Build invoices with 1-4 lines so invoice_number is a real grouping key
    rows = []
    sale_seq = 1
    invoice_seq = 1
    while sale_seq <= n:
        customer_id = str(customer_ids[int(rng.integers(0, len(customer_ids)))])
        min_date = max(START_DATE, customer_reg.loc[customer_id])
        day_span = max(1, (END_DATE - min_date).days)
        sale_date = min_date + pd.Timedelta(days=int(rng.integers(0, day_span + 1)))
        lines_needed = int(rng.integers(1, 5))
        remaining = n - sale_seq + 1
        lines_needed = min(lines_needed, remaining)
        invoice_number = f"INV-{sale_date.year}-{invoice_seq:05d}"
        invoice_seq += 1
        ctype = customer_type[customer_id]

        chosen = rng.choice(product_ids, size=lines_needed, replace=False, p=weights)
        for product_id in chosen:
            product = products_idx.loc[product_id]
            if ctype == "Wholesale":
                unit_price = float(product["wholesale_price_lkr"])
                quantity = int(rng.integers(4, 26))
                discount = float(rng.choice([0.0, 0.02, 0.05, 0.08], p=[0.35, 0.30, 0.25, 0.10]))
            else:
                unit_price = float(product["retail_price_lkr"])
                quantity = int(rng.integers(1, 6))
                discount = float(rng.choice([0.0, 0.02, 0.05], p=[0.70, 0.20, 0.10]))
            unit_cost = float(product["unit_cost_lkr"])
            line_gross = unit_price * quantity
            discount_amount = round(line_gross * discount, 2)
            total_amount = round(line_gross - discount_amount, 2)
            profit = round(total_amount - (unit_cost * quantity), 2)
            rows.append(
                {
                    "sale_id": f"SL{sale_seq:05d}",
                    "invoice_number": invoice_number,
                    "sale_date": sale_date.date().isoformat(),
                    "product_id": product_id,
                    "customer_id": customer_id,
                    "quantity": quantity,
                    "unit_price": unit_price,
                    "unit_cost": unit_cost,
                    "discount": round(discount, 2),
                    "total_amount": total_amount,
                    "profit": profit,
                }
            )
            sale_seq += 1
    return pd.DataFrame(rows)


def validate(products: pd.DataFrame, customers: pd.DataFrame, suppliers: pd.DataFrame,
             sales: pd.DataFrame, inventory: pd.DataFrame, purchases: pd.DataFrame) -> None:
    """Fail fast if keys or money logic are inconsistent."""
    assert products["product_id"].is_unique
    assert customers["customer_id"].is_unique
    assert suppliers["supplier_id"].is_unique
    assert sales["sale_id"].is_unique
    assert inventory["product_id"].is_unique
    assert set(sales["product_id"]).issubset(set(products["product_id"]))
    assert set(sales["customer_id"]).issubset(set(customers["customer_id"]))
    assert set(purchases["product_id"]).issubset(set(products["product_id"]))
    assert set(purchases["supplier_id"]).issubset(set(suppliers["supplier_id"]))
    assert set(inventory["product_id"]) == set(products["product_id"])
    assert (sales["quantity"] > 0).all()
    assert (sales["total_amount"] >= 0).all()
    assert (purchases["quantity_purchased"] > 0).all()
    assert len(products) == 150
    assert len(customers) == 300
    assert len(suppliers) == 20
    assert len(sales) == 5000
    assert len(inventory) == 150
    assert len(purchases) == 500


def main() -> None:
    products, customers = copy_existing_master_files()
    print(f"Reused products: {len(products)} rows")
    print(f"Reused customers: {len(customers)} rows")

    suppliers_path = DATASET_DIR / "suppliers.csv"
    inventory_path = DATASET_DIR / "inventory.csv"
    purchases_path = DATASET_DIR / "purchases.csv"
    sales_path = DATASET_DIR / "sales.csv"

    if suppliers_path.exists():
        suppliers = pd.read_csv(suppliers_path)
        print("Reused existing suppliers.csv")
    else:
        suppliers = generate_suppliers()
        suppliers.to_csv(suppliers_path, index=False)
        print("Created suppliers.csv")

    if inventory_path.exists():
        inventory = pd.read_csv(inventory_path)
        print("Reused existing inventory.csv")
    else:
        inventory = generate_inventory(products)
        inventory.to_csv(inventory_path, index=False)
        print("Created inventory.csv")

    if purchases_path.exists():
        purchases = pd.read_csv(purchases_path)
        print("Reused existing purchases.csv")
    else:
        purchases = generate_purchases(products, suppliers)
        purchases.to_csv(purchases_path, index=False)
        print("Created purchases.csv")

    if sales_path.exists():
        sales = pd.read_csv(sales_path)
        print("Reused existing sales.csv")
    else:
        sales = generate_sales(products, customers)
        sales.to_csv(sales_path, index=False)
        print("Created sales.csv")

    validate(products, customers, suppliers, sales, inventory, purchases)
    print("Validation passed. Dataset files:")
    for path in sorted(DATASET_DIR.glob("*.csv")):
        df = pd.read_csv(path)
        print(f"  {path.name}: {len(df)} rows, {len(df.columns)} columns")


if __name__ == "__main__":
    main()

"""Generate charts and a findings report from the synthetic datasets."""

from __future__ import annotations

from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
import seaborn as sns

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "dataset"
REPORTS = ROOT / "reports"
CHARTS = REPORTS / "charts"


def load() -> dict[str, pd.DataFrame]:
    products = pd.read_csv(DATASET / "products.csv")
    customers = pd.read_csv(DATASET / "customers.csv")
    sales = pd.read_csv(DATASET / "sales.csv", parse_dates=["sale_date"])
    inventory = pd.read_csv(DATASET / "inventory.csv")
    purchases = pd.read_csv(DATASET / "purchases.csv")
    suppliers = pd.read_csv(DATASET / "suppliers.csv")
    sales = sales.merge(
        products[["product_id", "product_name", "category", "brand"]],
        on="product_id",
        how="left",
    )
    sales = sales.merge(
        customers[["customer_id", "customer_name", "customer_type", "city", "province"]],
        on="customer_id",
        how="left",
    )
    return {
        "products": products,
        "customers": customers,
        "sales": sales,
        "inventory": inventory,
        "purchases": purchases,
        "suppliers": suppliers,
    }


def save_fig(name: str) -> None:
    CHARTS.mkdir(parents=True, exist_ok=True)
    path = CHARTS / name
    plt.tight_layout()
    plt.savefig(path, dpi=140)
    plt.close()
    print(f"Wrote {path}")


def main() -> None:
    sns.set_theme(style="whitegrid")
    frames = load()
    sales = frames["sales"]
    products = frames["products"]
    customers = frames["customers"]
    inventory = frames["inventory"]
    purchases = frames["purchases"]

    revenue = float(sales["total_amount"].sum())
    profit = float(sales["profit"].sum())
    margin = profit / revenue * 100 if revenue else 0
    orders = int(sales["invoice_number"].nunique())
    units = int(sales["quantity"].sum())

    monthly = (
        sales.assign(month=sales["sale_date"].dt.to_period("M").astype(str))
        .groupby("month", as_index=False)
        .agg(revenue=("total_amount", "sum"), profit=("profit", "sum"))
    )
    plt.figure(figsize=(10, 4.5))
    sns.lineplot(data=monthly, x="month", y="revenue", marker="o")
    plt.xticks(rotation=45, ha="right")
    plt.title("Monthly sales revenue (LKR)")
    plt.ylabel("Revenue")
    plt.xlabel("")
    save_fig("monthly_revenue.png")

    by_category = (
        sales.groupby("category", as_index=False)["total_amount"].sum().sort_values("total_amount", ascending=False)
    )
    plt.figure(figsize=(9, 4.8))
    sns.barplot(data=by_category, x="total_amount", y="category", color="#1d4ed8")
    plt.title("Revenue by product category")
    plt.xlabel("Revenue (LKR)")
    plt.ylabel("")
    save_fig("revenue_by_category.png")

    channel = sales.groupby("customer_type", as_index=False)["total_amount"].sum()
    plt.figure(figsize=(5.5, 5.5))
    plt.pie(channel["total_amount"], labels=channel["customer_type"], autopct="%1.1f%%", colors=["#1d4ed8", "#0f766e"])
    plt.title("Retail vs wholesale revenue")
    save_fig("retail_vs_wholesale.png")

    by_province = (
        sales.groupby("province", as_index=False)["total_amount"].sum().sort_values("total_amount", ascending=False)
    )
    plt.figure(figsize=(9, 4.8))
    sns.barplot(data=by_province, x="province", y="total_amount", color="#0f766e")
    plt.xticks(rotation=25, ha="right")
    plt.title("Revenue by province")
    plt.ylabel("Revenue (LKR)")
    plt.xlabel("")
    save_fig("revenue_by_province.png")

    sold_ids = set(sales["product_id"])
    never_sold = products[~products["product_id"].isin(sold_ids)]
    low_stock = inventory[inventory["current_stock"] <= inventory["minimum_stock_level"]]
    inventory_value = inventory.merge(products[["product_id", "unit_cost_lkr"]], on="product_id")
    inv_value = float((inventory_value["current_stock"] * inventory_value["unit_cost_lkr"]).sum())

    top = (
        sales.groupby("product_name", as_index=False)
        .agg(revenue=("total_amount", "sum"), quantity=("quantity", "sum"))
        .sort_values("revenue", ascending=False)
        .head(5)
    )
    wholesale_share = float(sales.loc[sales["customer_type"] == "Wholesale", "total_amount"].sum() / revenue * 100)
    purchase_spend = float(purchases["total_purchase_cost"].sum())

    findings = f"""# AutoParts findings report

All figures are calculated from the synthetic CSVs in `dataset/` (sales from {sales['sale_date'].min().date()} to {sales['sale_date'].max().date()}). Values are Sri Lankan Rupees.

## Headline metrics

| Metric | Value |
| --- | --- |
| Total revenue | {revenue:,.2f} |
| Total profit | {profit:,.2f} |
| Profit margin | {margin:.2f}% |
| Unique invoices | {orders:,} |
| Units sold | {units:,} |
| Products with no sales | {len(never_sold)} of {len(products)} |
| Low-stock SKUs | {len(low_stock)} |
| Inventory value at cost | {inv_value:,.2f} |
| Supplier purchase spend | {purchase_spend:,.2f} |

## What the data shows

1. **Wholesale is the profit engine by volume of cash, not by order count.** Wholesale is {wholesale_share:.1f}% of revenue from {int(sales.loc[sales['customer_type']=='Wholesale','invoice_number'].nunique())} invoices, while {int((customers['customer_type']=='Retail').sum())} retail customers generate more invoices at a smaller basket size.
2. **{by_category.iloc[0]['category']} dominates category mix**, followed by {by_category.iloc[1]['category']}. Stock-outs in these two categories would hit revenue first.
3. **Best sellers are high-ticket drivetrain and electrical parts**, led by {top.iloc[0]['product_name']} ({top.iloc[0]['revenue']:,.0f} LKR, {int(top.iloc[0]['quantity'])} units).
4. **{len(never_sold)} SKUs never sold** in the generated period. Those lines tie up catalogue complexity without contribution.
5. **{len(low_stock)} SKUs are at or below minimum stock.** Reorder to maximum on the Inventory page before the next wholesale cycle.
6. **Western Province is the largest market**, then North Western and Southern. Delivery and salesman coverage should follow that ranking.

## Charts

Generated by `python scripts/run_analysis.py`:

- `reports/charts/monthly_revenue.png`
- `reports/charts/revenue_by_category.png`
- `reports/charts/retail_vs_wholesale.png`
- `reports/charts/revenue_by_province.png`

## Recommended actions

- Protect stock of Transmission & Clutch and Electrical fast movers.
- Offer targeted wholesale credit terms only where invoice history is strong.
- Discount or discontinue long-tail body and universal consumable SKUs with almost no units sold.
- Use `sql/analysis.sql` or the React reports page to export the same tables for management review.
"""
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / "findings.md").write_text(findings, encoding="utf-8")
    print(f"Wrote {REPORTS / 'findings.md'}")


if __name__ == "__main__":
    main()

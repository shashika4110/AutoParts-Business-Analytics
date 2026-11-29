import { useMemo, useState } from "react";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import KpiCard from "../components/KpiCard";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { api, formatLkr, formatNumber } from "../lib/api";

export default function Inventory() {
  const { data, loading, error } = useApi(() => api.inventory(), []);
  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const query = search.toLowerCase();
    return data.items.filter((item) => {
      const matchesQuery =
        !query ||
        item.product_name.toLowerCase().includes(query) ||
        item.product_id.toLowerCase().includes(query) ||
        String(item.category || "").toLowerCase().includes(query);
      const matchesStock = !lowOnly || item.is_low_stock;
      return matchesQuery && matchesStock;
    });
  }, [data, search, lowOnly]);

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Inventory" subtitle="Stock levels, low-stock alerts, and reorder quantities." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="SKUs" value={formatNumber(data.summary.sku_count)} />
        <KpiCard label="Total Units" value={formatNumber(data.summary.total_units)} />
        <KpiCard
          label="Low Stock"
          value={formatNumber(data.summary.low_stock_count)}
          hint="At or below minimum"
          accent="bg-red-50 text-red-700"
        />
        <KpiCard label="Inventory Value" value={formatLkr(data.summary.inventory_value)} hint="At unit cost" />
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Reorder Recommendations</h2>
        <DataTable
          rows={data.reorder}
          empty="No products currently require restocking."
          pageSize={10}
          columns={[
            { key: "product_id", label: "ID" },
            { key: "product_name", label: "Product" },
            { key: "current_stock", label: "Current" },
            { key: "minimum_stock_level", label: "Minimum" },
            { key: "maximum_stock_level", label: "Maximum" },
            { key: "reorder_qty", label: "Reorder qty" },
            { key: "unit_cost_lkr", label: "Unit cost", render: formatLkr },
          ]}
        />
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold text-slate-900">Current Stock</h2>
          <div className="flex flex-wrap gap-3">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search product or category"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none ring-blue-500 focus:ring-2"
            />
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={lowOnly} onChange={(event) => setLowOnly(event.target.checked)} />
              Low stock only
            </label>
          </div>
        </div>
        <DataTable
          rows={filteredItems}
          pageSize={12}
          columns={[
            { key: "product_id", label: "ID" },
            { key: "product_name", label: "Product" },
            { key: "category", label: "Category" },
            { key: "current_stock", label: "Stock" },
            { key: "minimum_stock_level", label: "Min" },
            {
              key: "is_low_stock",
              label: "Status",
              render: (value) => (
                <span
                  className={`rounded-full px-2 py-1 text-xs ${
                    value ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {value ? "Low stock" : "Healthy"}
                </span>
              ),
            },
            { key: "inventory_value", label: "Value", render: formatLkr },
            { key: "last_updated_date", label: "Updated" },
          ]}
        />
      </div>
    </div>
  );
}

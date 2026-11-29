import { useMemo, useState } from "react";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api, formatLkr, formatNumber } from "../lib/api";

export default function Products() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [unsoldOnly, setUnsoldOnly] = useState(false);
  const debouncedSearch = useDebouncedValue(search);
  const { data, loading, error } = useApi(
    () => api.products({ search: debouncedSearch, category, brand }),
    [debouncedSearch, category, brand],
  );

  const columns = useMemo(
    () => [
      { key: "product_id", label: "ID" },
      { key: "product_name", label: "Product" },
      { key: "category", label: "Category" },
      { key: "brand", label: "Brand" },
      { key: "compatible_vehicle_make", label: "Make" },
      { key: "retail_price_lkr", label: "Retail", render: formatLkr },
      { key: "wholesale_price_lkr", label: "Wholesale", render: formatLkr },
      { key: "unit_margin_retail", label: "List margin %", render: (value) => `${value}%` },
      { key: "profit_margin", label: "Sold margin %", render: (value) => `${value}%` },
      {
        key: "never_sold",
        label: "Movement",
        render: (value) => (
          <span
            className={`rounded-full px-2 py-1 text-xs ${
              value ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"
            }`}
          >
            {value ? "Unsold" : "Selling"}
          </span>
        ),
      },
      { key: "units_sold", label: "Units sold", render: formatNumber },
      { key: "revenue", label: "Revenue", render: formatLkr },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Products" subtitle="Catalogue with live sales contribution and profit margins." />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, ID, or part number"
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none ring-blue-500 focus:ring-2"
        />
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All categories</option>
          {(data?.categories || []).map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <select
          value={brand}
          onChange={(event) => setBrand(event.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All brands</option>
          {(data?.brands || []).map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-600">
          <input type="checkbox" checked={unsoldOnly} onChange={(event) => setUnsoldOnly(event.target.checked)} />
          Unsold only
        </label>
      </div>
      {error && !data ? <ErrorState message={error} /> : null}
      {loading && !data ? (
        <LoadingState />
      ) : data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="mb-4 text-sm text-slate-500">
            {formatNumber((unsoldOnly ? data.items.filter((item) => item.never_sold) : data.items).length)} products
            {data.never_sold_count ? ` · ${formatNumber(data.never_sold_count)} unsold in this filter` : ""}
          </p>
          <DataTable
            columns={columns}
            rows={unsoldOnly ? data.items.filter((item) => item.never_sold) : data.items}
            pageSize={12}
          />
        </div>
      ) : null}
    </div>
  );
}

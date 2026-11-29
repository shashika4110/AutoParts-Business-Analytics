import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../components/ChartCard";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import KpiCard from "../components/KpiCard";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api, formatLkr, formatNumber } from "../lib/api";

export default function Customers() {
  const [search, setSearch] = useState("");
  const [customerType, setCustomerType] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const { data, loading, error } = useApi(
    () => api.customers({ search: debouncedSearch, customer_type: customerType }),
    [debouncedSearch, customerType],
  );

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} />;

  const retail = data.segmentation.find((item) => item.customer_type === "Retail")?.customers || 0;
  const wholesale = data.segmentation.find((item) => item.customer_type === "Wholesale")?.customers || 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Customers" subtitle="Retail and wholesale purchasing across Sri Lankan cities." />
      <div className="grid gap-4 sm:grid-cols-2">
        <KpiCard label="Retail customers" value={formatNumber(retail)} hint="Directory count" />
        <KpiCard
          label="Wholesale customers"
          value={formatNumber(wholesale)}
          hint="Directory count"
          accent="bg-emerald-50 text-emerald-700"
        />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer, ID, or city"
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none ring-blue-500 focus:ring-2"
        />
        <select
          value={customerType}
          onChange={(event) => setCustomerType(event.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All customer types</option>
          <option value="Retail">Retail</option>
          <option value="Wholesale">Wholesale</option>
        </select>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 font-semibold text-slate-900">Top Customers</h2>
          <DataTable
            rows={data.top_customers}
            pageSize={10}
            columns={[
              { key: "customer_name", label: "Customer" },
              { key: "customer_type", label: "Type" },
              { key: "city", label: "City" },
              { key: "orders", label: "Orders", render: formatNumber },
              { key: "revenue", label: "Revenue", render: formatLkr },
            ]}
          />
        </div>
        <ChartCard title="Sales by Province">
          <BarChart data={data.by_province}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="province" tick={{ fontSize: 11 }} />
            <YAxis />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Bar dataKey="revenue" fill="#1d4ed8" />
          </BarChart>
        </ChartCard>
      </div>
      <ChartCard title="Sales by City">
        <BarChart data={data.by_city}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="city" tick={{ fontSize: 11 }} interval={0} angle={-20} height={70} />
          <YAxis />
          <Tooltip formatter={(value) => formatLkr(value)} />
          <Bar dataKey="revenue" fill="#0f766e" />
        </BarChart>
      </ChartCard>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Customer Directory</h2>
        <DataTable
          rows={data.items}
          pageSize={12}
          columns={[
            { key: "customer_id", label: "ID" },
            { key: "customer_name", label: "Name" },
            { key: "customer_type", label: "Type" },
            { key: "city", label: "City" },
            { key: "district", label: "District" },
            { key: "province", label: "Province" },
            { key: "orders", label: "Orders", render: formatNumber },
            { key: "revenue", label: "Revenue", render: formatLkr },
          ]}
        />
      </div>
    </div>
  );
}

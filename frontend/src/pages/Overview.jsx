import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import DateRangeFilter from "../components/DateRangeFilter";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import KpiCard from "../components/KpiCard";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { api, formatLkr, formatNumber } from "../lib/api";
import { Link } from "react-router-dom";

export default function Overview() {
  const [range, setRange] = useState({ startDate: "2024-01-01", endDate: "2026-10-31" });
  const { data, loading, error } = useApi(
    () => api.overview({ start_date: range.startDate, end_date: range.endDate }),
    [range.startDate, range.endDate],
  );

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} />;

  const kpis = data.kpis;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        subtitle="Revenue, profit, and recent trading activity calculated from sales.csv."
        actions={
          <>
            <Link to="/credit" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100">Customer credit analytics</Link>
            <DateRangeFilter startDate={range.startDate} endDate={range.endDate} onChange={setRange} />
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard label="Total Revenue" value={formatLkr(kpis.total_revenue)} hint="All invoices" />
        <KpiCard
          label="Total Profit"
          value={formatLkr(kpis.total_profit)}
          hint="Gross profit"
          accent="bg-emerald-50 text-emerald-700"
        />
        <KpiCard label="Total Orders" value={formatNumber(kpis.total_orders)} hint="Unique invoices" />
        <KpiCard label="Products Sold" value={formatNumber(kpis.products_sold)} hint="Units" />
        <KpiCard
          label="Profit Margin"
          value={`${kpis.profit_margin}%`}
          hint="Profit / revenue"
          accent="bg-amber-50 text-amber-700"
        />
      </div>

      {data.insights?.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {data.insights.map((item) => (
            <div key={item.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm font-semibold text-slate-900">{item.title}</p>
              <p className="mt-2 text-sm leading-6 text-slate-600">{item.detail}</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <ChartCard title="Monthly Revenue" className="xl:col-span-2">
          <AreaChart data={data.monthly_revenue}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Area type="monotone" dataKey="revenue" stroke="#2563eb" fill="#93c5fd" />
          </AreaChart>
        </ChartCard>
        <ChartCard title="Sales by Category">
          <BarChart data={data.sales_by_category} layout="vertical" margin={{ left: 24 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="category" width={120} tick={{ fontSize: 11 }} />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Bar dataKey="revenue" fill="#1d4ed8" radius={4} />
          </BarChart>
        </ChartCard>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Recent Sales</h2>
        <DataTable
          rows={data.recent_sales}
          pageSize={12}
          columns={[
            { key: "sale_date", label: "Date" },
            { key: "invoice_number", label: "Invoice" },
            { key: "product_name", label: "Product" },
            { key: "customer_name", label: "Customer" },
            { key: "customer_type", label: "Type" },
            { key: "quantity", label: "Qty" },
            { key: "total_amount", label: "Amount", render: (value) => formatLkr(value) },
          ]}
        />
      </div>
    </div>
  );
}

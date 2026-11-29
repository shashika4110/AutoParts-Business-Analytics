import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import DateRangeFilter from "../components/DateRangeFilter";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { api, formatLkr, formatNumber } from "../lib/api";
import { Link } from "react-router-dom";

const CHANNEL_COLORS = ["#1d4ed8", "#0f766e"];

export default function Sales() {
  const [range, setRange] = useState({ startDate: "2024-01-01", endDate: "2026-10-31" });
  const { data, loading, error } = useApi(
    () => api.sales({ start_date: range.startDate, end_date: range.endDate }),
    [range.startDate, range.endDate],
  );

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} />;

  const daily = data.daily.length > 120 ? data.daily.filter((_, index) => index % 7 === 0) : data.daily;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Analytics"
        subtitle="Daily, monthly, brand, category, and retail versus wholesale performance."
        actions={
          <>
            <Link to="/credit" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100">Customer credit analytics</Link>
            <DateRangeFilter startDate={range.startDate} endDate={range.endDate} onChange={setRange} />
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Daily Sales Revenue">
          <LineChart data={daily}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="day" tick={{ fontSize: 10 }} minTickGap={24} />
            <YAxis />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Line type="monotone" dataKey="revenue" stroke="#2563eb" dot={false} />
          </LineChart>
        </ChartCard>
        <ChartCard title="Monthly Sales and Profit">
          <LineChart data={data.monthly}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 11 }} />
            <YAxis />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Legend />
            <Line type="monotone" dataKey="revenue" stroke="#1d4ed8" />
            <Line type="monotone" dataKey="profit" stroke="#059669" />
          </LineChart>
        </ChartCard>
        <ChartCard title="Sales by Brand">
          <BarChart data={data.by_brand.slice(0, 12)}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="brand" tick={{ fontSize: 11 }} interval={0} angle={-25} height={70} />
            <YAxis />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Bar dataKey="revenue" fill="#1d4ed8" />
          </BarChart>
        </ChartCard>
        <ChartCard title="Sales by Product Category">
          <BarChart data={data.by_category}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="category" tick={{ fontSize: 10 }} interval={0} angle={-20} height={80} />
            <YAxis />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Bar dataKey="revenue" fill="#0f766e" />
          </BarChart>
        </ChartCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard title="Retail vs Wholesale Revenue">
          <PieChart>
            <Pie data={data.retail_vs_wholesale} dataKey="revenue" nameKey="customer_type" innerRadius={55} outerRadius={95}>
              {data.retail_vs_wholesale.map((entry, index) => (
                <Cell key={entry.customer_type} fill={CHANNEL_COLORS[index % CHANNEL_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Legend />
          </PieChart>
        </ChartCard>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 font-semibold text-slate-900">Retail vs Wholesale</h2>
          <DataTable
            rows={data.retail_vs_wholesale}
            pageSize={10}
            columns={[
              { key: "customer_type", label: "Channel" },
              { key: "orders", label: "Orders", render: formatNumber },
              { key: "quantity", label: "Units", render: formatNumber },
              { key: "revenue", label: "Revenue", render: formatLkr },
              { key: "profit", label: "Profit", render: formatLkr },
            ]}
          />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 font-semibold text-slate-900">Top-Selling Products</h2>
          <DataTable
            rows={data.top_products}
            pageSize={10}
            columns={[
              { key: "product_name", label: "Product" },
              { key: "brand", label: "Brand" },
              { key: "category", label: "Category" },
              { key: "quantity", label: "Units", render: formatNumber },
              { key: "revenue", label: "Revenue", render: formatLkr },
              { key: "profit", label: "Profit", render: formatLkr },
            ]}
          />
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 font-semibold text-slate-900">Slow-Moving Products</h2>
          <DataTable
            rows={data.slow_movers}
            empty="No slow movers in this period."
            pageSize={10}
            columns={[
              { key: "product_name", label: "Product" },
              { key: "brand", label: "Brand" },
              { key: "category", label: "Category" },
              { key: "quantity", label: "Units", render: formatNumber },
              { key: "revenue", label: "Revenue", render: formatLkr },
            ]}
          />
        </div>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Products With No Sales</h2>
        <p className="mb-4 text-sm text-slate-500">
          {formatNumber(data.never_sold?.length || 0)} catalogue items had zero invoices in the selected dates.
        </p>
        <DataTable
          rows={data.never_sold}
          empty="Every product sold at least once in this period."
          pageSize={8}
          columns={[
            { key: "product_id", label: "ID" },
            { key: "product_name", label: "Product" },
            { key: "brand", label: "Brand" },
            { key: "category", label: "Category" },
            { key: "retail_price_lkr", label: "Retail", render: formatLkr },
          ]}
        />
      </div>
    </div>
  );
}

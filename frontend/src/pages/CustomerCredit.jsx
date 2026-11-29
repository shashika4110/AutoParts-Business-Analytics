import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "../components/ChartCard";
import DataTable from "../components/DataTable";
import DateRangeFilter from "../components/DateRangeFilter";
import ErrorState from "../components/ErrorState";
import KpiCard from "../components/KpiCard";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api, formatLkr, formatNumber } from "../lib/api";

const statusColors = {
  paid: "#10b981",
  partially_paid: "#f59e0b",
  unpaid: "#64748b",
};

function RiskBadge({ row }) {
  const styles = {
    low: "bg-emerald-50 text-emerald-700",
    medium: "bg-amber-50 text-amber-700",
    high: "bg-red-50 text-red-700",
  };
  return (
    <span title={row.risk_reasons.join("; ")} className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${styles[row.risk]}`}>
      {row.risk}
    </span>
  );
}

export default function CustomerCredit() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({
    customer: "",
    start_date: "",
    end_date: "",
    status: "all",
    min_outstanding: "",
    max_outstanding: "",
    overdue_period: "all",
    sort: "balance_desc",
  });
  const [exporting, setExporting] = useState("");
  const [exportError, setExportError] = useState("");
  const debouncedCustomer = useDebouncedValue(filters.customer);
  const params = {
    ...filters,
    customer: debouncedCustomer,
  };
  const { data, loading, error } = useApi(() => api.creditSummary(params), [
    debouncedCustomer,
    filters.start_date,
    filters.end_date,
    filters.status,
    filters.min_outstanding,
    filters.max_outstanding,
    filters.overdue_period,
    filters.sort,
  ]);

  function openCustomer(chartEvent) {
    const row = chartEvent?.activePayload?.[0]?.payload;
    if (row?.id) navigate(`/credit/customers/${row.id}`);
  }

  async function exportReport(format) {
    setExportError("");
    setExporting(format);
    try {
      const blob = await api.exportCreditReport(format, params);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `customer_outstanding_report.${format}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setExportError(requestError.message || `Unable to export ${format.toUpperCase()} report`);
    } finally {
      setExporting("");
    }
  }

  const customerColumns = [
    { key: "customer_id", label: "Customer ID" },
    {
      key: "customer_name",
      label: "Customer",
      render: (value, row) => <Link className="font-medium text-blue-700 hover:underline" to={`/credit/customers/${row.id}`}>{value}</Link>,
    },
    { key: "contact_number", label: "Phone", render: (value) => value || "—" },
    { key: "total_purchase_amount_lkr", label: "Purchases", render: formatLkr },
    { key: "total_amount_paid_lkr", label: "Paid", render: formatLkr },
    { key: "outstanding_balance_lkr", label: "Outstanding", render: formatLkr },
    { key: "oldest_unpaid_invoice_date", label: "Oldest invoice" },
    { key: "unpaid_invoice_count", label: "Open invoices", render: formatNumber },
    { key: "risk", label: "Risk", render: (_value, row) => <RiskBadge row={row} /> },
    {
      key: "actions",
      label: "Actions",
      render: (_value, row) => <Link className="font-medium text-emerald-700 hover:underline" to={`/credit/customers/${row.id}`}>View / collect</Link>,
    },
  ];

  if (loading && !data) return <LoadingState label="Loading customer credit analytics..." />;
  if (error && !data) return <ErrorState message={error} />;
  const summary = data.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Outstanding & Credit Analytics"
        subtitle="Receivables are calculated from completed operational invoices less recorded payments. Owners see all invoices; staff see invoices they created. New sales are never applied to old balances."
        actions={
          <div className="flex flex-wrap gap-2">
            {["csv", "xlsx", "pdf"].map((format) => (
              <button
                key={format}
                type="button"
                onClick={() => exportReport(format)}
                disabled={Boolean(exporting)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium uppercase text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {exporting === format ? "Exporting..." : `Export ${format}`}
              </button>
            ))}
          </div>
        }
      />
      {error ? <ErrorState message={error} /> : null}
      {exportError ? <ErrorState message={exportError} /> : null}

      <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        Due-date assumption: invoices are treated as overdue after {summary.due_days_rule} days because the sales schema has no explicit due date. Age analysis uses days since invoice date.
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Outstanding" value={formatLkr(summary.total_outstanding_lkr)} hint="Selected open invoices" />
        <KpiCard label="Total Overdue" value={formatLkr(summary.total_overdue_lkr)} hint={`${formatNumber(summary.overdue_invoices)} overdue invoices`} accent="bg-red-50 text-red-700" />
        <KpiCard label="Customers with Balances" value={formatNumber(summary.customers_with_balances)} hint={`${formatNumber(summary.partially_paid_invoices)} partial · ${formatNumber(summary.unpaid_invoices)} unpaid`} />
        <KpiCard label="Payments Collected Today" value={formatLkr(summary.payments_collected_today_lkr)} hint="Recorded payments" accent="bg-emerald-50 text-emerald-700" />
        <KpiCard label="Credit Sales This Month" value={formatLkr(summary.credit_sales_this_month_lkr)} hint="Unpaid amount at invoice issue" />
        <KpiCard label="Payments This Month" value={formatLkr(summary.payments_collected_this_month_lkr)} hint="Cash collected, not credit sales" accent="bg-emerald-50 text-emerald-700" />
        <KpiCard label="Collection Rate" value={`${summary.collection_rate}%`} hint="Current-month credit invoices" accent="bg-violet-50 text-violet-700" />
        <KpiCard label="Unpaid Invoices" value={formatNumber(summary.unpaid_invoices)} hint="Within selected dates/customer" accent="bg-amber-50 text-amber-700" />
      </div>

      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-4">
        <input
          value={filters.customer}
          onChange={(event) => setFilters({ ...filters, customer: event.target.value })}
          placeholder="Search customer name, ID, or phone"
          className="min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <DateRangeFilter
          startDate={filters.start_date}
          endDate={filters.end_date}
          onChange={(range) => setFilters({ ...filters, start_date: range.startDate, end_date: range.endDate })}
        />
        <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
          <option value="all">All invoice statuses</option>
          <option value="unpaid">Unpaid</option>
          <option value="partially_paid">Partially paid</option>
        </select>
        <select value={filters.overdue_period} onChange={(event) => setFilters({ ...filters, overdue_period: event.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
          <option value="all">All overdue periods</option>
          <option value="0-7">Current–7 days overdue</option>
          <option value="8-30">8–30 days overdue</option>
          <option value="31-60">31–60 days overdue</option>
          <option value="60+">60+ days overdue</option>
        </select>
        <input type="number" min="0" value={filters.min_outstanding} onChange={(event) => setFilters({ ...filters, min_outstanding: event.target.value })} placeholder="Minimum balance (LKR)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input type="number" min="0" value={filters.max_outstanding} onChange={(event) => setFilters({ ...filters, max_outstanding: event.target.value })} placeholder="Maximum balance (LKR)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <select value={filters.sort} onChange={(event) => setFilters({ ...filters, sort: event.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
          <option value="balance_desc">Highest balance first</option>
          <option value="oldest">Oldest unpaid invoice first</option>
        </select>
      </section>

      {loading ? <p className="text-sm text-slate-500">Updating credit analytics…</p> : null}
      <div className="grid gap-5 xl:grid-cols-2">
        <ChartCard title="Outstanding Amount by Customer">
          <BarChart data={data.outstanding_by_customer} layout="vertical" margin={{ left: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis type="number" tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
            <YAxis type="category" dataKey="customer_name" width={115} tick={{ fontSize: 10 }} />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Bar dataKey="outstanding" fill="#2563eb" radius={4} cursor="pointer" onClick={openCustomer} />
          </BarChart>
        </ChartCard>
        <ChartCard title="Invoice Payment Status">
          <PieChart>
            <Pie
              data={data.status_distribution}
              dataKey="count"
              nameKey="status"
              innerRadius={62}
              outerRadius={100}
              paddingAngle={3}
              onClick={(entry) => setFilters({ ...filters, status: entry.status })}
              cursor="pointer"
              label={({ name, value }) => `${name.replace("_", " ")}: ${value}`}
            >
              {data.status_distribution.map((entry) => <Cell key={entry.status} fill={statusColors[entry.status]} />)}
            </Pie>
            <Tooltip />
          </PieChart>
        </ChartCard>
        <ChartCard title="Outstanding Age Analysis (days since invoice)">
          <BarChart data={data.aging}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="period" />
            <YAxis tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Bar dataKey="outstanding" fill="#f59e0b" radius={4} />
          </BarChart>
        </ChartCard>
        <ChartCard title="Monthly Credit Sales vs Payments Collected">
          <LineChart data={data.monthly_credit_vs_payments}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 10 }} />
            <YAxis tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Line type="monotone" dataKey="credit_sales" name="Credit sales" stroke="#2563eb" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="payments_collected" name="Payments collected" stroke="#10b981" strokeWidth={2} dot={false} />
          </LineChart>
        </ChartCard>
        <ChartCard title="Top 10 Customers by Outstanding">
          <BarChart data={data.top_customers} layout="vertical" margin={{ left: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis type="number" tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
            <YAxis type="category" dataKey="customer_name" width={115} tick={{ fontSize: 10 }} />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Bar dataKey="outstanding" fill="#dc2626" radius={4} cursor="pointer" onClick={openCustomer} />
          </BarChart>
        </ChartCard>
        <ChartCard title="Monthly Outstanding Balance Trend">
          <LineChart data={data.monthly_outstanding}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 10 }} />
            <YAxis tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
            <Tooltip formatter={(value) => formatLkr(value)} />
            <Line type="monotone" dataKey="outstanding" stroke="#7c3aed" strokeWidth={2} dot={false} />
          </LineChart>
        </ChartCard>
        <ChartCard title="Customer Payment Collection Performance">
          <BarChart data={data.collection_performance} layout="vertical" margin={{ left: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis type="number" domain={[0, 100]} unit="%" />
            <YAxis type="category" dataKey="customer_name" width={115} tick={{ fontSize: 10 }} />
            <Tooltip formatter={(value, name) => name === "collection_rate" ? `${value}%` : formatLkr(value)} />
            <Bar dataKey="collection_rate" name="Collection rate" fill="#0f766e" radius={4} cursor="pointer" onClick={openCustomer} />
          </BarChart>
        </ChartCard>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Customers with outstanding balances</h2>
        <DataTable rows={data.customers} columns={customerColumns} pageSize={12} />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 font-semibold text-slate-900">Outstanding and partially paid invoices</h2>
        <p className="mb-4 text-xs text-slate-500">Click an invoice to review its balance and record a payment specifically against that invoice.</p>
        <DataTable
          rows={data.invoices}
          pageSize={12}
          columns={[
            { key: "invoice_number", label: "Invoice", render: (value) => <Link className="font-medium text-blue-700 hover:underline" to={`/invoices/${encodeURIComponent(value)}`}>{value}</Link> },
            { key: "customer_name", label: "Customer", render: (value, row) => <Link className="text-blue-700 hover:underline" to={`/credit/customers/${row.customer_id}`}>{value}</Link> },
            { key: "invoice_date", label: "Date" },
            { key: "original_amount_lkr", label: "Original", render: formatLkr },
            { key: "amount_paid_lkr", label: "Paid", render: formatLkr },
            { key: "remaining_balance_lkr", label: "Remaining", render: formatLkr },
            { key: "payment_status", label: "Status", render: (value) => value.replace("_", " ") },
            { key: "days_overdue", label: "Days overdue", render: formatNumber },
          ]}
        />
      </section>
    </div>
  );
}

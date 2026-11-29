import { useState } from "react";
import { Link } from "react-router-dom";
import DataTable from "../components/DataTable";
import DateRangeFilter from "../components/DateRangeFilter";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api, formatLkr } from "../lib/api";
import { useAuth } from "../context/AuthContext";

export default function Invoices() {
  const { user } = useAuth();
  const [invoice, setInvoice] = useState("");
  const [customer, setCustomer] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [range, setRange] = useState({ startDate: "", endDate: "" });
  const [page, setPage] = useState(1);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [importError, setImportError] = useState("");
  const invoiceQuery = useDebouncedValue(invoice);
  const customerQuery = useDebouncedValue(customer);
  const { data, loading, error } = useApi(
    () => api.salesHistory({
      invoice: invoiceQuery,
      customer: customerQuery,
      payment_method: paymentMethod,
      start_date: range.startDate,
      end_date: range.endDate,
      page,
      per_page: 20,
    }),
    [invoiceQuery, customerQuery, paymentMethod, range.startDate, range.endDate, page],
  );

  async function importCsv() {
    if (!window.confirm("Import historical sales.csv invoices? Existing invoice numbers will be skipped.")) return;
    setImportError("");
    setImportMessage("");
    setImporting(true);
    try {
      const result = await api.importSalesCsv();
      setImportMessage(`Imported ${result.imported_lines} sales lines; skipped ${result.skipped_lines} lines.`);
      setPage(1);
    } catch (requestError) {
      setImportError(requestError.message || "Unable to import sales");
    } finally {
      setImporting(false);
    }
  }

  const columns = [
    {
      key: "invoice_number",
      label: "Invoice",
      render: (value) => <Link className="font-medium text-blue-700 hover:underline" to={`/invoices/${encodeURIComponent(value)}`}>{value}</Link>,
    },
    { key: "sale_date", label: "Date", render: (value) => value.slice(0, 10) },
    { key: "customer", label: "Customer", render: (value) => value.name },
    { key: "sale_type", label: "Type", render: (value) => value.replace("_", " ") },
    { key: "total_amount_lkr", label: "Total", render: formatLkr },
    { key: "amount_paid_lkr", label: "Paid", render: formatLkr },
    { key: "balance_due_lkr", label: "Balance", render: formatLkr },
    { key: "payment_status", label: "Payment" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices"
        subtitle="Search and view completed sales. Staff can access invoices they created."
        actions={
          <>
            {user?.role === "owner" ? (
              <button type="button" onClick={importCsv} disabled={importing} className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50">
                {importing ? "Importing CSV..." : "Import sales.csv"}
              </button>
            ) : null}
            <Link to="/credit" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Outstanding balances</Link>
            <Link to="/sales/new" className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white">New sale</Link>
          </>
        }
      />
      {importMessage ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{importMessage}</p> : null}
      {importError ? <ErrorState message={importError} /> : null}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[1fr_1fr_auto_auto] lg:items-end">
        <input value={invoice} onChange={(event) => { setInvoice(event.target.value); setPage(1); }} placeholder="Search invoice number" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={customer} onChange={(event) => { setCustomer(event.target.value); setPage(1); }} placeholder="Search customer" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <select value={paymentMethod} onChange={(event) => { setPaymentMethod(event.target.value); setPage(1); }} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
          <option value="">All payment methods</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="bank_transfer">Bank transfer</option>
          <option value="other">Other</option>
        </select>
        <DateRangeFilter startDate={range.startDate} endDate={range.endDate} onChange={(value) => { setRange(value); setPage(1); }} />
      </div>
      {error && !data ? <ErrorState message={error} /> : null}
      {loading && !data ? <LoadingState /> : null}
      {data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <DataTable rows={data.items} columns={columns} pageSize={20} empty="No invoices match these filters." />
          <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
            <span>{data.total} invoice(s)</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Previous</button>
              <span className="px-2 py-1.5">Page {page}</span>
              <button type="button" disabled={page * data.per_page >= data.total} onClick={() => setPage((value) => value + 1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Next</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

import { useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import KpiCard from "../components/KpiCard";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import {
  api,
  clearPendingPaymentAttempt,
  formatLkr,
  formatNumber,
  getPendingPaymentAttempt,
  preparePaymentAttempt,
} from "../lib/api";

function localDateValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function InvoiceTable({ title, invoices, onCollect }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 font-semibold text-slate-900">{title}</h2>
      <DataTable
        rows={invoices}
        empty="No invoices in this status."
        pageSize={10}
        columns={[
          { key: "invoice_number", label: "Invoice", render: (value) => <Link className="font-medium text-blue-700 hover:underline" to={`/invoices/${encodeURIComponent(value)}`}>{value}</Link> },
          { key: "invoice_date", label: "Invoice date" },
          { key: "original_amount_lkr", label: "Original amount", render: formatLkr },
          { key: "amount_paid_lkr", label: "Amount paid", render: formatLkr },
          { key: "remaining_balance_lkr", label: "Remaining", render: formatLkr },
          { key: "payment_status", label: "Status", render: (value) => <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${value === "unpaid" ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-700"}`}>{value.replace("_", " ")}</span> },
          { key: "days_overdue", label: "Days overdue", render: formatNumber },
          {
            key: "actions",
            label: "Actions",
            render: (_value, row) => (
              <button type="button" onClick={() => onCollect(row)} className="font-medium text-emerald-700 hover:underline">
                Record payment
              </button>
            ),
          },
        ]}
      />
    </section>
  );
}

export default function CustomerCreditDetail() {
  const { customerId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPayment = getPendingPaymentAttempt(searchParams.get("invoice") || "");
  const [refresh, setRefresh] = useState(0);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [amount, setAmount] = useState(initialPayment ? String(initialPayment.payload.amount_lkr) : "");
  const [method, setMethod] = useState(initialPayment?.payload.payment_method || "cash");
  const [paymentDate, setPaymentDate] = useState(initialPayment?.payload.payment_date || localDateValue);
  const [referenceNumber, setReferenceNumber] = useState(initialPayment?.payload.reference_number || "");
  const [paymentError, setPaymentError] = useState("");
  const [saving, setSaving] = useState(false);
  const paymentRequest = useRef(initialPayment);
  const { data, loading, error } = useApi(() => api.customerCredit(customerId), [customerId, refresh]);

  function selectInvoice(invoice) {
    const pending = getPendingPaymentAttempt(invoice.invoice_number);
    setSelectedInvoice(invoice);
    setAmount(pending ? String(pending.payload.amount_lkr) : "");
    setMethod(pending?.payload.payment_method || "cash");
    setPaymentDate(pending?.payload.payment_date || localDateValue());
    setReferenceNumber(pending?.payload.reference_number || "");
    paymentRequest.current = pending;
    setPaymentError("");
    setSearchParams({ invoice: invoice.invoice_number }, { replace: true });
  }

  async function recordPayment(event) {
    event.preventDefault();
    if (!selectedInvoice) return;
    setPaymentError("");
    setSaving(true);
    try {
      const payload = {
        amount_lkr: Number(amount),
        payment_method: method,
        payment_date: paymentDate,
        reference_number: referenceNumber,
      };
      paymentRequest.current = preparePaymentAttempt(selectedInvoice.invoice_number, payload);
      await api.addPayment(selectedInvoice.invoice_number, payload, paymentRequest.current.key);
      clearPendingPaymentAttempt(selectedInvoice.invoice_number, paymentRequest.current.fingerprint);
      paymentRequest.current = null;
      setSelectedInvoice(null);
      setAmount("");
      setReferenceNumber("");
      setSearchParams({}, { replace: true });
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setPaymentError(requestError.message || "Unable to record payment");
    } finally {
      setSaving(false);
    }
  }

  if (loading && !data) return <LoadingState label="Loading customer credit account..." />;
  if (error && !data) return <ErrorState message={error} />;

  const { customer, summary, risk } = data;
  const partialInvoices = data.open_invoices.filter((invoice) => invoice.payment_status === "partially_paid");
  const unpaidInvoices = data.open_invoices.filter((invoice) => invoice.payment_status === "unpaid");
  const queryInvoice = searchParams.get("invoice");
  const preselected = queryInvoice && data.open_invoices.find((invoice) => invoice.invoice_number === queryInvoice);
  const currentInvoice = selectedInvoice || preselected || null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${customer.name} · Credit Account`}
        subtitle={`${customer.customer_code} · ${customer.customer_type} · ${customer.contact_number || "No phone recorded"}`}
        actions={
          <>
            <Link to="/credit" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Credit analytics</Link>
            <Link to="/customers/manage" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Customer management</Link>
          </>
        }
      />
      {error ? <ErrorState message={error} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total purchases" value={formatLkr(summary.total_purchase_amount_lkr)} hint="All completed invoices" />
        <KpiCard label="Total payments" value={formatLkr(summary.total_amount_paid_lkr)} hint="Recorded against invoices" accent="bg-emerald-50 text-emerald-700" />
        <KpiCard label="Outstanding" value={formatLkr(summary.outstanding_balance_lkr)} hint={`${formatNumber(summary.open_invoice_count)} open invoices`} accent="bg-amber-50 text-amber-700" />
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm font-medium text-slate-500">Credit risk</p>
          <p className={`mt-2 text-2xl font-semibold capitalize ${risk.risk === "high" ? "text-red-700" : risk.risk === "medium" ? "text-amber-700" : "text-emerald-700"}`}>{risk.risk}</p>
          <ul className="mt-2 list-inside list-disc text-xs leading-5 text-slate-600">
            {risk.reasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      </div>

      <InvoiceTable title="Unpaid invoices" invoices={unpaidInvoices} onCollect={selectInvoice} />
      <InvoiceTable title="Partially paid invoices" invoices={partialInvoices} onCollect={selectInvoice} />

      {currentInvoice ? (
        <form onSubmit={recordPayment} className="grid gap-3 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm md:grid-cols-2 xl:grid-cols-4">
          <div className="md:col-span-2 xl:col-span-4">
            <h2 className="font-semibold text-slate-900">Record payment for {currentInvoice.invoice_number}</h2>
            <p className="mt-1 text-sm text-slate-500">Remaining invoice balance: {formatLkr(currentInvoice.remaining_balance_lkr)}. Payments cannot exceed this amount.</p>
          </div>
          {paymentError ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 md:col-span-2 xl:col-span-4">{paymentError}</p> : null}
          <input required type="number" min="0.01" max={currentInvoice.remaining_balance_lkr} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Payment amount (LKR)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <select value={method} onChange={(event) => setMethod(event.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
            <option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
          </select>
          <input required type="date" max={localDateValue()} value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input maxLength={120} value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} placeholder="Reference number (optional)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <div className="flex gap-2 md:col-span-2 xl:col-span-4">
            <button disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : "Save payment"}</button>
            <button type="button" onClick={() => { setSelectedInvoice(null); setSearchParams({}, { replace: true }); }} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          </div>
        </form>
      ) : null}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Fully paid invoices</h2>
        <DataTable
          rows={data.paid_invoices}
          pageSize={10}
          columns={[
            { key: "invoice_number", label: "Invoice" },
            { key: "invoice_date", label: "Invoice date" },
            { key: "original_amount_lkr", label: "Original", render: formatLkr },
            { key: "amount_paid_lkr", label: "Paid", render: formatLkr },
            { key: "payment_status", label: "Status", render: (value) => <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{value}</span> },
          ]}
        />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Complete payment history</h2>
        <DataTable
          rows={data.payment_history}
          pageSize={12}
          columns={[
            { key: "payment_date", label: "Payment date", render: (value) => value.replace("T", " ").slice(0, 16) },
            { key: "invoice_number", label: "Invoice", render: (value) => <Link className="text-blue-700 hover:underline" to={`/invoices/${encodeURIComponent(value)}`}>{value}</Link> },
            { key: "amount_lkr", label: "Amount", render: formatLkr },
            { key: "payment_method", label: "Method", render: (value) => value.replace("_", " ") },
            { key: "reference_number", label: "Reference", render: (value) => value || "—" },
            { key: "recorded_by", label: "Recorded by" },
          ]}
        />
      </section>
    </div>
  );
}

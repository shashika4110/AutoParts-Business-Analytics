import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import {
  api,
  clearPendingPaymentAttempt,
  formatLkr,
  getPendingPaymentAttempt,
  preparePaymentAttempt,
} from "../lib/api";

function localDateValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function formatInvoiceLkr(value) {
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

export default function InvoiceDetail() {
  const { invoiceNumber } = useParams();
  const initialPayment = getPendingPaymentAttempt(invoiceNumber);
  const [refresh, setRefresh] = useState(0);
  const [amount, setAmount] = useState(initialPayment ? String(initialPayment.payload.amount_lkr) : "");
  const [method, setMethod] = useState(initialPayment?.payload.payment_method || "cash");
  const [paymentDate, setPaymentDate] = useState(initialPayment?.payload.payment_date || localDateValue);
  const [referenceNumber, setReferenceNumber] = useState(initialPayment?.payload.reference_number || "");
  const [actionError, setActionError] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [amountError, setAmountError] = useState("");
  const [paymentSummary, setPaymentSummary] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const paymentRequest = useRef(initialPayment);
  const { data, loading, error } = useApi(
    () => api.invoice(invoiceNumber),
    [invoiceNumber, refresh],
  );

  useEffect(() => {
    const pending = getPendingPaymentAttempt(invoiceNumber);
    setAmount(pending ? String(pending.payload.amount_lkr) : "");
    setMethod(pending?.payload.payment_method || "cash");
    setPaymentDate(pending?.payload.payment_date || localDateValue());
    setReferenceNumber(pending?.payload.reference_number || "");
    paymentRequest.current = pending;
    setActionError("");
    setPaymentSummary(null);
  }, [invoiceNumber]);

  async function downloadPdf() {
    setActionError("");
    try {
      const blob = await api.invoicePdf(invoiceNumber, paymentSummary?.payment_ids || []);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${invoiceNumber}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setActionError(requestError.message || "Unable to download invoice");
    }
  }

  async function recordPayment(event) {
    event.preventDefault();
    setActionError("");
    setPaymentMessage("");
    setAmountError("");
    const enteredAmount = Number(amount);
    if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      setAmountError("Enter a payment amount greater than zero.");
      return;
    }
    if (enteredAmount > sale.total_customer_outstanding_lkr) {
      setAmountError(
        `Payment cannot exceed the total customer outstanding of ${formatLkr(sale.total_customer_outstanding_lkr)}.`,
      );
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        amount_lkr: enteredAmount,
        payment_method: method,
        payment_date: paymentDate,
        reference_number: referenceNumber,
        allocation_scope: "customer_fifo",
      };
      paymentRequest.current = preparePaymentAttempt(invoiceNumber, payload);
      const response = await api.addPayment(invoiceNumber, payload, paymentRequest.current.key);
      clearPendingPaymentAttempt(invoiceNumber, paymentRequest.current.fingerprint);
      paymentRequest.current = null;
      setAmount("");
      setReferenceNumber("");
      setPaymentMessage(
        `Payment recorded and allocated oldest invoice first across ${response.allocations.length} invoice${response.allocations.length === 1 ? "" : "s"}.`,
      );
      setPaymentSummary(response.payment_summary);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setActionError(requestError.message || "Unable to record payment");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !data) return <LoadingState label="Loading invoice..." />;
  if (error && !data) return <ErrorState message={error} />;
  const sale = data.sale;
  const printableSummary = paymentSummary || {
    subtotal_lkr: sale.subtotal_lkr,
    discount_lkr: sale.discount_lkr,
    current_invoice_total_lkr: sale.total_amount_lkr,
    previous_outstanding_balance_lkr: sale.previous_outstanding_lkr,
    current_invoice_balance_before_payment_lkr: sale.balance_due_lkr,
    total_outstanding_before_payment_lkr: sale.total_customer_outstanding_lkr,
    payment_received_today_lkr: 0,
    total_customer_outstanding_after_payment_lkr: sale.total_customer_outstanding_lkr,
    payment_status: sale.payment_status,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={sale.invoice_number}
        subtitle={`${sale.customer.name} · ${sale.sale_date.slice(0, 10)} · ${sale.sale_type}`}
        actions={
          <>
            <Link to="/invoices" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">All invoices</Link>
            <button type="button" onClick={() => window.print()} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Print</button>
            <button type="button" onClick={downloadPdf} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white">Download PDF</button>
          </>
        }
      />
      <article className="print-invoice">
        <header className="mb-6 border-b border-slate-300 pb-4">
          <h1 className="text-2xl font-bold text-slate-900">AutoParts Business</h1>
          <p className="mt-1 text-sm text-slate-600">Sri Lanka</p>
          <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <p><strong>Invoice:</strong> {sale.invoice_number}</p>
              <p><strong>Date:</strong> {sale.sale_date.slice(0, 10)}</p>
              <p><strong>Type:</strong> {sale.sale_type}</p>
            </div>
            <div>
              <p><strong>Customer:</strong> {sale.customer.name}</p>
              <p><strong>Contact:</strong> {sale.customer.contact_number || "—"}</p>
              <p><strong>Email:</strong> {sale.customer.email || "—"}</p>
            </div>
          </div>
        </header>
        <table className="mb-6 w-full border-collapse text-left text-xs">
          <thead>
            <tr>
              <th className="border border-slate-300 p-2">Code</th>
              <th className="border border-slate-300 p-2">Product</th>
              <th className="border border-slate-300 p-2 text-right">Qty</th>
              <th className="border border-slate-300 p-2 text-right">Unit price</th>
              <th className="border border-slate-300 p-2 text-right">Discount</th>
              <th className="border border-slate-300 p-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {sale.items.map((item) => (
              <tr key={`${item.product_id}-${item.product_code}`}>
                <td className="border border-slate-300 p-2">{item.product_code}</td>
                <td className="border border-slate-300 p-2">{item.product_name}</td>
                <td className="border border-slate-300 p-2 text-right">{item.quantity}</td>
                <td className="border border-slate-300 p-2 text-right">{formatLkr(item.unit_price_lkr)}</td>
                <td className="border border-slate-300 p-2 text-right">{formatLkr(item.discount_lkr)}</td>
                <td className="border border-slate-300 p-2 text-right">{formatLkr(item.line_total_lkr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <section className="ml-auto max-w-md space-y-2 text-sm">
          <div className="flex justify-between"><span>Current Invoice Subtotal</span><strong>{formatInvoiceLkr(printableSummary.subtotal_lkr)}</strong></div>
          <div className="flex justify-between"><span>Discount</span><strong>{formatInvoiceLkr(printableSummary.discount_lkr)}</strong></div>
          <div className="flex justify-between border-b border-slate-300 pb-2"><span>Current Invoice Total</span><strong>{formatInvoiceLkr(printableSummary.current_invoice_total_lkr)}</strong></div>
          <div className="flex justify-between pt-2"><span>Previous Outstanding Balance</span><strong>{formatInvoiceLkr(printableSummary.previous_outstanding_balance_lkr)}</strong></div>
          <div className="flex justify-between"><span>Current Invoice Balance Before Payment</span><strong>{formatInvoiceLkr(printableSummary.current_invoice_balance_before_payment_lkr)}</strong></div>
          <div className="flex justify-between"><span>Total Outstanding Before Payment</span><strong>{formatInvoiceLkr(printableSummary.total_outstanding_before_payment_lkr)}</strong></div>
          <div className="flex justify-between border-t border-slate-300 pt-2"><span>Payment Received Today</span><strong>{formatInvoiceLkr(printableSummary.payment_received_today_lkr)}</strong></div>
          <div className="flex justify-between border-t-2 border-slate-700 pt-2 text-base font-bold">
            <span>Total Customer Outstanding After Payment</span>
            <span>{formatInvoiceLkr(printableSummary.total_customer_outstanding_after_payment_lkr)}</span>
          </div>
          <div className="flex justify-between"><span>Payment Status</span><strong className="capitalize">{printableSummary.payment_status.replaceAll("_", " ")}</strong></div>
        </section>
        <p className="mt-8 text-sm text-slate-600">Thank you for your business.</p>
      </article>
      {actionError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</p> : null}
      {paymentMessage ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{paymentMessage}</p> : null}
      {error ? <ErrorState message={error} /> : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.7fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 font-semibold text-slate-900">Invoice items</h2>
          <DataTable
            rows={sale.items}
            columns={[
              { key: "product_code", label: "Code" },
              { key: "product_name", label: "Product" },
              { key: "quantity", label: "Qty" },
              { key: "unit_price_lkr", label: "Unit price", render: formatLkr },
              { key: "discount_lkr", label: "Discount", render: formatLkr },
              { key: "line_total_lkr", label: "Amount", render: formatLkr },
            ]}
          />
        </section>
        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold text-slate-900">Payment summary</h2>
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Invoice subtotal</dt><dd>{formatLkr(sale.subtotal_lkr)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Discount</dt><dd>{formatLkr(sale.discount_lkr)}</dd></div>
              <div className="flex justify-between border-t border-slate-100 pt-3 font-semibold"><dt>Current invoice total</dt><dd>{formatLkr(sale.total_amount_lkr)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Current invoice paid</dt><dd>{formatLkr(sale.amount_paid_lkr)}</dd></div>
              <div className="flex justify-between font-semibold text-amber-700"><dt>Current invoice balance due</dt><dd>{formatLkr(sale.balance_due_lkr)}</dd></div>
              <div className="flex justify-between border-t border-slate-100 pt-3"><dt className="text-slate-500">Previous outstanding</dt><dd>{formatLkr(sale.previous_outstanding_lkr)}</dd></div>
              <div className="flex justify-between border-t border-slate-100 pt-3 text-base font-bold text-slate-900"><dt>Total customer outstanding</dt><dd>{formatLkr(sale.total_customer_outstanding_lkr)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Status</dt><dd className="capitalize">{sale.payment_status.replace("_", " ")}</dd></div>
            </dl>
          </section>
          {sale.status === "completed" && sale.total_customer_outstanding_lkr > 0 ? (
            <form onSubmit={recordPayment} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="font-semibold text-slate-900">Record customer payment</h2>
              <p className="text-sm text-slate-600">Total customer outstanding: <span className="font-semibold text-slate-900">{formatLkr(sale.total_customer_outstanding_lkr)}</span></p>
              <p className="text-xs text-slate-500">The payment is applied to the oldest unpaid invoice first, then continues to newer invoices if a balance remains.</p>
              <input required type="number" min="0.01" max={sale.total_customer_outstanding_lkr} step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); setAmountError(""); }} placeholder="Amount (LKR)" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              {amountError ? <p role="alert" className="text-sm text-red-700">{amountError}</p> : null}
              <select value={method} onChange={(event) => setMethod(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
                <option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
              </select>
              <input required type="date" max={localDateValue()} value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <input maxLength={120} value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} placeholder="Reference number (optional)" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <button disabled={submitting} className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {submitting ? "Saving..." : "Save payment"}
              </button>
            </form>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

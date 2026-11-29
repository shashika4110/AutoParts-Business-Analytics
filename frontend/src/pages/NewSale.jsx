import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import ErrorState from "../components/ErrorState";
import PageHeader from "../components/PageHeader";
import { useAuth } from "../context/AuthContext";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api, formatLkr, formatNumber } from "../lib/api";

function createRequestKey() {
  return window.crypto.randomUUID();
}

export default function NewSale() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amountPaid, setAmountPaid] = useState("0");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const idempotencyKey = useRef(createRequestKey());
  const debouncedCustomerSearch = useDebouncedValue(customerSearch);
  const debouncedProductSearch = useDebouncedValue(productSearch);
  const customer = customers.find((item) => String(item.id) === customerId);

  useEffect(() => {
    api.customerLookup({ search: debouncedCustomerSearch })
      .then((response) => setCustomers(response.items))
      .catch((requestError) => setError(requestError.message));
  }, [debouncedCustomerSearch]);

  useEffect(() => {
    api.productLookup({ search: debouncedProductSearch })
      .then((response) => setProducts(response.items))
      .catch((requestError) => setError(requestError.message));
  }, [debouncedProductSearch]);

  useEffect(() => {
    idempotencyKey.current = createRequestKey();
  }, [customerId, cart, paymentMethod, amountPaid, notes]);

  function addProduct(product) {
    if (product.current_stock < 1) return;
    setCart((items) => {
      const existing = items.find((item) => item.product.id === product.id);
      if (existing) {
        return items.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: Math.min(item.quantity + 1, product.current_stock) }
            : item,
        );
      }
      return [...items, { product, quantity: 1, discount_lkr: "0" }];
    });
  }

  function updateLine(productId, field, value) {
    setCart((items) =>
      items.map((item) => (item.product.id === productId ? { ...item, [field]: value } : item)),
    );
  }

  function removeLine(productId) {
    setCart((items) => items.filter((item) => item.product.id !== productId));
  }

  async function submitSale(event) {
    event.preventDefault();
    setError("");
    if (!customerId) {
      setError("Select a customer before confirming the sale.");
      return;
    }
    if (!cart.length) {
      setError("Add at least one product to the sale.");
      return;
    }
    setLoading(true);
    try {
      const response = await api.createSale(
        {
          customer_id: Number(customerId),
          items: cart.map((item) => ({
            product_id: item.product.id,
            quantity: Number(item.quantity),
            discount_lkr: Number(item.discount_lkr || 0),
          })),
          amount_paid_lkr: paymentMethod === "credit" ? 0 : Number(amountPaid || 0),
          payment_method: paymentMethod,
          notes,
        },
        idempotencyKey.current,
      );
      navigate(`/invoices/${encodeURIComponent(response.sale.invoice_number)}`);
    } catch (requestError) {
      setError(requestError.message || "Unable to complete sale");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="New Sale"
        subtitle="Prices, stock availability, discounts, and invoice totals are validated by the API."
        actions={<Link to="/invoices" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Sales history</Link>}
      />
      {error ? <ErrorState message={error} /> : null}
      <form className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]" onSubmit={submitSale}>
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="font-semibold text-slate-900">Customer</h2>
              <Link to="/customers/manage" className="text-sm font-medium text-blue-700 hover:text-blue-800">
                Register customer
              </Link>
            </div>
            <input
              value={customerSearch}
              onChange={(event) => setCustomerSearch(event.target.value)}
              placeholder="Search customer name, code, or phone"
              className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              required
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            >
              <option value="">Select a customer</option>
              {customers.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.customer_type} · {item.customer_code}
                </option>
              ))}
            </select>
            {customer ? (
              <p className="mt-2 text-sm text-slate-500">
                {customer.contact_number || "No phone on file"} · {customer.customer_type} pricing
              </p>
            ) : null}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold text-slate-900">Add products</h2>
            <input
              value={productSearch}
              onChange={(event) => setProductSearch(event.target.value)}
              placeholder="Search product, part number, or code"
              className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {products.map((product) => (
                <div key={product.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{product.name}</p>
                    <p className="text-xs text-slate-500">
                      {product.product_code} · Stock {formatNumber(product.current_stock)} ·{" "}
                      {formatLkr(customer?.customer_type === "wholesale" ? product.wholesale_price_lkr : product.retail_price_lkr)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={product.current_stock < 1}
                    onClick={() => addProduct(product)}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-40"
                  >
                    <Plus size={16} /> Add
                  </button>
                </div>
              ))}
              {!products.length ? (
                <div className="py-6 text-center">
                  <p className="text-sm text-slate-500">No matching in-stock products.</p>
                  {user?.role === "owner" ? (
                    <Link to="/products/manage" className="mt-2 inline-block text-sm font-medium text-blue-700 hover:underline">
                      Add products and opening stock
                    </Link>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500">Ask an owner to add products and opening stock.</p>
                  )}
                </div>
              ) : null}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold text-slate-900">Sale items</h2>
            {!cart.length ? <p className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">Add products to begin.</p> : null}
            <div className="space-y-3">
              {cart.map((item) => (
                <div key={item.product.id} className="grid gap-3 rounded-xl border border-slate-100 p-3 sm:grid-cols-[minmax(0,1fr)_90px_120px_auto] sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800">{item.product.name}</p>
                    <p className="text-xs text-slate-500">{item.product.product_code} · Stock {item.product.current_stock}</p>
                  </div>
                  <label className="text-xs text-slate-500">
                    Quantity
                    <input
                      type="number"
                      min="1"
                      max={item.product.current_stock}
                      required
                      value={item.quantity}
                      onChange={(event) => updateLine(item.product.id, "quantity", event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-800"
                    />
                  </label>
                  {user?.role === "owner" ? (
                    <label className="text-xs text-slate-500">
                      Discount (LKR)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.discount_lkr}
                        onChange={(event) => updateLine(item.product.id, "discount_lkr", event.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-800"
                      />
                    </label>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => removeLine(item.product.id)}
                    className="justify-self-start rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 sm:justify-self-end"
                    aria-label={`Remove ${item.product.name}`}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="h-fit space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:sticky xl:top-24">
          <h2 className="font-semibold text-slate-900">Payment</h2>
          <label className="block text-sm text-slate-600">
            Payment method
            <select
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
            >
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="other">Other</option>
              <option value="credit">Credit / unpaid</option>
            </select>
          </label>
          <label className="block text-sm text-slate-600">
            Amount paid (LKR)
            <input
              type="number"
              min="0"
              step="0.01"
              value={paymentMethod === "credit" ? "0" : amountPaid}
              disabled={paymentMethod === "credit"}
              onChange={(event) => setAmountPaid(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 disabled:bg-slate-50"
            />
          </label>
          <label className="block text-sm text-slate-600">
            Notes
            <textarea
              maxLength={1000}
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
            />
          </label>
          <p className="rounded-xl bg-blue-50 p-3 text-xs leading-5 text-blue-800">
            The server checks availability and calculates the final LKR invoice. Inventory decreases only when the sale commits successfully.
          </p>
          <button
            type="submit"
            disabled={loading || !cart.length || !customerId}
            className="w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Processing sale..." : "Confirm sale"}
          </button>
        </aside>
      </form>
    </div>
  );
}

const API_BASE = import.meta.env.VITE_API_URL || "";

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = window.sessionStorage.getItem("autoparts_access_token");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const payload = await response.json();
      detail = payload.detail || payload.error || detail;
    } catch {
      /* ignore parse errors */
    }
    throw new Error(detail);
  }
  return response.json();
}

async function requestBlob(path) {
  const headers = new Headers();
  const token = window.sessionStorage.getItem("autoparts_access_token");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_BASE}${path}`, { headers });
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const payload = await response.json();
      detail = payload.detail || payload.error || detail;
    } catch {
      /* Non-JSON errors retain the HTTP status message. */
    }
    throw new Error(detail);
  }
  return response.blob();
}

function withParams(path, params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) query.set(key, value);
  });
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

function paymentAttemptStorageKey(invoiceNumber) {
  return `autoparts_pending_payment_${invoiceNumber}`;
}

export function getPendingPaymentAttempt(invoiceNumber) {
  const stored = window.sessionStorage.getItem(paymentAttemptStorageKey(invoiceNumber));
  return stored ? JSON.parse(stored) : null;
}

export function preparePaymentAttempt(invoiceNumber, payload) {
  const fingerprint = JSON.stringify(payload);
  const previous = getPendingPaymentAttempt(invoiceNumber);
  if (previous?.fingerprint === fingerprint) return previous;
  const attempt = {
    fingerprint,
    key: crypto.randomUUID(),
    payload,
  };
  window.sessionStorage.setItem(paymentAttemptStorageKey(invoiceNumber), JSON.stringify(attempt));
  return attempt;
}

export function clearPendingPaymentAttempt(invoiceNumber, fingerprint) {
  const previous = getPendingPaymentAttempt(invoiceNumber);
  if (previous?.fingerprint === fingerprint) {
    window.sessionStorage.removeItem(paymentAttemptStorageKey(invoiceNumber));
  }
}

export const api = {
  health: () => request("/api/health"),
  login: (credentials) =>
    request("/api/auth/login", { method: "POST", body: JSON.stringify(credentials) }),
  register: (registration) =>
    request("/api/auth/register", { method: "POST", body: JSON.stringify(registration) }),
  me: () => request("/api/auth/me"),
  overview: (params) => request(withParams("/api/overview", params)),
  sales: (params) => request(withParams("/api/sales/analytics", params)),
  products: (params) => request(withParams("/api/products", params)),
  inventory: () => request("/api/inventory"),
  customers: (params) => request(withParams("/api/customers", params)),
  suppliers: () => request("/api/suppliers"),
  reports: (params) => request(withParams("/api/reports", params)),
  creditSummary: (params) => request(withParams("/api/credit", params)),
  customerCredit: (customerId) => request(`/api/credit/customers/${customerId}`),
  productLookup: (params) => request(withParams("/api/products/lookup", params)),
  managedProducts: (params) => request(withParams("/api/operations/products", params)),
  createProduct: (payload) => request("/api/operations/products", { method: "POST", body: JSON.stringify(payload) }),
  updateProduct: (id, payload) =>
    request(`/api/operations/products/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  importProductsCsv: () =>
    request("/api/operations/products/import-csv", { method: "POST", body: "{}" }),
  deactivateProduct: (id) => request(`/api/operations/products/${id}`, { method: "DELETE" }),
  customerLookup: (params) => request(withParams("/api/customers/lookup", params)),
  managedCustomers: (params) => request(withParams("/api/operations/customers", params)),
  createCustomer: (payload) => request("/api/operations/customers", { method: "POST", body: JSON.stringify(payload) }),
  updateCustomer: (id, payload) =>
    request(`/api/operations/customers/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  importCustomersCsv: () =>
    request("/api/operations/customers/import-csv", { method: "POST", body: "{}" }),
  managedSuppliers: (params) => request(withParams("/api/operations/suppliers", params)),
  createSupplier: (payload) => request("/api/operations/suppliers", { method: "POST", body: JSON.stringify(payload) }),
  updateSupplier: (id, payload) =>
    request(`/api/operations/suppliers/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deactivateSupplier: (id) => request(`/api/operations/suppliers/${id}`, { method: "DELETE" }),
  importSuppliersCsv: () =>
    request("/api/operations/suppliers/import-csv", { method: "POST", body: "{}" }),
  createSale: (payload, idempotencyKey) =>
    request("/api/sales", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ ...payload, idempotency_key: idempotencyKey }),
    }),
  salesHistory: (params) => request(withParams("/api/sales", params)),
  importSalesCsv: () =>
    request("/api/operations/sales/import-csv", { method: "POST", body: "{}" }),
  importPurchasesCsv: () =>
    request("/api/operations/purchases/import-csv", { method: "POST", body: "{}" }),
  invoice: (invoiceNumber) => request(`/api/invoices/${encodeURIComponent(invoiceNumber)}`),
  addPayment: (invoiceNumber, payload, idempotencyKey) =>
    request(`/api/invoices/${encodeURIComponent(invoiceNumber)}/payments`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    }),
  exportCreditReport: (format, params) =>
    requestBlob(withParams(`/api/credit/export/${format}`, params)),
  invoicePdf: (invoiceNumber, paymentIds = []) => {
    const query = new URLSearchParams();
    paymentIds.forEach((paymentId) => query.append("payment_id", paymentId));
    const suffix = query.toString();
    return requestBlob(
      `/api/invoices/${encodeURIComponent(invoiceNumber)}/pdf${suffix ? `?${suffix}` : ""}`,
    );
  },
  exportReport: async (params) => {
    return requestBlob(withParams("/api/reports/export", params));
  },
};

export function formatLkr(value) {
  const amount = Number(value || 0);
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatNumber(value) {
  return new Intl.NumberFormat("en-LK").format(Number(value || 0));
}

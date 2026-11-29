import { useState } from "react";
import { Link } from "react-router-dom";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api } from "../lib/api";

const emptyForm = {
  name: "",
  customer_type: "retail",
  contact_number: "",
  email: "",
  city: "",
  district: "",
  province: "",
  address: "",
};

export default function CustomerManagement() {
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [errorMessage, setErrorMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const query = useDebouncedValue(search);
  const { data, loading, error } = useApi(
    () => api.managedCustomers({ search: query }),
    [query, refresh],
  );

  function editCustomer(customer) {
    setEditingId(customer.id);
    setForm({
      name: customer.name,
      customer_type: customer.customer_type,
      contact_number: customer.contact_number || "",
      email: customer.email || "",
      city: customer.city || "",
      district: customer.district || "",
      province: customer.province || "",
      address: customer.address || "",
    });
  }

  async function importCsv() {
    if (!window.confirm("Import customers from dataset/customers.csv? Existing customer codes will be skipped.")) return;
    setErrorMessage("");
    setImportMessage("");
    setImporting(true);
    try {
      const result = await api.importCustomersCsv();
      setImportMessage(`Imported ${result.imported} customers; skipped ${result.skipped} existing or invalid rows.`);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to import customers");
    } finally {
      setImporting(false);
    }
  }

  async function saveCustomer(event) {
    event.preventDefault();
    setErrorMessage("");
    setSaving(true);
    try {
      if (editingId) await api.updateCustomer(editingId, form);
      else await api.createCustomer(form);
      setEditingId(null);
      setForm(emptyForm);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to save customer");
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    { key: "customer_code", label: "Code" },
    { key: "name", label: "Customer" },
    { key: "customer_type", label: "Segment", render: (value) => value.replace("_", " ") },
    { key: "contact_number", label: "Phone" },
    { key: "city", label: "City" },
    {
      key: "actions",
      label: "Actions",
      render: (_value, row) => (
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => editCustomer(row)} className="font-medium text-blue-700 hover:underline">
            Edit
          </button>
          <Link to={`/credit/customers/${row.id}`} className="font-medium text-emerald-700 hover:underline">
            Credit account
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Management"
        subtitle="Register customers and maintain their contact and retail/wholesale details."
        actions={
          <button
            type="button"
            onClick={importCsv}
            disabled={importing}
            className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {importing ? "Importing CSV..." : "Import customers.csv"}
          </button>
        }
      />
      {errorMessage ? <ErrorState message={errorMessage} /> : null}
      {importMessage ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{importMessage}</p> : null}
      <form onSubmit={saveCustomer} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2 xl:grid-cols-4">
        <h2 className="font-semibold text-slate-900 md:col-span-2 xl:col-span-4">{editingId ? "Edit customer" : "Register customer"}</h2>
        <input required maxLength={200} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Customer name" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <select value={form.customer_type} onChange={(event) => setForm({ ...form, customer_type: event.target.value })} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
          <option value="retail">Retail</option><option value="wholesale">Wholesale</option>
        </select>
        <input maxLength={40} value={form.contact_number} onChange={(event) => setForm({ ...form, contact_number: event.target.value })} placeholder="Phone" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="Email" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} placeholder="City" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.district} onChange={(event) => setForm({ ...form, district: event.target.value })} placeholder="District" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.province} onChange={(event) => setForm({ ...form, province: event.target.value })} placeholder="Province" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="Address" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <div className="flex gap-2 md:col-span-2 xl:col-span-4">
          <button disabled={saving} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : editingId ? "Save changes" : "Add customer"}</button>
          {editingId ? <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); }} className="rounded-xl border px-4 py-2 text-sm">Cancel</button> : null}
        </div>
      </form>
      {error ? <ErrorState message={error} /> : null}
      {loading && !data ? <LoadingState /> : null}
      {data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">Business customer records</h2>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search customers" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <DataTable rows={data.items} columns={columns} pageSize={12} />
        </div>
      ) : null}
    </div>
  );
}

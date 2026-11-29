import { useState } from "react";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api } from "../lib/api";

const emptyForm = {
  name: "",
  company_name: "",
  contact_person: "",
  contact_number: "",
  email: "",
  address: "",
  city: "",
  district: "",
  province: "",
  supplier_type: "",
  payment_terms: "",
};

export default function SupplierManagement() {
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [errorMessage, setErrorMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importingPurchases, setImportingPurchases] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const query = useDebouncedValue(search);
  const { data, loading, error } = useApi(
    () => api.managedSuppliers({ search: query }),
    [query, refresh],
  );

  function editSupplier(supplier) {
    setEditingId(supplier.id);
    setForm({
      name: supplier.name,
      company_name: supplier.company_name || "",
      contact_person: supplier.contact_person || "",
      contact_number: supplier.contact_number || "",
      email: supplier.email || "",
      address: supplier.address || "",
      city: supplier.city || "",
      district: supplier.district || "",
      province: supplier.province || "",
      supplier_type: supplier.supplier_type || "",
      payment_terms: supplier.payment_terms || "",
    });
  }

  async function importCsv() {
    if (!window.confirm("Import suppliers from dataset/suppliers.csv? Existing supplier codes will be skipped.")) return;
    setErrorMessage("");
    setImportMessage("");
    setImporting(true);
    try {
      const result = await api.importSuppliersCsv();
      setImportMessage(`Imported ${result.imported} suppliers; skipped ${result.skipped} existing or invalid rows.`);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to import suppliers");
    } finally {
      setImporting(false);
    }
  }

  async function importPurchasesCsv() {
    if (!window.confirm("Import historical purchases.csv records? Existing purchase numbers will be skipped.")) return;
    setErrorMessage("");
    setImportMessage("");
    setImportingPurchases(true);
    try {
      const result = await api.importPurchasesCsv();
      setImportMessage(`Imported ${result.imported} purchases; skipped ${result.skipped} existing or invalid rows.`);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to import purchases");
    } finally {
      setImportingPurchases(false);
    }
  }

  async function saveSupplier(event) {
    event.preventDefault();
    setErrorMessage("");
    setSaving(true);
    try {
      if (editingId) await api.updateSupplier(editingId, form);
      else await api.createSupplier(form);
      setEditingId(null);
      setForm(emptyForm);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to save supplier");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(supplier) {
    if (!window.confirm(`Deactivate ${supplier.name}? Historical records will be retained.`)) return;
    setErrorMessage("");
    try {
      await api.deactivateSupplier(supplier.id);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to deactivate supplier");
    }
  }

  const columns = [
    { key: "supplier_code", label: "Code" },
    { key: "name", label: "Supplier" },
    { key: "company_name", label: "Company" },
    { key: "contact_person", label: "Contact" },
    { key: "contact_number", label: "Phone" },
    { key: "city", label: "City" },
    { key: "supplier_type", label: "Type" },
    { key: "payment_terms", label: "Payment terms" },
    {
      key: "is_active",
      label: "Status",
      render: (value) => <span className={value ? "text-emerald-700" : "text-slate-400"}>{value ? "Active" : "Inactive"}</span>,
    },
    {
      key: "actions",
      label: "Actions",
      render: (_value, row) => (
        <div className="flex gap-3">
          <button type="button" onClick={() => editSupplier(row)} className="font-medium text-blue-700 hover:underline">Edit</button>
          {row.is_active ? <button type="button" onClick={() => deactivate(row)} className="font-medium text-red-700 hover:underline">Deactivate</button> : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Supplier Management"
        subtitle="Maintain supplier contact, location, and purchasing terms. Deactivation retains history."
        actions={
          <>
            <button
              type="button"
              onClick={importCsv}
              disabled={importing}
              className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {importing ? "Importing CSV..." : "Import suppliers.csv"}
            </button>
            <button
              type="button"
              onClick={importPurchasesCsv}
              disabled={importingPurchases}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {importingPurchases ? "Importing CSV..." : "Import purchases.csv"}
            </button>
          </>
        }
      />
      {errorMessage ? <ErrorState message={errorMessage} /> : null}
      {importMessage ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{importMessage}</p> : null}
      <form onSubmit={saveSupplier} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2 xl:grid-cols-4">
        <h2 className="font-semibold text-slate-900 md:col-span-2 xl:col-span-4">{editingId ? "Edit supplier" : "Add supplier"}</h2>
        <input required maxLength={200} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Supplier name" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input maxLength={200} value={form.company_name} onChange={(event) => setForm({ ...form, company_name: event.target.value })} placeholder="Company" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input maxLength={160} value={form.contact_person} onChange={(event) => setForm({ ...form, contact_person: event.target.value })} placeholder="Contact person" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input maxLength={40} value={form.contact_number} onChange={(event) => setForm({ ...form, contact_number: event.target.value })} placeholder="Phone" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input type="email" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="Email" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} placeholder="City" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.district} onChange={(event) => setForm({ ...form, district: event.target.value })} placeholder="District" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.province} onChange={(event) => setForm({ ...form, province: event.target.value })} placeholder="Province" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.supplier_type} onChange={(event) => setForm({ ...form, supplier_type: event.target.value })} placeholder="Supplier type" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.payment_terms} onChange={(event) => setForm({ ...form, payment_terms: event.target.value })} placeholder="Payment terms" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="Address" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <div className="flex gap-2 md:col-span-2 xl:col-span-4">
          <button disabled={saving} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : editingId ? "Save changes" : "Add supplier"}</button>
          {editingId ? <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); }} className="rounded-xl border px-4 py-2 text-sm">Cancel</button> : null}
        </div>
      </form>
      {error ? <ErrorState message={error} /> : null}
      {loading && !data ? <LoadingState /> : null}
      {data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">Business supplier records</h2>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search suppliers" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <DataTable rows={data.items} columns={columns} pageSize={12} />
        </div>
      ) : null}
    </div>
  );
}

import { useState } from "react";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api, formatLkr, formatNumber } from "../lib/api";

const emptyForm = {
  product_code: "",
  name: "",
  category: "",
  brand: "",
  compatible_vehicle_make: "",
  vehicle_model: "",
  part_number: "",
  unit_cost_lkr: "",
  retail_price_lkr: "",
  wholesale_price_lkr: "",
  reorder_level: "0",
  initial_stock: "0",
  minimum_stock_level: "0",
  maximum_stock_level: "0",
};

export default function ProductManagement() {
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
    () => api.managedProducts({ search: query }),
    [query, refresh],
  );

  function editProduct(product) {
    setEditingId(product.id);
    setForm({
      product_code: product.product_code,
      name: product.name,
      category: product.category,
      brand: product.brand,
      compatible_vehicle_make: product.compatible_vehicle_make || "",
      vehicle_model: product.vehicle_model || "",
      part_number: product.part_number || "",
      unit_cost_lkr: product.unit_cost_lkr,
      retail_price_lkr: product.retail_price_lkr,
      wholesale_price_lkr: product.wholesale_price_lkr,
      reorder_level: product.reorder_level,
      initial_stock: product.current_stock,
      minimum_stock_level: product.minimum_stock_level ?? "0",
      maximum_stock_level: product.maximum_stock_level ?? "0",
    });
  }

  async function saveProduct(event) {
    event.preventDefault();
    setErrorMessage("");
    setSaving(true);
    const payload = {
      product_code: form.product_code,
      name: form.name,
      category: form.category,
      brand: form.brand,
      compatible_vehicle_make: form.compatible_vehicle_make,
      vehicle_model: form.vehicle_model,
      part_number: form.part_number,
      unit_cost_lkr: Number(form.unit_cost_lkr),
      retail_price_lkr: Number(form.retail_price_lkr),
      wholesale_price_lkr: Number(form.wholesale_price_lkr),
      reorder_level: Number(form.reorder_level),
    };
    if (!editingId) {
      payload.initial_stock = Number(form.initial_stock);
      payload.minimum_stock_level = Number(form.minimum_stock_level);
      payload.maximum_stock_level = Number(form.maximum_stock_level);
    }
    try {
      if (editingId) await api.updateProduct(editingId, payload);
      else await api.createProduct(payload);
      setEditingId(null);
      setForm(emptyForm);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to save product");
    } finally {
      setSaving(false);
    }
  }

  async function importCsv() {
    if (!window.confirm("Import products and inventory from the project CSV datasets? Existing product codes will be skipped.")) return;
    setErrorMessage("");
    setImportMessage("");
    setImporting(true);
    try {
      const result = await api.importProductsCsv();
      setImportMessage(`Imported ${result.imported} products; skipped ${result.skipped} existing or invalid rows.`);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to import products");
    } finally {
      setImporting(false);
    }
  }

  async function deactivate(product) {
    if (!window.confirm(`Deactivate ${product.name}? Historical records will be retained.`)) return;
    setErrorMessage("");
    try {
      await api.deactivateProduct(product.id);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      setErrorMessage(requestError.message || "Unable to deactivate product");
    }
  }

  const columns = [
    { key: "product_code", label: "Code" },
    { key: "name", label: "Product" },
    { key: "category", label: "Category" },
    { key: "brand", label: "Brand" },
    { key: "retail_price_lkr", label: "Retail", render: formatLkr },
    { key: "wholesale_price_lkr", label: "Wholesale", render: formatLkr },
    { key: "current_stock", label: "Stock", render: formatNumber },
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
          <button type="button" onClick={() => editProduct(row)} className="font-medium text-blue-700 hover:underline">Edit</button>
          {row.is_active ? <button type="button" onClick={() => deactivate(row)} className="font-medium text-red-700 hover:underline">Deactivate</button> : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product Management"
        subtitle="Maintain business catalogue records and initial stock. Deactivation preserves transaction history."
        actions={
          <button
            type="button"
            onClick={importCsv}
            disabled={importing}
            className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {importing ? "Importing CSV..." : "Import products.csv"}
          </button>
        }
      />
      {errorMessage ? <ErrorState message={errorMessage} /> : null}
      {importMessage ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{importMessage}</p> : null}
      <form onSubmit={saveProduct} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2 xl:grid-cols-4">
        <h2 className="font-semibold text-slate-900 md:col-span-2 xl:col-span-4">{editingId ? "Edit product" : "Add product"}</h2>
        <input required maxLength={40} value={form.product_code} onChange={(event) => setForm({ ...form, product_code: event.target.value })} placeholder="Product code" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Product name" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input required value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} placeholder="Category" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input required value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} placeholder="Brand" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.compatible_vehicle_make} onChange={(event) => setForm({ ...form, compatible_vehicle_make: event.target.value })} placeholder="Vehicle make" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.vehicle_model} onChange={(event) => setForm({ ...form, vehicle_model: event.target.value })} placeholder="Vehicle model" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input value={form.part_number} onChange={(event) => setForm({ ...form, part_number: event.target.value })} placeholder="Part number" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input required type="number" min="0.01" step="0.01" value={form.unit_cost_lkr} onChange={(event) => setForm({ ...form, unit_cost_lkr: event.target.value })} placeholder="Unit cost (LKR)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input required type="number" min="0.01" step="0.01" value={form.retail_price_lkr} onChange={(event) => setForm({ ...form, retail_price_lkr: event.target.value })} placeholder="Retail price (LKR)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input required type="number" min="0.01" step="0.01" value={form.wholesale_price_lkr} onChange={(event) => setForm({ ...form, wholesale_price_lkr: event.target.value })} placeholder="Wholesale price (LKR)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <input type="number" min="0" value={form.reorder_level} onChange={(event) => setForm({ ...form, reorder_level: event.target.value })} placeholder="Reorder level" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        {!editingId ? (
          <>
            <input type="number" min="0" value={form.initial_stock} onChange={(event) => setForm({ ...form, initial_stock: event.target.value })} placeholder="Opening stock" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input type="number" min="0" value={form.minimum_stock_level} onChange={(event) => setForm({ ...form, minimum_stock_level: event.target.value })} placeholder="Minimum stock" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input type="number" min="0" value={form.maximum_stock_level} onChange={(event) => setForm({ ...form, maximum_stock_level: event.target.value })} placeholder="Maximum stock" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </>
        ) : null}
        <div className="flex gap-2 md:col-span-2 xl:col-span-4">
          <button disabled={saving} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving..." : editingId ? "Save changes" : "Add product"}</button>
          {editingId ? <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); }} className="rounded-xl border px-4 py-2 text-sm">Cancel</button> : null}
        </div>
      </form>
      {error ? <ErrorState message={error} /> : null}
      {loading && !data ? <LoadingState /> : null}
      {data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">Business product catalogue</h2>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search products" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <DataTable rows={data.items} columns={columns} pageSize={12} />
        </div>
      ) : null}
    </div>
  );
}

import { useMemo, useState } from "react";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { api, formatLkr, formatNumber } from "../lib/api";

export default function Suppliers() {
  const { data, loading, error } = useApi(() => api.suppliers(), []);
  const [search, setSearch] = useState("");

  const items = useMemo(() => {
    if (!data) return [];
    const query = search.toLowerCase();
    if (!query) return data.items;
    return data.items.filter(
      (item) =>
        item.supplier_name.toLowerCase().includes(query) ||
        item.supplier_id.toLowerCase().includes(query) ||
        String(item.city || "").toLowerCase().includes(query),
    );
  }, [data, search]);

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Suppliers" subtitle="Purchase performance from existing supplier records." />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-slate-900">Purchase Performance</h2>
        <DataTable
          rows={data.performance}
          pageSize={12}
          columns={[
            { key: "supplier_name", label: "Supplier" },
            { key: "supplier_type", label: "Type" },
            { key: "city", label: "City" },
            { key: "payment_terms", label: "Terms" },
            { key: "purchase_orders", label: "Orders", render: formatNumber },
            { key: "quantity", label: "Units", render: formatNumber },
            { key: "total_cost", label: "Purchase cost", render: formatLkr },
          ]}
        />
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-semibold text-slate-900">Supplier Directory</h2>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search supplier, ID, or city"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none ring-blue-500 focus:ring-2"
          />
        </div>
        <DataTable
          rows={items}
          pageSize={12}
          columns={[
            { key: "supplier_id", label: "ID" },
            { key: "supplier_name", label: "Name" },
            { key: "contact_person", label: "Contact" },
            { key: "city", label: "City" },
            { key: "province", label: "Province" },
            { key: "supplier_type", label: "Type" },
            { key: "payment_terms", label: "Terms" },
            { key: "registration_date", label: "Registered" },
            { key: "total_cost", label: "Spend", render: formatLkr },
          ]}
        />
      </div>
    </div>
  );
}

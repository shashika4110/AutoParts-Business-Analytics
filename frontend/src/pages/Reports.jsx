import { useState } from "react";
import DateRangeFilter from "../components/DateRangeFilter";
import DataTable from "../components/DataTable";
import ErrorState from "../components/ErrorState";
import LoadingState from "../components/LoadingState";
import PageHeader from "../components/PageHeader";
import { useApi } from "../hooks/useApi";
import { api, formatLkr, formatNumber } from "../lib/api";
import { Link } from "react-router-dom";

const reportTypes = [
  { id: "revenue", label: "Revenue" },
  { id: "profit", label: "Profit" },
  { id: "products", label: "Product performance" },
];

export default function Reports() {
  const [type, setType] = useState("revenue");
  const [range, setRange] = useState({ startDate: "2024-01-01", endDate: "2026-10-31" });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const { data, loading, error } = useApi(
    () => api.reports({ type, start_date: range.startDate, end_date: range.endDate }),
    [type, range.startDate, range.endDate],
  );

  async function handleExport() {
    setExportError("");
    setExporting(true);
    try {
      const blob = await api.exportReport({
        type,
        start_date: range.startDate,
        end_date: range.endDate,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `autoparts_${type}_report.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setExportError(requestError.message || "Unable to export report");
    } finally {
      setExporting(false);
    }
  }

  const columns = {
    revenue: [
      { key: "month", label: "Month" },
      { key: "customer_type", label: "Channel" },
      { key: "orders", label: "Orders", render: formatNumber },
      { key: "quantity", label: "Units", render: formatNumber },
      { key: "revenue", label: "Revenue", render: formatLkr },
    ],
    profit: [
      { key: "month", label: "Month" },
      { key: "quantity", label: "Units", render: formatNumber },
      { key: "revenue", label: "Revenue", render: formatLkr },
      { key: "profit", label: "Profit", render: formatLkr },
      { key: "margin", label: "Margin %", render: (value) => `${value}%` },
    ],
    products: [
      { key: "product_id", label: "ID" },
      { key: "product_name", label: "Product" },
      { key: "category", label: "Category" },
      { key: "brand", label: "Brand" },
      { key: "quantity", label: "Units", render: formatNumber },
      { key: "revenue", label: "Revenue", render: formatLkr },
      { key: "profit", label: "Profit", render: formatLkr },
      { key: "margin", label: "Margin %", render: (value) => `${value}%` },
    ],
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        subtitle="Revenue, profit, and product reports calculated from the sales dataset. Export to CSV."
        actions={
          <>
            <Link to="/credit" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100">Credit report</Link>
            <select
              value={type}
              onChange={(event) => setType(event.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              {reportTypes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <DateRangeFilter startDate={range.startDate} endDate={range.endDate} onChange={setRange} />
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {exporting ? "Exporting..." : "Export CSV"}
            </button>
          </>
        }
      />
      {exportError ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {exportError}
        </p>
      ) : null}
      {loading && !data ? <LoadingState /> : null}
      {error && !data ? <ErrorState message={error} /> : null}
      {data ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <DataTable columns={columns[type]} rows={data.rows} pageSize={15} />
        </div>
      ) : null}
    </div>
  );
}

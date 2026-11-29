export default function KpiCard({ label, value, hint, accent = "bg-blue-50 text-blue-700" }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
      {hint ? (
        <span className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${accent}`}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

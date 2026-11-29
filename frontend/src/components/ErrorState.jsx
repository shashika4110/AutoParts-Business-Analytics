export default function ErrorState({ message }) {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-800">
      <p className="font-semibold">Unable to load this page</p>
      <p className="mt-1 text-sm">{message}</p>
      <p className="mt-3 text-sm text-red-700">
        Confirm the Flask API is running and the required data source (CSV files or operational database) is available.
      </p>
    </div>
  );
}

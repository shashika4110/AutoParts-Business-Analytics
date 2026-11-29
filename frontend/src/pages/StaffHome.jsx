import { ShieldCheck } from "lucide-react";

export default function StaffHome() {
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-blue-100 bg-white p-8 shadow-sm">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
        <ShieldCheck size={24} />
      </div>
      <h1 className="text-xl font-semibold text-slate-900">Staff access</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        You are signed in with staff permissions. Financial analytics and owner settings are restricted.
        Staff sales and inventory workflows will be added in the core business operations phase.
      </p>
    </div>
  );
}

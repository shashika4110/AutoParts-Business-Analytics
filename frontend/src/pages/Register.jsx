import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { UserPlus, Wrench } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../lib/api";

export default function Register() {
  const { user, loading } = useAuth();
  const [form, setForm] = useState({
    full_name: "",
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) return <Navigate to="/" replace />;

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    if (form.password.length < 12) {
      setError("Password must be at least 12 characters");
      return;
    }

    setSubmitting(true);
    try {
      await api.register({
        full_name: form.full_name,
        username: form.username,
        email: form.email,
        password: form.password,
      });
      setSuccess("Registration successful. You can now sign in.");
      setForm({ full_name: "", username: "", email: "", password: "", confirmPassword: "" });
    } catch (requestError) {
      setError(requestError.message || "Unable to create account");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white">
            <Wrench size={22} />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Create staff account</h1>
            <p className="text-sm text-slate-500">AutoParts Analytics registration</p>
          </div>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Full name
            <input
              required
              maxLength={160}
              autoComplete="name"
              value={form.full_name}
              onChange={(event) => updateField("full_name", event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none ring-blue-500 focus:ring-2"
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Username
            <input
              required
              maxLength={80}
              autoComplete="username"
              value={form.username}
              onChange={(event) => updateField("username", event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none ring-blue-500 focus:ring-2"
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Email address
            <input
              required
              type="email"
              maxLength={254}
              autoComplete="email"
              value={form.email}
              onChange={(event) => updateField("email", event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none ring-blue-500 focus:ring-2"
            />
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              value={form.password}
              onChange={(event) => updateField("password", event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none ring-blue-500 focus:ring-2"
            />
            <span className="mt-1 block text-xs text-slate-500">Minimum 12 characters</span>
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Confirm password
            <input
              required
              type="password"
              minLength={12}
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(event) => updateField("confirmPassword", event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none ring-blue-500 focus:ring-2"
            />
          </label>

          {error ? (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {success ? (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
              {success}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <UserPlus size={17} />
            {submitting ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-500">
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-blue-700 hover:underline">Sign in</Link>
        </p>
      </section>
    </main>
  );
}

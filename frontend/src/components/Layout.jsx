import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Boxes,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  ShoppingCart,
  Truck,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { useApi } from "../hooks/useApi";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const links = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/sales", label: "Sales Analytics", icon: BarChart3 },
  { to: "/sales/new", label: "New Sale", icon: ShoppingCart },
  { to: "/invoices", label: "Invoices", icon: ReceiptText },
  { to: "/credit", label: "Customer Credit", icon: CreditCard },
  { to: "/products", label: "Products", icon: Package },
  { to: "/products/manage", label: "Product Management", icon: Package },
  { to: "/inventory", label: "Inventory", icon: Boxes },
  { to: "/customers", label: "Customers", icon: Users },
  { to: "/customers/manage", label: "Customer Management", icon: Users },
  { to: "/suppliers", label: "Suppliers", icon: Truck },
  { to: "/suppliers/manage", label: "Supplier Management", icon: Truck },
  { to: "/reports", label: "Reports", icon: FileSpreadsheet },
];

export default function Layout() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { data: health, error: healthError } = useApi(() => api.health(), []);
  const apiOnline = Boolean(health?.status === "ok") && !healthError;
  const visibleLinks = user?.role === "owner"
    ? links
    : [
        { to: "/", label: "Staff workspace", icon: LayoutDashboard },
        { to: "/sales/new", label: "New Sale", icon: ShoppingCart },
        { to: "/invoices", label: "Invoices", icon: ReceiptText },
        { to: "/credit", label: "Customer Credit", icon: CreditCard },
        { to: "/customers/manage", label: "Customer Management", icon: Users },
      ];

  return (
    <div className="min-h-screen bg-slate-100 font-sans">
      {open ? (
        <button
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setOpen(false)}
          aria-label="Close menu overlay"
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 transform bg-slate-900 text-slate-100 transition-transform lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-3 border-b border-slate-800 px-6 py-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600">
            <Wrench size={20} />
          </div>
          <div>
            <p className="text-sm font-semibold">AutoParts Analytics</p>
            <p className="text-xs text-slate-400">Sri Lanka spare parts</p>
          </div>
        </div>
        <nav className="space-y-1 p-4">
          {visibleLinks.map((link) => {
            const Icon = link.icon;
            return (
              <NavLink
                key={link.to}
                to={link.to}
                end
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                    isActive ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800"
                  }`
                }
              >
                <Icon size={18} />
                {link.label}
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-3">
            <button
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              onClick={() => setOpen((value) => !value)}
              aria-label="Toggle navigation"
            >
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div>
              <p className="text-sm font-semibold text-slate-900">Business Intelligence Dashboard</p>
              <p className="text-xs text-slate-500">Live metrics from synthetic sales datasets in LKR</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-slate-800">{user?.full_name}</p>
              <p className="text-xs capitalize text-slate-500">{user?.role}</p>
            </div>
            <span
              className={`hidden rounded-full px-3 py-1 text-xs font-medium sm:inline-flex ${
                apiOnline ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
              }`}
            >
              {apiOnline ? "API connected" : "API offline"}
            </span>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate("/login", { replace: true });
              }}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              aria-label="Sign out"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
        <main className="p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import Layout from "./components/Layout";
import LoadingState from "./components/LoadingState";
import { useAuth } from "./context/AuthContext";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Overview from "./pages/Overview";
import Sales from "./pages/Sales";
import Products from "./pages/Products";
import Inventory from "./pages/Inventory";
import Customers from "./pages/Customers";
import Suppliers from "./pages/Suppliers";
import Reports from "./pages/Reports";
import StaffHome from "./pages/StaffHome";
import NewSale from "./pages/NewSale";
import Invoices from "./pages/Invoices";
import InvoiceDetail from "./pages/InvoiceDetail";
import ProductManagement from "./pages/ProductManagement";
import CustomerManagement from "./pages/CustomerManagement";
import SupplierManagement from "./pages/SupplierManagement";
import CustomerCredit from "./pages/CustomerCredit";
import CustomerCreditDetail from "./pages/CustomerCreditDetail";

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingState label="Checking your session..." />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

function OwnerOnly({ children }) {
  const { user } = useAuth();
  return user?.role === "owner" ? children : <Navigate to="/" replace />;
}

function Home() {
  const { user } = useAuth();
  return user?.role === "owner" ? <Overview /> : <StaffHome />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="sales/new" element={<NewSale />} />
          <Route path="invoices" element={<Invoices />} />
          <Route path="invoices/:invoiceNumber" element={<InvoiceDetail />} />
          <Route path="credit" element={<CustomerCredit />} />
          <Route path="credit/customers/:customerId" element={<CustomerCreditDetail />} />
          <Route path="customers/manage" element={<CustomerManagement />} />
          <Route path="products/manage" element={<OwnerOnly><ProductManagement /></OwnerOnly>} />
          <Route path="suppliers/manage" element={<OwnerOnly><SupplierManagement /></OwnerOnly>} />
          <Route path="sales" element={<OwnerOnly><Sales /></OwnerOnly>} />
          <Route path="products" element={<OwnerOnly><Products /></OwnerOnly>} />
          <Route path="inventory" element={<OwnerOnly><Inventory /></OwnerOnly>} />
          <Route path="customers" element={<OwnerOnly><Customers /></OwnerOnly>} />
          <Route path="suppliers" element={<OwnerOnly><Suppliers /></OwnerOnly>} />
          <Route path="reports" element={<OwnerOnly><Reports /></OwnerOnly>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}

import { BrowserRouter, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import Catalogue from "./pages/Catalogue";
import ProductDetail from "./pages/ProductDetail";
import Dealer from "./pages/Dealer";
import Contact from "./pages/Contact";
import NotFound from "./pages/NotFound";
import useScrollTop from "./hooks/useScrollTop";

import { AuthProvider } from "./auth/AuthContext";
import ProtectedRoute from "./auth/ProtectedRoute";
import { ROLES } from "./auth/roles";
import { ToastProvider } from "./components/ui/Toast";
import PublicLayout from "./layouts/PublicLayout";
import { DealerLayout, AdminLayout } from "./layouts/PortalLayouts";
import LoginPage from "./pages/portal/LoginPage";
import { DealerDashboard, AdminDashboard, Placeholder } from "./pages/portal/Dashboards";
import NewOrder from "./pages/portal/NewOrder";
import Orders from "./pages/portal/Orders";
import OrderDetail from "./pages/portal/OrderDetail";
import AdminOrders, { AdminDispatch } from "./pages/portal/AdminOrders";
import AdminOrderReview from "./pages/portal/AdminOrderReview";
import AdminProducts, { AdminProductForm } from "./pages/portal/AdminProducts";
import AdminDealers, { AdminDealerDetail } from "./pages/portal/AdminDealers";
import Billing, { InvoiceDetail } from "./pages/portal/Billing";
import { AdminBilling, AdminInvoices } from "./pages/portal/AdminBilling";
import Payments from "./pages/portal/Payments";
import AdminPayments from "./pages/portal/AdminPayments";

const ScrollToTop = () => {
  useScrollTop();
  return null;
};

const { SUPER_ADMIN: SA, ORDER_MANAGER: OM, CATALOG_MANAGER: CM, ACCOUNTS: AC, DISPATCH: DP } = ROLES;

function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <AuthProvider>
        <ToastProvider>
          <Routes>
            {/* Public website */}
            <Route element={<PublicLayout />}>
              <Route path="/" element={<Home />} />
              <Route path="/catalogue/:category" element={<Catalogue />} />
              <Route path="/product/:slug" element={<ProductDetail />} />
              <Route path="/dealer" element={<Dealer />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="*" element={<NotFound />} />
            </Route>

            {/* Direct password reset route */}
            <Route path="/reset-password" element={<LoginPage area="dealer" />} />

            {/* Dealer portal */}
            <Route path="/dealer-portal/login" element={<LoginPage area="dealer" />} />
            <Route
              path="/dealer-portal"
              element={
                <ProtectedRoute area="dealer">
                  <DealerLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<DealerDashboard />} />
              <Route path="orders" element={<Orders />} />
              <Route path="orders/new" element={<NewOrder />} />
              <Route path="orders/:id" element={<OrderDetail />} />
              <Route path="billing" element={<Billing />} />
              <Route path="invoices/:id" element={<InvoiceDetail />} />
              <Route path="payments" element={<Payments />} />
              <Route path="profile" element={<Placeholder title="Profile" phase={3} />} />
            </Route>

            {/* Admin portal */}
            <Route path="/admin/login" element={<LoginPage area="admin" />} />
            <Route
              path="/admin"
              element={
                <ProtectedRoute area="admin">
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminDashboard />} />
              <Route path="orders" element={<ProtectedRoute area="admin" roles={[SA, OM]}><AdminOrders /></ProtectedRoute>} />
              <Route path="orders/:id" element={<ProtectedRoute area="admin" roles={[SA, OM, DP]}><AdminOrderReview /></ProtectedRoute>} />
              <Route path="products" element={<ProtectedRoute area="admin" roles={[SA, CM]}><AdminProducts /></ProtectedRoute>} />
              <Route path="products/new" element={<ProtectedRoute area="admin" roles={[SA, CM]}><AdminProductForm /></ProtectedRoute>} />
              <Route path="products/:id/edit" element={<ProtectedRoute area="admin" roles={[SA, CM]}><AdminProductForm /></ProtectedRoute>} />
              <Route path="dealers" element={<ProtectedRoute area="admin" roles={[SA, OM, AC]}><AdminDealers /></ProtectedRoute>} />
              <Route path="dealers/:id" element={<ProtectedRoute area="admin" roles={[SA, OM, AC]}><AdminDealerDetail /></ProtectedRoute>} />
              <Route path="billing" element={<ProtectedRoute area="admin" roles={[SA, AC]}><AdminBilling /></ProtectedRoute>} />
              <Route path="invoices" element={<ProtectedRoute area="admin" roles={[SA, AC]}><AdminInvoices /></ProtectedRoute>} />
              <Route path="payments" element={<ProtectedRoute area="admin" roles={[SA, AC]}><AdminPayments /></ProtectedRoute>} />
              <Route path="dispatch" element={<ProtectedRoute area="admin" roles={[SA, DP]}><AdminDispatch /></ProtectedRoute>} />
              <Route path="reports" element={<ProtectedRoute area="admin" roles={[SA, AC]}><Placeholder title="Reports" phase={5} /></ProtectedRoute>} />
              <Route path="settings" element={<ProtectedRoute area="admin" roles={[SA]}><Placeholder title="Settings" phase={1} /></ProtectedRoute>} />
            </Route>
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
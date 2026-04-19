import { Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "./stores/auth";
import { Layout } from "./components/Layout";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { DashboardPage } from "./pages/DashboardPage";
import { CalendarPage } from "./pages/CalendarPage";
import { PosPage } from "./pages/PosPage";
import { ProductsPage } from "./pages/ProductsPage";
import { CustomersPage } from "./pages/CustomersPage";
import { StaffPage } from "./pages/StaffPage";
import { CheckoutPage } from "./pages/CheckoutPage";
import { PaymentAdminPage } from "./pages/PaymentAdminPage";
import { PublicSalonHomePage } from "./pages/public/PublicSalonHomePage";
import { PublicServicesPage } from "./pages/public/PublicServicesPage";
import { PublicBookingPage } from "./pages/public/PublicBookingPage";
import { AIInsightsPage } from "./pages/AIInsightsPage";

function Protected({ children }: { children: React.ReactNode }) {
  const token = useAuthStore((s) => s.accessToken);
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      {/* Public storefront (prefix avoids clashing with /calendar, /pos, …) */}
      <Route path="/salon/:salonSlug" element={<PublicSalonHomePage />} />
      <Route path="/salon/:salonSlug/services" element={<PublicServicesPage />} />
      <Route path="/salon/:salonSlug/booking" element={<PublicBookingPage />} />
      <Route
        path="/"
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="pos" element={<PosPage />} />
        <Route path="products" element={<ProductsPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="checkout" element={<CheckoutPage />} />
        <Route path="payments-admin" element={<PaymentAdminPage />} />
        <Route path="ai-insights" element={<AIInsightsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

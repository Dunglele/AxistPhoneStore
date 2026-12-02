import { Component, lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { recoverPageLoad } from './components/PageLoadRecovery';
import { AuthProvider } from './features/auth/AuthContext';
import { CartProvider } from './features/cart/CartContext';
import { SeoProvider, SeoRedirectHandler } from './features/seo/SeoContext';
import { WebsiteLayout } from './layout/WebsiteLayout';
import { Home } from './pages/website/Home';
import { Catalog } from './pages/website/Catalog';
import { ProductDetail } from './pages/website/ProductDetail';
import { DesignSystemShowcase } from './pages/website/DesignSystemShowcase';
import { About } from './pages/website/About';
import { Contact } from './pages/website/Contact';
import { PageSkeleton } from './components/store/FeedbackStates';

const AuthenticatedDashboard = lazy(() =>
  import('./layout/AuthenticatedDashboard')
    .then((m) => ({ default: m.AuthenticatedDashboard }))
    .catch(recoverPageLoad),
);
const Account = lazy(() =>
  import('./pages/auth/Account').then((m) => ({ default: m.Account })).catch(recoverPageLoad),
);

// Public / Customer P1 (UI16)
const CartCheckoutPage = lazy(() =>
  import('./pages/website/CartCheckoutPage')
    .then((m) => ({ default: m.CartCheckoutPage }))
    .catch(recoverPageLoad),
);
const AccountCenterPage = lazy(() =>
  import('./pages/website/AccountCenterPage')
    .then((m) => ({ default: m.AccountCenterPage }))
    .catch(recoverPageLoad),
);

// Dashboard G3 (UI04–UI09, UI20-users)
const Overview = lazy(() =>
  import('./pages/dashboard/Overview').then((m) => ({ default: m.Overview })).catch(recoverPageLoad),
);
const CategoriesPage = lazy(() =>
  import('./pages/dashboard/CategoriesPage')
    .then((m) => ({ default: m.CategoriesPage }))
    .catch(recoverPageLoad),
);
const ProductsPage = lazy(() =>
  import('./pages/dashboard/ProductsPage')
    .then((m) => ({ default: m.ProductsPage }))
    .catch(recoverPageLoad),
);
const InventoryPage = lazy(() =>
  import('./pages/dashboard/InventoryPage')
    .then((m) => ({ default: m.InventoryPage }))
    .catch(recoverPageLoad),
);
const DeviceDetailPage = lazy(() =>
  import('./pages/dashboard/DeviceDetailPage')
    .then((m) => ({ default: m.DeviceDetailPage }))
    .catch(recoverPageLoad),
);
const SuppliersPage = lazy(() =>
  import('./pages/dashboard/SuppliersPage')
    .then((m) => ({ default: m.SuppliersPage }))
    .catch(recoverPageLoad),
);
const PurchasesPage = lazy(() =>
  import('./pages/dashboard/PurchasesPage')
    .then((m) => ({ default: m.PurchasesPage }))
    .catch(recoverPageLoad),
);
const ReceiptsPage = lazy(() =>
  import('./pages/dashboard/ReceiptsPage')
    .then((m) => ({ default: m.ReceiptsPage }))
    .catch(recoverPageLoad),
);
const UsersPage = lazy(() =>
  import('./pages/dashboard/UsersPage')
    .then((m) => ({ default: m.UsersPage }))
    .catch(recoverPageLoad),
);

// Dashboard G4 & G8 (UI10–UI20)
const PosPage = lazy(() =>
  import('./pages/dashboard/PosPage').then((m) => ({ default: m.PosPage })).catch(recoverPageLoad),
);
const OrdersPage = lazy(() =>
  import('./pages/dashboard/OrdersPage')
    .then((m) => ({ default: m.OrdersPage }))
    .catch(recoverPageLoad),
);
const OrderDetailPage = lazy(() =>
  import('./pages/dashboard/OrderDetailPage')
    .then((m) => ({ default: m.OrderDetailPage }))
    .catch(recoverPageLoad),
);
const CustomersPage = lazy(() =>
  import('./pages/dashboard/CustomersPage')
    .then((m) => ({ default: m.CustomersPage }))
    .catch(recoverPageLoad),
);
const WarrantiesPage = lazy(() =>
  import('./pages/dashboard/WarrantiesPage')
    .then((m) => ({ default: m.WarrantiesPage }))
    .catch(recoverPageLoad),
);
const TradeInsPage = lazy(() =>
  import('./pages/dashboard/TradeInsPage')
    .then((m) => ({ default: m.TradeInsPage }))
    .catch(recoverPageLoad),
);
const ReportsPage = lazy(() =>
  import('./pages/dashboard/ReportsPage')
    .then((m) => ({ default: m.ReportsPage }))
    .catch(recoverPageLoad),
);
const ReturnsPage = lazy(() =>
  import('./pages/dashboard/ReturnsPage')
    .then((m) => ({ default: m.ReturnsPage }))
    .catch(recoverPageLoad),
);
const ShipmentsPage = lazy(() =>
  import('./pages/dashboard/ShipmentsPage')
    .then((m) => ({ default: m.ShipmentsPage }))
    .catch(recoverPageLoad),
);
const StockCountsPage = lazy(() =>
  import('./pages/dashboard/StockCountsPage')
    .then((m) => ({ default: m.StockCountsPage }))
    .catch(recoverPageLoad),
);
const ShiftsPage = lazy(() =>
  import('./pages/dashboard/ShiftsPage')
    .then((m) => ({ default: m.ShiftsPage }))
    .catch(recoverPageLoad),
);
const PromotionsPage = lazy(() =>
  import('./pages/dashboard/PromotionsPage')
    .then((m) => ({ default: m.PromotionsPage }))
    .catch(recoverPageLoad),
);
const Settings = lazy(() =>
  import('./pages/dashboard/Settings').then((m) => ({ default: m.Settings })).catch(recoverPageLoad),
);
const AuditLogsPage = lazy(() =>
  import('./pages/dashboard/AuditLogsPage')
    .then((m) => ({ default: m.AuditLogsPage }))
    .catch(recoverPageLoad),
);
const StorefrontSettingsPage = lazy(() =>
  import('./pages/dashboard/StorefrontSettingsPage')
    .then((m) => ({ default: m.StorefrontSettingsPage }))
    .catch(recoverPageLoad),
);
const SeoPluginPage = lazy(() =>
  import('./pages/dashboard/SeoPluginPage')
    .then((m) => ({ default: m.SeoPluginPage }))
    .catch(recoverPageLoad),
);

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen flex items-center justify-center bg-[#f5f5f7] p-6">
          <div className="max-w-md w-full rounded-[28px] bg-white p-8 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] text-center space-y-4">
            <h1 className="text-2xl font-semibold text-[#1d1d1f]">Đã xảy ra lỗi hiển thị</h1>
            <p className="text-sm text-[#6e6e73]">{this.state.errorMessage || 'Vui lòng tải lại trang.'}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center rounded-full bg-[#0071e3] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0076df]"
            >
              Tải lại trang
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

function NotFoundPage() {
  return (
    <main className="min-h-[70vh] flex items-center justify-center bg-[#f5f5f7] p-6">
      <div className="max-w-md w-full rounded-[28px] bg-white p-8 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] text-center space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#b64400]">404</p>
        <h1 className="text-2xl font-semibold text-[#1d1d1f]">Không tìm thấy trang yêu cầu</h1>
        <p className="text-sm text-[#6e6e73]">
          Đường dẫn không tồn tại hoặc đã được thay đổi trong hệ thống AxistPhoneStore.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-full bg-[#0071e3] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0076df]"
          >
            Về Cửa Hàng
          </Link>
          <Link
            to="/dashboard"
            className="inline-flex items-center justify-center rounded-full border border-[#1d1d1f] px-5 py-2.5 text-sm font-medium text-[#1d1d1f] hover:bg-[#1d1d1f] hover:text-white"
          >
            Vào Quản Trị
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <CartProvider>
          <SeoProvider>
            <BrowserRouter>
              <SeoRedirectHandler />
              <Toaster position="top-right" richColors closeButton />
            <Suspense fallback={<PageSkeleton variant="home" />}>
              <Routes>
                {/* Public Storefront Routes (UI01–UI03, UI16, G1.5) */}
                <Route path="/" element={<WebsiteLayout />}>
                  <Route index element={<Home />} />
                  <Route path="products" element={<Catalog />} />
                  <Route path="products/:id" element={<ProductDetail />} />
                  <Route path="cart" element={<CartCheckoutPage />} />
                  <Route path="checkout" element={<CartCheckoutPage />} />
                  <Route path="account" element={<AccountCenterPage defaultTab="overview" />} />
                  <Route path="account/orders" element={<AccountCenterPage defaultTab="orders" />} />
                  <Route path="design-system" element={<DesignSystemShowcase />} />
                  <Route path="about" element={<About />} />
                  <Route path="contact" element={<Contact />} />
                </Route>

              {/* Auth Routes (UI04) */}
              <Route path="/login" element={<Account key="login" mode="login" />} />
              <Route path="/signup" element={<Account key="signup" mode="signup" />} />

              {/* Dashboard Operational Routes (UI04–UI20) */}
              <Route path="/dashboard" element={<AuthenticatedDashboard />}>
                <Route index element={<Overview />} />
                <Route path="categories" element={<CategoriesPage />} />
                <Route path="products" element={<ProductsPage />} />
                <Route path="inventory" element={<InventoryPage />} />
                <Route path="devices/:id" element={<DeviceDetailPage />} />
                <Route path="suppliers" element={<SuppliersPage />} />
                <Route path="purchases" element={<PurchasesPage />} />
                <Route path="receipts" element={<ReceiptsPage />} />
                <Route path="pos" element={<PosPage />} />
                <Route path="orders" element={<OrdersPage />} />
                <Route path="orders/:id" element={<OrderDetailPage />} />
                <Route path="customers" element={<CustomersPage />} />
                <Route path="warranties" element={<WarrantiesPage />} />
                <Route path="trade-ins" element={<TradeInsPage />} />
                <Route path="returns" element={<ReturnsPage />} />
                <Route path="refunds" element={<ReturnsPage />} />
                <Route path="shipments" element={<ShipmentsPage />} />
                <Route path="stock-counts" element={<StockCountsPage />} />
                <Route path="shifts" element={<ShiftsPage />} />
                <Route path="promotions" element={<PromotionsPage />} />
                <Route path="reports" element={<ReportsPage />} />
                <Route path="users" element={<UsersPage />} />
                <Route path="members" element={<UsersPage />} />
                <Route path="audit-logs" element={<AuditLogsPage />} />
                <Route path="storefront" element={<StorefrontSettingsPage />} />
                <Route path="seo" element={<SeoPluginPage />} />
                <Route path="settings" element={<Settings />} />
              </Route>

              <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
            </BrowserRouter>
          </SeoProvider>
        </CartProvider>
      </AuthProvider>
    </AppErrorBoundary>
  );
}

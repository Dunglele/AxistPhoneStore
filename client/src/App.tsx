import { lazy, Suspense } from 'react';
import { recoverPageLoad } from './components/PageLoadRecovery';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { WebsiteLayout } from './layout/WebsiteLayout';
import { Home } from './pages/website/Home';
import { About } from './pages/website/About';
import { Contact } from './pages/website/Contact';
import { ToastContainer } from 'react-toastify';

const AuthenticatedDashboard = lazy(() => import('./layout/AuthenticatedDashboard').then(module => ({ default: module.AuthenticatedDashboard })).catch(recoverPageLoad));

const Overview = lazy(() => import('./pages/dashboard/Overview').then(module => ({ default: module.Overview })).catch(recoverPageLoad));

const Members = lazy(() => import('./pages/dashboard/Members').then(module => ({ default: module.Members })).catch(recoverPageLoad));

const Settings = lazy(() => import('./pages/dashboard/Settings').then(module => ({ default: module.Settings })).catch(recoverPageLoad));

const Account = lazy(() => import('./pages/auth/Account').then(module => ({ default: module.Account })).catch(recoverPageLoad));

export default function App() {
  return (
    <BrowserRouter>
      <ToastContainer position="top-right" autoClose={3000} />
      <Suspense fallback={<p role="status">Loading page…</p>}>
        <Routes>
          {/* Public Website Routes */}
          <Route path="/" element={<WebsiteLayout />}>
            <Route index element={<Home />} />
            <Route path="about" element={<About />} />
            <Route path="contact" element={<Contact />} />
          </Route>

          {/* Dashboard Admin Routes */}
          <Route path="/login" element={<Account key="login" mode="login" />} />
          <Route path="/signup" element={<Account key="signup" mode="signup" />} />
          <Route path="/dashboard" element={<AuthenticatedDashboard />}>
            <Route index element={<Overview />} />
            <Route path="settings" element={<Settings />} />
            <Route path="members" element={<Members />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

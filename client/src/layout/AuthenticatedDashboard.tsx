import { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { DashboardLayout } from './DashboardLayout';
import { api, errorMessage } from '../api/client';

export function AuthenticatedDashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState<{ name: string; email: string; role: string } | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/auth/me', { signal: controller.signal })
      .then(({ data }) => setUser(data.user))
      .catch(err => {
        if (controller.signal.aborted) return;
        if (axios.isAxiosError(err) && err.response?.status === 401) navigate('/login', { replace: true });
        else setError(errorMessage(err));
      });
    return () => controller.abort();
  }, [navigate, attempt]);
  async function logout() {
    try { await api.post('/auth/logout'); navigate('/login', { replace: true }); }
    catch (err) { setError(errorMessage(err)); }
  }
  if (error) return <main className="p-8"><p role="alert">{error}</p><button onClick={() => { setError(''); retry(attempt + 1); }}>Try again</button></main>;
  if (!user) return <main className="p-8" role="status">Checking your session…</main>;
  return <DashboardLayout user={user} onLogout={logout} />;
}

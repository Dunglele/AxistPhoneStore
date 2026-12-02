import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthForm } from '../../components/auth/AuthForm';
import { api, errorMessage } from '../../api/client';

export function Account({ mode }: { mode: 'login' | 'signup' }) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(fields: { name?: string; email: string; password: string }) {
    setError(''); setPending(true);
    try { await api.post('/auth/' + mode, fields); navigate('/dashboard', { replace: true }); }
    catch (err) { setError(errorMessage(err)); }
    finally { setPending(false); }
  }
  return <AuthForm mode={mode} pending={pending} error={error} onSubmit={submit} />;
}

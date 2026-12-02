import { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../api/client';
type Member = { _id: string; name: string; email: string; role: string };

export function Members() {
  const navigate = useNavigate();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/users', { signal: controller.signal })
      .then(({ data }) => setMembers(data.data))
      .catch(err => {
        if (controller.signal.aborted) return;
        if (axios.isAxiosError(err) && err.response?.status === 401) navigate('/login', { replace: true });
        else setError(errorMessage(err));
      });
    return () => controller.abort();
  }, [navigate, attempt]);
  return <section className="space-y-4 p-4">
    <h1 className="text-2xl font-bold">Members</h1>
    {error ? <div><p role="alert">{error}</p><button onClick={() => { setError(''); setAttempt(attempt + 1); }}>Retry</button></div>
      : members === null ? <p role="status">Loading members…</p>
      : members.length === 0 ? <p>No members found.</p>
      : <div className="overflow-x-auto"><table className="w-full text-left"><caption>Up to 50 most recent members</caption>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
        <tbody>{members.map(member => <tr key={member._id}>
          <td>{member.name}</td><td>{member.email}</td><td>{member.role}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}

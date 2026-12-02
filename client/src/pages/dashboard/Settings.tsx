import { useOutletContext } from 'react-router-dom';

export function Settings() {
  const { user } = useOutletContext<{ user: { name: string; email: string; role: string } }>();
  return <section className="space-y-4 p-4"><h2 className="text-2xl font-bold">Settings</h2>
    <h3>Account details</h3>
    <dl><dt>Name</dt><dd>{user.name}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Role</dt><dd>{user.role}</dd></dl>
  </section>;
}

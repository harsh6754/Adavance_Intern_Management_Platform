'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasPermission, hasMinRole } from '@/lib/permissions';

interface Intern {
  id: string;
  intern_id: string;
  first_name: string;
  last_name: string;
  team_name: string;
  department_name: string;
  status: string;
  internship_cycle: string;
  user_id: string;
  is_active: boolean;
}

interface Team { id: string; name: string; department_id: string; }
interface Department { id: string; name: string; }
interface UserOption { id: string; first_name: string; last_name: string; role: string; email: string; }

export default function InternsPage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const { user } = useAuth();
  const normalizedRole = (user?.role || '').toUpperCase();
  const canManageAccountStatus = hasPermission(user, 'MANAGE_ACCOUNT_STATUS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const [interns, setInterns] = useState<Intern[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [credentials, setCredentials] = useState<{ internId: string; temporaryPassword: string; portalUrl: string } | null>(null);
  const [form, setForm] = useState({ firstName: '', lastName: '', teamId: '', departmentId: '', internshipCycle: '2026-Q1', vpUserId: '', directorUserId: '', managerUserId: '', teamLeadUserId: '' });
  const [processingId, setProcessingId] = useState<string | null>(null);

  const load = () => {
    apiClient.get<Intern[]>(`/${params.domain}/interns`).then(setInterns).catch(() => {});
    apiClient.get<Team[]>(`/${params.domain}/teams`).then(setTeams).catch(() => {});
    apiClient.get<Department[]>(`/${params.domain}/departments`).then(setDepartments).catch(() => {});
    apiClient.get<UserOption[]>(`/${params.domain}/users`).then(setUsers).catch(() => {});
  };

  useEffect(() => { load(); }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        vpUserId: form.vpUserId || null,
        directorUserId: form.directorUserId || null,
        managerUserId: form.managerUserId || null,
        teamLeadUserId: form.teamLeadUserId || null,
      };
      const data = await apiClient.post<{ credentials: typeof credentials }>(`/${params.domain}/interns`, payload);
      setCredentials(data.credentials);
      setShowForm(false);
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleAccountToggle = async (userId: string, isActive: boolean) => {
    try {
      setProcessingId(userId);
      await apiClient.patch(`/${params.domain}/users/${userId}/status`, { isActive });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update account status');
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteAccount = async (userId: string) => {
    if (!window.confirm('Delete this intern account?')) return;
    try {
      setProcessingId(userId);
      await apiClient.delete(`/${params.domain}/users/${userId}`);
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete account');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold">Intern Management</h2>
        <button onClick={() => setShowForm(true)} className="btn-primary">+ Create Intern</button>
      </div>

      {credentials && (
        <div className="card mb-6 bg-green-50 border-green-200">
          <h3 className="font-semibold text-green-800 mb-2">Credentials Generated</h3>
          <p><strong>Intern ID:</strong> {credentials.internId}</p>
          <p><strong>Password:</strong> {credentials.temporaryPassword}</p>
          <p><strong>Portal:</strong> {credentials.portalUrl}</p>
          <button onClick={() => setCredentials(null)} className="text-sm text-green-700 mt-2">Dismiss</button>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-6 space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <input className="input-field" placeholder="First Name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
            <input className="input-field" placeholder="Last Name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
            <select className="input-field" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} required>
              <option value="">Select Department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select className="input-field" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} required>
              <option value="">Select Team</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input className="input-field" placeholder="Internship Cycle" value={form.internshipCycle} onChange={(e) => setForm({ ...form, internshipCycle: e.target.value })} />
            <select className="input-field" value={form.managerUserId} onChange={(e) => setForm({ ...form, managerUserId: e.target.value })}>
              <option value="">Assign Manager (optional)</option>
              {users.filter((u) => u.role === 'MANAGER').map((u) => <option key={u.id} value={u.id}>{u.first_name} {u.last_name}</option>)}
            </select>
            <select className="input-field" value={form.teamLeadUserId} onChange={(e) => setForm({ ...form, teamLeadUserId: e.target.value })}>
              <option value="">Assign Team Lead (optional)</option>
              {users.filter((u) => u.role === 'TEAM_LEAD').map((u) => <option key={u.id} value={u.id}>{u.first_name} {u.last_name}</option>)}
            </select>
          </div>
          <div className="flex gap-3">
            <button type="submit" className="btn-primary">Generate Credentials</button>
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
          </div>
        </form>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="pb-3 pr-4">Intern ID</th>
              <th className="pb-3 pr-4">Name</th>
              <th className="pb-3 pr-4">Department</th>
              <th className="pb-3 pr-4">Team</th>
              <th className="pb-3 pr-4">Cycle</th>
              <th className="pb-3">Status</th>
              {canManageAccountStatus && <th className="pb-3">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {interns.map((i) => (
              <tr key={i.id} className="border-b last:border-0">
                <td className="py-3 pr-4 font-mono text-brand-600">{i.intern_id}</td>
                <td className="py-3 pr-4">{i.first_name} {i.last_name}</td>
                <td className="py-3 pr-4">{i.department_name}</td>
                <td className="py-3 pr-4">{i.team_name}</td>
                <td className="py-3 pr-4">{i.internship_cycle}</td>
                <td className="py-3"><span className="px-2 py-1 bg-green-100 text-green-700 rounded text-xs">{i.status}</span></td>
                {canManageAccountStatus && (
                  <td className="py-3">
                    <div className="flex gap-2">
                      <button onClick={() => handleAccountToggle(i.user_id, !i.is_active)} className="btn-secondary" disabled={processingId === i.user_id}>
                        {i.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => handleDeleteAccount(i.user_id)} className="btn-secondary" disabled={processingId === i.user_id}>
                        Delete
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {interns.length === 0 && <p className="text-gray-500 text-center py-8">No interns yet</p>}
      </div>
    </DashboardLayout>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasPermission, hasMinRole } from '@/lib/permissions';
import { confirmAction, showMessage } from '@/lib/swal';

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
interface UserOption { id: string; first_name: string; last_name: string; role: string; email: string; is_active: boolean; }

const DEFAULT_LEAVE_OPTIONS = [
  { code: 'SICK', name: 'Sick Leave', defaultDays: 10 },
  { code: 'CASUAL', name: 'Casual Leave', defaultDays: 5 },
  { code: 'WFH', name: 'Work From Home', defaultDays: 10 },
  { code: 'FLEXI', name: 'Flexi Leave', defaultDays: 5 },
  { code: 'PAID', name: 'Paid Leave', defaultDays: 12 },
];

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
  const [credentials, setCredentials] = useState<{ internId: string; temporaryPassword: string; portalUrl: string; emailSent: boolean } | null>(null);
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', teamId: '', departmentId: '', internshipCycle: '2026-Q1', reportsToUserId: '' });
  const [leaveConfig, setLeaveConfig] = useState(
    DEFAULT_LEAVE_OPTIONS.map((option) => ({
      code: option.code,
      name: option.name,
      enabled: true,
      allocatedDays: option.defaultDays,
    }))
  );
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
        reportsToUserId: form.reportsToUserId || null,
        leaveConfig: leaveConfig.map((item) => ({
          code: item.code,
          enabled: item.enabled,
          allocatedDays: Number(item.allocatedDays || 0),
        })),
      };
      const data = await apiClient.post<{ credentials: NonNullable<typeof credentials> }>(`/${params.domain}/interns`, payload);
      setCredentials(data.credentials);
      setShowForm(false);
      setLeaveConfig(DEFAULT_LEAVE_OPTIONS.map((option) => ({
        code: option.code,
        name: option.name,
        enabled: true,
        allocatedDays: option.defaultDays,
      })));
      load();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleAccountToggle = async (userId: string, isActive: boolean) => {
    try {
      setProcessingId(userId);
      await apiClient.patch(`/${params.domain}/users/${userId}/status`, { isActive });
      await load();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Failed to update account status');
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteAccount = async (userId: string) => {
    if (!(await confirmAction('Delete this intern account?', { confirmText: 'Delete account' }))) return;
    try {
      setProcessingId(userId);
      await apiClient.delete(`/${params.domain}/users/${userId}`);
      await load();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Failed to delete account');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-600">Talent program</p>
          <h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Interns</h2>
          <p className="mt-1 text-sm text-slate-500">Manage intern profiles, reporting lines, leave, and account access.</p>
        </div>
        <button onClick={() => setShowForm(true)} className="btn-primary">+ Create Intern</button>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card border-l-4 border-l-emerald-500 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total interns</p><p className="mt-1 text-2xl font-bold text-slate-900">{interns.length}</p></div>
        <div className="card border-l-4 border-l-blue-500 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Active accounts</p><p className="mt-1 text-2xl font-bold text-slate-900">{interns.filter((intern) => intern.is_active).length}</p></div>
        <div className="card border-l-4 border-l-violet-500 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current cycle</p><p className="mt-1 text-2xl font-bold text-slate-900">{form.internshipCycle}</p></div>
      </div>

      {credentials && (
        <div className="card mb-6 bg-green-50 border-green-200">
          <h3 className="font-semibold text-green-800 mb-2">Credentials Generated</h3>
          <p><strong>Intern ID:</strong> {credentials.internId}</p>
          <p><strong>Password:</strong> {credentials.temporaryPassword}</p>
          <p><strong>Portal:</strong> {credentials.portalUrl}</p>
          <p><strong>Email status:</strong> {credentials.emailSent ? 'Credentials emailed to intern' : 'Email could not be sent; share credentials securely'}</p>
          <button onClick={() => setCredentials(null)} className="text-sm text-green-700 mt-2">Dismiss</button>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-6 space-y-4">
          <div className="border-b border-slate-200 pb-4"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-600">New profile</p><h3 className="mt-1 text-xl font-bold text-slate-900">Create intern account</h3><p className="mt-1 text-sm text-slate-500">Set the intern&apos;s placement and leave allowance before generating credentials.</p></div>
          <div className="grid md:grid-cols-2 gap-4">
            <label className="block text-sm font-medium text-slate-700">Email Address<input className="input-field mt-1" type="email" placeholder="intern@company.com" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            <input className="input-field" placeholder="First Name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
            <input className="input-field" placeholder="Last Name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
            <select className="input-field" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })} required>
              <option value="">Select Department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select className="input-field" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} disabled={!form.departmentId} required>
              <option value="">Select Team</option>
              {teams.filter((team) => team.department_id === form.departmentId).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
            <input className="input-field" placeholder="Internship Cycle" value={form.internshipCycle} onChange={(e) => setForm({ ...form, internshipCycle: e.target.value })} />
            <select className="input-field" value={form.reportsToUserId} onChange={(e) => setForm({ ...form, reportsToUserId: e.target.value })} required>
              <option value="">Select Direct Manager</option>
              {users.filter((u) => u.is_active && !['INTERN', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(u.role.toUpperCase())).map((u) => <option key={u.id} value={u.id}>{u.first_name} {u.last_name} ({u.role})</option>)}
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="font-semibold mb-3">Leave Configuration</h3>
            <div className="grid md:grid-cols-2 gap-3">
              {leaveConfig.map((item) => (
                <div key={item.code} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => setLeaveConfig((current) => current.map((entry) => entry.code === item.code ? { ...entry, enabled: e.target.checked } : entry))}
                    className="h-4 w-4"
                  />
                  <div className="flex-1">
                    <p className="font-medium text-sm">{item.name}</p>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={item.allocatedDays}
                    disabled={!item.enabled}
                    onChange={(e) => setLeaveConfig((current) => current.map((entry) => entry.code === item.code ? { ...entry, allocatedDays: Number(e.target.value) || 0 } : entry))}
                    className="w-24 rounded border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-100"
                  />
                  <span className="text-xs text-slate-500">days</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-3">
            <button type="submit" className="btn-primary">Generate Credentials</button>
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
          </div>
        </form>
      )}

      <div className="card overflow-x-auto">
        <div className="mb-4 flex items-center justify-between"><div><h3 className="text-lg font-bold text-slate-900">Intern directory</h3><p className="text-sm text-slate-500">Placement and account status at a glance.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{interns.length} profiles</span></div>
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
                <td className="py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${i.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{i.is_active ? 'Active' : 'Inactive'}</span><span className="ml-2 text-xs text-slate-400">{i.status}</span></td>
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

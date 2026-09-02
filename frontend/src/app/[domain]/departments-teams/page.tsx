'use client';

import { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasMinRole, hasPermission } from '@/lib/permissions';
import { Building2, Users, Plus, Network } from 'lucide-react';

interface Department { id: string; name: string; description?: string | null; head_name?: string | null; }
interface Team { id: string; name: string; description?: string | null; department_id: string; department_name?: string; lead_name?: string | null; }
interface UserOption { id: string; first_name: string; last_name: string; role: string; }

export default function DepartmentsTeamsPage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const { user } = useAuth();
  const normalizedRole = (user?.role || '').toUpperCase();
  const canManageDepartments = hasPermission(user, 'MANAGE_DEPARTMENTS') || hasMinRole(normalizedRole, 'SUPER_ADMIN');
  const canManageTeams = hasPermission(user, 'MANAGE_TEAMS') || hasMinRole(normalizedRole, 'SUPER_ADMIN');

  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [departmentForm, setDepartmentForm] = useState({ name: '', description: '', headUserId: '' });
  const [teamForm, setTeamForm] = useState({ name: '', departmentId: '', leadUserId: '', description: '' });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [deptData, teamData, userData] = await Promise.all([
        apiClient.get<Department[]>(`/${params.domain}/departments`),
        apiClient.get<Team[]>(`/${params.domain}/teams`),
        apiClient.get<UserOption[]>(`/${params.domain}/users`),
      ]);
      setDepartments(deptData);
      setTeams(teamData);
      setUsers(userData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load data');
    }
  };

  useEffect(() => { loadData(); }, [params.domain]);

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    setError(null);
    try {
      await apiClient.post(`/${params.domain}/departments`, {
        ...departmentForm,
        headUserId: departmentForm.headUserId || null,
      });
      setDepartmentForm({ name: '', description: '', headUserId: '' });
      await loadData();
      setMessage('Department created successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create department');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    setError(null);
    try {
      await apiClient.post(`/${params.domain}/teams`, {
        ...teamForm,
        leadUserId: teamForm.leadUserId || null,
      });
      setTeamForm({ name: '', departmentId: '', leadUserId: '', description: '' });
      await loadData();
      setMessage('Team created successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create team');
    } finally {
      setLoading(false);
    }
  };

  const canAccess = useMemo(() => canManageDepartments || canManageTeams, [canManageDepartments, canManageTeams]);

  if (!canAccess) {
    return (
      <DashboardLayout domain={params.domain}>
        <div className="card">You do not have permission to manage departments or teams.</div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mb-6">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-600">Organization</p>
        <h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Departments & Teams</h2>
        <p className="mt-2 max-w-2xl text-sm text-slate-500">Build a clear operating structure for your company, assign owners, and keep every team connected.</p>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card flex items-center gap-4 border-l-4 border-l-blue-500 p-4"><div className="rounded-xl bg-blue-50 p-3 text-blue-600"><Building2 className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Departments</p><p className="text-2xl font-bold text-slate-900">{departments.length}</p></div></div>
        <div className="card flex items-center gap-4 border-l-4 border-l-emerald-500 p-4"><div className="rounded-xl bg-emerald-50 p-3 text-emerald-600"><Network className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Teams</p><p className="text-2xl font-bold text-slate-900">{teams.length}</p></div></div>
        <div className="card flex items-center gap-4 border-l-4 border-l-amber-500 p-4"><div className="rounded-xl bg-amber-50 p-3 text-amber-600"><Users className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Available owners</p><p className="text-2xl font-bold text-slate-900">{users.length}</p></div></div>
      </div>

      {message && <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <div className="grid gap-6 xl:grid-cols-2">
        {canManageDepartments && (
          <form onSubmit={handleCreateDepartment} className="card space-y-4">
            <div className="flex items-center gap-3"><div className="rounded-xl bg-blue-50 p-2.5 text-blue-600"><Plus className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Create Department</h3><p className="text-xs text-slate-500">Define a new area of responsibility.</p></div></div>
            <input className="input-field" placeholder="Department name" value={departmentForm.name} onChange={(e) => setDepartmentForm({ ...departmentForm, name: e.target.value })} required />
            <textarea className="input-field" rows={3} placeholder="Description" value={departmentForm.description} onChange={(e) => setDepartmentForm({ ...departmentForm, description: e.target.value })} />
            <select className="input-field" value={departmentForm.headUserId} onChange={(e) => setDepartmentForm({ ...departmentForm, headUserId: e.target.value })}>
              <option value="">Assign department head (optional)</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>{user.first_name} {user.last_name} ({user.role})</option>
              ))}
            </select>
            <button type="submit" className="btn-primary" disabled={loading}>{loading ? 'Creating...' : 'Create Department'}</button>
          </form>
        )}

        {canManageTeams && (
          <form onSubmit={handleCreateTeam} className="card space-y-4">
            <div className="flex items-center gap-3"><div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-600"><Plus className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Create Team</h3><p className="text-xs text-slate-500">Place a focused group inside a department.</p></div></div>
            <input className="input-field" placeholder="Team name" value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} required />
            <select className="input-field" value={teamForm.departmentId} onChange={(e) => setTeamForm({ ...teamForm, departmentId: e.target.value })} required>
              <option value="">Select department</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>{department.name}</option>
              ))}
            </select>
            <select className="input-field" value={teamForm.leadUserId} onChange={(e) => setTeamForm({ ...teamForm, leadUserId: e.target.value })}>
              <option value="">Assign team lead (optional)</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>{user.first_name} {user.last_name} ({user.role})</option>
              ))}
            </select>
            <textarea className="input-field" rows={3} placeholder="Description" value={teamForm.description} onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })} />
            <button type="submit" className="btn-primary" disabled={loading}>{loading ? 'Creating...' : 'Create Team'}</button>
          </form>
        )}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {canManageDepartments && (
          <div className="card">
            <div className="mb-4 flex items-center justify-between"><div><h3 className="text-lg font-semibold text-slate-900">Departments</h3><p className="text-xs text-slate-500">Company-wide ownership areas</p></div><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{departments.length} total</span></div>
            <div className="space-y-3">
              {departments.map((department) => (
                <div key={department.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 transition hover:border-blue-200 hover:bg-blue-50/30">
                  <p className="font-semibold text-slate-800">{department.name}</p>
                  {department.description && <p className="text-sm text-slate-600">{department.description}</p>}
                  {department.head_name && <p className="text-xs text-slate-500">Head: {department.head_name}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {canManageTeams && (
          <div className="card">
            <div className="mb-4 flex items-center justify-between"><div><h3 className="text-lg font-semibold text-slate-900">Teams</h3><p className="text-xs text-slate-500">Delivery groups and leads</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">{teams.length} total</span></div>
            <div className="space-y-3">
              {teams.map((team) => (
                <div key={team.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 transition hover:border-emerald-200 hover:bg-emerald-50/30">
                  <p className="font-semibold text-slate-800">{team.name}</p>
                  <p className="text-sm text-slate-600">{team.department_name || 'Department'}{team.description ? ` • ${team.description}` : ''}</p>
                  {team.lead_name && <p className="text-xs text-slate-500">Lead: {team.lead_name}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

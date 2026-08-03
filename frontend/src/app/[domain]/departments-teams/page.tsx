'use client';

import { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasMinRole, hasPermission } from '@/lib/permissions';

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
        <h2 className="text-2xl font-bold">Departments & Teams</h2>
        <p className="mt-1 text-sm text-slate-600">Create and organize company departments and teams from the portal.</p>
      </div>

      {message && <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <div className="grid gap-6 xl:grid-cols-2">
        {canManageDepartments && (
          <form onSubmit={handleCreateDepartment} className="card space-y-4">
            <h3 className="text-lg font-semibold">Create Department</h3>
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
            <h3 className="text-lg font-semibold">Create Team</h3>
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
            <h3 className="mb-4 text-lg font-semibold">Departments</h3>
            <div className="space-y-3">
              {departments.map((department) => (
                <div key={department.id} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-medium">{department.name}</p>
                  {department.description && <p className="text-sm text-slate-600">{department.description}</p>}
                  {department.head_name && <p className="text-xs text-slate-500">Head: {department.head_name}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {canManageTeams && (
          <div className="card">
            <h3 className="mb-4 text-lg font-semibold">Teams</h3>
            <div className="space-y-3">
              {teams.map((team) => (
                <div key={team.id} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-medium">{team.name}</p>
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

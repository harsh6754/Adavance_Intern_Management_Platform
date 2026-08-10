'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasMinRole, hasPermission } from '@/lib/permissions';

const PERMISSIONS = ['MANAGE_USERS', 'MANAGE_DEPARTMENTS', 'MANAGE_TEAMS', 'MANAGE_INTERNS', 'MANAGE_TASKS', 'ISSUE_CERTIFICATES', 'APPROVE_ATTENDANCE', 'VIEW_REPORTS', 'CONDUCT_ONLINE_SESSION', 'CREATE_ONLINE_SESSION', 'SCHEDULE_ONLINE_SESSION', 'VIEW_ONLINE_SESSION', 'EDIT_ONLINE_SESSION', 'CANCEL_ONLINE_SESSION', 'START_ONLINE_SESSION', 'JOIN_ONLINE_SESSION', 'MANAGE_ONLINE_SESSION_PARTICIPANTS', 'MANAGE_ACCOUNT_STATUS'] as const;
type Permission = (typeof PERMISSIONS)[number];

interface Employee {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  employee_id: string;
  permissions: Permission[];
  is_active: boolean;
}

export default function EmployeesPage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const { user } = useAuth();
  const normalizedRole = (user?.role || '').toUpperCase();
  const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
  const canManageAccountStatus = hasPermission(user, 'MANAGE_ACCOUNT_STATUS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const canManageUsers = isSuperAdmin || hasPermission(user, 'MANAGE_USERS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [creds, setCreds] = useState<{ employeeId: string; temporaryPassword: string } | null>(null);
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', role: 'MANAGER', vpUserId: '', directorUserId: '' });
  const [roleEdits, setRoleEdits] = useState<Record<string, string>>({});
  const [permissionEdits, setPermissionEdits] = useState<Record<string, Permission[]>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  const load = async () => {
    try {
      const users = await apiClient.get<Employee[]>(`/${params.domain}/users`);
      setEmployees(users);
      setRoleEdits(Object.fromEntries(users.map((user) => [user.id, user.role])));
      setPermissionEdits(Object.fromEntries(users.map((user) => [user.id, user.permissions || []])));
    } catch {
      // ignore load errors for now
    }
  };

  useEffect(() => { load(); }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        vpUserId: form.vpUserId || null,
        directorUserId: form.directorUserId || null,
      };
      const data = await apiClient.post<{ credentials?: typeof creds }>(`/${params.domain}/users`, payload);
      if (data.credentials) setCreds(data.credentials);
      setShowForm(false);
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleRoleChange = (userId: string, role: string) => {
    setRoleEdits((prev) => ({ ...prev, [userId]: role }));
  };

  const handlePermissionToggle = (userId: string, permission: Permission) => {
    setPermissionEdits((prev) => {
      const current = prev[userId] || [];
      return {
        ...prev,
        [userId]: current.includes(permission)
          ? current.filter((item) => item !== permission)
          : [...current, permission],
      };
    });
  };

  const submitRoleUpdate = async (userId: string) => {
    const role = roleEdits[userId];
    const permissions = permissionEdits[userId] || [];
    if (!role) return;

    try {
      await apiClient.patch(`/${params.domain}/users/${userId}/role`, { role, permissions });
      load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Role update failed');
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
    if (!window.confirm('Delete this account?')) return;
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
        <h2 className="text-2xl font-bold">Employees</h2>
        <button onClick={() => setShowForm(true)} className="btn-primary">+ Add Employee</button>
      </div>

      {creds && (
        <div className="card mb-6 bg-blue-50">
          <p><strong>Employee ID:</strong> {creds.employeeId}</p>
          <p><strong>Temp Password:</strong> {creds.temporaryPassword}</p>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-6 grid md:grid-cols-2 gap-4">
          <input className="input-field" placeholder="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          <select className="input-field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {['VP', 'DIRECTOR', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD'].map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <input className="input-field" placeholder="First Name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
          <input className="input-field" placeholder="Last Name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
          <select className="input-field" value={form.vpUserId} onChange={(e) => setForm({ ...form, vpUserId: e.target.value })}>
            <option value="">Assign VP (optional)</option>
            {employees.filter((employee) => employee.role === 'VP').map((employee) => (
              <option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name}</option>
            ))}
          </select>
          <select className="input-field" value={form.directorUserId} onChange={(e) => setForm({ ...form, directorUserId: e.target.value })}>
            <option value="">Assign Director (optional)</option>
            {employees.filter((employee) => employee.role === 'DIRECTOR').map((employee) => (
              <option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name}</option>
            ))}
          </select>
          <button type="submit" className="btn-primary md:col-span-2">Create Employee</button>
        </form>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="pb-3 pr-4">Employee ID</th>
              <th className="pb-3 pr-4">Name</th>
              <th className="pb-3 pr-4">Email</th>
              <th className="pb-3 pr-4">Role</th>
              {(isSuperAdmin || canManageUsers) && <th className="pb-3 pr-4">Permissions</th>}
              {(isSuperAdmin || canManageUsers || canManageAccountStatus) && <th className="pb-3">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {employees.map((e) => (
              <tr key={e.id} className="border-b">
                <td className="py-3 pr-4 font-mono">{e.employee_id}</td>
                <td className="py-3 pr-4">{e.first_name} {e.last_name}</td>
                <td className="py-3 pr-4">{e.email}</td>
                <td className="py-3 pr-4">
                  {isSuperAdmin ? (
                    <select
                      className="input-field"
                      value={roleEdits[e.id] || e.role}
                      onChange={(event) => handleRoleChange(e.id, event.target.value)}
                    >
                      {['DIRECTOR', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD'].map((role) => (
                        <option key={role} value={role}>{role}</option>
                      ))}
                    </select>
                  ) : (
                    e.role
                  )}
                </td>
                {(isSuperAdmin || canManageUsers) && (
                  <td className="py-3 pr-4">
                    <div className="flex flex-wrap gap-2">
                      {PERMISSIONS.map((permission) => {
                        const selected = (permissionEdits[e.id] || []).includes(permission);
                        return (
                          <label key={permission} className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => handlePermissionToggle(e.id, permission)}
                              className="accent-blue-600"
                            />
                            {permission}
                          </label>
                        );
                      })}
                    </div>
                  </td>
                )}
                {(isSuperAdmin || canManageUsers || canManageAccountStatus) && (
                  <td className="py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => submitRoleUpdate(e.id)}
                        className="btn-secondary"
                        disabled={
                          (roleEdits[e.id] || e.role) === e.role &&
                          JSON.stringify(permissionEdits[e.id] || []) === JSON.stringify(e.permissions || [])
                        }
                      >
                        Save
                      </button>
                      {canManageAccountStatus && (
                        <>
                          <button
                            onClick={() => handleAccountToggle(e.id, !e.is_active)}
                            className="btn-secondary"
                            disabled={processingId === e.id}
                          >
                            {e.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            onClick={() => handleDeleteAccount(e.id)}
                            className="btn-secondary"
                            disabled={processingId === e.id}
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashboardLayout>
  );
}

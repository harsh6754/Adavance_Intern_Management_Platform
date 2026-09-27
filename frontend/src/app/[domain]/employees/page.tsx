'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasMinRole, hasPermission } from '@/lib/permissions';
import { confirmAction, showMessage } from '@/lib/swal';

const PERMISSION_GROUPS = [
  { title: 'Dashboard', items: [{ label: 'View dashboard', value: 'VIEW_DASHBOARD' }] },
  { title: 'Employee Management', items: [{ label: 'View employees', value: 'VIEW_EMPLOYEES' }, { label: 'Create employee', value: 'CREATE_EMPLOYEE' }, { label: 'Edit employee', value: 'EDIT_EMPLOYEE' }, { label: 'Delete employee', value: 'DELETE_EMPLOYEE' }] },
  { title: 'Intern Management', items: [{ label: 'View interns', value: 'VIEW_INTERNS' }, { label: 'Create intern', value: 'CREATE_INTERN' }, { label: 'Edit intern', value: 'EDIT_INTERN' }, { label: 'Delete intern', value: 'DELETE_INTERN' }] },
  { title: 'Task Management', items: [{ label: 'View tasks', value: 'VIEW_TASKS' }, { label: 'Create tasks', value: 'CREATE_TASK' }, { label: 'Assign tasks', value: 'ASSIGN_TASK' }, { label: 'Update tasks', value: 'UPDATE_TASK' }, { label: 'Delete tasks', value: 'DELETE_TASK' }] },
  { title: 'Leave Management', items: [{ label: 'Apply leave', value: 'APPLY_LEAVE' }, { label: 'View leave', value: 'VIEW_LEAVE' }, { label: 'Approve leave', value: 'APPROVE_LEAVE' }] },
  { title: 'Attendance', items: [{ label: 'View attendance', value: 'VIEW_ATTENDANCE' }, { label: 'Manage attendance', value: 'MANAGE_ATTENDANCE' }] },
  { title: 'People & Organization', items: [{ label: 'Manage departments', value: 'MANAGE_DEPARTMENTS' }, { label: 'Manage teams', value: 'MANAGE_TEAMS' }, { label: 'Manage account status', value: 'MANAGE_ACCOUNT_STATUS' }] },
  { title: 'Work Management', items: [{ label: 'View reports', value: 'VIEW_REPORTS' }, { label: 'Issue certificates', value: 'ISSUE_CERTIFICATES' }, { label: 'Manage employees (legacy)', value: 'MANAGE_USERS' }, { label: 'Manage interns (legacy)', value: 'MANAGE_INTERNS' }, { label: 'Manage tasks (legacy)', value: 'MANAGE_TASKS' }, { label: 'Approve attendance (legacy)', value: 'APPROVE_ATTENDANCE' }] },
  { title: 'Online Sessions', items: [{ label: 'Create sessions', value: 'CREATE_ONLINE_SESSION' }, { label: 'Schedule sessions', value: 'SCHEDULE_ONLINE_SESSION' }, { label: 'View sessions', value: 'VIEW_ONLINE_SESSION' }, { label: 'Edit or cancel sessions', value: 'EDIT_ONLINE_SESSION' }, { label: 'Start or join sessions', value: 'START_ONLINE_SESSION' }, { label: 'Manage participants', value: 'MANAGE_ONLINE_SESSION_PARTICIPANTS' }] },
] as const;
const PERMISSIONS = PERMISSION_GROUPS.flatMap((group) => group.items.map((item) => item.value));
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
  department_id: string | null;
  department_name: string | null;
  team_id: string | null;
  team_name: string | null;
  reports_to_user_id: string | null;
  reports_to_name: string | null;
}

interface Department { id: string; name: string; }
interface Team { id: string; name: string; department_id: string; }

interface CompanyRole {
  id: string;
  name: string;
  description?: string;
  is_system: boolean;
  is_global?: boolean;
  is_default?: boolean;
}

function hierarchyRank(role: string): number | null {
  const normalized = role.toUpperCase().replace(/[ -]/g, '_');
  if (normalized === 'INTERN') return 1;
  if (['EMPLOYEE', 'ENGINEER', 'SOFTWARE_ENGINEER'].includes(normalized)) return 2;
  if (['SENIOR_EMPLOYEE', 'SENIOR_ENGINEER', 'SENIOR_SOFTWARE_ENGINEER'].includes(normalized)) return 3;
  if (normalized === 'TEAM_LEAD') return 4;
  if (normalized === 'MANAGER') return 5;
  if (normalized === 'SENIOR_MANAGER') return 6;
  if (normalized === 'DIRECTOR') return 7;
  if (normalized === 'SENIOR_DIRECTOR') return 8;
  if (normalized === 'VP') return 9;
  if (['SVP', 'EVP'].includes(normalized)) return 10;
  if (['CTO', 'CXO'].includes(normalized)) return 11;
  if (normalized === 'CEO') return 12;
  return null;
}

function placementRequirements(role: string) {
  const normalized = role.toUpperCase().replace(/[ -]/g, '_');
  const rank = hierarchyRank(normalized);
  return {
    department: rank !== null && rank <= 9,
    team: rank !== null && rank <= 3,
    reportsTo: normalized !== 'CEO' && !['SVP', 'EVP'].includes(normalized) && rank !== null && rank < 12,
  };
}

export default function EmployeesPage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const { user } = useAuth();
  const normalizedRole = (user?.role || '').toUpperCase();
  const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
  const canManageAccountStatus = hasPermission(user, 'MANAGE_ACCOUNT_STATUS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const canViewEmployees = isSuperAdmin || hasPermission(user, 'VIEW_EMPLOYEES') || hasPermission(user, 'MANAGE_USERS') || hasMinRole(normalizedRole, 'MANAGER');
  const canCreateEmployee = isSuperAdmin || hasPermission(user, 'CREATE_EMPLOYEE') || hasPermission(user, 'MANAGE_USERS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const canManageUsers = isSuperAdmin || hasPermission(user, 'EDIT_EMPLOYEE') || hasPermission(user, 'MANAGE_USERS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [roles, setRoles] = useState<CompanyRole[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [creds, setCreds] = useState<{ employeeId: string; temporaryPassword: string; emailSent: boolean } | null>(null);
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', role: 'MANAGER', departmentId: '', teamId: '', reportsToUserId: '' });
  const [roleEdits, setRoleEdits] = useState<Record<string, string>>({});
  const [permissionEdits, setPermissionEdits] = useState<Record<string, Permission[]>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [permissionEditorId, setPermissionEditorId] = useState<string | null>(null);

  const load = async () => {
    try {
      const [users, availableRoles, availableDepartments, availableTeams] = await Promise.all([
        apiClient.get<Employee[]>(`/${params.domain}/users`),
        apiClient.get<CompanyRole[]>(`/${params.domain}/roles`),
        apiClient.get<Department[]>(`/${params.domain}/departments`),
        apiClient.get<Team[]>(`/${params.domain}/teams`),
      ]);
      setEmployees(users);
      setRoles(availableRoles);
      setDepartments(availableDepartments);
      setTeams(availableTeams);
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
        departmentId: form.departmentId || null,
        teamId: form.teamId || null,
        reportsToUserId: form.reportsToUserId || null,
      };
      const data = await apiClient.post<{ credentials?: NonNullable<typeof creds> }>(`/${params.domain}/users`, payload);
      if (data.credentials) setCreds(data.credentials);
      setShowForm(false);
      load();
    } catch (err) {
      showMessage(err instanceof Error ? err.message : 'Failed');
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
      showMessage(err instanceof Error ? err.message : 'Role update failed');
    }
  };

  const permissionEditor = employees.find((employee) => employee.id === permissionEditorId) || null;
  const togglePermissionGroup = (userId: string, permissions: readonly Permission[]) => {
    const current = permissionEdits[userId] || [];
    const selected = permissions.every((permission) => current.includes(permission));
    setPermissionEdits((previous) => ({
      ...previous,
      [userId]: selected
        ? current.filter((permission) => !permissions.includes(permission))
        : [...new Set([...current, ...permissions])],
    }));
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
    if (!(await confirmAction('Delete this account?', { confirmText: 'Delete account' }))) return;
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

  if (!canViewEmployees) {
    return <DashboardLayout domain={params.domain}><div className="card p-6 text-slate-600">You do not have permission to view employees.</div></DashboardLayout>;
  }

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-600">People directory</p>
          <h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Employees</h2>
          <p className="mt-1 text-sm text-slate-500">Create profiles, assign reporting lines, and manage access.</p>
        </div>
        {canCreateEmployee && <button onClick={() => setShowForm(true)} className="btn-primary">+ Add Employee</button>}
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card border-l-4 border-l-blue-500 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total employees</p><p className="mt-1 text-2xl font-bold text-slate-900">{employees.length}</p></div>
        <div className="card border-l-4 border-l-emerald-500 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Active accounts</p><p className="mt-1 text-2xl font-bold text-slate-900">{employees.filter((employee) => employee.is_active).length}</p></div>
        <div className="card border-l-4 border-l-amber-500 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Access profiles</p><p className="mt-1 text-2xl font-bold text-slate-900">{new Set(employees.map((employee) => employee.role)).size}</p></div>
      </div>

      {creds && (
        <div className="card mb-6 bg-blue-50">
          <p><strong>Employee ID:</strong> {creds.employeeId}</p>
          <p><strong>Temp Password:</strong> {creds.temporaryPassword}</p>
          <p><strong>Email status:</strong> {creds.emailSent ? 'Credentials emailed to employee' : 'Email could not be sent; share credentials securely'}</p>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card mb-6 grid md:grid-cols-2 gap-4">
          <input className="input-field" placeholder="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          <select className="input-field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value, teamId: '', reportsToUserId: '' })}>
            {roles.map((role) => <option key={role.id} value={role.name}>{role.name}</option>)}
          </select>
          <input className="input-field" placeholder="First Name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
          <input className="input-field" placeholder="Last Name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
          <select className="input-field" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })} required={placementRequirements(form.role).department}>
            <option value="">{placementRequirements(form.role).department ? 'Select Department' : 'Department (optional)'}</option>
            {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
          </select>
          <select className="input-field" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} disabled={!form.departmentId} required={placementRequirements(form.role).team}>
            <option value="">{placementRequirements(form.role).team ? 'Select Team' : 'Team (optional)'}</option>
            {teams.filter((team) => team.department_id === form.departmentId).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
          {form.role.toUpperCase() !== 'CEO' && <select className="input-field" value={form.reportsToUserId} onChange={(e) => setForm({ ...form, reportsToUserId: e.target.value })} required={placementRequirements(form.role).reportsTo}>
            <option value="">{placementRequirements(form.role).reportsTo ? 'Select Direct Manager' : 'Reports To (optional)'}</option>
            {employees.filter((employee) => employee.is_active && !['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(employee.role.toUpperCase()) && (hierarchyRank(employee.role) === null || hierarchyRank(form.role) === null || hierarchyRank(employee.role)! > hierarchyRank(form.role)!)).map((employee) => (
              <option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name} ({employee.role})</option>
            ))}
          </select>}
          <button type="submit" className="btn-primary md:col-span-2">Create Employee</button>
        </form>
      )}

      {permissionEditor && (
        <div className="card mb-6 border-blue-200 bg-blue-50/40">
          <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">Access management</p>
              <h3 className="mt-1 text-xl font-bold text-slate-900">{permissionEditor.first_name} {permissionEditor.last_name}</h3>
              <p className="text-sm text-slate-500">Select the features this employee can access, then save the profile.</p>
            </div>
            <button type="button" onClick={() => setPermissionEditorId(null)} className="btn-secondary">Close</button>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            {PERMISSION_GROUPS.map((group) => {
              const selected = permissionEdits[permissionEditor.id] || [];
              const groupSelected = group.items.every((item) => selected.includes(item.value));
              return <div key={group.title} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between gap-2"><h4 className="font-semibold text-slate-800">{group.title}</h4><button type="button" onClick={() => togglePermissionGroup(permissionEditor.id, group.items.map((item) => item.value))} className="text-xs font-semibold text-blue-600">{groupSelected ? 'Clear' : 'Select all'}</button></div>
                <div className="space-y-2">{group.items.map((item) => <label key={item.value} className="flex cursor-pointer items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={selected.includes(item.value)} onChange={() => handlePermissionToggle(permissionEditor.id, item.value)} className="h-4 w-4 accent-blue-600" />{item.label}</label>)}</div>
              </div>;
            })}
          </div>
          <div className="mt-5 flex justify-end"><button type="button" onClick={async () => { await submitRoleUpdate(permissionEditor.id); setPermissionEditorId(null); }} className="btn-primary">Save access profile</button></div>
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="pb-3 pr-4">Employee ID</th>
              <th className="pb-3 pr-4">Name</th>
              <th className="pb-3 pr-4">Email</th>
              <th className="pb-3 pr-4">Role</th>
              <th className="pb-3 pr-4">Department</th>
              <th className="pb-3 pr-4">Team</th>
              <th className="pb-3 pr-4">Reports To</th>
              {(isSuperAdmin || canManageUsers) && <th className="pb-3 pr-4">Access</th>}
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
                      {roles.map((role) => <option key={role.id} value={role.name}>{role.name}</option>)}
                    </select>
                  ) : (
                    e.role
                  )}
                </td>
                <td className="py-3 pr-4">{e.department_name || '—'}</td>
                <td className="py-3 pr-4">{e.team_name || '—'}</td>
                <td className="py-3 pr-4">{e.reports_to_name || '—'}</td>
                {(isSuperAdmin || canManageUsers) && <td className="py-3 pr-4"><button type="button" onClick={() => setPermissionEditorId(e.id)} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100">Manage access <span className="ml-1 text-blue-500">({(permissionEdits[e.id] || []).length})</span></button></td>}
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

'use client';

import { useCallback, useEffect, useState } from 'react';
import { BriefcaseBusiness, Check, CircleAlert, Search, Shield, Trash2, UserPlus, Users, UserX, RefreshCw, X } from 'lucide-react';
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
  { title: 'People & Organization', items: [{ label: 'Manage departments', value: 'MANAGE_DEPARTMENTS' }, { label: 'Manage teams', value: 'MANAGE_TEAMS' }, { label: 'Manage account status', value: 'MANAGE_ACCOUNT_STATUS' }, { label: 'Manage company settings', value: 'MANAGE_COMPANY_SETTINGS' }] },
  { title: 'Work Management', items: [{ label: 'View reports', value: 'VIEW_REPORTS' }, { label: 'Manage certificate templates', value: 'MANAGE_CERTIFICATE_TEMPLATES' }, { label: 'Issue certificates', value: 'ISSUE_CERTIFICATES' }, { label: 'Manage employees (legacy)', value: 'MANAGE_USERS' }, { label: 'Manage interns (legacy)', value: 'MANAGE_INTERNS' }, { label: 'Manage tasks (legacy)', value: 'MANAGE_TASKS' }, { label: 'Approve attendance (legacy)', value: 'APPROVE_ATTENDANCE' }] },
  { title: 'Online Sessions', items: [{ label: 'Create sessions', value: 'CREATE_ONLINE_SESSION' }, { label: 'Schedule sessions', value: 'SCHEDULE_ONLINE_SESSION' }, { label: 'View sessions', value: 'VIEW_ONLINE_SESSION' }, { label: 'Edit or cancel sessions', value: 'EDIT_ONLINE_SESSION' }, { label: 'Start or join sessions', value: 'START_ONLINE_SESSION' }, { label: 'Manage participants', value: 'MANAGE_ONLINE_SESSION_PARTICIPANTS' }] },
  { title: 'Feedback', items: [{ label: 'Create feedback forms', value: 'CREATE_FEEDBACK_FORM' }, { label: 'View feedback responses', value: 'VIEW_FEEDBACK_RESPONSES' }] },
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
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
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
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load employee directory.');
    } finally {
      setIsLoading(false);
    }
  }, [apiClient, params.domain]);

  useEffect(() => { void load(); }, [load]);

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
  const filteredEmployees = employees.filter((employee) => {
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch = !query || [employee.first_name, employee.last_name, employee.email, employee.employee_id, employee.role, employee.department_name, employee.team_name]
      .some((value) => value?.toLowerCase().includes(query));
    const matchesStatus = statusFilter === 'ALL' || (statusFilter === 'ACTIVE' ? employee.is_active : !employee.is_active);
    return matchesSearch && matchesStatus && (!departmentFilter || employee.department_id === departmentFilter) && (!roleFilter || employee.role === roleFilter);
  });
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
      <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-800"><BriefcaseBusiness className="h-5 w-5" /></span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700">People operations</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-950">Employees</h2>
            <p className="mt-1 text-sm text-slate-500">Profiles, reporting lines, access, and account status.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} disabled={isLoading} className="btn-secondary gap-2"><RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh</button>
          {canCreateEmployee && <button type="button" onClick={() => setShowForm(true)} className="btn-primary gap-2"><UserPlus className="h-4 w-4" />Add employee</button>}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Total employees</p><Users className="h-4 w-4 text-blue-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{employees.length}</p><p className="mt-1 text-xs text-slate-500">In the company directory</p></div>
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Active accounts</p><Check className="h-4 w-4 text-emerald-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{employees.filter((employee) => employee.is_active).length}</p><p className="mt-1 text-xs text-slate-500">{employees.filter((employee) => !employee.is_active).length} inactive</p></div>
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Departments</p><BriefcaseBusiness className="h-4 w-4 text-teal-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{new Set(employees.map((employee) => employee.department_id).filter(Boolean)).size}</p><p className="mt-1 text-xs text-slate-500">With assigned employees</p></div>
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Access profiles</p><Shield className="h-4 w-4 text-amber-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{new Set(employees.map((employee) => employee.role)).size}</p><p className="mt-1 text-xs text-slate-500">Roles in use</p></div>
      </div>

      {loadError && <div role="alert" className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-semibold">Employee data could not be loaded</p><p className="mt-1">{loadError}</p></div></div>}

      {creds && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-950">
          <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">Employee account created</h3><button type="button" aria-label="Dismiss employee credentials" onClick={() => setCreds(null)} className="rounded-md p-1 text-emerald-800 hover:bg-emerald-100"><X className="h-4 w-4" /></button></div>
          <p className="mt-2"><strong>Employee ID:</strong> {creds.employeeId} · <strong>Temporary password:</strong> {creds.temporaryPassword}</p>
          <p className="mt-1">{creds.emailSent ? 'Credentials emailed to employee.' : 'Email could not be sent; share credentials securely.'}</p>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card space-y-5">
          <div className="border-b border-slate-200 pb-4"><p className="text-xs font-semibold uppercase tracking-wide text-blue-700">New profile</p><h3 className="mt-1 text-lg font-semibold text-slate-950">Create employee account</h3><p className="mt-1 text-sm text-slate-500">Set the employee’s role, placement, and reporting line.</p></div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">Work email<input className="input-field mt-1" placeholder="name@company.com" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            <label className="block text-sm font-medium text-slate-700">Access role<select className="input-field mt-1" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value, teamId: '', reportsToUserId: '' })}>{roles.map((role) => <option key={role.id} value={role.name}>{role.name.replace(/_/g, ' ')}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-700">First name<input className="input-field mt-1" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></label>
            <label className="block text-sm font-medium text-slate-700">Last name<input className="input-field mt-1" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required /></label>
            <label className="block text-sm font-medium text-slate-700">Department<select className="input-field mt-1" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })} required={placementRequirements(form.role).department}><option value="">{placementRequirements(form.role).department ? 'Select department' : 'Department (optional)'}</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-700">Team<select className="input-field mt-1" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} disabled={!form.departmentId} required={placementRequirements(form.role).team}><option value="">{placementRequirements(form.role).team ? 'Select team' : 'Team (optional)'}</option>{teams.filter((team) => team.department_id === form.departmentId).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
            {form.role.toUpperCase() !== 'CEO' && <label className="block text-sm font-medium text-slate-700 md:col-span-2">Reports to<select className="input-field mt-1" value={form.reportsToUserId} onChange={(e) => setForm({ ...form, reportsToUserId: e.target.value })} required={placementRequirements(form.role).reportsTo}><option value="">{placementRequirements(form.role).reportsTo ? 'Select direct manager' : 'Reports to (optional)'}</option>{employees.filter((employee) => employee.is_active && !['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(employee.role.toUpperCase()) && (hierarchyRank(employee.role) === null || hierarchyRank(form.role) === null || hierarchyRank(employee.role)! > hierarchyRank(form.role)!)).map((employee) => <option key={employee.id} value={employee.id}>{employee.first_name} {employee.last_name} ({employee.role.replace(/_/g, ' ')})</option>)}</select></label>}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4"><button type="button" onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button><button type="submit" className="btn-primary">Create employee</button></div>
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
              return <div key={group.title} className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between gap-2"><h4 className="font-semibold text-slate-800">{group.title}</h4><button type="button" aria-label={`${groupSelected ? 'Clear' : 'Select'} all ${group.title} permissions`} onClick={() => togglePermissionGroup(permissionEditor.id, group.items.map((item) => item.value))} className="text-xs font-semibold text-blue-700">{groupSelected ? 'Clear' : 'Select all'}</button></div>
                <div className="space-y-2">{group.items.map((item) => <label key={item.value} className="flex cursor-pointer items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={selected.includes(item.value)} onChange={() => handlePermissionToggle(permissionEditor.id, item.value)} className="h-4 w-4 accent-blue-600" />{item.label}</label>)}</div>
              </div>;
            })}
          </div>
          <div className="mt-5 flex justify-end"><button type="button" onClick={async () => { await submitRoleUpdate(permissionEditor.id); setPermissionEditorId(null); }} className="btn-primary">Save access profile</button></div>
        </div>
      )}

      <section className="card overflow-hidden !p-0">
        <div className="border-b border-slate-200 p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div><h3 className="font-semibold text-slate-900">Employee directory</h3><p className="mt-1 text-sm text-slate-500">Search profiles and manage roles, access, and account state.</p></div>
            <p className="text-sm text-slate-500">Showing <span className="font-semibold text-slate-900">{filteredEmployees.length}</span> of {employees.length}</p>
          </div>
          <div className="flex flex-col gap-2 lg:flex-row">
            <label className="relative min-w-56 flex-1"><span className="sr-only">Search employees</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input-field pl-9" type="search" placeholder="Search name, email, ID…" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} /></label>
            <select aria-label="Filter employees by department" className="input-field lg:w-52" value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>
            <select aria-label="Filter employees by role" className="input-field lg:w-48" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="">All roles</option>{[...new Set(employees.map((employee) => employee.role))].sort().map((role) => <option key={role} value={role}>{role.replace(/_/g, ' ')}</option>)}</select>
            <select aria-label="Filter employees by account status" className="input-field lg:w-40" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select>
            {(searchTerm || departmentFilter || roleFilter || statusFilter !== 'ALL') && <button type="button" onClick={() => { setSearchTerm(''); setDepartmentFilter(''); setRoleFilter(''); setStatusFilter('ALL'); }} className="btn-secondary">Clear filters</button>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Employee</th><th className="px-4 py-3 font-semibold">Role</th><th className="px-4 py-3 font-semibold">Department / Team</th><th className="px-4 py-3 font-semibold">Reports to</th><th className="px-4 py-3 font-semibold">Status</th>
                {(isSuperAdmin || canManageUsers) && <th className="px-4 py-3 font-semibold">Access</th>}
                {(isSuperAdmin || canManageUsers || canManageAccountStatus) && <th className="px-5 py-3 text-right font-semibold">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEmployees.map((employee) => (
                <tr key={employee.id} className="transition hover:bg-slate-50/80">
                  <td className="px-5 py-3"><div className="flex items-center gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-blue-800">{employee.first_name[0]}{employee.last_name[0]}</span><div className="min-w-0"><p className="font-medium text-slate-900">{employee.first_name} {employee.last_name}</p><p className="truncate text-xs text-slate-500">{employee.email} · <span className="font-mono">{employee.employee_id || 'No ID'}</span></p></div></div></td>
                  <td className="px-4 py-3">{isSuperAdmin ? <select aria-label={`Role for ${employee.first_name} ${employee.last_name}`} className="input-field min-w-40 py-2" value={roleEdits[employee.id] || employee.role} onChange={(event) => handleRoleChange(employee.id, event.target.value)}>{roles.map((role) => <option key={role.id} value={role.name}>{role.name.replace(/_/g, ' ')}</option>)}</select> : <span className="inline-flex rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{employee.role.replace(/_/g, ' ')}</span>}</td>
                  <td className="px-4 py-3"><p className="font-medium text-slate-800">{employee.department_name || 'Unassigned'}</p><p className="mt-1 text-xs text-slate-500">{employee.team_name || 'No team'}</p></td>
                  <td className="px-4 py-3 text-slate-600">{employee.reports_to_name || '—'}</td>
                  <td className="px-4 py-3"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${employee.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}><span className={`h-1.5 w-1.5 rounded-full ${employee.is_active ? 'bg-emerald-600' : 'bg-slate-400'}`} />{employee.is_active ? 'Active' : 'Inactive'}</span></td>
                  {(isSuperAdmin || canManageUsers) && <td className="px-4 py-3"><button type="button" onClick={() => setPermissionEditorId(employee.id)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 hover:text-blue-950"><Shield className="h-4 w-4" />{(permissionEdits[employee.id] || []).length} permissions</button></td>}
                  {(isSuperAdmin || canManageUsers || canManageAccountStatus) && <td className="px-5 py-3"><div className="flex justify-end gap-1.5">
                    {(isSuperAdmin || canManageUsers) && <button type="button" aria-label={`Save access changes for ${employee.first_name}`} title="Save changes" onClick={() => submitRoleUpdate(employee.id)} className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={(roleEdits[employee.id] || employee.role) === employee.role && JSON.stringify(permissionEdits[employee.id] || []) === JSON.stringify(employee.permissions || [])}><Check className="h-4 w-4" /></button>}
                    {canManageAccountStatus && <button type="button" aria-label={`${employee.is_active ? 'Deactivate' : 'Activate'} ${employee.first_name}`} title={employee.is_active ? 'Deactivate account' : 'Activate account'} onClick={() => handleAccountToggle(employee.id, !employee.is_active)} className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={processingId === employee.id}><UserX className="h-4 w-4" /></button>}
                    {canManageAccountStatus && <button type="button" aria-label={`Delete ${employee.first_name}`} title="Delete account" onClick={() => handleDeleteAccount(employee.id)} className="rounded-md border border-rose-200 p-2 text-rose-700 hover:bg-rose-50 disabled:opacity-40" disabled={processingId === employee.id}><Trash2 className="h-4 w-4" /></button>}
                  </div></td>}
                </tr>
              ))}
              {filteredEmployees.length === 0 && <tr><td colSpan={7} className="px-5 py-14 text-center"><div className="mx-auto flex max-w-sm flex-col items-center"><Search className="h-8 w-8 text-slate-300" /><p className="mt-3 font-medium text-slate-800">{isLoading ? 'Loading employees…' : 'No employees match these filters'}</p><p className="mt-1 text-sm text-slate-500">Adjust your search or clear filters to see more profiles.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      </div>
    </DashboardLayout>
  );
}

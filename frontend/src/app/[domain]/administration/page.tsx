'use client';

import { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasMinRole, hasPermission, isCompanyAdmin } from '@/lib/permissions';
import { confirmAction, showMessage } from '@/lib/swal';
import { RoleHierarchyEditor, type RoleHierarchyEntry } from '@/components/RoleHierarchyEditor';

const PERMISSION_GROUPS = {
  dashboard: {
    title: 'Dashboard',
    items: [{ label: 'View dashboard', value: 'VIEW_DASHBOARD' }],
  },
  employeeManagement: {
    title: 'Employee Management',
    items: [
      { label: 'View employees', value: 'VIEW_EMPLOYEES' },
      { label: 'Create employee', value: 'CREATE_EMPLOYEE' },
      { label: 'Edit employee', value: 'EDIT_EMPLOYEE' },
      { label: 'Delete employee', value: 'DELETE_EMPLOYEE' },
      { label: 'Manage employees (legacy)', value: 'MANAGE_USERS' },
      { label: 'Manage account status', value: 'MANAGE_ACCOUNT_STATUS' },
    ],
  },
  internManagement: {
    title: 'Intern Management',
    items: [
      { label: 'View interns', value: 'VIEW_INTERNS' },
      { label: 'Create intern', value: 'CREATE_INTERN' },
      { label: 'Edit intern', value: 'EDIT_INTERN' },
      { label: 'Delete intern', value: 'DELETE_INTERN' },
      { label: 'Manage interns (legacy)', value: 'MANAGE_INTERNS' },
      { label: 'View intern attendance', value: 'VIEW_INTERN_ATTENDANCE' },
      { label: 'View intern timeline', value: 'VIEW_INTERN_TIMELINE' },
    ],
  },
  taskManagement: {
    title: 'Task Management',
    items: [
      { label: 'View tasks', value: 'VIEW_TASKS' },
      { label: 'Create tasks', value: 'CREATE_TASK' },
      { label: 'Assign tasks', value: 'ASSIGN_TASK' },
      { label: 'Update tasks', value: 'UPDATE_TASK' },
      { label: 'Delete tasks', value: 'DELETE_TASK' },
      { label: 'Manage tasks (legacy)', value: 'MANAGE_TASKS' },
    ],
  },
  leaveManagement: {
    title: 'Leave Management',
    items: [
      { label: 'Apply for leave', value: 'APPLY_LEAVE' },
      { label: 'View leave', value: 'VIEW_LEAVE' },
      { label: 'View intern leave', value: 'VIEW_INTERN_LEAVE' },
      { label: 'Approve leave', value: 'APPROVE_LEAVE' },
      { label: 'Approve intern leave', value: 'APPROVE_INTERN_LEAVE' },
      { label: 'Reject intern leave', value: 'REJECT_INTERN_LEAVE' },
      { label: 'Manage leave settings', value: 'MANAGE_LEAVE_SETTINGS' },
    ],
  },
  attendanceManagement: {
    title: 'Attendance Management',
    items: [
      { label: 'View attendance', value: 'VIEW_ATTENDANCE' },
      { label: 'Manage attendance', value: 'MANAGE_ATTENDANCE' },
      { label: 'Approve attendance (legacy)', value: 'APPROVE_ATTENDANCE' },
    ],
  },
  organization: {
    title: 'People & Organization',
    items: [
      { label: 'Manage departments', value: 'MANAGE_DEPARTMENTS' },
      { label: 'Manage teams', value: 'MANAGE_TEAMS' },
    ],
  },
  companySettings: {
    title: 'Company Settings',
    items: [{ label: 'Manage company branding and settings', value: 'MANAGE_COMPANY_SETTINGS' }],
  },
  certificateManagement: {
    title: 'Certificate Management',
    items: [
      { label: 'Manage certificate templates', value: 'MANAGE_CERTIFICATE_TEMPLATES' },
      { label: 'Issue certificates', value: 'ISSUE_CERTIFICATES' },
    ],
  },
  reports: {
    title: 'Reports',
    items: [{ label: 'View reports', value: 'VIEW_REPORTS' }],
  },
  onlineSessions: {
    title: 'Online Sessions',
    items: [
      { label: 'Create sessions', value: 'CREATE_ONLINE_SESSION' },
      { label: 'Schedule sessions', value: 'SCHEDULE_ONLINE_SESSION' },
      { label: 'View sessions', value: 'VIEW_ONLINE_SESSION' },
      { label: 'Edit sessions', value: 'EDIT_ONLINE_SESSION' },
      { label: 'Cancel sessions', value: 'CANCEL_ONLINE_SESSION' },
      { label: 'Start sessions', value: 'START_ONLINE_SESSION' },
      { label: 'Join sessions', value: 'JOIN_ONLINE_SESSION' },
      { label: 'Manage participants', value: 'MANAGE_ONLINE_SESSION_PARTICIPANTS' },
      { label: 'Conduct sessions (legacy)', value: 'CONDUCT_ONLINE_SESSION' },
    ],
  },
  feedback: {
    title: 'Feedback',
    items: [
      { label: 'Create feedback forms', value: 'CREATE_FEEDBACK_FORM' },
      { label: 'View feedback responses', value: 'VIEW_FEEDBACK_RESPONSES' },
    ],
  },
} as const;

const ALL_PERMISSION_VALUES = Array.from(new Set(
  Object.values(PERMISSION_GROUPS).flatMap((group) => group.items.map((item) => item.value))
));

type Permission = (typeof ALL_PERMISSION_VALUES)[number];

interface UserRow {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  employee_id?: string;
  intern_id?: string;
  permissions: Permission[];
  is_active: boolean;
}

interface CompanyRole {
  id: string;
  name: string;
  description?: string;
  is_global?: boolean;
  is_default?: boolean;
}

interface CompanyHierarchySettings {
  roles: RoleHierarchyEntry[];
  isCompanyDefault: boolean;
  canManage: boolean;
}

interface CompanySecuritySettings {
  firstLoginPasswordChangeEnabled: boolean;
  captchaEnabled: boolean;
  canManageFirstLoginPasswordChange: boolean;
  canManageCaptcha: boolean;
}

export default function AdministrationPage({ params }: { params: { domain: string } }) {
  const api = useApi();
  const { user } = useAuth();
  const normalizedRole = (user?.role || '').toUpperCase();
  const canManageUsers = hasPermission(user, 'MANAGE_USERS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const canManageAccountStatus = hasPermission(user, 'MANAGE_ACCOUNT_STATUS') || hasMinRole(normalizedRole, 'DIRECTOR');

  const [users, setUsers] = useState<UserRow[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [selectedPermissions, setSelectedPermissions] = useState<Permission[]>([]);
  const [selectedRole, setSelectedRole] = useState('MANAGER');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'roles' | 'permissions' | 'modules' | 'access' | 'hierarchy' | 'security'>(
    isCompanyAdmin(normalizedRole) ? 'roles' : 'permissions'
  );
  const [roles, setRoles] = useState<CompanyRole[]>([]);
  const [hierarchySettings, setHierarchySettings] = useState<CompanyHierarchySettings>({ roles: [], isCompanyDefault: false, canManage: false });
  const [securitySettings, setSecuritySettings] = useState<CompanySecuritySettings | null>(null);
  const [securityError, setSecurityError] = useState('');
  const [securityMessage, setSecurityMessage] = useState('');
  const [roleForm, setRoleForm] = useState({ name: '', description: '' });
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleMessage, setRoleMessage] = useState('');

  const loadUsers = async () => {
    try {
      const [rows, companyRoles, hierarchy] = await Promise.all([
        api.get<UserRow[]>(`/${params.domain}/users`),
        api.get<CompanyRole[]>(`/${params.domain}/roles`),
        api.get<CompanyHierarchySettings>(`/${params.domain}/role-hierarchy`),
      ]);
      setUsers(rows || []);
      setRoles(companyRoles || []);
      setHierarchySettings(hierarchy);
      if (rows?.length) {
        const first = rows[0];
        setSelectedUserId(first.id);
        setSelectedPermissions(first.permissions || []);
        setSelectedRole(first.role || 'MANAGER');
      }
    } catch (error) {
      console.error('Failed to load users for administration', error);
    } finally {
      setLoading(false);
    }
  };

  const saveRole = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      if (editingRoleId) {
        await api.patch(`/${params.domain}/roles/${editingRoleId}`, roleForm);
      } else {
        await api.post(`/${params.domain}/roles`, roleForm);
      }
      setRoleForm({ name: '', description: '' });
      setEditingRoleId(null);
      setRoleMessage(editingRoleId ? 'Role updated successfully.' : 'Role created successfully.');
      await loadUsers();
    } catch (error) {
      setRoleMessage(error instanceof Error ? error.message : 'Unable to save role.');
    }
  };

  const deleteRole = async (role: CompanyRole) => {
    if (role.is_global || !(await confirmAction(`Delete ${role.name}?`, { confirmText: 'Delete role' }))) return;
    try {
      await api.delete(`/${params.domain}/roles/${role.id}`);
      setRoleMessage('Role deleted successfully.');
      await loadUsers();
    } catch (error) {
      setRoleMessage(error instanceof Error ? error.message : 'Unable to delete role.');
    }
  };

  const resetHierarchy = async () => {
    if (!(await confirmAction('Use the platform default hierarchy for this company?', { confirmText: 'Use platform default' }))) return;
    try {
      await api.delete(`/${params.domain}/role-hierarchy`);
      const result = await api.get<CompanyHierarchySettings>(`/${params.domain}/role-hierarchy`);
      setHierarchySettings(result);
      showMessage('This company now uses the platform default hierarchy.', 'success');
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Unable to reset company hierarchy');
    }
  };

  useEffect(() => {
    loadUsers();
  }, [params.domain]);

  useEffect(() => {
    if (!isCompanyAdmin(normalizedRole)) return;
    api.get<CompanySecuritySettings>(`/company/${params.domain}/security-settings`)
      .then(setSecuritySettings)
      .catch((error) => setSecurityError(error instanceof Error ? error.message : 'Unable to load company login security settings.'));
  }, [api, normalizedRole, params.domain]);

  const updateSecuritySetting = async (
    field: 'firstLoginPasswordChangeEnabled' | 'captchaEnabled',
    value: boolean
  ) => {
    setSecurityError('');
    setSecurityMessage('');
    try {
      const updated = await api.patch<Pick<CompanySecuritySettings, 'firstLoginPasswordChangeEnabled' | 'captchaEnabled'>>(
        `/company/${params.domain}/security-settings`,
        { [field]: value }
      );
      setSecuritySettings((current) => current ? { ...current, ...updated } : current);
      setSecurityMessage('Login security setting updated.');
    } catch (error) {
      setSecurityError(error instanceof Error ? error.message : 'Unable to update company login security settings.');
    }
  };

  useEffect(() => {
    const refreshHierarchy = (event: StorageEvent) => {
      if (event.key !== 'role-hierarchy-updated') return;
      api.get<CompanyHierarchySettings>(`/${params.domain}/role-hierarchy`)
        .then(setHierarchySettings)
        .catch((error) => showMessage(error instanceof Error ? error.message : 'Unable to refresh company hierarchy'));
    };
    window.addEventListener('storage', refreshHierarchy);
    return () => window.removeEventListener('storage', refreshHierarchy);
  }, [api, params.domain]);

  const selectedUser = useMemo(
    () => users.find((row) => row.id === selectedUserId) || null,
    [users, selectedUserId]
  );
  const adminTabs: Array<'roles' | 'permissions' | 'modules' | 'access' | 'hierarchy' | 'security'> = [
    'roles',
    'permissions',
    'modules',
    'access',
    ...(isCompanyAdmin(normalizedRole) ? ['hierarchy' as const] : []),
    ...(isCompanyAdmin(normalizedRole) ? ['security' as const] : []),
  ];

  useEffect(() => {
    if (!selectedUser) return;
    setSelectedPermissions(selectedUser.permissions || []);
    setSelectedRole(selectedUser.role || 'MANAGER');
  }, [selectedUser]);

  const togglePermission = (permission: Permission) => {
    setSelectedPermissions((current) => {
      return current.includes(permission)
        ? current.filter((item) => item !== permission)
        : [...current, permission];
    });
  };

  const toggleGroupPermission = (groupKey: keyof typeof PERMISSION_GROUPS) => {
    const groupValues = PERMISSION_GROUPS[groupKey].items.map((item) => item.value);
    const uniqueValues = Array.from(new Set(groupValues));
    const hasAll = uniqueValues.every((value) => selectedPermissions.includes(value));

    setSelectedPermissions((current) => {
      const next = current.filter((item) => !uniqueValues.includes(item));
      return hasAll ? next : [...new Set([...next, ...uniqueValues])];
    });
  };

  const savePermissions = async () => {
    if (!selectedUserId) return;
    try {
      await api.patch(`/${params.domain}/users/${selectedUserId}/role`, {
        role: selectedRole,
        permissions: selectedPermissions,
      });
      await loadUsers();
      showMessage('Permissions updated successfully. The selected user can refresh their page to see the updated access.', 'success');
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Failed to update permissions');
    }
  };

  if (!canManageUsers && !canManageAccountStatus && !hierarchySettings.canManage && !isCompanyAdmin(normalizedRole)) {
    return (
      <DashboardLayout domain={params.domain}>
        <div className="card p-6 text-red-600">You do not have access to Administration.</div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm uppercase tracking-wide text-slate-500">Administration</p>
            <h1 className="text-2xl font-bold text-slate-900">Roles & Permissions</h1>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {adminTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`rounded-full px-4 py-2 text-sm font-medium ${activeTab === tab ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-[320px,1fr]">
          {activeTab !== 'security' && <div className="card p-4">
            <h2 className="mb-3 text-lg font-semibold">Users</h2>
            <div className="space-y-2">
              {loading ? (
                <p className="text-sm text-slate-500">Loading...</p>
              ) : (
                users.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedUserId(row.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${selectedUserId === row.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}`}
                  >
                    <div className="font-medium text-slate-800">
                      {row.first_name} {row.last_name}
                    </div>
                    <div className="text-xs text-slate-500">{row.role}</div>
                    <div className="text-xs text-slate-500">{row.email}</div>
                  </button>
                ))
              )}
            </div>
          </div>}

          <div className={`card p-5 ${activeTab === 'security' ? 'lg:col-span-2' : ''}`}>
            {activeTab === 'security' ? (
              <div className="mx-auto max-w-3xl space-y-5">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">Company Login Security</h2>
                  <p className="mt-1 text-sm text-slate-500">Manage first-login password changes and CAPTCHA when the Platform Admin grants access.</p>
                </div>
                {securityMessage && <p role="status" className="text-sm text-emerald-700">{securityMessage}</p>}
                {securityError && <p role="alert" className="text-sm text-rose-700">{securityError}</p>}
                {!securitySettings && !securityError && <p className="text-sm text-slate-500">Loading login security settings…</p>}
                {securitySettings && (
                  <div className="space-y-4">
                    {securitySettings.canManageFirstLoginPasswordChange ? (
                      <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm">
                        <input
                          type="checkbox"
                          checked={securitySettings.firstLoginPasswordChangeEnabled}
                          onChange={(event) => void updateSecuritySetting('firstLoginPasswordChangeEnabled', event.target.checked)}
                        />
                        <span>
                          <span className="block font-medium text-slate-800">Require a password change on first login</span>
                          <span className="mt-1 block text-slate-500">Applies to employees and interns whose credentials were generated by an administrator. The requirement ends after the password is changed.</span>
                        </span>
                      </label>
                    ) : (
                      <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">The Platform Admin has not granted permission to manage the first-login password setting.</p>
                    )}
                    {securitySettings.canManageCaptcha ? (
                      <div className="space-y-2">
                        <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm">
                          <input
                            type="checkbox"
                            checked={securitySettings.captchaEnabled}
                            onChange={(event) => void updateSecuritySetting('captchaEnabled', event.target.checked)}
                          />
                          <span>
                            <span className="block font-medium text-slate-800">Require CAPTCHA verification at company login</span>
                            <span className="mt-1 block text-slate-500">Protects employee, intern, and company-administrator sign-ins for this company.</span>
                          </span>
                        </label>
                      </div>
                    ) : (
                      <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">The Platform Admin has not granted permission to manage the CAPTCHA setting.</p>
                    )}
                  </div>
                )}
              </div>
            ) : activeTab === 'hierarchy' ? (
              <div className="space-y-5">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">Company role hierarchy</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {hierarchySettings.isCompanyDefault
                      ? 'This company has its own default; platform hierarchy changes will not replace it.'
                      : 'You are viewing the platform default. Save to make this hierarchy the default for this company only.'}
                  </p>
                </div>
                <RoleHierarchyEditor
                  roles={hierarchySettings.roles}
                  studioHref={`/${params.domain}/hierarchy-studio?scope=company`}
                />
                <div className="flex flex-wrap gap-2">
                  {hierarchySettings.isCompanyDefault && hierarchySettings.canManage && <button type="button" onClick={() => void resetHierarchy()} className="btn-secondary">Use platform default</button>}
                </div>
              </div>
            ) : selectedUser ? (
              <div className="space-y-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700">Role</label>
                  <select
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value)}
                    className="input-field"
                  >
                    {['VP', 'DIRECTOR', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD'].map((role) => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>
                </div>

                {activeTab === 'permissions' && (
                  <div className="space-y-5">
                    <h3 className="text-lg font-semibold">Assign Feature Permissions</h3>
                    <div className="space-y-5">
                      {Object.entries(PERMISSION_GROUPS).map(([groupKey, group]) => {
                        const values = group.items.map((item) => item.value);
                        const selectedCount = values.filter((value) => selectedPermissions.includes(value)).length;
                        const isAllSelected = values.every((value) => selectedPermissions.includes(value));

                        return (
                          <div key={groupKey} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                            <div className="mb-3 flex items-center justify-between gap-3">
                              <h4 className="text-base font-semibold text-slate-800">{group.title}</h4>
                              <button
                                type="button"
                                onClick={() => toggleGroupPermission(groupKey as keyof typeof PERMISSION_GROUPS)}
                                className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700"
                              >
                                {isAllSelected ? 'Clear' : `Select (${selectedCount}/${values.length})`}
                              </button>
                            </div>

                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                              {group.items.map((item) => (
                                <label key={`${groupKey}-${item.label}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-sm">
                                  <input
                                    type="checkbox"
                                    checked={selectedPermissions.includes(item.value)}
                                    onChange={() => togglePermission(item.value)}
                                    className="h-4 w-4 accent-blue-600"
                                  />
                                  <span>{item.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeTab === 'modules' && (
                  <div className="space-y-4">
                    <h3 className="text-lg font-semibold">Modules</h3>
                    <div className="grid gap-4 md:grid-cols-2">
                      {Object.entries(PERMISSION_GROUPS).map(([groupKey, group]) => (
                        <div key={groupKey} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          <div className="mb-2 text-sm font-semibold text-slate-700">{group.title}</div>
                          <ul className="space-y-1 text-sm text-slate-600">
                            {group.items.map((item) => (
                              <li key={`${groupKey}-list-${item.label}`} className="flex items-center gap-2">
                                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                                {item.label}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTab === 'roles' && (
                  <div className="space-y-4">
                    {isCompanyAdmin(normalizedRole) && (
                      <section className="space-y-4 rounded-2xl border border-blue-100 bg-blue-50/40 p-4">
                        <div>
                          <h3 className="text-lg font-semibold">Company role hierarchy</h3>
                          <p className="text-sm text-slate-600">
                            {hierarchySettings.isCompanyDefault
                              ? 'This is the company-specific default hierarchy.'
                              : 'This company currently inherits the platform default hierarchy.'}
                          </p>
                        </div>
                        <RoleHierarchyEditor
                          roles={hierarchySettings.roles}
                          studioHref={`/${params.domain}/hierarchy-studio?scope=company`}
                        />
                        {hierarchySettings.roles.length > 0 ? (
                          <ol className="grid gap-2 sm:grid-cols-2">
                            {hierarchySettings.roles.map((role) => (
                              <li key={role.name} className="flex items-center gap-3 rounded-xl border border-blue-100 bg-white px-3 py-2">
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800">
                                  {role.level}
                                </span>
                                <span className="font-medium text-slate-800">{role.name.replace(/_/g, ' ')}</span>
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p className="text-sm text-slate-500">No hierarchy roles are configured yet.</p>
                        )}
                      </section>
                    )}
                    <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">Role Components</h3><p className="text-sm text-slate-500">Create and manage roles for this company. Platform roles are read-only.</p></div>{canManageUsers && <button type="button" onClick={() => { setEditingRoleId(null); setRoleForm({ name: '', description: '' }); }} className="btn-primary">+ Create role</button>}</div>
                    {roleMessage && <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700">{roleMessage}</div>}
                    {canManageUsers && <form onSubmit={saveRole} className="rounded-xl border border-violet-200 bg-violet-50/40 p-4"><div className="grid gap-3 md:grid-cols-[1fr,1fr,auto]"><input className="input-field" placeholder="Role name" value={roleForm.name} onChange={(event) => setRoleForm({ ...roleForm, name: event.target.value })} required /><input className="input-field" placeholder="Description" value={roleForm.description} onChange={(event) => setRoleForm({ ...roleForm, description: event.target.value })} /><button type="submit" className="btn-primary">{editingRoleId ? 'Save role' : 'Add role'}</button></div></form>}
                    <div className="grid gap-3 md:grid-cols-2">{roles.map((role) => <div key={role.id} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-slate-800">{role.name}</p><p className="mt-1 text-sm text-slate-500">{role.description || (role.is_global ? 'Platform default role' : 'Company role')}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${role.is_global ? 'bg-blue-100 text-blue-700' : 'bg-violet-100 text-violet-700'}`}>{role.is_global ? 'Global • locked' : 'Company'}</span></div>{!role.is_global && canManageUsers && <div className="mt-3 flex gap-3"><button type="button" onClick={() => { setEditingRoleId(role.id); setRoleForm({ name: role.name, description: role.description || '' }); }} className="text-xs font-semibold text-blue-700">Edit</button><button type="button" onClick={() => deleteRole(role)} className="text-xs font-semibold text-red-600">Delete</button></div>}</div>)}</div>
                  </div>
                )}

                {activeTab === 'access' && (
                  <div className="space-y-4">
                    <h3 className="text-lg font-semibold">Access Management</h3>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-sm text-slate-600">This user profile is assigned to <strong>{selectedRole}</strong> and has access according to the selected module permissions below.</p>
                    </div>
                  </div>
                )}

                <div className="flex gap-3">
                  <button type="button" onClick={savePermissions} className="btn-primary">
                    Save Permissions
                  </button>
                  {canManageAccountStatus && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!selectedUser) return;
                        await api.patch(`/${params.domain}/users/${selectedUser.id}/status`, { isActive: !selectedUser.is_active });
                        await loadUsers();
                      }}
                      className="btn-secondary"
                    >
                      {selectedUser.is_active ? 'Deactivate User' : 'Activate User'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-slate-500">No user selected.</p>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

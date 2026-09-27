'use client';

import { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { hasMinRole, hasPermission } from '@/lib/permissions';
import { confirmAction, showMessage } from '@/lib/swal';

const PERMISSION_GROUPS = {
  employeeManagement: {
    title: 'Employee Management',
    items: [
      { label: 'View Employee', value: 'MANAGE_USERS' },
      { label: 'Create Employee', value: 'MANAGE_USERS' },
      { label: 'Edit Employee', value: 'MANAGE_USERS' },
      { label: 'Delete Employee', value: 'MANAGE_USERS' },
    ],
  },
  internManagement: {
    title: 'Intern Management',
    items: [
      { label: 'View Intern', value: 'MANAGE_INTERNS' },
      { label: 'Create Intern', value: 'MANAGE_INTERNS' },
      { label: 'Edit Intern', value: 'MANAGE_INTERNS' },
      { label: 'Delete Intern', value: 'MANAGE_INTERNS' },
    ],
  },
  taskManagement: {
    title: 'Task Management',
    items: [
      { label: 'Create Task', value: 'MANAGE_TASKS' },
      { label: 'Assign Task', value: 'MANAGE_TASKS' },
      { label: 'Update Task', value: 'MANAGE_TASKS' },
      { label: 'View Reports', value: 'VIEW_REPORTS' },
    ],
  },
  leaveManagement: {
    title: 'Leave Management',
    items: [
      { label: 'Apply Leave', value: 'VIEW_INTERN_LEAVE' },
      { label: 'Approve Leave', value: 'APPROVE_INTERN_LEAVE' },
      { label: 'Manage Leave Policy', value: 'MANAGE_LEAVE_SETTINGS' },
    ],
  },
  attendanceManagement: {
    title: 'Attendance Management',
    items: [
      { label: 'View Attendance', value: 'APPROVE_ATTENDANCE' },
      { label: 'Manage Attendance', value: 'APPROVE_ATTENDANCE' },
      { label: 'View Reports', value: 'VIEW_REPORTS' },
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
  const [activeTab, setActiveTab] = useState<'roles' | 'permissions' | 'modules' | 'access'>('permissions');
  const [roles, setRoles] = useState<CompanyRole[]>([]);
  const [roleForm, setRoleForm] = useState({ name: '', description: '' });
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleMessage, setRoleMessage] = useState('');

  const loadUsers = async () => {
    try {
      const rows = await api.get<UserRow[]>(`/${params.domain}/users`);
      const companyRoles = await api.get<CompanyRole[]>(`/${params.domain}/roles`);
      setUsers(rows || []);
      setRoles(companyRoles || []);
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

  useEffect(() => {
    loadUsers();
  }, [params.domain]);

  const selectedUser = useMemo(
    () => users.find((row) => row.id === selectedUserId) || null,
    [users, selectedUserId]
  );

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
      showMessage('Permissions updated successfully', 'success');
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Failed to update permissions');
    }
  };

  if (!canManageUsers && !canManageAccountStatus) {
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
          {['roles', 'permissions', 'modules', 'access'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab as 'roles' | 'permissions' | 'modules' | 'access')}
              className={`rounded-full px-4 py-2 text-sm font-medium ${activeTab === tab ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-[320px,1fr]">
          <div className="card p-4">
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
          </div>

          <div className="card p-5">
            {selectedUser ? (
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

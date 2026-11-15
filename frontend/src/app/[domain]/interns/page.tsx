'use client';

import { useCallback, useEffect, useState } from 'react';
import { BriefcaseBusiness, CircleAlert, Clock3, RefreshCw, Search, Trash2, UserPlus, UserRound, UserX, Users } from 'lucide-react';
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
interface RoleHierarchyResponse {
  roles: Array<{ name: string; departmentRequired: boolean; teamRequired: boolean; reportsToRequired: boolean }>;
}

const DEFAULT_LEAVE_OPTIONS = [
  { code: 'SICK', name: 'Sick Leave', defaultDays: 10 },
  { code: 'CASUAL', name: 'Casual Leave', defaultDays: 5 },
  { code: 'WFH', name: 'Work From Home', defaultDays: 10 },
  { code: 'FLEXI', name: 'Flexi Leave', defaultDays: 5 },
  { code: 'PAID', name: 'Paid Leave', defaultDays: 12 },
];

function currentInternshipCycle() {
  const now = new Date();
  return `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`;
}

export default function InternsPage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const { user } = useAuth();
  const normalizedRole = (user?.role || '').toUpperCase();
  const canCreateIntern = hasPermission(user, 'CREATE_INTERN')
    || hasPermission(user, 'MANAGE_INTERNS')
    || hasMinRole(normalizedRole, 'TEAM_LEAD');
  const canManageAccountStatus = hasPermission(user, 'MANAGE_ACCOUNT_STATUS') || hasMinRole(normalizedRole, 'DIRECTOR');
  const [interns, setInterns] = useState<Intern[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [placementRequirements, setPlacementRequirements] = useState({ department: true, team: true, reportsTo: true });
  const [showForm, setShowForm] = useState(false);
  const [credentials, setCredentials] = useState<{ internId: string; temporaryPassword: string; portalUrl: string; emailSent: boolean } | null>(null);
  const [form, setForm] = useState({ email: '', firstName: '', lastName: '', teamId: '', departmentId: '', internshipCycle: currentInternshipCycle(), reportsToUserId: '' });
  const [leaveConfig, setLeaveConfig] = useState(
    DEFAULT_LEAVE_OPTIONS.map((option) => ({
      code: option.code,
      name: option.name,
      enabled: true,
      allocatedDays: option.defaultDays,
    }))
  );
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [cycleFilter, setCycleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const [internRecords, availableTeams, availableDepartments, availableUsers, hierarchy] = await Promise.all([
        apiClient.get<Intern[]>(`/${params.domain}/interns`),
        apiClient.get<Team[]>(`/${params.domain}/teams`),
        apiClient.get<Department[]>(`/${params.domain}/departments`),
        canCreateIntern
          ? apiClient.get<UserOption[]>(`/${params.domain}/users/supervisors`)
          : Promise.resolve([] as UserOption[]),
        apiClient.get<RoleHierarchyResponse>(`/${params.domain}/role-hierarchy`),
      ]);
      setInterns(internRecords);
      setTeams(availableTeams);
      setDepartments(availableDepartments);
      setUsers(availableUsers);
      const internRole = hierarchy.roles.find((role) => role.name === 'INTERN');
      setPlacementRequirements({
        department: internRole?.departmentRequired ?? true,
        team: internRole?.teamRequired ?? true,
        reportsTo: internRole?.reportsToRequired ?? true,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load intern directory.');
    } finally {
      setIsLoading(false);
    }
  }, [apiClient, canCreateIntern, params.domain]);

  useEffect(() => { void load(); }, [load]);

  const filteredInterns = interns.filter((intern) => {
    const query = searchTerm.trim().toLowerCase();
    const matchesSearch = !query || [intern.first_name, intern.last_name, intern.intern_id, intern.department_name, intern.team_name, intern.internship_cycle]
      .some((value) => value?.toLowerCase().includes(query));
    const matchesStatus = statusFilter === 'ALL' || (statusFilter === 'ACTIVE' ? intern.is_active : !intern.is_active);
    return matchesSearch && matchesStatus && (!departmentFilter || intern.department_name === departmentFilter) && (!cycleFilter || intern.internship_cycle === cycleFilter);
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        departmentId: form.departmentId || null,
        teamId: form.teamId || null,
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
      <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800"><UserRound className="h-5 w-5" /></span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">Talent operations</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-950">Interns</h2>
            <p className="mt-1 text-sm text-slate-500">Manage placements, internship cycles, leave allowances, and account access.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} disabled={isLoading} className="btn-secondary gap-2"><RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh</button>
          {canCreateIntern && <button type="button" onClick={() => setShowForm(true)} className="btn-primary gap-2"><UserPlus className="h-4 w-4" />Create intern</button>}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Total interns</p><Users className="h-4 w-4 text-emerald-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{interns.length}</p><p className="mt-1 text-xs text-slate-500">Across all internship cycles</p></div>
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Active accounts</p><UserRound className="h-4 w-4 text-blue-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{interns.filter((intern) => intern.is_active).length}</p><p className="mt-1 text-xs text-slate-500">{interns.filter((intern) => !intern.is_active).length} inactive</p></div>
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Departments</p><BriefcaseBusiness className="h-4 w-4 text-teal-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{new Set(interns.map((intern) => intern.department_name).filter(Boolean)).size}</p><p className="mt-1 text-xs text-slate-500">With active placements</p></div>
        <div className="card p-4"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">Internship cycles</p><Clock3 className="h-4 w-4 text-amber-700" /></div><p className="mt-3 text-2xl font-semibold text-slate-950">{new Set(interns.map((intern) => intern.internship_cycle).filter(Boolean)).size}</p><p className="mt-1 text-xs text-slate-500">Current default: {currentInternshipCycle()}</p></div>
      </div>

      {loadError && <div role="alert" className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-semibold">Intern data could not be loaded</p><p className="mt-1">{loadError}</p></div></div>}

      {credentials && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-950">
          <div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold">Intern account created</h3><p className="mt-1">Share the temporary password securely and ask the intern to change it at first sign-in.</p></div><button type="button" onClick={() => setCredentials(null)} className="text-sm font-medium text-emerald-800 hover:text-emerald-950">Dismiss</button></div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2"><p><strong>Intern ID:</strong> {credentials.internId}</p><p><strong>Temporary password:</strong> {credentials.temporaryPassword}</p><p className="sm:col-span-2"><strong>Portal:</strong> {credentials.portalUrl}</p><p className="sm:col-span-2">{credentials.emailSent ? 'Credentials emailed to intern.' : 'Email could not be sent; share credentials securely.'}</p></div>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="card space-y-5">
          <div className="border-b border-slate-200 pb-4"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">New placement</p><h3 className="mt-1 text-lg font-semibold text-slate-950">Create intern account</h3><p className="mt-1 text-sm text-slate-500">Add profile details, placement, and leave allowance.</p></div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">Work email<input className="input-field mt-1" type="email" placeholder="intern@company.com" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            <label className="block text-sm font-medium text-slate-700">Internship cycle<input className="input-field mt-1" placeholder="2026-Q4" value={form.internshipCycle} onChange={(e) => setForm({ ...form, internshipCycle: e.target.value })} required /></label>
            <label className="block text-sm font-medium text-slate-700">First name<input className="input-field mt-1" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></label>
            <label className="block text-sm font-medium text-slate-700">Last name<input className="input-field mt-1" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required /></label>
            <label className="block text-sm font-medium text-slate-700">Department<select className="input-field mt-1" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })} required={placementRequirements.department}><option value="">{placementRequirements.department ? 'Select department' : 'Department (optional)'}</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-700">Team<select className="input-field mt-1" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} disabled={!form.departmentId} required={placementRequirements.team}><option value="">{placementRequirements.team ? 'Select team' : 'Team (optional)'}</option>{teams.filter((team) => team.department_id === form.departmentId).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
            <label className="block text-sm font-medium text-slate-700 md:col-span-2">Direct manager<select className="input-field mt-1" value={form.reportsToUserId} onChange={(e) => setForm({ ...form, reportsToUserId: e.target.value })} required={placementRequirements.reportsTo}><option value="">{placementRequirements.reportsTo ? 'Select manager' : 'Direct manager (optional)'}</option>{users.filter((u) => u.is_active && !['INTERN', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(u.role.toUpperCase())).map((u) => <option key={u.id} value={u.id}>{u.first_name} {u.last_name} ({u.role.replace(/_/g, ' ')})</option>)}</select></label>
          </div>

          <div className="border-t border-slate-200 pt-5">
            <div className="mb-3"><h3 className="font-semibold text-slate-900">Leave allowance</h3><p className="mt-1 text-sm text-slate-500">Choose the leave types and annual days assigned to this intern.</p></div>
            <div className="grid gap-3 md:grid-cols-2">
              {leaveConfig.map((item) => (
                <div key={item.code} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
                  <input
                    type="checkbox"
                    aria-label={`Enable ${item.name}`}
                    checked={item.enabled}
                    onChange={(e) => setLeaveConfig((current) => current.map((entry) => entry.code === item.code ? { ...entry, enabled: e.target.checked } : entry))}
                    className="h-4 w-4"
                  />
                  <div className="flex-1">
                    <p className="font-medium text-sm">{item.name}</p>
                  </div>
                  <input
                    type="number"
                    aria-label={`${item.name} days per year`}
                    min="0"
                    step="1"
                    value={item.allocatedDays}
                    disabled={!item.enabled}
                    onChange={(e) => setLeaveConfig((current) => current.map((entry) => entry.code === item.code ? { ...entry, allocatedDays: Number(e.target.value) || 0 } : entry))}
                    className="w-24 rounded-md border border-slate-300 px-2 py-2 text-sm disabled:bg-slate-100"
                  />
                  <span className="text-xs text-slate-500">days</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Create intern</button>
          </div>
        </form>
      )}

      <section className="card overflow-hidden !p-0">
        <div className="border-b border-slate-200 p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-semibold text-slate-900">Intern directory</h3><p className="mt-1 text-sm text-slate-500">Find placements and manage account status.</p></div><p className="text-sm text-slate-500">Showing <span className="font-semibold text-slate-900">{filteredInterns.length}</span> of {interns.length}</p></div>
          <div className="flex flex-col gap-2 lg:flex-row">
            <label className="relative min-w-56 flex-1"><span className="sr-only">Search interns</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input-field pl-9" type="search" placeholder="Search name, intern ID, team…" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} /></label>
            <select aria-label="Filter interns by department" className="input-field lg:w-52" value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.name}>{department.name}</option>)}</select>
            <select aria-label="Filter interns by cycle" className="input-field lg:w-44" value={cycleFilter} onChange={(event) => setCycleFilter(event.target.value)}><option value="">All cycles</option>{[...new Set(interns.map((intern) => intern.internship_cycle).filter(Boolean))].sort().map((cycle) => <option key={cycle} value={cycle}>{cycle}</option>)}</select>
            <select aria-label="Filter interns by account status" className="input-field lg:w-40" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select>
            {(searchTerm || departmentFilter || cycleFilter || statusFilter !== 'ALL') && <button type="button" onClick={() => { setSearchTerm(''); setDepartmentFilter(''); setCycleFilter(''); setStatusFilter('ALL'); }} className="btn-secondary">Clear filters</button>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3 font-semibold">Intern</th><th className="px-4 py-3 font-semibold">Department / team</th><th className="px-4 py-3 font-semibold">Cycle</th><th className="px-4 py-3 font-semibold">Status</th>{canManageAccountStatus && <th className="px-5 py-3 text-right font-semibold">Actions</th>}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {filteredInterns.map((intern) => (
                <tr key={intern.id} className="transition hover:bg-slate-50/80">
                  <td className="px-5 py-3"><div className="flex items-center gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xs font-semibold text-emerald-800">{intern.first_name[0]}{intern.last_name[0]}</span><div><p className="font-medium text-slate-900">{intern.first_name} {intern.last_name}</p><p className="mt-1 font-mono text-xs text-slate-500">{intern.intern_id}</p></div></div></td>
                  <td className="px-4 py-3"><p className="font-medium text-slate-800">{intern.department_name || 'Unassigned'}</p><p className="mt-1 text-xs text-slate-500">{intern.team_name || 'No team'}</p></td>
                  <td className="px-4 py-3"><span className="inline-flex rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{intern.internship_cycle || 'Unassigned'}</span></td>
                  <td className="px-4 py-3"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${intern.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}><span className={`h-1.5 w-1.5 rounded-full ${intern.is_active ? 'bg-emerald-600' : 'bg-slate-400'}`} />{intern.is_active ? 'Active' : 'Inactive'}</span><p className="mt-1 text-xs text-slate-500">{intern.status}</p></td>
                  {canManageAccountStatus && <td className="px-5 py-3"><div className="flex justify-end gap-1.5"><button type="button" aria-label={`${intern.is_active ? 'Deactivate' : 'Activate'} ${intern.first_name}`} title={intern.is_active ? 'Deactivate account' : 'Activate account'} onClick={() => handleAccountToggle(intern.user_id, !intern.is_active)} className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={processingId === intern.user_id}><UserX className="h-4 w-4" /></button><button type="button" aria-label={`Delete ${intern.first_name}`} title="Delete account" onClick={() => handleDeleteAccount(intern.user_id)} className="rounded-md border border-rose-200 p-2 text-rose-700 hover:bg-rose-50 disabled:opacity-40" disabled={processingId === intern.user_id}><Trash2 className="h-4 w-4" /></button></div></td>}
                </tr>
              ))}
              {filteredInterns.length === 0 && <tr><td colSpan={canManageAccountStatus ? 5 : 4} className="px-5 py-14 text-center"><div className="mx-auto flex max-w-sm flex-col items-center"><Search className="h-8 w-8 text-slate-300" /><p className="mt-3 font-medium text-slate-800">{isLoading ? 'Loading interns…' : interns.length ? 'No interns match these filters' : 'No interns have been added yet'}</p><p className="mt-1 text-sm text-slate-500">Adjust your search or add an intern to get started.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      </div>
    </DashboardLayout>
  );
}

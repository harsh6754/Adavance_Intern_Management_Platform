'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Building2, Network, Plus, Save, Trash2, Globe2 } from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { SAAlert, SACard, SAPage, SAPageHeader, SABadge, SASkeleton } from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { confirmAction } from '@/lib/swal';

interface DefaultTeam {
  id: string;
  name: string;
  description?: string | null;
  is_active: boolean;
}
interface DefaultDepartment {
  id: string;
  name: string;
  description?: string | null;
  is_active: boolean;
  teams: DefaultTeam[];
}
interface LocalEntry { kind: 'department' | 'team'; id: string; name: string; description?: string; department_name?: string; }
interface CompanyEntries { companyName: string; companyDomain: string; companyStatus: string; entries: LocalEntry[]; }
interface CatalogResponse { departments: DefaultDepartment[]; companyEntries: CompanyEntries[]; }

export default function PlatformDepartmentsTeamsPage({ params }: { params: { domain: string } }) {
  const api = useApi();
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<CatalogResponse>({ departments: [], companyEntries: [] });
  const [departmentForm, setDepartmentForm] = useState({ name: '', description: '' });
  const [teamForm, setTeamForm] = useState({ departmentId: '', name: '', description: '' });
  const [editingDepartmentId, setEditingDepartmentId] = useState<string | null>(null);
  const [editingTeam, setEditingTeam] = useState<{ id: string; departmentId: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    const response = await api.get<CatalogResponse>('/platform/organization-catalog');
    setCatalog(response);
  };

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    load().catch(loadError => setError(loadError instanceof Error ? loadError.message : 'Could not load catalog'))
      .finally(() => setLoading(false));
  }, [user?.role]);

  const runMutation = async (operation: () => Promise<unknown>, success: string): Promise<boolean> => {
    setSaving(true); setMessage(''); setError('');
    try {
      const result = await operation() as { syncErrors?: string[] };
      await load();
      setMessage(result.syncErrors?.length ? `${success} Some companies will receive the update on their next request.` : success);
      return true;
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : 'Operation failed');
      return false;
    } finally { setSaving(false); }
  };

  const saveDepartment = async (event: FormEvent) => {
    event.preventDefault();
    const body = { ...departmentForm };
    const saved = await runMutation(
      () => editingDepartmentId
        ? api.patch(`/platform/organization-catalog/departments/${editingDepartmentId}`, body)
        : api.post('/platform/organization-catalog/departments', body),
      editingDepartmentId ? 'Default department updated across companies.' : 'Default department published to all companies.'
    );
    if (!saved) return;
    setDepartmentForm({ name: '', description: '' });
    setEditingDepartmentId(null);
  };

  const saveTeam = async (event: FormEvent) => {
    event.preventDefault();
    const body = { ...teamForm };
    const saved = await runMutation(
      () => editingTeam
        ? api.patch(`/platform/organization-catalog/teams/${editingTeam.id}`, body)
        : api.post('/platform/organization-catalog/teams', body),
      editingTeam ? 'Default team updated across companies.' : 'Default team published to all companies.'
    );
    if (!saved) return;
    setTeamForm({ departmentId: '', name: '', description: '' });
    setEditingTeam(null);
  };

  const retire = async (kind: 'departments' | 'teams', id: string, name: string) => {
    if (!(await confirmAction(`Retire default ${kind === 'departments' ? 'department' : 'team'} "${name}" from all companies? Existing assignments will be preserved.`, { confirmText: 'Retire default' }))) return;
    await runMutation(() => api.delete(`/platform/organization-catalog/${kind}/${id}`), 'Default retired from all companies.');
  };

  const promote = async (companyDomain: string, entry: LocalEntry) => {
    if (!(await confirmAction(`Promote ${entry.kind} "${entry.name}" from ${companyDomain} to a default shared with every company?`, { confirmText: 'Promote to default' }))) return;
    await runMutation(
      () => api.post('/platform/organization-catalog/promote', { companyDomain, kind: entry.kind, id: entry.id }),
      `${entry.kind === 'department' ? 'Department' : 'Team'} promoted and synchronized to companies.`
    );
  };

  if (user?.role !== 'PLATFORM_ADMIN') return <DashboardLayout domain={params.domain}><div className="card p-6">Platform Admin access required.</div></DashboardLayout>;

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<Network size={18} />} title="Default Departments & Teams"
          subtitle="Publish organization defaults to every company. Company-created entries remain private to their company." />
        {message && <SAAlert type="success">{message}</SAAlert>}
        {error && <SAAlert type="error">{error}</SAAlert>}

        <div className="grid gap-4 xl:grid-cols-2">
          <SACard title={editingDepartmentId ? 'Edit default department' : 'Create default department'} subtitle="Changes are synchronized to every company.">
            <form onSubmit={saveDepartment} className="grid gap-3">
              <input className="sa-input" placeholder="Department name" value={departmentForm.name}
                onChange={event => setDepartmentForm(current => ({ ...current, name: event.target.value }))} maxLength={255} required />
              <input className="sa-input" placeholder="Description (optional)" value={departmentForm.description}
                onChange={event => setDepartmentForm(current => ({ ...current, description: event.target.value }))} />
              <div className="flex gap-2">
                <button className="sa-btn primary" disabled={saving}><Plus size={14} />{editingDepartmentId ? 'Save department' : 'Publish department'}</button>
                {editingDepartmentId && <button type="button" className="sa-btn ghost" onClick={() => { setEditingDepartmentId(null); setDepartmentForm({ name: '', description: '' }); }}>Cancel</button>}
              </div>
            </form>
          </SACard>
          <SACard title={editingTeam ? 'Edit default team' : 'Create default team'} subtitle="Every default team belongs to a default department.">
            <form onSubmit={saveTeam} className="grid gap-3">
              <select className="sa-input" value={teamForm.departmentId}
                onChange={event => setTeamForm(current => ({ ...current, departmentId: event.target.value }))} required>
                <option value="">Select default department</option>
                {catalog.departments.filter(department => department.is_active).map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
              </select>
              <input className="sa-input" placeholder="Team name" value={teamForm.name}
                onChange={event => setTeamForm(current => ({ ...current, name: event.target.value }))} maxLength={255} required />
              <input className="sa-input" placeholder="Description (optional)" value={teamForm.description}
                onChange={event => setTeamForm(current => ({ ...current, description: event.target.value }))} />
              <div className="flex gap-2">
                <button className="sa-btn primary" disabled={saving}><Plus size={14} />{editingTeam ? 'Save team' : 'Publish team'}</button>
                {editingTeam && <button type="button" className="sa-btn ghost" onClick={() => { setEditingTeam(null); setTeamForm({ departmentId: '', name: '', description: '' }); }}>Cancel</button>}
              </div>
            </form>
          </SACard>
        </div>

        <SACard title="Shared defaults" subtitle={`${catalog.departments.filter(item => item.is_active).length} active departments · ${catalog.departments.reduce((sum, item) => sum + item.teams.filter(team => team.is_active).length, 0)} active teams`}>
          {loading ? <SASkeleton rows={7} /> : <div className="divide-y divide-slate-100">
            {catalog.departments.map(department => (
              <div key={department.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2"><Building2 size={16} className="text-blue-600" /><h3 className="font-semibold text-slate-900">{department.name}</h3>{!department.is_active && <SABadge status="RETIRED" />}</div>
                  {department.is_active && <div className="flex gap-2">
                    <button className="sa-btn ghost sm" onClick={() => { setEditingDepartmentId(department.id); setDepartmentForm({ name: department.name, description: department.description || '' }); }}><Save size={12} />Edit</button>
                    <button className="sa-btn ghost sm" onClick={() => retire('departments', department.id, department.name)}><Trash2 size={12} />Retire</button>
                  </div>}
                </div>
                {department.description && <p className="mt-1 text-sm text-slate-500">{department.description}</p>}
                <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {department.teams.map(team => <div key={team.id} className="flex items-start justify-between gap-2 rounded-md border border-slate-200 p-3">
                    <div><p className="flex items-center gap-2 text-sm font-medium text-slate-800"><Network size={13} className="text-emerald-600" />{team.name}</p>{team.description && <p className="mt-1 text-xs text-slate-500">{team.description}</p>}{!team.is_active && <span className="text-xs text-slate-500">Retired</span>}</div>
                    {team.is_active && <div className="flex shrink-0 gap-1">
                      <button aria-label={`Edit ${team.name}`} title="Edit team" className="sa-btn ghost sm" onClick={() => { setEditingTeam({ id: team.id, departmentId: department.id }); setTeamForm({ departmentId: department.id, name: team.name, description: team.description || '' }); }}><Save size={12} /></button>
                      <button aria-label={`Retire ${team.name}`} title="Retire team" className="sa-btn ghost sm" onClick={() => retire('teams', team.id, team.name)}><Trash2 size={12} /></button>
                    </div>}
                  </div>)}
                </div>
              </div>
            ))}
          </div>}
        </SACard>

        <SACard title="Company-owned departments and teams" subtitle="Visible to Platform Admins for oversight; each entry remains restricted to its owning company.">
          {loading ? <SASkeleton rows={5} /> : catalog.companyEntries.length === 0
            ? <p className="text-sm text-slate-500">No company-owned departments or teams found.</p>
            : <div className="grid gap-3 lg:grid-cols-2">{catalog.companyEntries.map(company => <div key={company.companyDomain} className="rounded-md border border-slate-200 p-4">
              <div className="mb-3 flex items-center justify-between gap-2"><div><p className="font-semibold text-slate-900">{company.companyName}</p><p className="text-xs text-slate-500">{company.companyDomain}</p></div><SABadge status={company.companyStatus} /></div>
              <div className="space-y-2">{company.entries.map(entry => <div key={`${entry.kind}-${entry.id}`} className="flex items-center justify-between gap-2 text-sm"><span className="text-slate-700">{entry.kind === 'team' && entry.department_name ? `${entry.department_name} → ` : ''}{entry.name}</span><button className="sa-btn ghost sm" disabled={saving} onClick={() => promote(company.companyDomain, entry)}><Globe2 size={12} />Make default</button></div>)}</div>
            </div>)}</div>}
        </SACard>
      </SAPage>
    </DashboardLayout>
  );
}

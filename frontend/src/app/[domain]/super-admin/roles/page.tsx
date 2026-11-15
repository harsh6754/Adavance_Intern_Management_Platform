'use client';

import { FormEvent, useEffect, useState } from 'react';
import { ShieldCheck, Globe2, Building2, Check, X, Clock3 } from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { RoleHierarchyEditor, type RoleHierarchyEntry } from '@/components/RoleHierarchyEditor';
import { useApi, useAuth } from '@/lib/auth-context';
import { confirmAction } from '@/lib/swal';

interface GlobalRole { id: string; name: string; description?: string; permissions?: string[]; is_default: boolean; }
interface CompanyRole extends GlobalRole { companyName: string; companyDomain: string; is_global: boolean; }
interface HierarchyCompany {
  id: string;
  name: string;
  domain: string;
  allowCompanyRoleHierarchy: boolean;
  hasCompanyHierarchy: boolean;
  hierarchyAccessRequestStatus: string | null;
}
interface HierarchyAccessRequest {
  id: string;
  companyId: string;
  companyName: string;
  companyDomain: string;
  requesterName: string;
  requesterEmail: string;
  createdAt: string;
}

export default function PlatformRolesPage({ params }: { params: { domain: string } }) {
  const api = useApi();
  const { user } = useAuth();
  const [globalRoles, setGlobalRoles] = useState<GlobalRole[]>([]);
  const [companyRoles, setCompanyRoles] = useState<CompanyRole[]>([]);
  const [form, setForm] = useState({ name: '', description: '', isDefault: false });
  const [message, setMessage] = useState('');
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [hierarchy, setHierarchy] = useState<RoleHierarchyEntry[]>([]);
  const [hierarchyCompanies, setHierarchyCompanies] = useState<HierarchyCompany[]>([]);
  const [hierarchyRequests, setHierarchyRequests] = useState<HierarchyAccessRequest[]>([]);

  const load = async () => {
    const [rolesData, hierarchyData, requestData] = await Promise.all([
      api.get<{ globalRoles: GlobalRole[]; companyRoles: CompanyRole[] }>('/platform/roles'),
      api.get<{ hierarchy: RoleHierarchyEntry[]; companies: HierarchyCompany[] }>('/platform/role-hierarchy'),
      api.get<{ requests: HierarchyAccessRequest[] }>('/platform/role-hierarchy/requests'),
    ]);
    setGlobalRoles(rolesData.globalRoles || []);
    setCompanyRoles(rolesData.companyRoles || []);
    setHierarchy(hierarchyData.hierarchy || []);
    setHierarchyCompanies(hierarchyData.companies || []);
    setHierarchyRequests(requestData.requests || []);
  };

  useEffect(() => { if (user?.role === 'PLATFORM_ADMIN') load().catch((error) => setMessage(error instanceof Error ? error.message : 'Unable to load roles')); }, [user?.role]);

  useEffect(() => {
    const refreshHierarchy = (event: StorageEvent) => {
      if (event.key !== 'role-hierarchy-updated') return;
      api.get<{ hierarchy: RoleHierarchyEntry[] }>('/platform/role-hierarchy')
        .then((result) => setHierarchy(result.hierarchy || []))
        .catch((error) => setMessage(error instanceof Error ? error.message : 'Unable to refresh platform hierarchy'));
    };
    window.addEventListener('storage', refreshHierarchy);
    return () => window.removeEventListener('storage', refreshHierarchy);
  }, [api]);

  const createRole = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api.post('/platform/roles', form);
      setForm({ name: '', description: '', isDefault: false });
      setMessage('Global role created and shared with all companies.');
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to create role'); }
  };

  const saveRole = async (event: FormEvent) => {
    event.preventDefault();
    try {
      if (editingRoleId) await api.patch(`/platform/roles/${editingRoleId}`, form);
      else await api.post('/platform/roles', form);
      setForm({ name: '', description: '', isDefault: false });
      setEditingRoleId(null);
      setMessage(editingRoleId ? 'Global role updated across all companies.' : 'Global role created and shared with all companies.');
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to save role'); }
  };

  const deleteRole = async (role: GlobalRole) => {
    if (!(await confirmAction(`Delete ${role.name} from all companies?`, { confirmText: 'Delete role' }))) return;
    try { await api.delete(`/platform/roles/${role.id}`); setMessage('Global role deleted from all companies.'); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to delete role'); }
  };

  const setCompanyHierarchyAccess = async (company: HierarchyCompany, enabled: boolean) => {
    try {
      await api.patch(`/platform/role-hierarchy/companies/${company.id}`, { allowCompanyRoleHierarchy: enabled });
      setHierarchyCompanies((current) => current.map((item) => item.id === company.id
        ? { ...item, allowCompanyRoleHierarchy: enabled }
        : item));
      setMessage(`${company.name}: company admin hierarchy customization ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to change company hierarchy access');
    }
  };

  const decideHierarchyRequest = async (request: HierarchyAccessRequest, decision: 'approve' | 'reject') => {
    try {
      const result = await api.patch<{ message: string; notificationSent: boolean; notificationError?: string }>(
        `/platform/role-hierarchy/requests/${request.id}`,
        { decision }
      );
      setMessage(result.notificationSent
        ? `${result.message} A notification email was sent to ${request.requesterEmail}.`
        : `${result.message} Email notification failed: ${result.notificationError || 'unknown error'}`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to process hierarchy access request');
    }
  };

  const resetCompanyHierarchy = async (company: HierarchyCompany) => {
    if (!(await confirmAction(`Reset ${company.name} to the platform default hierarchy?`, { confirmText: 'Reset hierarchy' }))) return;
    try {
      await api.delete(`/platform/role-hierarchy/companies/${company.id}`);
      setHierarchyCompanies((current) => current.map((item) => item.id === company.id ? { ...item, hasCompanyHierarchy: false } : item));
      setMessage(`${company.name} now inherits the platform default hierarchy.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to reset company hierarchy');
    }
  };

  if (user?.role !== 'PLATFORM_ADMIN') return <DashboardLayout domain={params.domain}><div className="card p-6">Platform Admin access required.</div></DashboardLayout>;

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-600">Platform administration</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Roles & hierarchy</h1>
          <p className="mt-2 text-sm text-slate-500">Manage shared roles, the platform-wide hierarchy default, and company override access.</p>
        </div>
        {message && <div className="card border-blue-200 bg-blue-50 p-4 text-sm text-blue-700">{message}</div>}

        <section className="card space-y-4 border-t-4 border-t-blue-600">
          <div className="flex items-center gap-3">
            <Globe2 className="h-5 w-5 text-blue-600" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Platform default hierarchy</h2>
              <p className="text-sm text-slate-500">Applies to every company that has not saved its own company default.</p>
            </div>
          </div>
          <RoleHierarchyEditor
            roles={hierarchy}
            studioHref={`/${params.domain}/hierarchy-studio?scope=platform`}
          />
        </section>

        <section className="card">
          <div className="mb-4 flex items-center gap-3">
            <Clock3 className="h-5 w-5 text-amber-600" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Company access requests</h2>
              <p className="text-sm text-slate-500">Review requests before a company admin can save or select company hierarchies.</p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {hierarchyRequests.map((request) => (
              <div key={request.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div>
                  <p className="font-semibold text-slate-800">{request.companyName} <span className="font-normal text-slate-500">({request.companyDomain})</span></p>
                  <p className="mt-1 text-sm text-slate-600">Requested by {request.requesterName} · {request.requesterEmail}</p>
                  <p className="mt-1 text-xs text-slate-400">{new Date(request.createdAt).toLocaleString()}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void decideHierarchyRequest(request, 'approve')} className="btn-primary inline-flex items-center gap-2">
                    <Check className="h-4 w-4" />Approve
                  </button>
                  <button type="button" onClick={() => void decideHierarchyRequest(request, 'reject')} className="btn-secondary inline-flex items-center gap-2">
                    <X className="h-4 w-4" />Reject
                  </button>
                </div>
              </div>
            ))}
            {hierarchyRequests.length === 0 && <p className="py-5 text-center text-sm text-slate-500">There are no pending hierarchy access requests.</p>}
          </div>
        </section>

        <section className="card">
          <div className="mb-4 flex items-center gap-3">
            <Building2 className="h-5 w-5 text-violet-600" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Company hierarchy access</h2>
              <p className="text-sm text-slate-500">Grant or revoke the company PRIMARY_ADMIN’s right to create a company-only hierarchy default.</p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {hierarchyCompanies.map((company) => (
              <div key={company.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold text-slate-800">{company.name}</p>
                  <p className="text-xs text-slate-500">
                    {company.hasCompanyHierarchy ? 'Using a company-specific default' : 'Inheriting the platform default'} · {company.domain}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {company.hasCompanyHierarchy && <button type="button" onClick={() => void resetCompanyHierarchy(company)} className="text-sm font-semibold text-blue-700">Reset to platform</button>}
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${company.allowCompanyRoleHierarchy ? 'bg-emerald-50 text-emerald-700' : company.hierarchyAccessRequestStatus === 'PENDING' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>
                    {company.allowCompanyRoleHierarchy ? 'Editing approved' : company.hierarchyAccessRequestStatus === 'PENDING' ? 'Request pending' : company.hierarchyAccessRequestStatus === 'REJECTED' ? 'Last request rejected' : 'Read-only'}
                  </span>
                  {company.allowCompanyRoleHierarchy && <button type="button" onClick={() => void setCompanyHierarchyAccess(company, false)} className="text-sm font-semibold text-red-700">Revoke access</button>}
                </div>
              </div>
            ))}
            {hierarchyCompanies.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No companies are registered yet.</p>}
          </div>
        </section>

        <form onSubmit={saveRole} className="card space-y-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-50 p-3 text-blue-600"><ShieldCheck className="h-5 w-5" /></div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{editingRoleId ? 'Edit default role' : 'Create default role'}</h2>
              <p className="text-sm text-slate-500">Platform roles are synchronized to every company and locked for company admins.</p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <input className="input-field" placeholder="Role name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
            <input className="input-field" placeholder="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={form.isDefault} onChange={(event) => setForm({ ...form, isDefault: event.target.checked })} className="h-4 w-4 accent-blue-600" />
            Set as the default role for all companies
          </label>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary">{editingRoleId ? 'Save changes' : 'Create and publish'}</button>
            {editingRoleId && <button type="button" onClick={() => { setEditingRoleId(null); setForm({ name: '', description: '', isDefault: false }); }} className="btn-secondary">Cancel</button>}
          </div>
        </form>

        <section className="card">
          <div className="mb-4 flex items-center gap-3">
            <Globe2 className="h-5 w-5 text-blue-600" />
            <div><h2 className="text-lg font-bold text-slate-900">Platform default roles</h2><p className="text-sm text-slate-500">These roles are available in every company.</p></div>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {globalRoles.map((role) => (
              <div key={role.id} className="rounded-xl border border-blue-100 bg-blue-50/40 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-semibold text-slate-800">{role.name}</p><p className="mt-1 text-xs text-slate-500">{role.description || 'Platform role'}</p></div>
                  {role.is_default && <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold uppercase text-emerald-700">Default</span>}
                </div>
                <div className="mt-3 flex gap-3">
                  <button type="button" onClick={() => { setEditingRoleId(role.id); setForm({ name: role.name, description: role.description || '', isDefault: role.is_default }); }} className="text-xs font-semibold text-blue-700">Edit</button>
                  <button type="button" onClick={() => deleteRole(role)} className="text-xs font-semibold text-red-600">Delete</button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="mb-4 flex items-center gap-3">
            <Building2 className="h-5 w-5 text-violet-600" />
            <div><h2 className="text-lg font-bold text-slate-900">Company-created roles</h2><p className="text-sm text-slate-500">Visible for audit only. Platform Admin cannot edit or delete these roles.</p></div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b text-xs uppercase tracking-wide text-slate-400"><th className="pb-3 pr-4">Role</th><th className="pb-3 pr-4">Company</th><th className="pb-3">Type</th></tr></thead>
              <tbody>
                {companyRoles.map((role) => (
                  <tr key={`${role.companyDomain}-${role.id}`} className="border-b last:border-0">
                    <td className="py-3 pr-4 font-semibold text-slate-800">{role.name}</td>
                    <td className="py-3 pr-4 text-slate-600">{role.companyName} <span className="text-xs text-slate-400">({role.companyDomain})</span></td>
                    <td className="py-3"><span className="rounded-full bg-violet-100 px-2 py-1 text-xs font-semibold text-violet-700">Company-owned • read-only</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {companyRoles.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No company-created roles yet.</p>}
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}

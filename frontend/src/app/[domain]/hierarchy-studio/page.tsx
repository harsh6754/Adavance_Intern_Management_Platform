'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUp,
  Building2,
  Check,
  GripVertical,
  Minus,
  Plus,
  Save,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { RoleHierarchyEntry } from '@/components/RoleHierarchyEditor';
import { useApi, useAuth } from '@/lib/auth-context';
import { isCompanyAdmin } from '@/lib/permissions';

interface StudioRole {
  name: string;
  description?: string;
}

interface CompanyHierarchySettings {
  roles: RoleHierarchyEntry[];
  isCompanyDefault: boolean;
  canManage: boolean;
  accessRequestStatus: string | null;
}

interface SavedHierarchy {
  id: string;
  name: string;
  roles: RoleHierarchyEntry[];
  isDefault: boolean;
}

interface StudioPageProps {
  params: { domain: string };
  searchParams: { scope?: string };
}

const RESERVED_ROLES = new Set(['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN']);
const normalizeRoleName = (name: string) => name.toUpperCase().replace(/[ -]/g, '_');

export default function HierarchyStudioPage({ params, searchParams }: StudioPageProps) {
  const api = useApi();
  const { user, isLoading: authLoading } = useAuth();
  const scope = searchParams.scope === 'platform' ? 'platform' : 'company';
  const isPlatform = scope === 'platform';
  const [roles, setRoles] = useState<RoleHierarchyEntry[]>([]);
  const [hierarchies, setHierarchies] = useState<SavedHierarchy[]>([]);
  const [selectedHierarchyId, setSelectedHierarchyId] = useState('');
  const [hierarchyName, setHierarchyName] = useState('');
  const [availableRoles, setAvailableRoles] = useState<StudioRole[]>([]);
  const [selectedRole, setSelectedRole] = useState('');
  const [search, setSearch] = useState('');
  const [draggedRole, setDraggedRole] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [accessRequestStatus, setAccessRequestStatus] = useState<string | null>(null);
  const [requestingAccess, setRequestingAccess] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError('');
      try {
        if (isPlatform) {
          if (user?.role !== 'PLATFORM_ADMIN') throw new Error('Platform Admin access required.');
          const [hierarchyData, roleData, savedData] = await Promise.all([
            api.get<{ hierarchy: RoleHierarchyEntry[] }>('/platform/role-hierarchy'),
            api.get<{ globalRoles: StudioRole[] }>('/platform/roles'),
            api.get<{ hierarchies: SavedHierarchy[] }>('/platform/role-hierarchies'),
          ]);
          if (cancelled) return;
          const savedHierarchies = savedData.hierarchies || [];
          const defaultHierarchy = savedHierarchies.find((hierarchy) => hierarchy.isDefault);
          setHierarchies(savedHierarchies);
          setSelectedHierarchyId(defaultHierarchy?.id || '');
          setRoles(defaultHierarchy?.roles || hierarchyData.hierarchy || []);
          setAvailableRoles((roleData.globalRoles || []).filter((role) => !RESERVED_ROLES.has(role.name.toUpperCase())));
          setCanManage(true);
          const loadedRoles = defaultHierarchy?.roles || hierarchyData.hierarchy || [];
          setSelectedRole(loadedRoles[loadedRoles.length - 1]?.name || '');
        } else {
          const [hierarchyData, roleData, savedData] = await Promise.all([
            api.get<CompanyHierarchySettings>(`/${params.domain}/role-hierarchy`),
            api.get<StudioRole[]>(`/${params.domain}/roles`),
            api.get<{ hierarchies: SavedHierarchy[] }>(`/${params.domain}/role-hierarchies`),
          ]);
          if (cancelled) return;
          const savedHierarchies = savedData.hierarchies || [];
          const defaultHierarchy = savedHierarchies.find((hierarchy) => hierarchy.isDefault);
          setHierarchies(savedHierarchies);
          setSelectedHierarchyId(defaultHierarchy?.id || '');
          setRoles(defaultHierarchy?.roles || hierarchyData.roles || []);
          setAvailableRoles((roleData || []).filter((role) => !RESERVED_ROLES.has(role.name.toUpperCase())));
          setCanManage(hierarchyData.canManage);
          setAccessRequestStatus(hierarchyData.accessRequestStatus);
          const loadedRoles = defaultHierarchy?.roles || hierarchyData.roles || [];
          setSelectedRole(loadedRoles[loadedRoles.length - 1]?.name || '');
          if (!hierarchyData.canManage) setMessage('This hierarchy is read-only. Ask the Platform Admin to enable company hierarchy management.');
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Unable to load hierarchy studio.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => { cancelled = true; };
  }, [api, authLoading, isPlatform, params.domain, user?.role]);

  useEffect(() => {
    if (authLoading || isPlatform) return;
    const refreshAccess = () => {
      if (document.visibilityState !== 'visible') return;
      api.get<CompanyHierarchySettings>(`/${params.domain}/role-hierarchy`)
        .then((settings) => {
          if (settings.canManage && !canManage) {
            setMessage('Platform Admin approved hierarchy editing. You can now manage company hierarchies.');
          }
          setCanManage(settings.canManage);
          setAccessRequestStatus(settings.accessRequestStatus);
        })
        .catch((refreshError) => {
          setError(refreshError instanceof Error ? refreshError.message : 'Unable to refresh hierarchy access.');
        });
    };
    window.addEventListener('focus', refreshAccess);
    document.addEventListener('visibilitychange', refreshAccess);
    return () => {
      window.removeEventListener('focus', refreshAccess);
      document.removeEventListener('visibilitychange', refreshAccess);
    };
  }, [api, authLoading, canManage, isPlatform, params.domain]);

  const availableRoleNames = useMemo(
    () => new Set(availableRoles.map((role) => normalizeRoleName(role.name))),
    [availableRoles]
  );
  const filteredRoles = useMemo(
    () => availableRoles.filter((role) => role.name.toLowerCase().includes(search.toLowerCase())),
    [availableRoles, search]
  );
  const returnHref = isPlatform
    ? `/${params.domain}/super-admin/roles`
    : `/${params.domain}/administration`;

  const reorderRole = (sourceName: string, targetIndex: number) => {
    if (!canManage) return;
    if (targetIndex < 0 || targetIndex > roles.length) return;
    const next = [...roles];
    const normalizedSource = normalizeRoleName(sourceName);
    const sourceIndex = next.findIndex((role) => normalizeRoleName(role.name) === normalizedSource);
    let moved: RoleHierarchyEntry;
    if (sourceIndex < 0) {
      const available = availableRoles.find((role) => normalizeRoleName(role.name) === normalizedSource);
      if (!available) return;
      moved = {
        name: normalizeRoleName(available.name),
        level: 0,
        departmentRequired: true,
        teamRequired: false,
        reportsToRequired: true,
      };
    } else {
      if (sourceIndex === targetIndex) return;
      [moved] = next.splice(sourceIndex, 1);
    }
    next.splice(targetIndex, 0, moved);
    if (targetIndex === next.length - 1) next[targetIndex] = { ...next[targetIndex], reportsToRequired: false };
    const normalized = next.map((role, index) => ({ ...role, level: index + 1 }));
    setRoles(normalized);
    setSelectedRole(moved.name);
  };

  const selectHierarchy = (hierarchy: SavedHierarchy) => {
    setSelectedHierarchyId(hierarchy.id);
    setRoles(hierarchy.roles);
    setHierarchyName('');
    setSelectedRole(hierarchy.roles[hierarchy.roles.length - 1]?.name || '');
  };

  const removeRole = (roleName: string) => {
    if (!canManage) return;
    const remaining = roles
      .filter((role) => role.name !== roleName)
      .map((role, index) => ({ ...role, level: index + 1 }));
    if (remaining.length > 0) remaining[remaining.length - 1] = { ...remaining[remaining.length - 1], reportsToRequired: false };
    setRoles(remaining);
    setSelectedRole(remaining[remaining.length - 1]?.name || '');
  };

  const updateRule = (roleName: string, field: 'departmentRequired' | 'teamRequired' | 'reportsToRequired', checked: boolean) => {
    setRoles((current) => current.map((role, index) => {
      if (role.name !== roleName) return role;
      if (field === 'departmentRequired' && !checked) {
        return { ...role, departmentRequired: false, teamRequired: false };
      }
      if (field === 'teamRequired' && checked) {
        return { ...role, departmentRequired: true, teamRequired: true };
      }
      if (field === 'reportsToRequired' && index === current.length - 1) return role;
      return { ...role, [field]: checked };
    }));
  };

  const save = async () => {
    if (!canManage || saving || roles.length === 0 || !hierarchyName.trim()) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const hierarchyRoles = roles.filter((role) => availableRoleNames.has(normalizeRoleName(role.name)));
      if (hierarchyRoles.length !== roles.length) {
        throw new Error('One or more hierarchy roles are no longer available. Reload the Studio and try again.');
      }
      if (isPlatform) {
        const result = await api.post<{ hierarchy: SavedHierarchy }>('/platform/role-hierarchies', { name: hierarchyName, roles });
        setHierarchies((current) => [...current, result.hierarchy].sort((a, b) => a.name.localeCompare(b.name)));
        setSelectedHierarchyId(result.hierarchy.id);
        setRoles(result.hierarchy.roles);
      } else {
        const result = await api.post<{ hierarchy: SavedHierarchy }>(`/${params.domain}/role-hierarchies`, { name: hierarchyName, roles });
        setHierarchies((current) => [...current, result.hierarchy].sort((a, b) => a.name.localeCompare(b.name)));
        setSelectedHierarchyId(result.hierarchy.id);
        setRoles(result.hierarchy.roles);
      }
      setHierarchyName('');
      setMessage('Hierarchy saved. Set it as the default when you are ready.');
      localStorage.setItem('role-hierarchy-updated', String(Date.now()));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save hierarchy.');
    } finally {
      setSaving(false);
    }
  };

  const saveChanges = async () => {
    if (!canManage || saving || !selectedHierarchyId || roles.length === 0) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const result = isPlatform
        ? await api.put<{ hierarchy: SavedHierarchy }>(`/platform/role-hierarchies/${selectedHierarchyId}`, { roles })
        : await api.put<{ hierarchy: SavedHierarchy }>(`/${params.domain}/role-hierarchies/${selectedHierarchyId}`, { roles });
      setHierarchies((current) => current.map((hierarchy) => hierarchy.id === result.hierarchy.id ? result.hierarchy : hierarchy));
      setRoles(result.hierarchy.roles);
      setMessage(`Changes saved to ${result.hierarchy.name}.`);
      localStorage.setItem('role-hierarchy-updated', String(Date.now()));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save hierarchy changes.');
    } finally {
      setSaving(false);
    }
  };

  const setAsDefault = async () => {
    if (!canManage || !selectedHierarchyId || saving || hasUnsavedChanges) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      if (isPlatform) {
        const result = await api.patch<{ hierarchy: SavedHierarchy }>(`/platform/role-hierarchies/${selectedHierarchyId}/default`, {});
        setHierarchies((current) => current.map((hierarchy) => ({ ...hierarchy, isDefault: hierarchy.id === result.hierarchy.id })));
        setRoles(result.hierarchy.roles);
      } else {
        const result = await api.patch<{ hierarchy: SavedHierarchy }>(`/${params.domain}/role-hierarchies/${selectedHierarchyId}/default`, {});
        setHierarchies((current) => current.map((hierarchy) => ({ ...hierarchy, isDefault: hierarchy.id === result.hierarchy.id })));
        setRoles(result.hierarchy.roles);
      }
      setMessage('Selected hierarchy is now the default.');
      localStorage.setItem('role-hierarchy-updated', String(Date.now()));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to set hierarchy as default.');
    } finally {
      setSaving(false);
    }
  };

  const requestAccess = async () => {
    if (isPlatform || requestingAccess || accessRequestStatus === 'PENDING') return;
    setRequestingAccess(true);
    setError('');
    try {
      const result = await api.post<{ status: string; message: string; notificationSent: boolean; notificationError?: string }>(
        `/${params.domain}/role-hierarchy/permission-request`,
        {}
      );
      setAccessRequestStatus(result.status);
      setMessage(result.notificationSent ? result.message : `${result.message}${result.notificationError ? ` ${result.notificationError}` : ''}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to request hierarchy editing access.');
    } finally {
      setRequestingAccess(false);
    }
  };

  const canvasRoles = [...roles].reverse();
  const selected = roles.find((role) => role.name === selectedRole) || null;
  const selectedHierarchy = hierarchies.find((hierarchy) => hierarchy.id === selectedHierarchyId) || null;
  const hasUnsavedChanges = Boolean(
    selectedHierarchy && JSON.stringify(roles) !== JSON.stringify(selectedHierarchy.roles)
  );

  return (
    <main className="flex min-h-screen flex-col bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-4 shadow-sm sm:px-7">
        <div className="flex items-center gap-3">
          <Link href={returnHref} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Return to administration">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="rounded-xl bg-blue-50 p-2.5 text-blue-700"><Building2 className="h-5 w-5" /></div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700">{isPlatform ? 'Platform default' : 'Company hierarchy'}</p>
            <h1 className="text-xl font-bold">Hierarchy Studio</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {message && <span className="mr-2 hidden items-center gap-1 text-sm font-medium text-emerald-700 sm:flex"><Check className="h-4 w-4" />{message}</span>}
          {canManage && (
            <>
              <input
                value={hierarchyName}
                onChange={(event) => setHierarchyName(event.target.value)}
                placeholder="New hierarchy name"
                maxLength={80}
                className="input-field w-44 text-sm"
                aria-label="Name for the new hierarchy"
              />
              <button type="button" onClick={() => void save()} disabled={saving || loading || roles.length === 0 || !hierarchyName.trim()} className="btn-primary inline-flex items-center gap-2">
                <Save className="h-4 w-4" />{saving ? 'Saving...' : 'Save as new'}
              </button>
              <button type="button" onClick={() => void saveChanges()} disabled={saving || loading || !selectedHierarchyId || !hasUnsavedChanges} className="btn-secondary inline-flex items-center gap-2">
                <Save className="h-4 w-4" />Save changes
              </button>
              <button type="button" onClick={() => void setAsDefault()} disabled={saving || loading || !selectedHierarchyId || hasUnsavedChanges || hierarchies.some((hierarchy) => hierarchy.id === selectedHierarchyId && hierarchy.isDefault)} className="btn-secondary inline-flex items-center gap-2">
                <Check className="h-4 w-4" />Set as default
              </button>
            </>
          )}
          <Link href={returnHref} className="btn-secondary inline-flex items-center gap-2">
            <X className="h-4 w-4" />Close
          </Link>
        </div>
      </header>

      {error && <div role="alert" className="mx-4 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:mx-7">{error}</div>}
      {message && <div role="status" className="mx-4 mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 sm:mx-7">{message}</div>}
      {!isPlatform && !canManage && isCompanyAdmin(user?.role) && (
        <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:mx-7">
          <div>
            <p className="font-semibold text-amber-950">Company hierarchy editing requires approval</p>
            <p className="mt-1 text-sm text-amber-800">
              {accessRequestStatus === 'PENDING'
                ? 'Your request is pending Platform Admin review.'
                : accessRequestStatus === 'REJECTED'
                  ? 'Your previous request was declined. You can submit a new request.'
                  : 'Request permission from the Platform Admin before creating a company-specific hierarchy.'}
            </p>
          </div>
          <button type="button" onClick={() => void requestAccess()} disabled={requestingAccess || accessRequestStatus === 'PENDING'} className="btn-primary">
            {requestingAccess ? 'Sending request...' : accessRequestStatus === 'PENDING' ? 'Request pending' : 'Request edit permission'}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-7">
        <div>
          <p className="text-sm font-semibold">Organization canvas</p>
          <p className="text-xs text-slate-500">{canManage ? 'Drag roles from the role panel or canvas to compose and order this hierarchy.' : 'Review the current hierarchy. Request edit access to create or change company hierarchies.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hierarchies.length > 0 && (
            <label className="mr-2 flex items-center gap-2 text-xs font-medium text-slate-600">
              Saved hierarchies
              <select
                value={selectedHierarchyId}
                onChange={(event) => {
                  const hierarchy = hierarchies.find((saved) => saved.id === event.target.value);
                  if (hierarchy) selectHierarchy(hierarchy);
                }}
                className="input-field min-w-40 py-2 text-sm"
              >
                {hierarchies.map((hierarchy) => <option key={hierarchy.id} value={hierarchy.id}>{hierarchy.name}{hierarchy.isDefault ? ' (default)' : ''}</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={() => setZoom((value) => Math.max(70, value - 10))} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Zoom out">
            <Minus className="h-4 w-4" />
          </button>
          <span className="w-12 text-center text-xs font-semibold text-slate-600">{zoom}%</span>
          <button type="button" onClick={() => setZoom((value) => Math.min(120, value + 10))} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Zoom in">
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setZoom(100)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label="Reset canvas zoom">
            <ArrowDownToLine className="h-4 w-4 rotate-180" />
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[260px,minmax(0,1fr),300px]">
        <aside className="border-b border-slate-200 bg-white p-4 lg:border-b-0 lg:border-r" aria-label="Available hierarchy roles">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-bold">Roles</h2>
            <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{availableRoles.length}</span>
          </div>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a role" className="input-field pl-9 text-sm" />
          </label>
          <p className="mb-3 mt-4 text-xs leading-5 text-slate-500">{canManage ? 'Click a role to add it at the top, or drag it to the desired position.' : 'Roles included in the effective hierarchy are marked.'}</p>
          <div className="max-h-64 space-y-2 overflow-y-auto lg:max-h-[calc(100vh-285px)]">
            {filteredRoles.map((role) => {
              const normalizedName = normalizeRoleName(role.name);
              const isPlaced = roles.some((entry) => normalizeRoleName(entry.name) === normalizedName);
              return (
                <button
                  type="button"
                  key={role.name}
                  draggable={canManage}
                  onDragStart={() => setDraggedRole(role.name)}
                  onDragEnd={() => setDraggedRole(null)}
                  onClick={() => {
                    if (!isPlaced && canManage) reorderRole(role.name, roles.length);
                    else setSelectedRole(normalizedName);
                  }}
                  disabled={!canManage && !isPlaced}
                  className={`flex w-full items-center gap-2 rounded-xl border p-3 text-left text-sm transition ${selectedRole === normalizedName ? 'border-blue-300 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white hover:border-slate-300'} ${draggedRole === role.name ? 'opacity-50' : ''}`}
                >
                  <GripVertical className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1 truncate font-medium">{role.name.replace(/_/g, ' ')}</span>
                  {isPlaced && <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-label="On canvas" />}
                </button>
              );
            })}
            {!loading && filteredRoles.length === 0 && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">No roles match this search.</p>}
          </div>
        </aside>

        <section
          className="min-h-[55vh] overflow-auto"
          aria-label="Hierarchy canvas"
          style={{ backgroundColor: '#f1f5f9', backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: '22px 22px' }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (draggedRole) reorderRole(draggedRole, 0);
            setDraggedRole(null);
          }}
        >
          {loading ? (
            <p className="p-8 text-sm text-slate-500">Loading hierarchy...</p>
          ) : roles.length === 0 ? (
            <p className="m-8 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">No roles are available to add to this hierarchy.</p>
          ) : (
            <div className="mx-auto min-w-[320px] px-4 py-10 sm:px-8" style={{ width: `${100 * 100 / zoom}%` }}>
              <div className="mx-auto flex max-w-3xl flex-col items-center" style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'top center' }}>
                {canvasRoles.map((role, displayIndex) => {
                  const index = roles.length - 1 - displayIndex;
                  const isSenior = index === roles.length - 1;
                  const isJunior = index === 0;
                  return (
                    <div className="flex w-full flex-col items-center" key={role.name}>
                      <article
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          if (draggedRole) reorderRole(draggedRole, index);
                          setDraggedRole(null);
                        }}
                        onClick={() => setSelectedRole(role.name)}
                        className={`w-full cursor-pointer rounded-2xl border bg-white p-5 shadow-lg shadow-slate-900/5 transition ${selectedRole === role.name ? 'border-blue-400 ring-2 ring-blue-100' : isSenior ? 'border-indigo-200' : 'border-slate-200'} ${draggedRole === role.name ? 'opacity-50' : ''}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="flex items-start gap-3">
                            <span
                              draggable={canManage}
                              onDragStart={(event) => {
                                event.stopPropagation();
                                setDraggedRole(role.name);
                              }}
                              onDragEnd={() => setDraggedRole(null)}
                              onClick={(event) => event.stopPropagation()}
                              className="mt-0.5 cursor-grab rounded-lg bg-slate-100 p-2 text-slate-400"
                              aria-label={`Drag ${role.name} to reorder`}
                            >
                              <GripVertical className="h-5 w-5" />
                            </span>
                            <div>
                              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-blue-700">
                                {isSenior ? 'Organization leadership' : isJunior ? 'Entry-level roles' : `Hierarchy level ${role.level}`}
                              </p>
                              <h3 className="mt-1 text-lg font-bold text-slate-900">{role.name.replace(/_/g, ' ')}</h3>
                              <p className="mt-1 text-xs text-slate-500">{role.reportsToRequired ? 'Reports to a more senior role' : isSenior ? 'Top of the reporting structure' : 'Reporting relationship optional'}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700">Level {role.level}</span>
                            <button type="button" disabled={!canManage || isJunior} onClick={(event) => { event.stopPropagation(); reorderRole(role.name, index - 1); }} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" aria-label={`Move ${role.name} to a more junior level`}>
                              <ArrowUp className="h-4 w-4" />
                            </button>
                            <button type="button" disabled={!canManage || isSenior} onClick={(event) => { event.stopPropagation(); reorderRole(role.name, index + 1); }} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" aria-label={`Move ${role.name} to a more senior level`}>
                              <ArrowDown className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                          {role.departmentRequired && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">Department</span>}
                          {role.teamRequired && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">Team</span>}
                          {role.reportsToRequired && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">Manager required</span>}
                        </div>
                      </article>
                      {displayIndex < canvasRoles.length - 1 && <div className="flex h-14 flex-col items-center justify-center" aria-hidden="true"><div className="h-5 border-l-2 border-dashed border-blue-300" /><ArrowDown className="h-5 w-5 text-blue-500" /></div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <aside className="border-t border-slate-200 bg-white p-4 lg:border-l lg:border-t-0" aria-label="Selected role settings">
          <h2 className="text-sm font-bold">Role settings</h2>
          {!selected ? (
            <p className="mt-3 text-sm text-slate-500">Select a role on the canvas to edit its rules.</p>
          ) : (
            <>
              <p className="mt-3 rounded-xl bg-blue-50 p-3 font-semibold text-blue-900">{selected.name.replace(/_/g, ' ')}</p>
              <p className="mb-4 mt-1 text-xs text-slate-500">Level {selected.level} · changes apply when you save.</p>
              <div className="space-y-2">
                {([
                  ['departmentRequired', 'Department required'],
                  ['teamRequired', 'Team required'],
                  ['reportsToRequired', 'Manager required'],
                ] as const).map(([field, label]) => {
                  const isTopRole = roles[roles.length - 1]?.name === selected.name;
                  return (
                    <label key={field} className={`flex items-center gap-2 rounded-lg px-3 py-3 text-sm ${!canManage || (field === 'reportsToRequired' && isTopRole) ? 'cursor-not-allowed bg-slate-50 text-slate-400' : 'cursor-pointer bg-slate-50 text-slate-700 hover:bg-blue-50'}`}>
                      <input
                        type="checkbox"
                        checked={selected[field]}
                        disabled={!canManage || (field === 'reportsToRequired' && isTopRole)}
                        onChange={(event) => updateRule(selected.name, field, event.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
              {!canManage && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">You have view-only access to this hierarchy.</p>}
              {canManage && <button type="button" onClick={() => removeRole(selected.name)} className="mt-4 w-full rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">Remove role from hierarchy</button>}
            </>
          )}
        </aside>
      </div>
    </main>
  );
}

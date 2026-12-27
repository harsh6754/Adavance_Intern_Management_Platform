'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity, AlertTriangle, CalendarClock, CheckCircle2, Clock3, History,
  LayoutDashboard, LogOut, Pencil, Plus, RefreshCw, ShieldCheck, Trash2,
  Users, Wrench, X,
} from 'lucide-react';
import { useApi, useAuth } from '@/lib/auth-context';
import { confirmAction, showMessage } from '@/lib/swal';
import { formatDateTime as formatAppDateTime, formatTime } from '@/lib/date-format';

type ModuleKey = 'intern' | 'employee' | 'company_admin' | 'platform_admin';
type EffectiveStatus = 'SCHEDULED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
type MaintenanceType = 'SCHEDULED' | 'EMERGENCY';
type Section = 'overview' | 'manage' | 'history' | 'system';

interface MaintenanceSchedule {
  id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  maintenance_type: MaintenanceType;
  target_modules: ModuleKey[];
  status: string;
  effective_status: EffectiveStatus;
  created_at: string;
  updated_at: string;
}

interface ScheduleForm {
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  maintenanceType: MaintenanceType;
  targetModules: ModuleKey[];
}

const MODULE_OPTIONS: { id: ModuleKey; label: string; description: string; icon: typeof Users }[] = [
  { id: 'intern', label: 'Intern portal', description: 'Interns and trainees', icon: Users },
  { id: 'employee', label: 'Employee portal', description: 'Employees and managers', icon: Users },
  { id: 'company_admin', label: 'Company admin', description: 'Company administrators', icon: ShieldCheck },
  { id: 'platform_admin', label: 'Platform admin', description: 'Platform operations', icon: Activity },
];
const ALL_MODULES: ModuleKey[] = MODULE_OPTIONS.map((item) => item.id);

function toLocalInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function newForm(): ScheduleForm {
  const startsAt = new Date(Date.now() + 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
  return {
    title: '', description: '', startsAt: toLocalInput(startsAt), endsAt: toLocalInput(endsAt),
    maintenanceType: 'SCHEDULED', targetModules: [...ALL_MODULES],
  };
}

function toLocalDateInput(isoDate: string) {
  return toLocalInput(new Date(isoDate));
}

function statusLabel(status: EffectiveStatus) {
  return status.toLowerCase().replace('_', ' ');
}

function statusStyle(status: EffectiveStatus) {
  if (status === 'ACTIVE') return 'bg-emerald-50 text-emerald-800';
  if (status === 'SCHEDULED') return 'bg-blue-50 text-blue-800';
  if (status === 'CANCELLED') return 'bg-slate-100 text-slate-600';
  return 'bg-slate-100 text-slate-700';
}

function formatDateTime(value: string | Date) {
  return formatAppDateTime(value);
}

function durationLabel(startsAt: string, endsAt: string) {
  const milliseconds = new Date(endsAt).getTime() - new Date(startsAt).getTime();
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return '—';
  const minutes = Math.round(milliseconds / 60000);
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return [hours ? `${hours}h` : '', remaining ? `${remaining}m` : ''].filter(Boolean).join(' ') || '<1m';
}

function Metric({ label, value, description, icon: Icon, color }: { label: string; value: number; description: string; icon: typeof Wrench; color: string }) {
  return <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-slate-500">{label}</p><span className={`flex h-9 w-9 items-center justify-center rounded-lg ${color}`}><Icon className="h-4 w-4" /></span></div><p className="mt-3 text-3xl font-semibold text-slate-950">{value}</p><p className="mt-1 text-xs text-slate-500">{description}</p></div>;
}

export default function PlatformMaintenancePortal() {
  const router = useRouter();
  const { user, isLoading: authLoading, logout } = useAuth();
  const api = useApi();
  const [schedules, setSchedules] = useState<MaintenanceSchedule[]>([]);
  const [section, setSection] = useState<Section>('overview');
  const [form, setForm] = useState<ScheduleForm>(newForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [remainingNow, setRemainingNow] = useState(Date.now());

  const loadSchedules = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const data = await api.get<MaintenanceSchedule[]>('/maintenance');
      setSchedules(data);
      setLastUpdated(new Date());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load maintenance schedules.');
    } finally {
      setIsLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/platform-maintenance/login');
      return;
    }
    if (user.role !== 'PLATFORM_ADMIN') {
      logout();
      router.replace('/platform-maintenance/login');
      return;
    }
    void loadSchedules();
  }, [authLoading, user, router, logout, loadSchedules]);

  useEffect(() => {
    const interval = window.setInterval(() => setRemainingNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') return;
    const interval = window.setInterval(() => { void loadSchedules(); }, 15000);
    return () => window.clearInterval(interval);
  }, [user?.role, loadSchedules]);

  const activeSchedules = useMemo(() => schedules.filter((item) => item.effective_status === 'ACTIVE'), [schedules]);
  const upcomingSchedules = useMemo(() => schedules.filter((item) => item.effective_status === 'SCHEDULED'), [schedules]);
  const historySchedules = useMemo(() => schedules.filter((item) => ['COMPLETED', 'CANCELLED'].includes(item.effective_status)), [schedules]);
  const isAllSelected = form.targetModules.length === ALL_MODULES.length;
  const duration = form.startsAt && form.endsAt ? durationLabel(form.startsAt, form.endsAt) : '—';

  const resetForm = () => {
    setEditingId(null);
    setForm(newForm());
  };

  const startEmergencyNow = () => {
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
    setForm((current) => ({ ...current, maintenanceType: 'EMERGENCY', startsAt: toLocalInput(startsAt), endsAt: toLocalInput(endsAt) }));
  };

  const editSchedule = (schedule: MaintenanceSchedule) => {
    setEditingId(schedule.id);
    setForm({
      title: schedule.title,
      description: schedule.description || '',
      startsAt: toLocalDateInput(schedule.starts_at),
      endsAt: toLocalDateInput(schedule.ends_at),
      maintenanceType: schedule.maintenance_type,
      targetModules: [...schedule.target_modules],
    });
    setSection('manage');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submitSchedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const startsAt = new Date(form.startsAt);
    const endsAt = new Date(form.endsAt);
    if (endsAt <= startsAt) {
      setError('The end time must be later than the start time.');
      return;
    }
    if (!form.targetModules.length) {
      setError('Select at least one application module.');
      return;
    }

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      maintenanceType: form.maintenanceType,
      targetModules: form.targetModules,
    };

    setIsSaving(true);
    try {
      if (editingId) await api.put(`/maintenance/${editingId}`, payload);
      else await api.post('/maintenance', payload);
      showMessage(editingId ? 'Maintenance schedule updated.' : 'Maintenance schedule created.', 'success');
      resetForm();
      await loadSchedules();
      setSection('overview');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save maintenance schedule.');
    } finally {
      setIsSaving(false);
    }
  };

  const cancelSchedule = async (schedule: MaintenanceSchedule) => {
    if (!(await confirmAction(`Cancel "${schedule.title}"? The notice will be removed from selected portals.`, { confirmText: 'Cancel maintenance' }))) return;
    try {
      await api.delete(`/maintenance/${schedule.id}`);
      showMessage('Maintenance cancelled.', 'success');
      await loadSchedules();
    } catch (cancelError) {
      showMessage(cancelError instanceof Error ? cancelError.message : 'Unable to cancel maintenance.');
    }
  };

  const signOut = () => {
    logout();
    router.replace('/platform-maintenance/login');
  };

  if (authLoading || !user || user.role !== 'PLATFORM_ADMIN') {
    return <main className="flex min-h-screen items-center justify-center bg-slate-100 text-sm text-slate-500">Verifying Platform Admin access…</main>;
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-500 text-slate-950"><Wrench className="h-5 w-5" /></span><div><p className="font-semibold">Platform Operations</p><p className="text-xs text-slate-400">Maintenance control portal</p></div></div>
          <div className="flex items-center gap-3"><div className="hidden text-right sm:block"><p className="text-sm font-medium">{user.firstName} {user.lastName}</p><p className="text-xs text-slate-400">Platform Admin</p></div><button type="button" onClick={signOut} className="inline-flex items-center gap-2 rounded-md border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"><LogOut className="h-4 w-4" /><span className="hidden sm:inline">Sign out</span></button></div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-800">Centralized service control</p><h1 className="mt-1 text-2xl font-bold text-slate-950">Maintenance management</h1><p className="mt-1 text-sm text-slate-500">Schedule service windows and publish notices across selected application portals.</p></div>
          <div className="flex items-center gap-2"><p className="hidden text-xs text-slate-500 sm:block">{lastUpdated ? `Updated ${formatTime(lastUpdated)}` : 'Live status'}</p><button type="button" onClick={() => void loadSchedules()} disabled={isLoading} className="btn-secondary gap-2"><RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh</button></div>
        </div>

        <nav aria-label="Maintenance portal sections" className="flex gap-1 overflow-x-auto border-b border-slate-200">
          {([
            ['overview', 'Overview', LayoutDashboard], ['manage', 'Manage schedules', CalendarClock], ['history', 'History', History], ['system', 'System status', Activity],
          ] as const).map(([id, label, Icon]) => <button key={id} type="button" onClick={() => setSection(id)} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition ${section === id ? 'border-teal-700 text-teal-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><Icon className="h-4 w-4" />{label}</button>)}
        </nav>

        {error && <div role="alert" className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div className="flex-1"><p className="font-semibold">Maintenance action needs attention</p><p className="mt-1">{error}</p></div><button type="button" aria-label="Dismiss error" onClick={() => setError('')} className="rounded p-1 hover:bg-rose-100"><X className="h-4 w-4" /></button></div>}

        {section === 'overview' && <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="All schedules" value={schedules.length} description="Scheduled, active, and completed" icon={CalendarClock} color="bg-blue-50 text-blue-800" />
            <Metric label="Active now" value={activeSchedules.length} description="Notices currently displayed" icon={Wrench} color="bg-emerald-50 text-emerald-800" />
            <Metric label="Upcoming" value={upcomingSchedules.length} description="Automatic future activations" icon={Clock3} color="bg-amber-50 text-amber-800" />
            <Metric label="Completed" value={historySchedules.filter((item) => item.effective_status === 'COMPLETED').length} description={`${historySchedules.filter((item) => item.effective_status === 'CANCELLED').length} cancelled`} icon={CheckCircle2} color="bg-slate-100 text-slate-700" />
          </section>

          <section className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
            <div className="rounded-lg border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold">Active maintenance</h2><p className="mt-1 text-sm text-slate-500">Notices currently visible in selected portals.</p></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">{activeSchedules.length} active</span></div>
              {activeSchedules.length ? <div className="divide-y divide-slate-100">{activeSchedules.map((schedule) => {
                const remaining = Math.max(0, new Date(schedule.ends_at).getTime() - remainingNow);
                const minutes = Math.floor(remaining / 60000);
                const timer = `${Math.floor(minutes / 60).toString().padStart(2, '0')}:${(minutes % 60).toString().padStart(2, '0')}`;
                return <div key={schedule.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-slate-900">{schedule.title}</p><span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-bold uppercase text-emerald-800">Active</span>{schedule.maintenance_type === 'EMERGENCY' && <span className="rounded bg-rose-50 px-2 py-0.5 text-[11px] font-bold uppercase text-rose-800">Emergency</span>}</div><p className="mt-1 text-sm text-slate-500">Ends {formatDateTime(schedule.ends_at)} · {schedule.target_modules.map((moduleName) => MODULE_OPTIONS.find((module) => module.id === moduleName)?.label).join(', ')}</p></div><div className="flex items-center justify-between gap-3 sm:justify-end"><span className="font-mono text-lg font-semibold tabular-nums text-slate-800">{timer}</span><button type="button" onClick={() => void cancelSchedule(schedule)} className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 px-3 py-2 text-sm font-medium text-rose-800 hover:bg-rose-50"><X className="h-4 w-4" />Stop</button></div></div>;
              })}</div> : <div className="px-5 py-10 text-center"><CheckCircle2 className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-800">No maintenance currently active</p><p className="mt-1 text-sm text-slate-500">A scheduled notice activates automatically at its start time.</p></div>}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold">Upcoming maintenance</h2><p className="mt-1 text-sm text-slate-500">Next events by scheduled start.</p></div><button type="button" onClick={() => setSection('manage')} className="inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:text-teal-950"><Plus className="h-4 w-4" />Schedule</button></div>
              {upcomingSchedules.slice(0, 5).length ? <div className="divide-y divide-slate-100">{upcomingSchedules.slice(0, 5).map((schedule) => <div key={schedule.id} className="flex items-start gap-3 px-5 py-4"><span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-800"><CalendarClock className="h-4 w-4" /></span><div className="min-w-0 flex-1"><p className="font-medium text-slate-900">{schedule.title}</p><p className="mt-1 text-xs text-slate-500">{formatDateTime(schedule.starts_at)} · {durationLabel(schedule.starts_at, schedule.ends_at)}</p><p className="mt-1 text-xs text-slate-500">{schedule.target_modules.map((moduleName) => MODULE_OPTIONS.find((module) => module.id === moduleName)?.label).join(', ')}</p></div></div>)}</div> : <p className="px-5 py-10 text-center text-sm text-slate-500">No upcoming maintenance scheduled.</p>}
            </div>
          </section>
          <section className="rounded-lg border border-slate-200 bg-white p-5"><div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold">Schedule a service window</h2><p className="mt-1 text-sm text-slate-500">Configure timing, message, and target portals. Activation and expiry are automatic.</p></div><button type="button" onClick={() => { resetForm(); setSection('manage'); }} className="btn-primary gap-2"><Plus className="h-4 w-4" />Schedule maintenance</button></div></section>
        </>}

        {section === 'manage' && <section className="space-y-5">
          <form onSubmit={submitSchedule} className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start"><div><p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{editingId ? 'Edit schedule' : 'New service window'}</p><h2 className="mt-1 text-lg font-semibold text-slate-950">{editingId ? 'Update maintenance' : 'Schedule maintenance'}</h2><p className="mt-1 text-sm text-slate-500">Times are entered in your local timezone and stored as UTC.</p></div><label className="flex items-center gap-2 text-sm font-medium text-slate-700">Maintenance type<select className="input-field w-40 py-2" value={form.maintenanceType} onChange={(event) => setForm((current) => ({ ...current, maintenanceType: event.target.value as MaintenanceType }))}><option value="SCHEDULED">Scheduled</option><option value="EMERGENCY">Emergency</option></select></label></div>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700 md:col-span-2">Maintenance title<input className="input-field mt-1.5" minLength={3} maxLength={160} required value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="Scheduled system maintenance" /></label>
              <label className="block text-sm font-medium text-slate-700 md:col-span-2">Description<textarea className="input-field mt-1.5 min-h-24 resize-y" maxLength={3000} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} placeholder="Describe the services affected and what users can expect." /></label>
              <label className="block text-sm font-medium text-slate-700">Start date and time<input className="input-field mt-1.5" type="datetime-local" required value={form.startsAt} onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))} /></label>
              <label className="block text-sm font-medium text-slate-700">End date and time<input className="input-field mt-1.5" type="datetime-local" required min={form.startsAt} value={form.endsAt} onChange={(event) => setForm((current) => ({ ...current, endsAt: event.target.value }))} /></label>
              <div className="flex items-end gap-3 rounded-lg bg-slate-50 p-3 md:col-span-2 sm:w-fit"><Clock3 className="h-5 w-5 text-teal-800" /><div><p className="text-xs font-semibold uppercase text-slate-500">Calculated duration</p><p className="mt-0.5 font-semibold text-slate-900">{duration}</p></div><button type="button" onClick={startEmergencyNow} className="ml-3 rounded-md border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50">Start emergency now · 1 hour</button></div>
            </div>

            <fieldset className="mt-6 border-t border-slate-100 pt-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><legend className="text-sm font-semibold text-slate-900">Target application modules</legend><p className="mt-1 text-xs text-slate-500">Select all portals by default, or choose specific modules.</p></div><label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={isAllSelected} onChange={(event) => setForm((current) => ({ ...current, targetModules: event.target.checked ? [...ALL_MODULES] : [] }))} className="h-4 w-4 accent-teal-700" />All portals</label></div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{MODULE_OPTIONS.map(({ id, label, description, icon: Icon }) => <label key={id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition ${form.targetModules.includes(id) ? 'border-teal-300 bg-teal-50/70' : 'border-slate-200 bg-white hover:bg-slate-50'}`}><input type="checkbox" checked={form.targetModules.includes(id)} onChange={(event) => setForm((current) => ({ ...current, targetModules: event.target.checked ? [...current.targetModules, id] : current.targetModules.filter((moduleName) => moduleName !== id) }))} className="h-4 w-4 accent-teal-700" /><Icon className="h-4 w-4 shrink-0 text-slate-600" /><span className="min-w-0"><span className="block text-sm font-medium text-slate-900">{label}</span><span className="mt-0.5 block text-xs text-slate-500">{description}</span></span></label>)}</div>
            </fieldset>

            <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">{editingId && <button type="button" onClick={resetForm} className="btn-secondary">Stop editing</button>}<button type="button" onClick={() => { resetForm(); setSection('overview'); }} className="btn-secondary">Cancel</button><button type="submit" disabled={isSaving} className="btn-primary gap-2"><CalendarClock className="h-4 w-4" />{isSaving ? 'Saving…' : editingId ? 'Save changes' : form.maintenanceType === 'EMERGENCY' && new Date(form.startsAt).getTime() <= Date.now() ? 'Start emergency maintenance' : 'Schedule maintenance'}</button></div>
          </form>

          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Scheduled and active windows</h2><p className="mt-1 text-sm text-slate-500">Edit upcoming or active events, or cancel them to remove their notices.</p></div>
            <ScheduleTable schedules={[...activeSchedules, ...upcomingSchedules].sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())} onEdit={editSchedule} onCancel={cancelSchedule} />
          </div>
        </section>}

        {section === 'history' && <section className="rounded-lg border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Maintenance history</h2><p className="mt-1 text-sm text-slate-500">Completed events and cancellations remain available for review.</p></div><ScheduleTable schedules={historySchedules} onEdit={editSchedule} onCancel={cancelSchedule} history /></section>}

        {section === 'system' && <section className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="rounded-lg border border-slate-200 bg-white p-5"><div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800"><Activity className="h-5 w-5" /></span><div><h2 className="font-semibold">Maintenance service</h2><p className="text-sm text-emerald-800">{error ? 'Needs attention' : isLoading ? 'Checking status' : 'Operational'}</p></div></div><p className="mt-4 text-sm leading-6 text-slate-600">Schedule windows are stored centrally. Portal status is evaluated against server time; open pages refresh the notice status every five seconds.</p><p className="mt-3 text-xs text-slate-500">Last successful sync: {lastUpdated ? formatDateTime(lastUpdated) : 'Not available'}</p></div>
          <div className="rounded-lg border border-slate-200 bg-white p-5"><h2 className="font-semibold">Connected application modules</h2><p className="mt-1 text-sm text-slate-500">Maintenance announcements are available to all app sections through the shared status service.</p><div className="mt-4 grid gap-2 sm:grid-cols-2">{MODULE_OPTIONS.map(({ id, label, description, icon: Icon }) => <div key={id} className="flex items-center gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3"><span className="flex h-8 w-8 items-center justify-center rounded-md bg-white text-teal-800"><Icon className="h-4 w-4" /></span><div><p className="text-sm font-medium text-slate-900">{label}</p><p className="text-xs text-slate-500">{description}</p></div><CheckCircle2 className="ml-auto h-4 w-4 text-emerald-700" /></div>)}</div></div>
        </section>}

        {isLoading && schedules.length === 0 && <div className="rounded-lg border border-slate-200 bg-white p-5 text-center text-sm text-slate-500">Loading maintenance schedules…</div>}
      </div>
    </main>
  );
}

function ScheduleTable({
  schedules, onEdit, onCancel, history = false,
}: {
  schedules: MaintenanceSchedule[];
  onEdit: (schedule: MaintenanceSchedule) => void;
  onCancel: (schedule: MaintenanceSchedule) => void;
  history?: boolean;
}) {
  if (!schedules.length) return <div className="px-5 py-12 text-center"><History className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-800">{history ? 'No maintenance history yet' : 'No scheduled maintenance'}</p><p className="mt-1 text-sm text-slate-500">Maintenance windows will appear here when configured.</p></div>;

  return <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3 font-semibold">Maintenance</th><th className="px-4 py-3 font-semibold">Window</th><th className="px-4 py-3 font-semibold">Duration</th><th className="px-4 py-3 font-semibold">Portals</th><th className="px-4 py-3 font-semibold">Status</th>{!history && <th className="px-5 py-3 text-right font-semibold">Actions</th>}</tr></thead><tbody className="divide-y divide-slate-100">{schedules.map((schedule) => <tr key={schedule.id} className="align-top hover:bg-slate-50/70"><td className="px-5 py-4"><p className="font-semibold text-slate-900">{schedule.title}</p><p className="mt-1 line-clamp-2 max-w-xs text-xs text-slate-500">{schedule.description || 'No description provided.'}</p><span className={`mt-2 inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${schedule.maintenance_type === 'EMERGENCY' ? 'bg-rose-50 text-rose-800' : 'bg-slate-100 text-slate-600'}`}>{schedule.maintenance_type}</span></td><td className="px-4 py-4"><p className="text-slate-800">Start {formatDateTime(schedule.starts_at)}</p><p className="mt-1 text-slate-500">End {formatDateTime(schedule.ends_at)}</p></td><td className="px-4 py-4 text-slate-700">{durationLabel(schedule.starts_at, schedule.ends_at)}</td><td className="px-4 py-4"><div className="flex max-w-56 flex-wrap gap-1">{schedule.target_modules.map((moduleName) => <span key={moduleName} className="rounded bg-slate-100 px-2 py-1 text-[11px] text-slate-600">{MODULE_OPTIONS.find((module) => module.id === moduleName)?.label || moduleName}</span>)}</div></td><td className="px-4 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusStyle(schedule.effective_status)}`}>{statusLabel(schedule.effective_status)}</span></td>{!history && <td className="px-5 py-4"><div className="flex justify-end gap-1.5">{schedule.effective_status !== 'CANCELLED' && <><button type="button" aria-label={`Edit ${schedule.title}`} title="Edit schedule" onClick={() => onEdit(schedule)} className="rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"><Pencil className="h-4 w-4" /></button><button type="button" aria-label={`Cancel ${schedule.title}`} title="Cancel maintenance" onClick={() => onCancel(schedule)} className="rounded-md border border-rose-200 p-2 text-rose-700 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button></>}</div></td>}</tr>)}</tbody></table></div>;
} 
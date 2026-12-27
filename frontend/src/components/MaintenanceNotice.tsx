'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Wrench, Clock3, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';
import { formatDateTime as formatAppDateTime } from '@/lib/date-format';

type MaintenanceModule = 'intern' | 'employee' | 'company_admin' | 'platform_admin';

interface ActiveMaintenance {
  id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  maintenance_type: 'SCHEDULED' | 'EMERGENCY';
  target_modules: MaintenanceModule[];
  status: 'ACTIVE';
}

function moduleForRole(role?: string): MaintenanceModule {
  if (role === 'PLATFORM_ADMIN') return 'platform_admin';
  if (role === 'SUPER_ADMIN' || role === 'PRIMARY_ADMIN') return 'company_admin';
  if (role === 'INTERN') return 'intern';
  return 'employee';
}

function formatDateTime(value: string) {
  return formatAppDateTime(value);
}

function countdownLabel(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return days > 0
    ? `${days}d ${hours}h ${minutes}m`
    : `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`;
}

export default function MaintenanceNotice() {
  const pathname = usePathname();
  const { user, isLoading: authLoading } = useAuth();
  const [maintenance, setMaintenance] = useState<ActiveMaintenance | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const isPlatformPortal = pathname.startsWith('/platform-maintenance');

  useEffect(() => {
    let cancelled = false;
    if (authLoading) return () => { cancelled = true; };
    const currentModule = moduleForRole(user?.role);
    const adminLoginPath = pathname === '/admin-login' || pathname.startsWith('/platform-maintenance');
    const requestModules: MaintenanceModule[] = user
      ? [currentModule]
      : adminLoginPath
        ? ['platform_admin']
        : ['intern', 'employee', 'company_admin'];

    const refresh = async () => {
      try {
        const results = await Promise.all(requestModules.map((moduleName) =>
          api<ActiveMaintenance | null>(`/maintenance/status?module=${moduleName}`)
        ));
        if (cancelled) return;
        setMaintenance(results.find((result) => result !== null) || null);
        setLoadError(false);
      } catch {
        if (!cancelled) setLoadError(true);
      }
    };

    void refresh();
    const intervalId = window.setInterval(() => { void refresh(); }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [authLoading, pathname, user?.role]);

  useEffect(() => {
    if (!maintenance) {
      setRemaining(0);
      return;
    }
    const updateRemaining = () => setRemaining(Math.max(0, new Date(maintenance.ends_at).getTime() - Date.now()));
    updateRemaining();
    const intervalId = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(intervalId);
  }, [maintenance?.id, maintenance?.ends_at]);

  if (!maintenance || loadError || remaining <= 0) return null;

  if (user?.role === 'PLATFORM_ADMIN' && isPlatformPortal) {
    return (
      <div role="status" className="fixed inset-x-0 bottom-0 z-[100] border-t border-amber-300 bg-amber-50 px-4 py-3 shadow-[0_-8px_30px_rgba(15,23,42,0.14)] sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800"><Wrench className="h-4 w-4" /></span><div><p className="text-sm font-semibold text-amber-950">Maintenance is active: {maintenance.title}</p><p className="text-xs text-amber-900">Across {maintenance.target_modules.map((moduleName) => moduleName.replace('_', ' ')).join(', ')} · Ends in {countdownLabel(remaining)}</p></div></div>
          <Link href="/platform-maintenance" className="inline-flex items-center gap-2 self-start text-sm font-semibold text-amber-950 underline underline-offset-4 sm:self-center"><ShieldCheck className="h-4 w-4" />Manage maintenance</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="maintenance-title">
      <section className="my-auto w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className={`h-1.5 ${maintenance.maintenance_type === 'EMERGENCY' ? 'bg-rose-600' : 'bg-amber-500'}`} />
        <div className="p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${maintenance.maintenance_type === 'EMERGENCY' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-800'}`}><Wrench className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <span className={`inline-flex rounded px-2 py-1 text-[11px] font-bold uppercase ${maintenance.maintenance_type === 'EMERGENCY' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>{maintenance.maintenance_type} maintenance · Active</span>
              <h1 id="maintenance-title" className="mt-3 text-2xl font-bold text-slate-950">{maintenance.title}</h1>
              {maintenance.description && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600">{maintenance.description}</p>}
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="text-xs font-semibold uppercase text-slate-500">Maintenance started</p><p className="mt-1 text-sm font-semibold text-slate-900">{formatDateTime(maintenance.starts_at)}</p></div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="text-xs font-semibold uppercase text-slate-500">Expected completion</p><p className="mt-1 text-sm font-semibold text-slate-900">{formatDateTime(maintenance.ends_at)}</p></div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-4 rounded-lg bg-slate-950 px-4 py-4 text-white">
            <div className="flex items-center gap-3"><Clock3 className="h-5 w-5 text-amber-300" /><div><p className="text-xs text-slate-300">Time remaining</p><p className="mt-0.5 font-mono text-xl font-semibold tabular-nums">{countdownLabel(remaining)}</p></div></div>
            <span className="text-right text-xs text-slate-300">This notice will close<br />when maintenance ends.</span>
          </div>

          <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
            <ShieldCheck className="h-4 w-4 shrink-0 text-slate-500" />
            <p>Thank you for your patience. No action is required.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
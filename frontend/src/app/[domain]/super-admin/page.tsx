'use client';

import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DashboardLayout } from '@/components/DashboardLayout';
import { DashboardBarChart, DashboardLineChart, DashboardPieChart } from '@/components/ChartWidgets';
import { SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SABadge, SAEmpty, SASkeleton } from '@/components/SuperAdminShell';
import { useAuth, useApi } from '@/lib/auth-context';
import { confirmAction } from '@/lib/swal';
import {
  Building2, Users, GraduationCap, TrendingUp, Clock, ShieldCheck,
  CheckCircle2, XCircle, PauseCircle, ArrowRight, Wrench,
} from 'lucide-react';

interface DashTotals {
  totalCompanies: number; activeCompanies: number; pendingCompanies: number;
  suspendedCompanies: number; rejectedCompanies: number;
  totalEmployees: number; totalInterns: number; totalUsers: number;
  newCompaniesThisMonth: number; newCompaniesThisYear: number;
}
interface Trend { month: string; count: number; }
interface TopCo { name: string; count: number; }
interface PendingCo { id: string; name: string; domain: string; company_code: string; status: string; }
interface DashData {
  totals: DashTotals;
  companyRegistrationTrend: Trend[];
  topCompaniesByEmployees: TopCo[];
  topCompaniesByInterns: TopCo[];
  pendingCompanies: PendingCo[];
  recentCompanies: (PendingCo & { employeeCount: number; internCount: number })[];
}

const CHART_OPTS = {
  responsive: true,
  plugins: { legend: { display: false } },
  scales: { y: { beginAtZero: true, ticks: { font: { size: 11 } } }, x: { ticks: { font: { size: 11 } } } },
} as const;

export default function SuperAdminDashboard({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const api = useApi();
  const [data, setData] = useState<DashData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (user?.role !== 'PLATFORM_ADMIN') { router.replace(`/${params.domain}/dashboard`); return; }

    let ignore = false;

    setLoading(true);
    setError('');
    setData(null);

    api.get<DashData>('/platform/dashboard')
      .then((payload) => {
        if (!ignore) {
          setData(payload ?? null);
        }
      })
      .catch((e) => {
        if (!ignore) {
          setError(e instanceof Error ? e.message : 'Failed to load platform dashboard');
          setData(null);
        }
      })
      .finally(() => {
        if (!ignore) {
          setLoading(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [authLoading, user?.role, params.domain, router, api]);

  const updateStatus = async (domain: string, status: string) => {
    try {
      await api.patch(`/company/${domain}/status`, { status });
      setActionMsg(`Company ${domain} marked as ${status}.`);
      const fresh = await api.get<DashData>('/platform/dashboard');
      setData(fresh);
    } catch (e) { setActionMsg(e instanceof Error ? e.message : 'Action failed'); }
  };

  const trendChart = useMemo(() => data ? {
    labels: (data.companyRegistrationTrend ?? []).map(p => p.month),
    datasets: [{ label: 'New companies', data: (data.companyRegistrationTrend ?? []).map(p => p.count),
      borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,0.08)', fill: true, tension: 0.4, pointRadius: 3 }],
  } : null, [data]);

  const statusChart = useMemo(() => data ? {
    labels: ['Active', 'Pending', 'Suspended', 'Rejected'],
    datasets: [{ data: [data.totals.activeCompanies, data.totals.pendingCompanies,
        data.totals.suspendedCompanies, data.totals.rejectedCompanies],
      backgroundColor: ['#22c55e','#f59e0b','#f97316','#ef4444'], borderWidth: 0 }],
  } : null, [data]);

  const empChart = useMemo(() => data ? {
    labels: (data.topCompaniesByEmployees ?? []).map(c => c.name),
    datasets: [{ label: 'Employees', data: (data.topCompaniesByEmployees ?? []).map(c => c.count),
      backgroundColor: '#2563eb', borderRadius: 6 }],
  } : null, [data]);

  if (authLoading || loading) return (
    <DashboardLayout domain={params.domain}>
      <SAPage><SASkeleton rows={6} /></SAPage>
    </DashboardLayout>
  );

  const t = data?.totals;
  const hasPlatformData = Boolean(t && (t.totalCompanies > 0 || t.totalEmployees > 0 || t.totalInterns > 0 || t.totalUsers > 0));

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<ShieldCheck size={18} />} iconColor="blue"
          title="Platform Dashboard" subtitle="Monitor company growth, approvals, and platform health in real time." />

        <div className="mb-5 flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-800"><Wrench size={17} /></span><div><p className="text-sm font-semibold text-slate-900">Platform maintenance</p><p className="mt-1 text-xs text-slate-500">Schedule service notices across all application portals.</p></div></div>
          <Link href="/platform-maintenance" className="sa-btn slate sm"><Wrench size={13} />Open maintenance control</Link>
        </div>

        {error && <SAAlert type="error">{error}</SAAlert>}
        {actionMsg && <SAAlert type="success">{actionMsg}</SAAlert>}

        {!hasPlatformData ? (
          <SAEmpty icon={<Building2 size={20} />} title="No platform data available"
            sub="There are no companies, interns, or platform stats to show yet." />
        ) : (
          <>
            {/* stat cards */}
            <div className="sa-stats-row">
              <SAStatCard icon={<Building2 size={16} />} iconColor="blue"
                value={t?.totalCompanies ?? '—'} label="Total Companies"
                sub={`${t?.pendingCompanies ?? 0} pending approval`} />
              <SAStatCard icon={<CheckCircle2 size={16} />} iconColor="emerald"
                value={t?.activeCompanies ?? '—'} label="Active Companies"
                sub={`${t?.newCompaniesThisMonth ?? 0} new this month`} />
              <SAStatCard icon={<Clock size={16} />} iconColor="amber"
                value={t?.pendingCompanies ?? '—'} label="Pending Approval" />
              <SAStatCard icon={<Users size={16} />} iconColor="violet"
                value={t?.totalEmployees ?? '—'} label="Total Employees"
                sub={`${t?.totalUsers ?? 0} total users`} />
              <SAStatCard icon={<GraduationCap size={16} />} iconColor="cyan"
                value={t?.totalInterns ?? '—'} label="Total Interns" />
              <SAStatCard icon={<TrendingUp size={16} />} iconColor="slate"
                value={t?.newCompaniesThisYear ?? '—'} label="New This Year" />
            </div>

            {/* charts row */}
            {data && (
              <div className="sa-grid-2">
                <SACard title="Company Registration Trend" subtitle="Monthly onboarding volume">
                  {trendChart && (data.companyRegistrationTrend ?? []).length > 0
                    ? <DashboardLineChart data={trendChart} options={{ ...CHART_OPTS, plugins: { ...CHART_OPTS.plugins } }} />
                    : <SAEmpty icon={<TrendingUp size={20} />} title="No trend data" sub="No registration history is available." />}
                </SACard>

                <SACard title="Company Status Distribution">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem', alignItems: 'center' }}>
                    {statusChart && (data.companyRegistrationTrend ?? []).length > 0 ? <DashboardPieChart data={statusChart} options={{ plugins: { legend: { position: 'bottom', labels: { font: { size: 11 } } } } }} /> : <SAEmpty icon={<Building2 size={20} />} title="No company status data" sub="No company statuses are stored yet." />}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {[
                        { label: 'Active',    val: t?.activeCompanies,    color: '#22c55e' },
                        { label: 'Pending',   val: t?.pendingCompanies,   color: '#f59e0b' },
                        { label: 'Suspended', val: t?.suspendedCompanies, color: '#f97316' },
                        { label: 'Rejected',  val: t?.rejectedCompanies,  color: '#ef4444' },
                      ].map(r => (
                        <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
                          <span style={{ width: 10, height: 10, borderRadius: 3, background: r.color, flexShrink: 0 }} />
                          <span style={{ color: '#374151', flex: 1 }}>{r.label}</span>
                          <strong style={{ color: '#0f172a' }}>{r.val ?? 0}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                </SACard>
              </div>
            )}
          </>
        )}

        {/* top companies + pending queue */}
        <div className="sa-grid-2">
          {empChart && (
            <SACard title="Top Companies by Employees">
              <DashboardBarChart data={empChart} options={CHART_OPTS} />
            </SACard>
          )}

          <SACard title="Pending Approvals"
            subtitle={`${data?.pendingCompanies?.length ?? 0} companies awaiting review`}>
            {!(data?.pendingCompanies?.length) ? (
              <SAEmpty icon={<CheckCircle2 size={20} />} title="All caught up!"
                sub="No companies are pending approval." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {(data?.pendingCompanies ?? []).map(co => (
                  <div key={co.id} style={{ padding: '0.85rem 1rem', background: '#f8fafc',
                    border: '1px solid #e2e8f0', borderRadius: '0.6rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem' }}>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.88rem', color: '#0f172a' }}>{co.name}</p>
                        <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b' }}>{co.domain} · {co.company_code}</p>
                      </div>
                      <SABadge status={co.status} />
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button className="sa-btn emerald sm" onClick={() => updateStatus(co.domain, 'ACTIVE')}>
                        <CheckCircle2 size={12} /> Approve
                      </button>
                      <button className="sa-btn red sm" onClick={() => updateStatus(co.domain, 'REJECTED')}>
                        <XCircle size={12} /> Reject
                      </button>
                      <button className="sa-btn slate sm" onClick={() => updateStatus(co.domain, 'SUSPENDED')}>
                        <PauseCircle size={12} /> Suspend
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SACard>
        </div>

        {/* recent companies table */}
        <SACard title="Recent Companies" subtitle="Latest registrations across the platform" flush>
          <div className="sa-table-wrap">
            <table className="sa-table">
              <thead>
                <tr>
                  <th>Company</th><th>Domain</th><th>Status</th>
                  <th>Employees</th><th>Interns</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recentCompanies ?? []).map(co => (
                  <tr key={co.id}>
                    <td><strong>{co.name}</strong></td>
                    <td><span className="muted">{co.domain}</span></td>
                    <td><SABadge status={co.status} /></td>
                    <td>{co.employeeCount}</td>
                    <td>{co.internCount}</td>
                    <td>
                      <a href={`/${params.domain}/super-admin/companies`}
                        style={{ display:'inline-flex',alignItems:'center',gap:'0.25rem',fontSize:'0.78rem',color:'#2563eb',textDecoration:'none' }}>
                        Review <ArrowRight size={11} />
                      </a>
                      <button style={{ marginLeft: 8 }} className="sa-btn red sm" onClick={async () => {
                        if (!(await confirmAction(`Delete company "${co.name}" and all tenant data? This cannot be undone.`, { confirmText: 'Delete company' }))) return;
                        try {
                          await api.delete(`/company/${co.id}`);
                          setActionMsg('Company deleted');
                          const fresh = await api.get<DashData>('/platform/dashboard');
                          setData(fresh);
                        } catch (err:any) { setActionMsg(err?.message || 'Delete failed'); }
                      }}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SACard>
      </SAPage>
    </DashboardLayout>
  );
}

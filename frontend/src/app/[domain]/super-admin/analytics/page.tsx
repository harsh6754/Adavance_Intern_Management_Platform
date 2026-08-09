'use client';

import { useEffect, useState, useMemo } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SAEmpty, SASkeleton,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { Bar, Line, Doughnut } from 'react-chartjs-2';
import {
  Chart as ChartJS, CategoryScale, LinearScale, BarElement,
  LineElement, PointElement, ArcElement, Title, Tooltip, Legend,
} from 'chart.js';
import { BarChart3, Users, Building2, TrendingUp } from 'lucide-react';

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Title, Tooltip, Legend);

interface AnalyticsSummary {
  userDistribution: { label: string; value: number }[];
  companyStatusDistribution: { label: string; value: number }[];
  registrationTrend: { month: string; count: number }[];
}

const CHART_OPTS = {
  responsive: true,
  plugins: { legend: { display: false } },
  scales: {
    y: { beginAtZero: true, ticks: { font: { size: 11 } } },
    x: { ticks: { font: { size: 11 } } },
  },
} as const;

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: '#22c55e', PENDING: '#f59e0b', SUSPENDED: '#f97316', REJECTED: '#ef4444',
};

export default function PlatformAnalyticsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }

    let ignore = false;

    setLoading(true);
    setError('');
    setData(null);

    api.get<AnalyticsSummary>('/platform/analytics')
      .then((payload) => {
        if (!ignore) setData(payload ?? null);
      })
      .catch((e) => {
        if (!ignore) {
          setError(e instanceof Error ? e.message : 'Failed to load analytics');
          setData(null);
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [token, user?.role, api]);

  const trendChart = useMemo(() => data ? {
    labels: data.registrationTrend.map(p => p.month),
    datasets: [{
      label: 'Registrations',
      data: data.registrationTrend.map(p => p.count),
      borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,0.08)',
      fill: true, tension: 0.4, pointRadius: 3, pointBackgroundColor: '#2563eb',
    }],
  } : null, [data]);

  const userDistChart = useMemo(() => data ? {
    labels: data.userDistribution.map(r => r.label),
    datasets: [{
      data: data.userDistribution.map(r => r.value),
      backgroundColor: ['#2563eb', '#7c3aed', '#0891b2', '#059669', '#d97706'],
      borderWidth: 0,
    }],
  } : null, [data]);

  const statusChart = useMemo(() => data ? {
    labels: data.companyStatusDistribution.map(r => r.label),
    datasets: [{
      label: 'Companies',
      data: data.companyStatusDistribution.map(r => r.value),
      backgroundColor: data.companyStatusDistribution.map(r => STATUS_COLORS[r.label] ?? '#94a3b8'),
      borderRadius: 6,
    }],
  } : null, [data]);

  const totalUsers = data?.userDistribution.reduce((s, r) => s + r.value, 0) ?? 0;
  const totalCompanies = data?.companyStatusDistribution.reduce((s, r) => s + r.value, 0) ?? 0;
  const peakMonth = data?.registrationTrend.reduce((a, b) => b.count > a.count ? b : a, { month: '—', count: 0 });

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<BarChart3 size={18} />} iconColor="violet"
          title="Platform Analytics"
          subtitle="High-level adoption metrics, user distribution, and registration trends." />

        {error && <SAAlert type="error">{error}</SAAlert>}

        <div className="sa-stats-row">
          <SAStatCard icon={<Users size={16} />} iconColor="violet" value={totalUsers || '—'} label="Total Users" />
          <SAStatCard icon={<Building2 size={16} />} iconColor="blue" value={totalCompanies || '—'} label="Total Companies" />
          <SAStatCard icon={<TrendingUp size={16} />} iconColor="emerald"
            value={peakMonth?.month ?? '—'} label="Peak Month"
            sub={peakMonth?.count ? `${peakMonth.count} registrations` : undefined} />
          <SAStatCard icon={<BarChart3 size={16} />} iconColor="amber"
            value={data?.registrationTrend.length ?? '—'} label="Months Tracked" />
        </div>

        {loading ? (
          <SACard><SASkeleton rows={4} /></SACard>
        ) : !data ? (
          <SACard><SAEmpty icon={<BarChart3 size={22} />} title="No analytics data" sub="Data will appear once companies are active." /></SACard>
        ) : (
          <>
            {/* Registration trend */}
            <SACard title="Company Registration Trend" subtitle="Monthly new company onboarding volume">
              {trendChart
                ? <Line data={trendChart} options={{ ...CHART_OPTS, plugins: { ...CHART_OPTS.plugins } }} />
                : <SAEmpty icon={<TrendingUp size={20} />} title="No trend data yet" />}
            </SACard>

            <div className="sa-grid-2">
              {/* User distribution donut */}
              <SACard title="User Distribution" subtitle="Users broken down by role type">
                {userDistChart ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', alignItems: 'center' }}>
                    <Doughnut data={userDistChart} options={{ plugins: { legend: { display: false } }, cutout: '68%' }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                      {data.userDistribution.map((r, i) => (
                        <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
                          <span style={{ width: 9, height: 9, borderRadius: 3, flexShrink: 0,
                            background: ['#2563eb','#7c3aed','#0891b2','#059669','#d97706'][i % 5] }} />
                          <span style={{ flex: 1, color: '#374151' }}>{r.label}</span>
                          <strong style={{ color: '#0f172a' }}>{r.value}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : <SAEmpty icon={<Users size={20} />} title="No distribution data" />}
              </SACard>

              {/* Company status bar */}
              <SACard title="Company Status Breakdown" subtitle="Count of companies by current status">
                {statusChart
                  ? <Bar data={statusChart} options={CHART_OPTS} />
                  : <SAEmpty icon={<Building2 size={20} />} title="No status data" />}
              </SACard>
            </div>

            {/* Registration trend table */}
            <SACard title="Monthly Registrations" subtitle="Detailed month-by-month breakdown" flush>
              <div className="sa-table-wrap">
                <table className="sa-table">
                  <thead><tr><th>Month</th><th>New Companies</th><th>Trend</th></tr></thead>
                  <tbody>
                    {data.registrationTrend.map((r, i, arr) => {
                      const prev = arr[i - 1]?.count ?? r.count;
                      const delta = r.count - prev;
                      return (
                        <tr key={r.month}>
                          <td><strong>{r.month}</strong></td>
                          <td><strong>{r.count}</strong></td>
                          <td>
                            {i === 0 ? <span className="muted">—</span> : (
                              <span style={{ fontSize: '0.78rem', fontWeight: 600,
                                color: delta > 0 ? '#059669' : delta < 0 ? '#e11d48' : '#64748b' }}>
                                {delta > 0 ? `+${delta}` : delta}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </SACard>
          </>
        )}
      </SAPage>
    </DashboardLayout>
  );
}

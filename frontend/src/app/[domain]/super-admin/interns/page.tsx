'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SAEmpty, SASkeleton, SASearch } from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { GraduationCap, CheckCircle2, Clock, Building2 } from 'lucide-react';

interface InternRow { company: string; domain: string; internCount: number; activeInternCount: number; completedInternCount: number; }
interface InternAnalytics { totalInterns: number; activeInterns: number; completedInterns: number; distributionByCompany: InternRow[]; }

export default function PlatformInternsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [data, setData] = useState<InternAnalytics | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }

    let ignore = false;

    setLoading(true);
    setError('');
    setData(null);

    api.get<InternAnalytics>('/platform/interns')
      .then((payload) => {
        if (!ignore) setData(payload ?? null);
      })
      .catch((e) => {
        if (!ignore) {
          setError(e instanceof Error ? e.message : 'Failed to load interns');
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

  const rows = (data?.distributionByCompany ?? []).filter(r =>
    r.company.toLowerCase().includes(search.toLowerCase()) ||
    r.domain.toLowerCase().includes(search.toLowerCase())
  );

  const completionRate = data?.totalInterns
    ? Math.round((data.completedInterns / data.totalInterns) * 100) : 0;

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<GraduationCap size={18} />} iconColor="cyan"
          title="Interns" subtitle="Platform-wide intern counts, status breakdown, and company distribution." />

        {error && <SAAlert type="error">{error}</SAAlert>}

        <div className="sa-stats-row">
          <SAStatCard icon={<GraduationCap size={16} />} iconColor="cyan"
            value={data?.totalInterns ?? '—'} label="Total Interns" />
          <SAStatCard icon={<Clock size={16} />} iconColor="amber"
            value={data?.activeInterns ?? '—'} label="Active Interns" />
          <SAStatCard icon={<CheckCircle2 size={16} />} iconColor="emerald"
            value={data?.completedInterns ?? '—'} label="Completed" />
          <SAStatCard icon={<Building2 size={16} />} iconColor="blue"
            value={`${completionRate}%`} label="Completion Rate" />
        </div>

        <SACard title="Intern Distribution" subtitle="Breakdown by company and status"
          actions={<SASearch value={search} onChange={setSearch} placeholder="Filter companies…" />}
          flush>
          {loading ? <SASkeleton rows={5} /> : (
            <div className="sa-table-wrap">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>#</th><th>Company</th><th>Domain</th>
                    <th>Total</th><th>Active</th><th>Completed</th><th>Active %</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={7}><SAEmpty icon={<GraduationCap size={20} />} title="No results" /></td></tr>
                  ) : rows.map((r, i) => {
                    const activePct = r.internCount ? Math.round((r.activeInternCount / r.internCount) * 100) : 0;
                    return (
                      <tr key={r.domain}>
                        <td><span className="muted">{i + 1}</span></td>
                        <td><strong>{r.company}</strong></td>
                        <td><span className="muted">{r.domain}</span></td>
                        <td><strong>{r.internCount}</strong></td>
                        <td>
                          <span style={{ color: '#0891b2', fontWeight: 600 }}>{r.activeInternCount}</span>
                        </td>
                        <td>
                          <span style={{ color: '#059669', fontWeight: 600 }}>{r.completedInternCount}</span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ flex: 1, height: 5, background: '#e2e8f0', borderRadius: 9999, overflow: 'hidden', minWidth: 50 }}>
                              <div style={{ height: '100%', width: `${activePct}%`, background: '#0891b2', borderRadius: 9999 }} />
                            </div>
                            <span style={{ fontSize: '0.72rem', color: '#64748b', minWidth: 28 }}>{activePct}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SACard>
      </SAPage>
    </DashboardLayout>
  );
}

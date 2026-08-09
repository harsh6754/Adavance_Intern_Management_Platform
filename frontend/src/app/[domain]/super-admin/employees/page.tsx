'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SAEmpty, SASkeleton, SASearch } from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { Users, Building2, TrendingUp } from 'lucide-react';

interface EmployeeRow { company: string; domain: string; employeeCount: number; }
interface EmployeeAnalytics { totalEmployees: number; distributionByCompany: EmployeeRow[]; }

export default function PlatformEmployeesPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [data, setData] = useState<EmployeeAnalytics | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }

    let ignore = false;

    setLoading(true);
    setError('');
    setData(null);

    api.get<EmployeeAnalytics>('/platform/employees')
      .then((payload) => {
        if (!ignore) setData(payload ?? null);
      })
      .catch((e) => {
        if (!ignore) {
          setError(e instanceof Error ? e.message : 'Failed to load employees');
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

  const topCompany = [...(data?.distributionByCompany ?? [])].sort((a, b) => b.employeeCount - a.employeeCount)[0];
  const avgPerCompany = data?.distributionByCompany.length
    ? Math.round((data.totalEmployees) / data.distributionByCompany.length) : 0;

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<Users size={18} />} iconColor="violet"
          title="Employees" subtitle="Platform-wide employee distribution across all active companies." />

        {error && <SAAlert type="error">{error}</SAAlert>}

        <div className="sa-stats-row">
          <SAStatCard icon={<Users size={16} />} iconColor="violet"
            value={data?.totalEmployees ?? '—'} label="Total Employees" />
          <SAStatCard icon={<Building2 size={16} />} iconColor="blue"
            value={data?.distributionByCompany.length ?? '—'} label="Companies with Employees" />
          <SAStatCard icon={<TrendingUp size={16} />} iconColor="emerald"
            value={avgPerCompany || '—'} label="Avg per Company" />
          <SAStatCard icon={<Users size={16} />} iconColor="amber"
            value={topCompany?.company ?? '—'} label="Largest Company"
            sub={topCompany ? `${topCompany.employeeCount} employees` : undefined} />
        </div>

        <SACard title="Employee Distribution"
          subtitle="Headcount breakdown by company"
          actions={<SASearch value={search} onChange={setSearch} placeholder="Filter companies…" />}
          flush>
          {loading ? <SASkeleton rows={5} /> : (
            <div className="sa-table-wrap">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>#</th><th>Company</th><th>Domain</th><th>Employees</th><th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={5}><SAEmpty icon={<Users size={20} />} title="No results" /></td></tr>
                  ) : rows.map((r, i) => {
                    const pct = data?.totalEmployees ? Math.round((r.employeeCount / data.totalEmployees) * 100) : 0;
                    return (
                      <tr key={r.domain}>
                        <td><span className="muted">{i + 1}</span></td>
                        <td><strong>{r.company}</strong></td>
                        <td><span className="muted">{r.domain}</span></td>
                        <td><strong>{r.employeeCount}</strong></td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ flex: 1, height: 5, background: '#e2e8f0', borderRadius: 9999, overflow: 'hidden', minWidth: 60 }}>
                              <div style={{ height: '100%', width: `${pct}%`, background: '#7c3aed', borderRadius: 9999 }} />
                            </div>
                            <span style={{ fontSize: '0.72rem', color: '#64748b', minWidth: 28 }}>{pct}%</span>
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

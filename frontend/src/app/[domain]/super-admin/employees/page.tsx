'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

interface EmployeeDistributionRow {
  company: string;
  domain: string;
  employeeCount: number;
}

interface PlatformEmployeeAnalytics {
  totalEmployees: number;
  distributionByCompany: EmployeeDistributionRow[];
}

export default function PlatformEmployeesPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [analytics, setAnalytics] = useState<PlatformEmployeeAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setAnalytics(null);
      setError('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    setLoading(true);
    setError('');

    apiClient.get<PlatformEmployeeAnalytics>('/platform/employees')
      .then((data) => {
        if (isMounted) {
          setAnalytics(data);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load employee analytics');
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [token, user?.role]);

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Employee Overview</h1>
            <p className="text-sm text-slate-500">Platform-wide employee counts across all approved companies.</p>
          </div>
          <div className="rounded-3xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
            Total employees: {analytics?.totalEmployees ?? '—'}
          </div>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}

        {loading ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-600">Loading employee analytics...</div>
        ) : (
          <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Domain</th>
                  <th className="px-4 py-3">Employee Count</th>
                </tr>
              </thead>
              <tbody>
                {analytics?.distributionByCompany.map((row) => (
                  <tr key={row.domain} className="border-t border-slate-200 even:bg-slate-50">
                    <td className="px-4 py-4 font-medium text-slate-900">{row.company}</td>
                    <td className="px-4 py-4 text-slate-600">{row.domain}</td>
                    <td className="px-4 py-4 text-slate-600">{row.employeeCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

interface CompanyRow {
  id: string;
  name: string;
  domain: string;
  companyCode?: string;
  status: string;
  registrationDate: string;
  updatedAt: string;
  employeeCount: number;
  internCount: number;
  totalUsers: number;
}

export default function PlatformCompaniesPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setCompanies([]);
      setError('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    setLoading(true);
    setError('');

    apiClient.get<CompanyRow[]>('/platform/companies')
      .then((data) => {
        if (isMounted) {
          setCompanies(data || []);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load companies');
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
            <h1 className="text-2xl font-bold">Companies</h1>
            <p className="text-sm text-slate-500">Review all registered companies and platform onboarding metrics.</p>
          </div>
          <div className="rounded-3xl bg-slate-50 px-4 py-3 text-sm text-slate-600">Total companies: {companies.length}</div>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}

        {loading ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-600">Loading companies...</div>
        ) : (
          <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Domain</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Employees</th>
                  <th className="px-4 py-3">Interns</th>
                  <th className="px-4 py-3">Users</th>
                  <th className="px-4 py-3">Registered</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => (
                  <tr key={company.id} className="border-t border-slate-200 even:bg-slate-50">
                    <td className="px-4 py-4 font-medium text-slate-900">{company.name}</td>
                    <td className="px-4 py-4 text-slate-600">{company.domain}</td>
                    <td className="px-4 py-4 text-slate-600 uppercase">{company.status}</td>
                    <td className="px-4 py-4 text-slate-600">{company.employeeCount}</td>
                    <td className="px-4 py-4 text-slate-600">{company.internCount}</td>
                    <td className="px-4 py-4 text-slate-600">{company.totalUsers}</td>
                    <td className="px-4 py-4 text-slate-600">{new Date(company.registrationDate).toLocaleDateString()}</td>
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

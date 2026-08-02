'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout, StatCard } from '@/components/DashboardLayout';
import { useApi } from '@/lib/auth-context';
import { DashboardAnalytics } from '@/lib/api';

export default function AnalyticsPage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const [data, setData] = useState<DashboardAnalytics | null>(null);

  useEffect(() => {
    apiClient.get<DashboardAnalytics>(`/${params.domain}/analytics/dashboard`).then(setData).catch(() => {});
  }, []);

  if (!data) return <DashboardLayout domain={params.domain}><div className="card">Loading...</div></DashboardLayout>;

  return (
    <DashboardLayout domain={params.domain}>
      <h2 className="text-2xl font-bold mb-6">Analytics & Reports</h2>
      <div className="grid md:grid-cols-3 gap-6 mb-8">
        <StatCard title="Active Interns" value={data.interns.active} subtitle={`of ${data.interns.total} total`} />
        <StatCard title="Task Completion Rate" value={data.tasks.completed + data.tasks.pending > 0 ? `${Math.round((data.tasks.completed / (data.tasks.completed + data.tasks.pending)) * 100)}%` : '0%'} />
        <StatCard title="Overdue Tasks" value={data.tasks.overdue} color="#ef4444" />
      </div>
      <div className="card">
        <h3 className="font-semibold mb-4">Department Distribution</h3>
        <div className="space-y-3">
          {data.departmentBreakdown.map((d) => (
            <div key={d.name} className="flex items-center gap-4">
              <span className="w-40 text-sm">{d.name}</span>
              <div className="flex-1 bg-gray-100 rounded-full h-3">
                <div className="bg-brand-600 h-3 rounded-full" style={{ width: `${Math.min(100, d.intern_count * 20)}%` }} />
              </div>
              <span className="text-sm font-medium w-8">{d.intern_count}</span>
            </div>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}

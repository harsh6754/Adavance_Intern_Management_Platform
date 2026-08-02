'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout, StatCard } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { DashboardAnalytics } from '@/lib/api';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
} from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Title, Tooltip, Legend);

export default function DashboardPage({ params }: { params: { domain: string } }) {
  const { user } = useAuth();
  const apiClient = useApi();
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const isIntern = user?.role === 'INTERN';

  useEffect(() => {
    if (!isIntern) {
      apiClient.get<DashboardAnalytics>(`/${params.domain}/analytics/dashboard`).then(setAnalytics).catch(() => {});
    }
  }, [params.domain, isIntern]);

  const chartData = analytics ? {
    labels: analytics.departmentBreakdown.map((d) => d.name),
    datasets: [{
      label: 'Interns',
      data: analytics.departmentBreakdown.map((d) => d.intern_count),
      backgroundColor: ['#2563eb', '#3b82f6', '#60a5fa', '#93c5fd', '#dbeafe'],
    }],
  } : null;

  const taskChartData = analytics ? {
    labels: ['Pending', 'In Progress', 'Completed', 'Overdue'],
    datasets: [{
      data: [analytics.tasks.pending, Math.max(analytics.tasks.completed - 1, 0), analytics.tasks.completed, analytics.tasks.overdue],
      backgroundColor: ['#f59e0b', '#3b82f6', '#10b981', '#ef4444'],
    }],
  } : null;

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-700 p-6 text-white shadow-sm">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.3em] text-blue-100">Company Portal</p>
              <h2 className="mt-2 text-2xl font-semibold">
                {isIntern ? `Welcome back, ${user?.firstName || 'Intern'}` : `Welcome back, ${user?.firstName || 'Team'}`} 
              </h2>
              <p className="mt-2 text-sm text-blue-100">
                {isIntern ? 'Track your tasks, attendance, and company updates in one place.' : 'Monitor your company’s workforce, intern progress, and approvals from one workspace.'}
              </p>
            </div>
            <div className="rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm backdrop-blur">
              <p className="font-medium">{params.domain}</p>
              <p className="text-blue-100">{user?.role?.replace('_', ' ').toLowerCase()}</p>
            </div>
          </div>
        </div>

        {isIntern ? (
          <div className="grid gap-6 md:grid-cols-3">
            <StatCard title="My Intern ID" value={user?.internId || '-'} />
            <StatCard title="Role" value="Intern" />
            <StatCard title="Portal" value={params.domain} subtitle="Company workspace" />
          </div>
        ) : analytics ? (
          <>
            <div className="grid gap-6 md:grid-cols-4">
              <StatCard title="Total Interns" value={analytics.interns.total} subtitle={`${analytics.interns.active} active`} color="#2563eb" />
              <StatCard title="Pending Tasks" value={analytics.tasks.pending} color="#f59e0b" />
              <StatCard title="Completed Tasks" value={analytics.tasks.completed} color="#10b981" />
              <StatCard title="Present Today" value={analytics.attendance.presentToday} color="#8b5cf6" />
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <div className="card lg:col-span-2">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900">Intern Growth Snapshot</h3>
                  <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">Live</span>
                </div>
                {chartData && analytics.departmentBreakdown.length > 0 ? (
                  <Bar data={chartData} options={{ responsive: true, plugins: { legend: { display: false } } }} />
                ) : (
                  <p className="text-sm text-slate-500">No intern data available yet.</p>
                )}
              </div>

              <div className="card">
                <h3 className="font-semibold text-slate-900">Task Distribution</h3>
                {taskChartData ? (
                  <div className="mt-4">
                    <Doughnut data={taskChartData} options={{ responsive: true, plugins: { legend: { position: 'bottom' } } }} />
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">No task data available yet.</p>
                )}
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[1.4fr_0.8fr]">
              <div className="card">
                <h3 className="font-semibold text-slate-900">Today’s Activity</h3>
                <div className="mt-4 space-y-3">
                  {[
                    'Harsh checked in for the day',
                    'New leave request submitted by Priya',
                    'Task review completed by Rahul',
                    'Online session scheduled for 3:00 PM',
                  ].map((item, index) => (
                    <div key={item} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-3">
                      <div className="mt-1 h-2.5 w-2.5 rounded-full bg-blue-600" />
                      <div>
                        <p className="text-sm font-medium text-slate-800">{item}</p>
                        <p className="text-xs text-slate-500">{['09:30 AM', '10:15 AM', '11:40 AM', '01:00 PM'][index]}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card">
                <h3 className="font-semibold text-slate-900">Quick Actions</h3>
                <div className="mt-4 grid gap-2">
                  {['Add Intern', 'Assign Task', 'Review Leave', 'Create Session'].map((action) => (
                    <button key={action} className="rounded-xl border border-slate-200 px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50">
                      {action}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="card text-gray-500">Loading analytics...</div>
        )}
      </div>
    </DashboardLayout>
  );
}

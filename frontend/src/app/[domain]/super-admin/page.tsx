'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout, StatCard } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { Bar, Line, Pie } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { CheckCircle2, Clock3, ShieldAlert, Sparkles, Upload, Save, Eye } from 'lucide-react';

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Title, Tooltip, Legend);

interface LandingPageContentItem {
  section_key: string;
  section_name: string;
  content_value: Record<string, unknown>;
  status: string;
  updated_at: string;
}

interface LandingPageFeatureItem {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  icon_name: string | null;
  order_index: number;
  status: string;
}

interface CompanyRecord {
  id: string;
  name: string;
  domain: string;
  company_code: string;
  status: string;
}

interface PlatformDashboardTotals {
  totalCompanies: number;
  activeCompanies: number;
  pendingCompanies: number;
  suspendedCompanies: number;
  rejectedCompanies: number;
  totalEmployees: number;
  totalInterns: number;
  totalUsers: number;
  newCompaniesThisMonth: number;
  newCompaniesThisYear: number;
}

interface PlatformDashboardTrend {
  month: string;
  count: number;
}

interface PlatformDashboardCompanyStats extends CompanyRecord {
  totalUsers: number;
  employeeCount: number;
  internCount: number;
  activeInterns: number;
  completedInterns: number;
  upcomingInterns: number;
}

interface TopCompany {
  name: string;
  count: number;
}

interface PlatformDashboardData {
  totals: PlatformDashboardTotals;
  companyRegistrationTrend: PlatformDashboardTrend[];
  topCompaniesByEmployees: TopCompany[];
  topCompaniesByInterns: TopCompany[];
  pendingCompanies: CompanyRecord[];
  recentCompanies: PlatformDashboardCompanyStats[];
}

const sectionDefaults: Record<string, { sectionName: string; value: Record<string, unknown> | string[] }> = {
  hero: {
    sectionName: 'Hero Section',
    value: {
      badge: 'Customer-ready intern operations platform',
      title: 'Manage interns, assign work, and grow talent from one modern workspace.',
      subtitle: 'A complete platform for task assignment, document sharing, attendance, analytics, and communication.',
      ctaText: 'Get Started',
      ctaUrl: '/register',
      secondaryCtaText: 'Explore Features',
      secondaryCtaUrl: '#features',
    },
  },
  features_intro: {
    sectionName: 'Feature Intro',
    value: {
      title: 'Everything needed to run a structured, high-impact internship program.',
      subtitle: 'From onboarding to performance reviews, this experience keeps every stakeholder aligned.',
    },
  },
  benefits: {
    sectionName: 'Benefits',
    value: [
      'Reduce manual intern management overhead',
      'Centralize task, attendance, and performance data',
    ],
  },
};

export default function SuperAdminPage({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const apiClient = useApi();

  const [content, setContent] = useState<Record<string, LandingPageContentItem>>({});
  const [features, setFeatures] = useState<LandingPageFeatureItem[]>([]);
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [dashboard, setDashboard] = useState<PlatformDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (user?.role !== 'PLATFORM_ADMIN') {
      router.replace(`/${params.domain}/dashboard`);
      return;
    }

    const loadCms = async () => {
      try {
        const cms = await apiClient.get<{ content: LandingPageContentItem[]; features: LandingPageFeatureItem[] }>('/content/admin');
        const contentMap = Object.fromEntries((cms.content || []).map((item) => [item.section_key, item]));
        setContent(contentMap);
        setFeatures(cms.features || []);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Failed to load CMS content');
      }
    };

    const loadCompanies = async () => {
      try {
        const companyList = await apiClient.get<CompanyRecord[]>('/company/list/all');
        setCompanies(companyList || []);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Failed to load company list');
      }
    };

    const loadDashboard = async () => {
      try {
        const dashboardData = await apiClient.get<PlatformDashboardData>('/platform/dashboard');
        setDashboard(dashboardData);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Failed to load platform analytics');
      }
    };

    Promise.all([loadCms(), loadCompanies(), loadDashboard()]).finally(() => setLoading(false));
  }, [apiClient, params.domain, router, user?.role, authLoading]);

  const selectedSections = useMemo(() => Object.keys(sectionDefaults), []);

  const companyRegistrationChartData = dashboard
    ? {
        labels: dashboard.companyRegistrationTrend.map((point) => point.month),
        datasets: [
          {
            label: 'New Companies',
            data: dashboard.companyRegistrationTrend.map((point) => point.count),
            backgroundColor: '#2563eb',
            borderColor: '#2563eb',
            fill: true,
            tension: 0.4,
          },
        ],
      }
    : null;

  const companyStatusChartData = dashboard
    ? {
        labels: ['Active', 'Pending', 'Suspended', 'Rejected'],
        datasets: [
          {
            label: 'Company status',
            data: [
              dashboard.totals.activeCompanies,
              dashboard.totals.pendingCompanies,
              dashboard.totals.suspendedCompanies,
              dashboard.totals.rejectedCompanies,
            ],
            backgroundColor: ['#10b981', '#f59e0b', '#f97316', '#ef4444'],
            borderWidth: 1,
          },
        ],
      }
    : null;

  const topCompaniesEmployeeChartData = dashboard
    ? {
        labels: dashboard.topCompaniesByEmployees.map((company) => company.name),
        datasets: [
          {
            label: 'Employees',
            data: dashboard.topCompaniesByEmployees.map((company) => company.count),
            backgroundColor: '#2563eb',
          },
        ],
      }
    : null;

  const updateContent = (sectionKey: string, value: Record<string, unknown>) => {
    setContent((prev) => ({
      ...prev,
      [sectionKey]: {
        ...(prev[sectionKey] || {
          section_key: sectionKey,
          section_name: sectionDefaults[sectionKey]?.sectionName || sectionKey,
          content_value: {},
          status: 'DRAFT',
          updated_at: new Date().toISOString(),
        }),
        content_value: value,
      },
    }));
  };

  const saveSection = async (sectionKey: string) => {
    const entry = content[sectionKey];
    if (!entry) return;

    setSaving(true);
    try {
      await apiClient.post('/content/admin/content', {
        sectionKey,
        sectionName: sectionDefaults[sectionKey]?.sectionName || entry.section_name,
        contentValue: entry.content_value,
        status: 'PUBLISHED',
      });
      setMessage('Content saved successfully.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to save content');
    } finally {
      setSaving(false);
    }
  };

  const saveFeature = async (feature: LandingPageFeatureItem) => {
    setSaving(true);
    try {
      if (feature.id) {
        await apiClient.put(`/content/admin/features/${feature.id}`, {
          title: feature.title,
          description: feature.description,
          iconName: feature.icon_name,
          orderIndex: feature.order_index,
          status: 'PUBLISHED',
        });
      } else {
        await apiClient.post('/content/admin/features', {
          title: feature.title,
          description: feature.description,
          iconName: feature.icon_name,
          orderIndex: feature.order_index,
          status: 'PUBLISHED',
        });
      }
      setMessage('Feature saved successfully.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to save feature');
    } finally {
      setSaving(false);
    }
  };

  const updateCompanyStatus = async (domain: string, status: string) => {
    try {
      await apiClient.patch(`/company/${domain}/status`, { status });
      setCompanies((prev) => prev.map((company) => (company.domain === domain ? { ...company, status } : company)));
      setMessage('Company status updated.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to update company status');
    }
  };

  const addFeature = () => {
    setFeatures((prev) => [
      ...prev,
      { id: '', title: 'New feature', description: 'Describe the capability', image_url: null, icon_name: 'Sparkles', order_index: prev.length, status: 'DRAFT' },
    ]);
  };

  const pendingCompanies = companies.filter(
    (company) => String(company.status).toUpperCase() === 'PENDING'
  );

  if (loading || authLoading) {
    return (
      <DashboardLayout domain={params.domain}>
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-slate-600">Loading super-admin dashboard...</div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-950 to-slate-800 p-8 text-white shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-2xl bg-white/10 p-2">
              <ShieldAlert className="h-6 w-6 text-blue-300" />
            </div>
            <div>
              <p className="text-sm uppercase tracking-[0.25em] text-blue-300">Platform Admin Dashboard</p>
              <h2 className="text-2xl font-semibold">Monitor company growth, approvals, and platform health</h2>
            </div>
          </div>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-300">
            Review approval requests, monitor platform-wide metrics, and publish landing page content from one central console.
          </p>
        </div>

        {message ? <div className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">{message}</div> : null}

        {dashboard ? (
          <div className="grid gap-6 xl:grid-cols-[1.4fr_0.6fr]">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Platform Metrics</h3>
                  <p className="text-sm text-slate-500">Aggregate company, employee, and intern performance data.</p>
                </div>
                <div className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700">Updated live</div>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <StatCard title="Companies" value={dashboard.totals.totalCompanies} subtitle={`${dashboard.totals.pendingCompanies} pending`} />
                <StatCard title="Active Companies" value={dashboard.totals.activeCompanies} subtitle={`${dashboard.totals.suspendedCompanies} suspended`} />
                <StatCard title="Employees" value={dashboard.totals.totalEmployees} subtitle={`${dashboard.totals.totalUsers} total users`} />
                <StatCard title="Interns" value={dashboard.totals.totalInterns} subtitle={`${dashboard.totals.newCompaniesThisMonth} new this month`} />
                <StatCard title="New this month" value={dashboard.totals.newCompaniesThisMonth} subtitle="Pending review and growth" />
                <StatCard title="New this year" value={dashboard.totals.newCompaniesThisYear} subtitle="Platform adoption" />
              </div>

              <div className="mt-8 grid gap-4 lg:grid-cols-2">
                <div className="rounded-3xl border border-slate-200 bg-slate-50 p-4">
                  <h4 className="text-sm font-semibold text-slate-900">Top companies by employees</h4>
                  <div className="mt-4">
                    {topCompaniesEmployeeChartData ? (
                      <Bar
                        data={topCompaniesEmployeeChartData}
                        options={{
                          responsive: true,
                          plugins: { legend: { display: false } },
                          scales: { y: { beginAtZero: true } },
                        }}
                      />
                    ) : (
                      <p className="text-sm text-slate-600">No employee distribution data available.</p>
                    )}
                  </div>
                </div>

                <div className="rounded-3xl border border-slate-200 bg-slate-50 p-4">
                  <h4 className="text-sm font-semibold text-slate-900">Company status distribution</h4>
                  <div className="mt-4">
                    {companyStatusChartData ? (
                      <Pie
                        data={companyStatusChartData}
                        options={{ responsive: true, plugins: { legend: { position: 'bottom' } } }}
                      />
                    ) : (
                      <p className="text-sm text-slate-600">No company status data available.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-slate-900">Registration trend</h3>
                  <p className="text-sm text-slate-500">Company onboarding volume by month.</p>
                </div>
              </div>

              <div className="mt-5">
                {companyRegistrationChartData ? (
                  <Line
                    data={companyRegistrationChartData}
                    options={{
                      responsive: true,
                      plugins: { legend: { display: false } },
                      scales: { y: { beginAtZero: true } },
                    }}
                  />
                ) : (
                  <p className="text-sm text-slate-600">No registration trend data available.</p>
                )}
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Landing Page Content</h3>
                <p className="text-sm text-slate-500">Control the hero, features intro, and benefit messaging.</p>
              </div>
              <div className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700">Live-ready</div>
            </div>

            <div className="mt-6 space-y-5">
              {selectedSections.map((sectionKey) => {
                const entry = content[sectionKey];
                const section = sectionDefaults[sectionKey];
                const currentValue = entry?.content_value ?? section.value;

                return (
                  <div key={sectionKey} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">{section.sectionName}</p>
                        <p className="text-xs uppercase tracking-[0.2em] text-slate-500">{sectionKey}</p>
                      </div>
                      <button onClick={() => saveSection(sectionKey)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700" disabled={saving}>
                        <Save className="h-4 w-4" /> Save
                      </button>
                    </div>
                    <div className="mt-4 grid gap-3">
                      {Object.entries(currentValue as Record<string, unknown>).map(([key, value]) => (
                        <label key={key} className="text-sm text-slate-600">
                          <span className="mb-1 block font-medium text-slate-700">{key}</span>
                          <input
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                            value={typeof value === 'string' ? value : ''}
                            onChange={(event) => updateContent(sectionKey, { ...(currentValue as Record<string, unknown>), [key]: event.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Company Review Queue</h3>
                <p className="text-sm text-slate-500">Approve new registrations and manage platform access.</p>
              </div>
              <div className="rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700">{companies.length} companies</div>
            </div>

            <div className="mt-6 space-y-3">
              {pendingCompanies.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
                  No company approval requests are pending right now.
                </div>
              ) : (
                pendingCompanies.map((company) => (
                  <div key={company.id} className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">{company.name}</p>
                        <p className="text-sm text-slate-500">{company.domain} • {company.company_code}</p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-600">{company.status}</span>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button onClick={() => updateCompanyStatus(company.domain, 'ACTIVE')} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white">Approve</button>
                      <button onClick={() => updateCompanyStatus(company.domain, 'REJECTED')} className="rounded-lg bg-amber-600 px-3 py-2 text-sm font-medium text-white">Reject</button>
                      <button onClick={() => updateCompanyStatus(company.domain, 'SUSPENDED')} className="rounded-lg bg-slate-700 px-3 py-2 text-sm font-medium text-white">Suspend</button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Featured Capabilities</h3>
              <p className="text-sm text-slate-500">Highlight the core experience points for customers on the landing page.</p>
            </div>
            <button onClick={addFeature} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white">
              <Sparkles className="h-4 w-4" /> Add feature
            </button>
          </div>

          <div className="mt-6 space-y-4">
            {features.map((feature, index) => (
              <div key={feature.id || `${feature.title}-${index}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
                  <label className="text-sm text-slate-600">
                    <span className="mb-1 block font-medium text-slate-700">Title</span>
                    <input className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2" value={feature.title} onChange={(event) => setFeatures((prev) => prev.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))} />
                  </label>
                  <label className="text-sm text-slate-600">
                    <span className="mb-1 block font-medium text-slate-700">Icon</span>
                    <input className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2" value={feature.icon_name || ''} onChange={(event) => setFeatures((prev) => prev.map((item, itemIndex) => itemIndex === index ? { ...item, icon_name: event.target.value } : item))} />
                  </label>
                  <button onClick={() => saveFeature(feature)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700" disabled={saving}>
                    <Upload className="h-4 w-4" /> Publish
                  </button>
                </div>
                <label className="mt-3 block text-sm text-slate-600">
                  <span className="mb-1 block font-medium text-slate-700">Description</span>
                  <textarea className="min-h-24 w-full rounded-xl border border-slate-200 bg-white px-3 py-2" value={feature.description || ''} onChange={(event) => setFeatures((prev) => prev.map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item))} />
                </label>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

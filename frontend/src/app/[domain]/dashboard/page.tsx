'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownToLine, ArrowUpRight, Award, Building2, CalendarClock, CirclePlus,
  Bell, CheckCircle2, CircleAlert, ClipboardList, Clock3, RefreshCw, Users,
  UserRound, Video,
} from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { DashboardSchedule, DashboardScheduleItem } from '@/components/DashboardSchedule';
import { DashboardBarChart, DashboardDoughnutChart } from '@/components/ChartWidgets';
import { useAuth, useApi } from '@/lib/auth-context';
import { DashboardAnalytics } from '@/lib/api';
import { formatDate as formatAppDate, formatTime as formatAppTime } from '@/lib/date-format';

function formatDate(value?: string | null) {
  return formatAppDate(value, 'Not scheduled');
}

function formatTime(value: string) {
  return formatAppTime(value, '');
}

interface InternTaskSummary {
  id: string;
  title: string;
  status: string;
  priority?: string;
  due_date?: string | null;
  my_assignment?: { status: string } | null;
}

interface InternAttendanceSummary {
  today: { status: string; check_in?: string | null } | null;
  history: Array<{ id: string; date: string; status: string }>;
}

interface InternCertificateSummary {
  id: string;
  title: string;
  status: string;
  issued_at?: string | null;
}

interface DashboardNotification {
  id: string;
  title: string;
  message: string | null;
  type: string;
  is_read: boolean;
  created_at: string;
}

interface PersonalSession {
  id: string;
  title: string;
  startTime: string;
  durationMinutes?: number;
  hostName?: string;
}

function MetricLink({
  label, value, note, href, icon: Icon, tone,
}: {
  label: string;
  value: number | string;
  note: string;
  href: string;
  icon: typeof Users;
  tone: string;
}) {
  return (
    <Link href={href} className="card group p-4 transition hover:border-slate-300 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-semibold text-slate-950">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{note}</p>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-medium text-slate-500 group-hover:text-slate-800">
        <span>Open details</span><ArrowUpRight className="h-4 w-4" />
      </div>
    </Link>
  );
}

function NoticeboardCard({
  domain, notifications, loading, error,
}: {
  domain: string;
  notifications: DashboardNotification[];
  loading: boolean;
  error?: string;
}) {
  return (
    <div className="card overflow-hidden p-0">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
        <div><h3 className="font-semibold text-slate-900">Noticeboard</h3><p className="mt-1 text-sm text-slate-500">Recent company and platform updates for you.</p></div>
        <Link href={`/${domain}/notifications`} className="inline-flex items-center gap-1 text-sm font-semibold text-violet-800 hover:text-violet-950">All updates <ArrowUpRight className="h-4 w-4" /></Link>
      </div>
      {error && <p role="alert" className="mx-5 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:mx-6">{error}</p>}
      {notifications.length ? (
        <div className="divide-y divide-slate-100">
          {notifications.slice(0, 5).map((notification) => (
            <div key={notification.id} className="flex gap-3 px-5 py-4 sm:px-6">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-50 text-violet-800"><Bell className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{notification.title}</p>
                  <span className="text-xs text-slate-500">{formatDate(notification.created_at)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-600">{notification.message || 'No additional details.'}</p>
              </div>
            </div>
          ))}
        </div>
      ) : <p className="px-6 py-10 text-center text-sm text-slate-500">{loading ? 'Loading updates…' : 'No updates to show right now.'}</p>}
    </div>
  );
}

export default function DashboardPage({ params }: { params: { domain: string } }) {
  const { user, company } = useAuth();
  const apiClient = useApi();
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [internTasks, setInternTasks] = useState<InternTaskSummary[]>([]);
  const [internAttendance, setInternAttendance] = useState<InternAttendanceSummary | null>(null);
  const [internCertificates, setInternCertificates] = useState<InternCertificateSummary[]>([]);
  const [internDataLoading, setInternDataLoading] = useState(false);
  const [noticeboardLoading, setNoticeboardLoading] = useState(false);
  const [noticeboardError, setNoticeboardError] = useState('');
  const [personalSessions, setPersonalSessions] = useState<PersonalSession[]>([]);
  const [personalScheduleError, setPersonalScheduleError] = useState('');
  const isIntern = user?.role === 'INTERN';
  const canViewCompanyOverview = ['MANAGER', 'DIRECTOR', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'COMPANY_ADMIN', 'PLATFORM_ADMIN'].includes(user?.role || '')
    || Boolean(user?.permissions?.includes('VIEW_REPORTS'));
  const isPersonalWorkspace = isIntern || !canViewCompanyOverview;
  const canAccessSessions = isIntern
    || ['TEAM_LEAD', 'MANAGER', 'DIRECTOR', 'PRIMARY_ADMIN', 'SUPER_ADMIN'].includes(user?.role || '')
    || Boolean(user?.permissions?.some((permission) => [
      'VIEW_ONLINE_SESSION', 'CONDUCT_ONLINE_SESSION', 'CREATE_ONLINE_SESSION',
      'SCHEDULE_ONLINE_SESSION', 'EDIT_ONLINE_SESSION', 'CANCEL_ONLINE_SESSION',
      'START_ONLINE_SESSION', 'JOIN_ONLINE_SESSION', 'MANAGE_ONLINE_SESSION_PARTICIPANTS',
    ].includes(permission)));
  const [personalNotifications, setPersonalNotifications] = useState<DashboardNotification[]>([]);
  const companyName = company?.name || params.domain;

  const refreshData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const data = await apiClient.get<DashboardAnalytics>(`/${params.domain}/analytics/dashboard`);
      setAnalytics(data);
      setLastUpdated(new Date());
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Dashboard data could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [apiClient, params.domain]);

  useEffect(() => {
    if (!isIntern) void refreshData();
  }, [isIntern, refreshData]);

  useEffect(() => {
    if (!user || !isPersonalWorkspace) return;
    let active = true;
    setInternDataLoading(true);
    setNoticeboardError('');
    setPersonalScheduleError('');
    Promise.allSettled([
      isIntern
        ? apiClient.get<InternTaskSummary[]>(`/${params.domain}/tasks`)
        : Promise.resolve([] as InternTaskSummary[]),
      apiClient.get<InternAttendanceSummary>(`/${params.domain}/attendance`),
      isIntern
        ? apiClient.get<InternCertificateSummary[]>(`/${params.domain}/certificates`)
        : Promise.resolve([] as InternCertificateSummary[]),
      apiClient.get<DashboardNotification[]>(`/${params.domain}/notifications`),
      canAccessSessions
        ? apiClient.get<PersonalSession[]>(isIntern ? `/${params.domain}/sessions/me` : `/${params.domain}/sessions`)
        : Promise.resolve([] as PersonalSession[]),
    ]).then(([taskResult, attendanceResult, certificateResult, notificationResult, sessionsResult]) => {
      if (!active) return;
      if (taskResult.status === 'fulfilled') setInternTasks(taskResult.value);
      if (attendanceResult.status === 'fulfilled') setInternAttendance(attendanceResult.value);
      if (certificateResult.status === 'fulfilled') setInternCertificates(certificateResult.value);
      if (notificationResult.status === 'fulfilled') setPersonalNotifications(notificationResult.value);
      else setNoticeboardError(notificationResult.reason instanceof Error ? notificationResult.reason.message : 'Company updates could not be loaded.');
      if (sessionsResult.status === 'fulfilled') setPersonalSessions(sessionsResult.value);
      else setPersonalScheduleError(sessionsResult.reason instanceof Error ? sessionsResult.reason.message : 'Your schedule could not be loaded.');
      const requiredResults = isIntern
        ? [taskResult, attendanceResult, certificateResult, notificationResult]
        : [attendanceResult, notificationResult];
      if (requiredResults.every((result) => result.status === 'rejected')) {
        setError(isIntern
          ? 'Your intern dashboard could not be loaded. Please refresh and try again.'
          : 'Your employee dashboard could not be loaded. Please refresh and try again.');
      }
    }).finally(() => {
      if (active) setInternDataLoading(false);
    });
    return () => { active = false; };
  }, [apiClient, canAccessSessions, isIntern, isPersonalWorkspace, params.domain, user]);

  useEffect(() => {
    if (!user || isPersonalWorkspace) return;
    let active = true;
    setNoticeboardLoading(true);
    setNoticeboardError('');
    apiClient.get<DashboardNotification[]>(`/${params.domain}/notifications`)
      .then((notifications) => {
        if (active) setPersonalNotifications(notifications);
      })
      .catch((requestError) => {
        if (active) setNoticeboardError(requestError instanceof Error ? requestError.message : 'Company updates could not be loaded.');
      })
      .finally(() => {
        if (active) setNoticeboardLoading(false);
      });
    return () => { active = false; };
  }, [apiClient, isPersonalWorkspace, params.domain, user]);

  const downloadReport = () => {
    if (!analytics) return;
    const rows: Array<Array<string | number>> = [
      ['Section', 'Item', 'Value', 'Details'],
      ['Report', 'Company', companyName, params.domain],
      ['Report', 'Generated', new Date().toISOString(), ''],
      ['Workforce', 'Employees', analytics.employees.total, `${analytics.employees.active} active`],
      ['Workforce', 'Interns', analytics.interns.total, `${analytics.interns.active} active`],
      ['Attendance', 'Present today', analytics.attendance.presentToday, ''],
      ['Tasks', 'Pending', analytics.tasks.pending, ''],
      ['Tasks', 'In progress', analytics.tasks.inProgress, ''],
      ['Tasks', 'Submitted', analytics.tasks.submitted, ''],
      ['Tasks', 'Completed', analytics.tasks.completed, ''],
      ['Tasks', 'Overdue', analytics.tasks.overdue, ''],
      ['Leave', 'Pending', analytics.leaves.pending, ''],
      ['Leave', 'Approved', analytics.leaves.approved, ''],
      ['Leave', 'Rejected', analytics.leaves.rejected, ''],
      ['Certificates', 'Pending', analytics.certificates.pending, ''],
      ['Certificates', 'Issued', analytics.certificates.issued, ''],
      ['Organization', 'Departments', analytics.organization.departments, ''],
      ['Organization', 'Teams', analytics.organization.teams, ''],
      ['Sessions', 'Upcoming', analytics.upcomingSessions, ''],
      ...analytics.departmentBreakdown.map((department) => ['Department', department.name, department.employee_count + department.intern_count, `${department.employee_count} employees; ${department.intern_count} interns`]),
      ...analytics.taskList.map((task) => ['Task', task.title, task.status, `${task.priority}; due ${formatDate(task.due_date)}`]),
      ...analytics.leaveQueue.map((leave) => ['Leave request', `${leave.first_name} ${leave.last_name}`, leave.leave_type || 'Leave', `${leave.total_days} days; ${formatDate(leave.start_date)} to ${formatDate(leave.end_date)}`]),
      ...analytics.upcomingSessionList.map((session) => ['Session', session.title, session.status, `${formatDate(session.start_time)} ${formatTime(session.start_time)}; host ${session.host_name}`]),
      ...analytics.activity.map((item) => ['Activity', item.actor, item.action, `${formatTime(item.occurred_at)}; ${item.entity_type}`]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${params.domain}-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const chartData = analytics ? {
    labels: analytics.departmentBreakdown.map((department) => department.name),
    datasets: [{
      label: 'Workforce',
      data: analytics.departmentBreakdown.map((department) => department.employee_count + department.intern_count),
      backgroundColor: ['#38bdf8', '#8b5cf6', '#d946ef', '#34d399', '#fbbf24', '#fb7185'],
      borderWidth: 0,
    }],
  } : null;

  const taskChartData = analytics ? {
    labels: ['Pending', 'In progress', 'Submitted', 'Completed', 'Overdue'],
    datasets: [{
      data: [analytics.tasks.pending, analytics.tasks.inProgress, analytics.tasks.submitted, analytics.tasks.completed, analytics.tasks.overdue],
      backgroundColor: ['#f59e0b', '#2563eb', '#0f766e', '#16a34a', '#e11d48'],
      borderWidth: 0,
    }],
  } : null;

  const personalScheduleItems: DashboardScheduleItem[] = personalSessions.map((session) => ({
    id: session.id,
    title: session.title,
    startTime: session.startTime,
    detail: session.hostName ? `Hosted by ${session.hostName}` : 'Company session',
  }));
  const companyScheduleItems: DashboardScheduleItem[] = (analytics?.upcomingSessionList || []).map((session) => ({
    id: session.id,
    title: session.title,
    startTime: session.start_time,
    detail: `${session.duration_minutes} min${session.host_name ? ` · ${session.host_name}` : ''}`,
  }));

  const attendancePopulation = (analytics?.employees.active || 0) + (analytics?.interns.active || 0);
  const attendanceRate = attendancePopulation ? Math.round((analytics!.attendance.presentToday / attendancePopulation) * 100) : 0;
  const taskTotal = analytics
    ? analytics.tasks.pending + analytics.tasks.inProgress + analytics.tasks.submitted + analytics.tasks.completed + analytics.tasks.overdue
    : 0;
  const completionRate = taskTotal ? Math.round((analytics!.tasks.completed / taskTotal) * 100) : 0;
  const personalTaskStatus = (task: InternTaskSummary) => task.my_assignment?.status || task.status;
  const personalOpenTasks = internTasks.filter((task) => !['COMPLETED', 'APPROVED'].includes(personalTaskStatus(task)));
  const personalCompletedTasks = internTasks.filter((task) => ['COMPLETED', 'APPROVED'].includes(personalTaskStatus(task))).length;
  const nextDueTask = [...personalOpenTasks]
    .filter((task) => task.due_date && !Number.isNaN(new Date(task.due_date).getTime()))
    .sort((a, b) => new Date(a.due_date!).getTime() - new Date(b.due_date!).getTime())[0];
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <header className="relative flex flex-col justify-between gap-5 overflow-hidden rounded-3xl bg-gradient-to-r from-sky-500 via-violet-600 to-fuchsia-600 px-6 py-6 text-white shadow-lg sm:px-8 md:flex-row md:items-center">
          <div className="pointer-events-none absolute -right-10 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/75">{companyName} · {params.domain}</p>
            <h2 className="mt-1 text-2xl font-bold sm:text-3xl">{greeting}, {user?.firstName || 'there'}.</h2>
            <p className="mt-1 text-sm text-white/80">
              {isIntern ? 'Your internship progress, attendance, and next priorities.' : isPersonalWorkspace ? 'Your check-in, company updates, and everyday tools.' : 'Your company workforce, operations, and items that need attention.'}
            </p>
          </div>
          <div className="relative flex flex-wrap items-center gap-2">
            {isPersonalWorkspace ? (
              <div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 backdrop-blur">
                <p className="text-xs font-medium uppercase tracking-wider text-white/70">{isIntern ? 'Intern ID' : 'Employee ID'}</p>
                <p className="mt-0.5 text-sm font-semibold">{isIntern ? user?.internId || 'Pending assignment' : user?.employeeId || 'Employee workspace'}</p>
              </div>
            ) : (
              <>
                <span className="mr-2 text-xs text-white/75">
                  {lastUpdated ? `Updated ${formatTime(lastUpdated.toISOString())}` : 'Live company data'}
                </span>
                <button type="button" onClick={() => void refreshData()} disabled={isLoading} className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-60">
                  <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh
                </button>
                <button type="button" onClick={downloadReport} disabled={!analytics} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-violet-800 transition hover:bg-violet-50 disabled:opacity-60">
                  <ArrowDownToLine className="h-4 w-4" />Download CSV
                </button>
              </>
            )}
          </div>
        </header>

        {isIntern ? (
          <div className="space-y-6">
            {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

            <section aria-label="My internship overview" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Link href={`/${params.domain}/tasks`} className="card group transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between"><span className="rounded-xl bg-amber-50 p-3 text-amber-700"><ClipboardList className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-amber-700" /></div>
                <p className="mt-5 text-sm font-medium text-slate-500">Open tasks</p><p className="mt-1 text-3xl font-bold text-slate-950">{internDataLoading ? '—' : personalOpenTasks.length}</p>
                <p className="mt-1 text-xs text-slate-500">{personalCompletedTasks} completed so far</p>
              </Link>
              <Link href={`/${params.domain}/attendance`} className="card group transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><Clock3 className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-700" /></div>
                <p className="mt-5 text-sm font-medium text-slate-500">Today&apos;s attendance</p><p className="mt-1 text-xl font-bold text-slate-950">{internAttendance?.today?.status?.replace(/_/g, ' ') || (internDataLoading ? 'Loading…' : 'Not checked in')}</p>
                <p className="mt-1 text-xs text-slate-500">{internAttendance?.today?.check_in ? `Checked in ${formatTime(internAttendance.today.check_in)}` : 'Open attendance to check in'}</p>
              </Link>
              <Link href={`/${params.domain}/tasks`} className="card group transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between"><span className="rounded-xl bg-blue-50 p-3 text-blue-700"><CalendarClock className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-blue-700" /></div>
                <p className="mt-5 text-sm font-medium text-slate-500">Next due date</p><p className="mt-1 text-xl font-bold text-slate-950">{nextDueTask ? formatDate(nextDueTask.due_date) : 'Nothing due'}</p>
                <p className="mt-1 truncate text-xs text-slate-500">{nextDueTask?.title || 'You’re all caught up'}</p>
              </Link>
              <Link href={`/${params.domain}/certificates`} className="card group transition hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between"><span className="rounded-xl bg-violet-50 p-3 text-violet-700"><Award className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-violet-700" /></div>
                <p className="mt-5 text-sm font-medium text-slate-500">Certificates</p><p className="mt-1 text-3xl font-bold text-slate-950">{internDataLoading ? '—' : internCertificates.length}</p>
                <p className="mt-1 text-xs text-slate-500">Recognition earned</p>
              </Link>
            </section>

            <section className="grid gap-6 xl:grid-cols-[1.4fr_0.6fr]">
              <div className="card overflow-hidden p-0">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
                  <div><h3 className="font-semibold text-slate-900">Your priorities</h3><p className="mt-1 text-sm text-slate-500">Stay on top of assigned work and deadlines.</p></div>
                  <Link href={`/${params.domain}/tasks`} className="inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:text-teal-950">All tasks <ArrowUpRight className="h-4 w-4" /></Link>
                </div>
                {personalOpenTasks.length ? <div className="divide-y divide-slate-100">{personalOpenTasks.slice(0, 5).map((task) => (
                  <Link key={task.id} href={`/${params.domain}/tasks`} className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-slate-50 sm:px-6">
                    <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{task.title}</p><p className="mt-1 text-xs text-slate-500">{task.priority || 'MEDIUM'} priority · Due {formatDate(task.due_date)}</p></div>
                    <span className="shrink-0 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">{personalTaskStatus(task).replace(/_/g, ' ')}</span>
                  </Link>
                ))}</div> : <div className="px-6 py-10 text-center"><CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" /><p className="mt-3 font-semibold text-slate-900">{internDataLoading ? 'Loading your tasks…' : 'You’re all caught up'}</p><p className="mt-1 text-sm text-slate-500">New assignments will appear here.</p></div>}
              </div>

              <div className="card">
                <div className="flex items-center justify-between"><div><h3 className="font-semibold text-slate-900">Recent attendance</h3><p className="mt-1 text-sm text-slate-500">Your latest check-in history.</p></div><Clock3 className="h-5 w-5 text-slate-400" /></div>
                {internAttendance?.history?.length ? <div className="mt-4 divide-y divide-slate-100">{internAttendance.history.slice(0, 5).map((record) => <div key={record.id} className="flex items-center justify-between gap-3 py-3"><span className="text-sm text-slate-700">{formatDate(record.date)}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{record.status.replace(/_/g, ' ')}</span></div>)}</div> : <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">{internDataLoading ? 'Loading attendance…' : 'No attendance history yet.'}</p>}
                <Link href={`/${params.domain}/attendance`} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-teal-800 hover:text-teal-950">Open attendance <ArrowUpRight className="h-4 w-4" /></Link>
              </div>
            </section>
            <DashboardSchedule domain={params.domain} items={personalScheduleItems} loading={internDataLoading} error={personalScheduleError} />
            <NoticeboardCard domain={params.domain} notifications={personalNotifications} loading={internDataLoading} error={noticeboardError} />
          </div>
        ) : isPersonalWorkspace ? (
          <div className="space-y-6">
            {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

            <section aria-label="My work overview" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricLink
                label="Today's attendance"
                value={internAttendance?.today?.status?.replace(/_/g, ' ') || (internDataLoading ? 'Loading…' : 'Not checked in')}
                note={internAttendance?.today?.check_in ? `Checked in ${formatTime(internAttendance.today.check_in)}` : 'Open attendance to check in'}
                href={`/${params.domain}/attendance`}
                icon={Clock3}
                tone="bg-emerald-50 text-emerald-800"
              />
              <MetricLink
                label="Recent attendance"
                value={internDataLoading ? '—' : internAttendance?.history?.length || 0}
                note="Recorded check-ins"
                href={`/${params.domain}/attendance`}
                icon={CalendarClock}
                tone="bg-blue-50 text-blue-800"
              />
              <MetricLink
                label="Company updates"
                value={internDataLoading ? '—' : personalNotifications.length}
                note="Messages in your inbox"
                href={`/${params.domain}/notifications`}
                icon={Bell}
                tone="bg-violet-50 text-violet-800"
              />
              <MetricLink
                label="Unread updates"
                value={internDataLoading ? '—' : personalNotifications.filter((item) => !item.is_read).length}
                note="Items to review"
                href={`/${params.domain}/notifications`}
                icon={CircleAlert}
                tone="bg-amber-50 text-amber-800"
              />
            </section>

            <section className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
              <NoticeboardCard domain={params.domain} notifications={personalNotifications} loading={internDataLoading} error={noticeboardError} />
              <div className="card">
                <div className="flex items-center justify-between"><div><h3 className="font-semibold text-slate-900">Your tools</h3><p className="mt-1 text-sm text-slate-500">Quick links based on your account access.</p></div><Building2 className="h-5 w-5 text-slate-400" /></div>
                <div className="mt-5 grid gap-3">
                  {[
                    { title: 'Tasks and assignments', detail: 'Review work and deadlines', href: `/${params.domain}/tasks`, icon: ClipboardList, color: 'text-amber-700 bg-amber-50' },
                    { title: 'Online sessions', detail: 'See upcoming team sessions', href: `/${params.domain}/online-sessions`, icon: Video, color: 'text-blue-700 bg-blue-50' },
                    { title: 'My profile', detail: 'Keep your details up to date', href: `/${params.domain}/profile`, icon: UserRound, color: 'text-violet-700 bg-violet-50' },
                  ].map(({ title, detail, href, icon: Icon, color }) => (
                    <Link key={href} href={href} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 transition hover:border-violet-200 hover:bg-violet-50/50">
                      <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${color}`}><Icon className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-900">{title}</span><span className="mt-0.5 block text-xs text-slate-500">{detail}</span></span>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </Link>
                  ))}
                </div>
              </div>
            </section>
            <DashboardSchedule domain={params.domain} items={personalScheduleItems} loading={internDataLoading} error={personalScheduleError} />
          </div>
        ) : error ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" /><div><p className="font-semibold text-rose-900">Dashboard data unavailable</p><p className="mt-1 text-sm text-rose-800">{error}</p></div></div>
            <button type="button" onClick={() => void refreshData()} className="btn-secondary">Try again</button>
          </div>
        ) : !analytics ? (
          <div aria-live="polite" className="card p-8 text-center text-sm text-slate-500">{isLoading ? 'Loading company data…' : 'No dashboard data available.'}</div>
        ) : (
          <>
            <section aria-label="Company key metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
              <MetricLink label="Employees" value={analytics.employees.total} note={`${analytics.employees.active} active`} href={`/${params.domain}/employees`} icon={Users} tone="bg-teal-50 text-teal-800" />
              <MetricLink label="Interns" value={analytics.interns.total} note={`${analytics.interns.active} active`} href={`/${params.domain}/interns`} icon={UserRound} tone="bg-blue-50 text-blue-800" />
              <MetricLink label="Present today" value={analytics.attendance.presentToday} note={`${attendanceRate}% of active workforce`} href={`/${params.domain}/attendance`} icon={Clock3} tone="bg-emerald-50 text-emerald-800" />
              <MetricLink label="Open tasks" value={analytics.tasks.pending + analytics.tasks.inProgress + analytics.tasks.submitted + analytics.tasks.overdue} note={`${analytics.tasks.overdue} overdue`} href={`/${params.domain}/tasks`} icon={ClipboardList} tone="bg-amber-50 text-amber-800" />
              <MetricLink label="Pending leave" value={analytics.leaves.pending} note={`${analytics.leaves.approved} approved`} href={`/${params.domain}/attendance`} icon={CalendarClock} tone="bg-orange-50 text-orange-800" />
              <MetricLink label="Upcoming sessions" value={analytics.upcomingSessions} note="Scheduled or live" href={`/${params.domain}/online-sessions`} icon={Video} tone="bg-rose-50 text-rose-800" />
            </section>

            <section aria-label="Quick actions" className="flex flex-col gap-3 border-y border-slate-200 py-4 md:flex-row md:items-center md:justify-between">
              <div><h3 className="text-sm font-semibold text-slate-900">Quick actions</h3><p className="mt-1 text-xs text-slate-500">Start common company workflows.</p></div>
              <div className="flex flex-wrap gap-2">
                <Link href={`/${params.domain}/interns`} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50"><CirclePlus className="h-4 w-4 text-teal-700" />Add intern <span className="text-xs text-slate-500">{analytics.interns.active} active</span></Link>
                <Link href={`/${params.domain}/tasks`} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50"><ClipboardList className="h-4 w-4 text-blue-700" />Assign task <span className="text-xs text-slate-500">{analytics.tasks.pending} pending</span></Link>
                <Link href={`/${params.domain}/attendance`} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-amber-300 hover:bg-amber-50"><CalendarClock className="h-4 w-4 text-amber-700" />Review leave <span className="text-xs text-slate-500">{analytics.leaves.pending} pending</span></Link>
                <Link href={`/${params.domain}/online-sessions`} className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-rose-300 hover:bg-rose-50"><Video className="h-4 w-4 text-rose-700" />Create session <span className="text-xs text-slate-500">{analytics.upcomingSessions} upcoming</span></Link>
              </div>
            </section>

            <section className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
              <div className="card min-w-0 p-5">
                <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                  <div><h3 className="font-semibold text-slate-900">Workforce by department</h3><p className="mt-1 text-sm text-slate-500">Active employees and interns assigned to each department.</p></div>
                  <Link href={`/${params.domain}/departments-teams`} className="inline-flex items-center gap-1 text-sm font-medium text-teal-800 hover:text-teal-950">Departments <ArrowUpRight className="h-4 w-4" /></Link>
                </div>
                {chartData && analytics.departmentBreakdown.length ? (
                  <DashboardDoughnutChart data={chartData} options={{ responsive: true, cutout: '68%', plugins: { legend: { position: 'bottom' } } }} />
                ) : <p className="py-10 text-center text-sm text-slate-500">No department workforce data available.</p>}
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
                  <span className="inline-flex items-center gap-2"><Building2 className="h-4 w-4 text-teal-700" />{analytics.organization.departments} departments</span>
                  <span className="inline-flex items-center gap-2"><Users className="h-4 w-4 text-blue-700" />{analytics.organization.teams} teams</span>
                  <span className="inline-flex items-center gap-2"><Award className="h-4 w-4 text-amber-700" />{analytics.certificates.pending} certificates pending · {analytics.certificates.issued} issued</span>
                </div>
              </div>

              <div className="card min-w-0 p-5">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div><h3 className="font-semibold text-slate-900">Task pipeline</h3><p className="mt-1 text-sm text-slate-500">{completionRate}% complete across {taskTotal} tasks.</p></div>
                  <Link href={`/${params.domain}/tasks`} aria-label="Open task management" className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><ArrowUpRight className="h-5 w-5" /></Link>
                </div>
                {taskChartData && taskTotal > 0 ? <DashboardBarChart data={taskChartData} options={{ responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }} /> : <p className="py-10 text-center text-sm text-slate-500">No tasks have been created yet.</p>}
              </div>
            </section>

            <section className="grid gap-4 xl:grid-cols-2">
              <div className="card overflow-hidden p-0">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div><h3 className="font-semibold text-slate-900">Leave requests</h3><p className="mt-1 text-sm text-slate-500">Requests waiting for review.</p></div>
                  <Link href={`/${params.domain}/attendance`} className="text-sm font-medium text-teal-800 hover:text-teal-950">Review all</Link>
                </div>
                {analytics.leaveQueue.length ? <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3 font-medium">Employee</th><th className="px-3 py-3 font-medium">Type</th><th className="px-3 py-3 font-medium">Period</th><th className="px-5 py-3 text-right font-medium">Days</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{analytics.leaveQueue.slice(0, 8).map((leave) => <tr key={leave.id} className="text-slate-700"><td className="px-5 py-3 font-medium text-slate-900">{leave.first_name} {leave.last_name}</td><td className="px-3 py-3">{leave.leave_type || 'Leave'}</td><td className="px-3 py-3">{formatDate(leave.start_date)} – {formatDate(leave.end_date)}</td><td className="px-5 py-3 text-right">{Number(leave.total_days)}</td></tr>)}</tbody>
                </table></div> : <p className="px-5 py-8 text-center text-sm text-slate-500">No pending leave requests.</p>}
                <div className="flex gap-5 border-t border-slate-100 px-5 py-3 text-xs text-slate-500"><span>{analytics.leaves.approved} approved</span><span>{analytics.leaves.rejected} declined</span></div>
              </div>

              <div className="card overflow-hidden p-0">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div><h3 className="font-semibold text-slate-900">Task watchlist</h3><p className="mt-1 text-sm text-slate-500">Outstanding work, ordered by due date.</p></div>
                  <Link href={`/${params.domain}/tasks`} className="text-sm font-medium text-teal-800 hover:text-teal-950">All tasks</Link>
                </div>
                {analytics.taskList.some((task) => task.status !== 'COMPLETED') ? <div className="divide-y divide-slate-100">{analytics.taskList.filter((task) => task.status !== 'COMPLETED').slice(0, 8).map((task) => <div key={task.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div className="min-w-0"><p className="truncate text-sm font-medium text-slate-900">{task.title}</p><p className="mt-1 text-xs text-slate-500">{task.priority} priority · Due {formatDate(task.due_date)}</p></div>
                  <span className={`shrink-0 rounded px-2 py-1 text-xs font-semibold ${task.status === 'OVERDUE' ? 'bg-rose-50 text-rose-800' : task.status === 'COMPLETED' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{task.status?.replace(/_/g, ' ') || 'Unknown'}</span>
                </div>)}</div> : <p className="px-5 py-8 text-center text-sm text-slate-500">No open tasks to follow up.</p>}
              </div>
            </section>

            <section className="grid gap-4">
              <div className="card overflow-hidden p-0">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h3 className="font-semibold text-slate-900">Today’s activity</h3><p className="mt-1 text-sm text-slate-500">Recent attendance, task, and company events.</p></div><Clock3 className="h-5 w-5 text-slate-400" /></div>
                {analytics.activity.length ? <div className="divide-y divide-slate-100">{analytics.activity.slice(0, 8).map((item) => {
                  const destination = item.entity_type === 'attendance' ? `/${params.domain}/attendance` : item.entity_type === 'online_session' ? `/${params.domain}/online-sessions` : item.entity_type === 'intern' ? `/${params.domain}/interns` : `/${params.domain}/tasks`;
                  return <div key={item.id} className="flex items-center gap-3 px-5 py-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700">{item.actor?.[0] || 'A'}</span><div className="min-w-0 flex-1"><p className="text-sm text-slate-800"><span className="font-medium">{item.actor}</span> {item.action}</p><p className="mt-1 text-xs text-slate-500">{formatTime(item.occurred_at)}</p></div><Link href={destination} aria-label={`View ${item.entity_type} details`} className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><ArrowUpRight className="h-4 w-4" /></Link></div>;
                })}</div> : <p className="px-5 py-8 text-center text-sm text-slate-500">No activity recorded today.</p>}
              </div>

              <DashboardSchedule domain={params.domain} items={companyScheduleItems} loading={isLoading} />
            </section>

            <div className="flex flex-wrap gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm text-slate-600"><span><CheckCircle2 className="mr-1 inline h-4 w-4 text-emerald-700" />{analytics.certificates.issued} certificates issued</span><span><CircleAlert className="mr-1 inline h-4 w-4 text-amber-700" />{analytics.certificates.pending} awaiting approval</span></div>
            <NoticeboardCard domain={params.domain} notifications={personalNotifications} loading={noticeboardLoading} error={noticeboardError} />
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
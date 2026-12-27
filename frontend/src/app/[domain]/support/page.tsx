'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity, ArrowRight, Building2, CalendarClock, Check, CircleAlert, Clock3,
  LifeBuoy, MessageSquare, Plus, Send, ShieldCheck, Ticket, X,
} from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { formatDateTime } from '@/lib/date-format';

type TicketStatus = 'OPEN' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'WAITING_FOR_CLIENT' | 'CALL_SCHEDULED' | 'RESOLVED' | 'CLOSED' | 'REOPENED';
type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type MeetingStatus = 'REQUESTED' | 'PROPOSED' | 'CONFIRMED' | 'RESCHEDULE_REQUESTED' | 'COMPLETED' | 'CANCELLED';

interface SupportTicket {
  id: string;
  ticket_number: string;
  company_id: string;
  company_name: string;
  subject: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  created_by_name: string;
  created_at: string;
  updated_at: string;
  assigned_admin_id: string | null;
  message_count: number;
}

interface TicketDetails extends SupportTicket {
  subcategory: string | null;
  affected_module: string | null;
  environment: string;
  impact_level: string;
  occurrence_date: string | null;
  description: string;
  expected_behavior: string | null;
  actual_behavior: string | null;
  created_by_email: string | null;
  resolution_summary: string | null;
  closure_reason: string | null;
  resolved_at: string | null;
  closed_at: string | null;
}

interface SupportMessage {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_email: string | null;
  sender_role: string;
  message: string;
  is_internal: boolean;
  created_at: string;
}

interface SupportHistory {
  id: string;
  from_status: string | null;
  to_status: string;
  actor_name: string;
  actor_role: string;
  note: string | null;
  created_at: string;
}

interface SupportMeeting {
  id: string;
  ticket_id: string;
  ticket_number: string;
  company_id: string;
  company_name?: string;
  subject?: string;
  requested_by: string;
  assigned_admin_id: string | null;
  scheduled_at: string;
  duration_minutes: number;
  agenda: string;
  meeting_link: string | null;
  notes: string | null;
  status: MeetingStatus;
  created_at: string;
  updated_at: string;
}

interface TicketDetailResponse {
  ticket: TicketDetails;
  messages: SupportMessage[];
  history: SupportHistory[];
  meetings: SupportMeeting[];
}

interface TicketDraft {
  subject: string;
  category: string;
  priority: TicketPriority;
  environment: string;
  affectedModule: string;
  description: string;
  expectedBehavior: string;
  actualBehavior: string;
}

const INITIAL_DRAFT: TicketDraft = {
  subject: '',
  category: 'TECHNICAL_ISSUE',
  priority: 'MEDIUM',
  environment: 'PRODUCTION',
  affectedModule: '',
  description: '',
  expectedBehavior: '',
  actualBehavior: '',
};

const STATUSES: TicketStatus[] = [
  'OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'WAITING_FOR_CLIENT',
  'CALL_SCHEDULED', 'RESOLVED', 'CLOSED', 'REOPENED',
];
const CATEGORIES = [
  ['TECHNICAL_ISSUE', 'Technical issue'],
  ['BUG_REPORT', 'Bug report'],
  ['APPLICATION_ERROR', 'Application error'],
  ['LOGIN_AUTHENTICATION', 'Login & authentication'],
  ['PERFORMANCE_ISSUE', 'Performance issue'],
  ['DATA_ISSUE', 'Data issue'],
  ['FEATURE_REQUEST', 'Feature request'],
  ['CONFIGURATION_SUPPORT', 'Configuration support'],
  ['INTEGRATION_ISSUE', 'Integration issue'],
  ['OTHER', 'Other'],
];

function label(value: string) {
  return value.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());
}

function statusClass(status: string) {
  if (status === 'RESOLVED' || status === 'CLOSED' || status === 'CONFIRMED' || status === 'COMPLETED') return 'bg-emerald-50 text-emerald-800';
  if (status === 'CRITICAL' || status === 'CANCELLED') return 'bg-rose-50 text-rose-800';
  if (status === 'IN_PROGRESS' || status === 'PROPOSED' || status === 'CALL_SCHEDULED') return 'bg-blue-50 text-blue-800';
  if (status === 'WAITING_FOR_CLIENT' || status === 'REQUESTED' || status === 'RESCHEDULE_REQUESTED') return 'bg-amber-50 text-amber-800';
  return 'bg-slate-100 text-slate-700';
}

function StatusPill({ value }: { value: string }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusClass(value)}`}>{label(value)}</span>;
}

export default function NexoraSupportPage({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const api = useApi();
  const isPlatformAdmin = user?.role === 'PLATFORM_ADMIN';
  const hasAccess = Boolean(isPlatformAdmin || ['PRIMARY_ADMIN', 'SUPER_ADMIN', 'COMPANY_ADMIN'].includes(user?.role || ''));

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [companies, setCompanies] = useState<Array<{ id: string; name: string; domain: string }>>([]);
  const [agents, setAgents] = useState<Array<{ id: string; name: string; email: string | null }>>([]);
  const [ticketDetail, setTicketDetail] = useState<TicketDetailResponse | null>(null);
  const [allMeetings, setAllMeetings] = useState<SupportMeeting[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState('');
  const [activeTab, setActiveTab] = useState<'tickets' | 'calls'>('tickets');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [draft, setDraft] = useState<TicketDraft>(INITIAL_DRAFT);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [messageDraft, setMessageDraft] = useState('');
  const [internalNote, setInternalNote] = useState(false);
  const [meetingDraft, setMeetingDraft] = useState({ localTime: '', durationMinutes: '30', agenda: '', meetingLink: '' });
  const [nextStatus, setNextStatus] = useState<TicketStatus>('OPEN');
  const [nextPriority, setNextPriority] = useState<TicketPriority>('MEDIUM');
  const [assignedAdminId, setAssignedAdminId] = useState('');
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [closureReason, setClosureReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [pollTick, setPollTick] = useState(0);

  useEffect(() => {
    if (!authLoading && user && !hasAccess) router.replace(`/${params.domain}/dashboard`);
  }, [authLoading, hasAccess, params.domain, router, user]);

  const loadTickets = useCallback(async () => {
    if (!user || !hasAccess) return;
    const filters = new URLSearchParams();
    if (search.trim()) filters.set('search', search.trim());
    if (statusFilter) filters.set('status', statusFilter);
    if (priorityFilter) filters.set('priority', priorityFilter);
    if (isPlatformAdmin && companyFilter) filters.set('companyId', companyFilter);
    try {
      const rows = await api.get<SupportTicket[]>(`/support/tickets?${filters.toString()}`);
      setTickets(rows);
      setSelectedTicketId((current) => current && rows.some((ticket) => ticket.id === current) ? current : rows[0]?.id || '');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load support tickets');
    } finally {
      setLoadingTickets(false);
    }
  }, [api, companyFilter, hasAccess, isPlatformAdmin, priorityFilter, search, statusFilter, user]);

  useEffect(() => {
    void loadTickets();
    const timer = window.setInterval(() => void loadTickets(), 15_000);
    return () => window.clearInterval(timer);
  }, [loadTickets, pollTick]);

  useEffect(() => {
    if (!isPlatformAdmin) return;
    Promise.all([
      api.get<Array<{ id: string; name: string; domain: string }>>('/support/companies'),
      api.get<Array<{ id: string; name: string; email: string | null }>>('/support/agents'),
    ])
      .then(([companyRows, agentRows]) => {
        setCompanies(companyRows);
        setAgents(agentRows);
      })
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Could not load support directories'));
  }, [api, isPlatformAdmin]);

  const loadTicketDetail = useCallback(async () => {
    if (!selectedTicketId || !hasAccess) {
      setTicketDetail(null);
      return;
    }
    setLoadingDetail(true);
    try {
      const detail = await api.get<TicketDetailResponse>(`/support/tickets/${selectedTicketId}`);
      setTicketDetail(detail);
      setNextStatus(detail.ticket.status);
      setNextPriority(detail.ticket.priority);
      setAssignedAdminId(detail.ticket.assigned_admin_id || '');
      setResolutionSummary(detail.ticket.resolution_summary || '');
      setClosureReason(detail.ticket.closure_reason || '');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load ticket details');
      setTicketDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [api, hasAccess, selectedTicketId]);

  useEffect(() => {
    void loadTicketDetail();
    const timer = window.setInterval(() => void loadTicketDetail(), 15_000);
    return () => window.clearInterval(timer);
  }, [loadTicketDetail, pollTick]);

  const loadMeetings = useCallback(async () => {
    if (!user || !hasAccess) return;
    try {
      setAllMeetings(await api.get<SupportMeeting[]>('/support/meetings'));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load support calls');
    }
  }, [api, hasAccess, user]);

  useEffect(() => {
    void loadMeetings();
    const timer = window.setInterval(() => void loadMeetings(), 30_000);
    return () => window.clearInterval(timer);
  }, [loadMeetings, pollTick]);

  const refreshAfterAction = async () => {
    setPollTick((tick) => tick + 1);
    await Promise.all([loadTickets(), loadTicketDetail(), loadMeetings()]);
  };

  const createTicket = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setCreating(true);
    try {
      const created = await api.post<SupportTicket>('/support/tickets', draft);
      setDraft(INITIAL_DRAFT);
      setCreateOpen(false);
      setSelectedTicketId(created.id);
      setNotice(`Ticket ${created.ticket_number} was created.`);
      setPollTick((tick) => tick + 1);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create ticket');
    } finally {
      setCreating(false);
    }
  };

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ticketDetail || !messageDraft.trim()) return;
    setError('');
    try {
      await api.post(`/support/tickets/${ticketDetail.ticket.id}/messages`, {
        message: messageDraft,
        isInternal: isPlatformAdmin && internalNote,
      });
      setMessageDraft('');
      setInternalNote(false);
      await refreshAfterAction();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send your reply');
    }
  };

  const updateTicket = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ticketDetail) return;
    setError('');
    setNotice('');
    const payload: Record<string, unknown> = isPlatformAdmin
      ? { status: nextStatus, priority: nextPriority, assignedAdminId: assignedAdminId || null }
      : { status: nextStatus };
    if (isPlatformAdmin && nextStatus === 'RESOLVED') payload.resolutionSummary = resolutionSummary;
    if (isPlatformAdmin && nextStatus === 'CLOSED') payload.closureReason = closureReason;
    try {
      await api.patch(`/support/tickets/${ticketDetail.ticket.id}`, payload);
      setNotice(`Ticket ${ticketDetail.ticket.ticket_number} was updated.`);
      await refreshAfterAction();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update the ticket');
    }
  };

  const createMeeting = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ticketDetail || !meetingDraft.localTime) return;
    setError('');
    try {
      await api.post(`/support/tickets/${ticketDetail.ticket.id}/meetings`, {
        scheduledAt: new Date(meetingDraft.localTime).toISOString(),
        durationMinutes: Number(meetingDraft.durationMinutes),
        agenda: meetingDraft.agenda,
        meetingLink: meetingDraft.meetingLink || undefined,
      });
      setMeetingDraft({ localTime: '', durationMinutes: '30', agenda: '', meetingLink: '' });
      setNotice(isPlatformAdmin ? 'Support call proposed to the company admin.' : 'Support call request sent to Nexora Support.');
      await refreshAfterAction();
    } catch (meetingError) {
      setError(meetingError instanceof Error ? meetingError.message : 'Could not schedule the support call');
    }
  };

  const updateMeeting = async (meeting: SupportMeeting, change: Record<string, unknown>) => {
    setError('');
    try {
      await api.patch(`/support/meetings/${meeting.id}`, change);
      setNotice('Support call updated.');
      await refreshAfterAction();
    } catch (meetingError) {
      setError(meetingError instanceof Error ? meetingError.message : 'Could not update the support call');
    }
  };

  const updateCompanyTicketStatus = async (status: 'CLOSED' | 'REOPENED', note?: string) => {
    if (!ticketDetail) return;
    setError('');
    try {
      await api.patch(`/support/tickets/${ticketDetail.ticket.id}`, { status, note });
      await refreshAfterAction();
      setNotice(status === 'CLOSED' ? 'Resolution confirmed and ticket closed.' : 'Ticket reopened for further investigation.');
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Could not update the ticket');
    }
  };

  const summary = useMemo(() => ({
    total: tickets.length,
    active: tickets.filter((ticket) => !['RESOLVED', 'CLOSED'].includes(ticket.status)).length,
    critical: tickets.filter((ticket) => ticket.priority === 'CRITICAL' && !['RESOLVED', 'CLOSED'].includes(ticket.status)).length,
    waiting: tickets.filter((ticket) => ticket.status === 'WAITING_FOR_CLIENT').length,
  }), [tickets]);

  if (authLoading || !user || !hasAccess) {
    return <DashboardLayout domain={params.domain}><div className="card p-8 text-center text-sm text-slate-500">Checking Nexora Support access…</div></DashboardLayout>;
  }

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mx-auto max-w-[1500px] space-y-5">
        <header className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-teal-950 p-6 text-white shadow-lg sm:flex-row sm:items-center sm:p-8">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/10 text-teal-200"><LifeBuoy className="h-6 w-6" /></span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-200">Nexora Support</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{isPlatformAdmin ? 'Client support desk' : 'How can we help?'}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">{isPlatformAdmin ? 'Manage client issues, keep conversations together, and schedule support calls.' : `Raise and track support requests for ${user ? 'your company' : 'your workspace'}.`}</p>
            </div>
          </div>
          {!isPlatformAdmin && <button type="button" onClick={() => { setCreateOpen((open) => !open); setError(''); }} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-50">
            {createOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {createOpen ? 'Close form' : 'Create ticket'}
          </button>}
        </header>

        {notice && <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"><Check className="mt-0.5 h-4 w-4 shrink-0" />{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="ml-auto"><X className="h-4 w-4" /></button></div>}
        {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}<button type="button" onClick={() => setError('')} aria-label="Dismiss error" className="ml-auto"><X className="h-4 w-4" /></button></div>}

        {createOpen && !isPlatformAdmin && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><Ticket className="h-5 w-5" /></span>
              <div><h2 className="font-semibold text-slate-950">Create a support ticket</h2><p className="mt-1 text-sm text-slate-500">Share enough detail for the support team to investigate.</p></div>
            </div>
            <form onSubmit={createTicket} className="grid gap-4 md:grid-cols-2">
              <label className="text-xs font-semibold text-slate-600">Subject<input className="input-field mt-1" value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} maxLength={180} required placeholder="Briefly describe the issue" /></label>
              <label className="text-xs font-semibold text-slate-600">Category<select className="input-field mt-1" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>{CATEGORIES.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
              <label className="text-xs font-semibold text-slate-600">Priority<select className="input-field mt-1" value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as TicketPriority })}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="CRITICAL">Critical</option></select></label>
              <label className="text-xs font-semibold text-slate-600">Environment<select className="input-field mt-1" value={draft.environment} onChange={(event) => setDraft({ ...draft, environment: event.target.value })}><option value="PRODUCTION">Production</option><option value="STAGING">Staging</option><option value="DEVELOPMENT">Development</option></select></label>
              <label className="text-xs font-semibold text-slate-600">Affected module<input className="input-field mt-1" value={draft.affectedModule} onChange={(event) => setDraft({ ...draft, affectedModule: event.target.value })} maxLength={100} placeholder="e.g. Attendance, Login" /></label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2">Issue description<textarea className="input-field mt-1 min-h-24" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} minLength={10} maxLength={10000} required placeholder="What happened? Include steps to reproduce and any error messages." /></label>
              <label className="text-xs font-semibold text-slate-600">Expected behavior<textarea className="input-field mt-1 min-h-20" value={draft.expectedBehavior} onChange={(event) => setDraft({ ...draft, expectedBehavior: event.target.value })} maxLength={5000} /></label>
              <label className="text-xs font-semibold text-slate-600">Actual behavior<textarea className="input-field mt-1 min-h-20" value={draft.actualBehavior} onChange={(event) => setDraft({ ...draft, actualBehavior: event.target.value })} maxLength={5000} /></label>
              <div className="flex justify-end gap-2 md:col-span-2"><button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button><button type="submit" disabled={creating} className="inline-flex items-center gap-2 rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">{creating ? 'Submitting…' : 'Submit ticket'}<ArrowRight className="h-4 w-4" /></button></div>
            </form>
          </section>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard icon={Ticket} label="Tickets shown" value={summary.total} note="Latest 100 matching tickets" />
          <MetricCard icon={Activity} label="Active" value={summary.active} note="Open, investigating, or waiting" />
          <MetricCard icon={CircleAlert} label="Critical" value={summary.critical} note="Unresolved critical issues" />
          <MetricCard icon={Clock3} label="Waiting for client" value={summary.waiting} note="Support needs more information" />
        </section>

        <div className="flex gap-2 border-b border-slate-200">
          <button type="button" onClick={() => setActiveTab('tickets')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === 'tickets' ? 'border-teal-700 text-teal-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><Ticket className="mr-2 inline h-4 w-4" />Tickets</button>
          <button type="button" onClick={() => setActiveTab('calls')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === 'calls' ? 'border-teal-700 text-teal-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><CalendarClock className="mr-2 inline h-4 w-4" />Support calls <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px]">{allMeetings.length}</span></button>
        </div>

        {activeTab === 'tickets' ? (
          <div className="grid min-h-[650px] gap-4 xl:grid-cols-[minmax(320px,0.82fr)_minmax(0,1.65fr)]">
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="space-y-3 border-b border-slate-100 p-4">
                <div className="relative"><Ticket className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input aria-label="Search tickets" className="input-field py-2 pl-9" placeholder="Search ticket or subject" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <select aria-label="Filter by status" className="input-field py-2 text-xs" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{STATUSES.map((status) => <option key={status} value={status}>{label(status)}</option>)}</select>
                  <select aria-label="Filter by priority" className="input-field py-2 text-xs" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}><option value="">All priorities</option>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((priority) => <option key={priority} value={priority}>{label(priority)}</option>)}</select>
                </div>
                {isPlatformAdmin && <select aria-label="Filter by company" className="input-field py-2 text-xs" value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}><option value="">All companies</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select>}
                <p className="text-xs text-slate-500">Ticket updates refresh automatically every 15 seconds.</p>
              </div>
              <div className="max-h-[660px] overflow-y-auto">
                {loadingTickets ? <p className="p-8 text-center text-sm text-slate-500">Loading tickets…</p> : tickets.length ? tickets.map((ticket) => (
                  <button key={ticket.id} type="button" onClick={() => setSelectedTicketId(ticket.id)} className={`block w-full border-b border-slate-100 p-4 text-left transition hover:bg-slate-50 ${selectedTicketId === ticket.id ? 'bg-teal-50/70' : ''}`}>
                    <div className="flex items-start justify-between gap-2"><span className="text-xs font-semibold text-teal-800">{ticket.ticket_number}</span><StatusPill value={ticket.status} /></div>
                    <p className="mt-2 line-clamp-2 text-sm font-semibold text-slate-900">{ticket.subject}</p>
                    <p className="mt-1 text-xs text-slate-500">{ticket.company_name} · {label(ticket.category)}</p>
                    <div className="mt-3 flex items-center justify-between text-xs"><span className={`font-semibold ${ticket.priority === 'CRITICAL' ? 'text-rose-700' : ticket.priority === 'HIGH' ? 'text-amber-700' : 'text-slate-600'}`}>{label(ticket.priority)} priority</span><span className="inline-flex items-center gap-1 text-slate-400"><MessageSquare className="h-3.5 w-3.5" />{ticket.message_count}</span></div>
                  </button>
                )) : <div className="px-6 py-12 text-center"><Ticket className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-800">No tickets found</p><p className="mt-1 text-xs text-slate-500">Try changing your filters or create a support ticket.</p></div>}
              </div>
            </section>

            <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
              {loadingDetail && !ticketDetail ? <p className="p-12 text-center text-sm text-slate-500">Loading ticket…</p> : ticketDetail ? (
                <div className="flex max-h-[900px] min-h-[650px] flex-col">
                  <div className="border-b border-slate-100 p-5 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-bold text-teal-800">{ticketDetail.ticket.ticket_number}</span><StatusPill value={ticketDetail.ticket.status} /><StatusPill value={ticketDetail.ticket.priority} /></div><h2 className="mt-3 text-xl font-semibold text-slate-950">{ticketDetail.ticket.subject}</h2><p className="mt-1 text-xs text-slate-500">{ticketDetail.ticket.company_name} · Submitted by {ticketDetail.ticket.created_by_name} · {formatDateTime(ticketDetail.ticket.created_at)}</p></div>
                      <div className="flex items-center gap-2 text-xs text-slate-500"><Building2 className="h-4 w-4" />{label(ticketDetail.ticket.environment)}</div>
                    </div>
                    <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2"><div><span className="text-xs font-semibold uppercase text-slate-400">Category</span><p className="mt-1 text-slate-700">{label(ticketDetail.ticket.category)}{ticketDetail.ticket.subcategory ? ` · ${ticketDetail.ticket.subcategory}` : ''}</p></div><div><span className="text-xs font-semibold uppercase text-slate-400">Affected module</span><p className="mt-1 text-slate-700">{ticketDetail.ticket.affected_module || 'Not specified'}</p></div><div><span className="text-xs font-semibold uppercase text-slate-400">Impact</span><p className="mt-1 text-slate-700">{label(ticketDetail.ticket.impact_level)}</p></div><div><span className="text-xs font-semibold uppercase text-slate-400">Occurrence date</span><p className="mt-1 text-slate-700">{ticketDetail.ticket.occurrence_date || 'Not specified'}</p></div></div>
                    <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">{ticketDetail.ticket.description}</p>
                    {(ticketDetail.ticket.expected_behavior || ticketDetail.ticket.actual_behavior) && <div className="mt-4 grid gap-3 sm:grid-cols-2">{ticketDetail.ticket.expected_behavior && <div className="rounded-lg border border-slate-200 p-3"><p className="text-xs font-semibold text-slate-500">Expected behavior</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{ticketDetail.ticket.expected_behavior}</p></div>}{ticketDetail.ticket.actual_behavior && <div className="rounded-lg border border-slate-200 p-3"><p className="text-xs font-semibold text-slate-500">Actual behavior</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{ticketDetail.ticket.actual_behavior}</p></div>}</div>}
                  </div>

                  <div className="space-y-5 overflow-y-auto p-5 sm:p-6">
                    <form onSubmit={updateTicket} className="rounded-xl border border-slate-200 p-4">
                      <div className="mb-3 flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-teal-800" /><h3 className="text-sm font-semibold text-slate-900">{isPlatformAdmin ? 'Ticket management' : 'Ticket actions'}</h3></div>
                      {isPlatformAdmin ? (
                        <>
                          <div className="grid gap-3 sm:grid-cols-3">
                            <label className="text-xs font-semibold text-slate-600">Status<select className="input-field mt-1 py-2" value={nextStatus} onChange={(event) => setNextStatus(event.target.value as TicketStatus)}>{STATUSES.map((status) => <option key={status} value={status}>{label(status)}</option>)}</select></label>
                            <label className="text-xs font-semibold text-slate-600">Priority<select className="input-field mt-1 py-2" value={nextPriority} onChange={(event) => setNextPriority(event.target.value as TicketPriority)}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((priority) => <option key={priority} value={priority}>{label(priority)}</option>)}</select></label>
                            <label className="text-xs font-semibold text-slate-600">Assigned support admin<select className="input-field mt-1 py-2" value={assignedAdminId} onChange={(event) => setAssignedAdminId(event.target.value)}><option value="">Unassigned</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name || agent.email || 'Support admin'}</option>)}</select></label>
                          </div>
                          {nextStatus === 'RESOLVED' && <label className="mt-3 block text-xs font-semibold text-slate-600">Resolution summary<textarea className="input-field mt-1 min-h-20" value={resolutionSummary} onChange={(event) => setResolutionSummary(event.target.value)} required maxLength={5000} /></label>}
                          {nextStatus === 'CLOSED' && <label className="mt-3 block text-xs font-semibold text-slate-600">Closure reason<textarea className="input-field mt-1 min-h-16" value={closureReason} onChange={(event) => setClosureReason(event.target.value)} required maxLength={2000} /></label>}
                          <button type="submit" className="mt-3 rounded-lg bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800">Save ticket changes</button>
                        </>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          {ticketDetail.ticket.status === 'RESOLVED' && <button type="button" onClick={() => void updateCompanyTicketStatus('CLOSED')} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800">Confirm resolution & close</button>}
                          {['RESOLVED', 'CLOSED'].includes(ticketDetail.ticket.status) && <button type="button" onClick={() => void updateCompanyTicketStatus('REOPENED', 'Company admin requested that the ticket be reopened')} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Request reopening</button>}
                          {!['RESOLVED', 'CLOSED'].includes(ticketDetail.ticket.status) && <p className="text-xs text-slate-500">Nexora Support will update this ticket as work progresses.</p>}
                        </div>
                      )}
                      {ticketDetail.ticket.resolution_summary && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm leading-6 text-emerald-900"><strong>Resolution:</strong> {ticketDetail.ticket.resolution_summary}</p>}
                      {ticketDetail.ticket.closure_reason && <p className="mt-2 text-xs text-slate-500">Closure reason: {ticketDetail.ticket.closure_reason}</p>}
                    </form>

                    <section className="rounded-xl border border-slate-200 p-4">
                      <div className="mb-3 flex items-center gap-2"><CalendarClock className="h-4 w-4 text-teal-800" /><h3 className="text-sm font-semibold text-slate-900">{isPlatformAdmin ? 'Propose a support call' : 'Request a support call'}</h3></div>
                      <form onSubmit={createMeeting} className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-semibold text-slate-600">Preferred date & time<input type="datetime-local" className="input-field mt-1 py-2" value={meetingDraft.localTime} onChange={(event) => setMeetingDraft({ ...meetingDraft, localTime: event.target.value })} required /></label>
                        <label className="text-xs font-semibold text-slate-600">Duration<select className="input-field mt-1 py-2" value={meetingDraft.durationMinutes} onChange={(event) => setMeetingDraft({ ...meetingDraft, durationMinutes: event.target.value })}><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></label>
                        <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Agenda<textarea className="input-field mt-1 min-h-16" value={meetingDraft.agenda} onChange={(event) => setMeetingDraft({ ...meetingDraft, agenda: event.target.value })} minLength={3} maxLength={2000} required placeholder="What would you like to discuss?" /></label>
                        {isPlatformAdmin && <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Meeting link (optional)<input type="url" className="input-field mt-1 py-2" value={meetingDraft.meetingLink} onChange={(event) => setMeetingDraft({ ...meetingDraft, meetingLink: event.target.value })} placeholder="https://meet.example.com/…" /></label>}
                        <div className="sm:col-span-2"><button type="submit" className="inline-flex items-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-900"><CalendarClock className="h-4 w-4" />{isPlatformAdmin ? 'Propose time' : 'Request call'}</button></div>
                      </form>
                      {ticketDetail.meetings.length > 0 && <div className="mt-4 space-y-3">{ticketDetail.meetings.map((meeting) => <MeetingCard key={meeting.id} meeting={meeting} isPlatformAdmin={isPlatformAdmin} onUpdate={(change) => void updateMeeting(meeting, change)} />)}</div>}
                    </section>

                    <section className="rounded-xl border border-slate-200 p-4">
                      <div className="mb-3 flex items-center gap-2"><MessageSquare className="h-4 w-4 text-teal-800" /><h3 className="text-sm font-semibold text-slate-900">Conversation</h3><span className="text-xs text-slate-400">refreshes automatically</span></div>
                      <div className="max-h-72 space-y-3 overflow-y-auto">
                        {ticketDetail.messages.length ? ticketDetail.messages.map((message) => <article key={message.id} className={`rounded-lg border p-3 ${message.is_internal ? 'border-amber-200 bg-amber-50/70' : 'border-slate-100 bg-slate-50'}`}><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-slate-800">{message.sender_name} <span className="font-normal text-slate-500">· {label(message.sender_role)}</span></p><div className="flex items-center gap-2">{message.is_internal && <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">INTERNAL NOTE</span>}<time className="text-[10px] text-slate-400">{formatDateTime(message.created_at)}</time></div></div><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{message.message}</p></article>) : <p className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">No replies yet. Send a message to start the conversation.</p>}
                      </div>
                      <form onSubmit={sendMessage} className="mt-4 space-y-2">
                        {isPlatformAdmin && <label className="inline-flex items-center gap-2 text-xs font-medium text-amber-800"><input type="checkbox" checked={internalNote} onChange={(event) => setInternalNote(event.target.checked)} className="h-4 w-4 accent-amber-700" />Add as internal note (company admins cannot see this)</label>}
                        <div className="flex items-end gap-2"><textarea aria-label="Reply to ticket" className="input-field min-h-16 flex-1" value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} maxLength={8000} required placeholder={internalNote ? 'Write a private note for support admins…' : 'Write a reply…'} /><button type="submit" disabled={!messageDraft.trim()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-950 px-3 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"><Send className="h-4 w-4" /><span className="hidden sm:inline">Send</span></button></div>
                      </form>
                    </section>

                    <section className="rounded-xl border border-slate-200 p-4">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900"><Activity className="h-4 w-4 text-teal-800" />Ticket activity</h3>
                      <div className="space-y-3">{ticketDetail.history.map((item) => <div key={item.id} className="flex gap-3"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-teal-600" /><div className="min-w-0 flex-1"><p className="text-xs text-slate-700"><strong>{item.actor_name}</strong> changed status {item.from_status ? `from ${label(item.from_status)} ` : ''}to <strong>{label(item.to_status)}</strong></p>{item.note && <p className="mt-1 text-xs text-slate-500">{item.note}</p>}<time className="mt-1 block text-[10px] text-slate-400">{formatDateTime(item.created_at)}</time></div></div>)}</div>
                    </section>
                  </div>
                </div>
              ) : <div className="flex min-h-[650px] flex-col items-center justify-center p-8 text-center"><LifeBuoy className="h-10 w-10 text-slate-300" /><h2 className="mt-4 font-semibold text-slate-800">Select a ticket to view details</h2><p className="mt-1 max-w-sm text-sm text-slate-500">Replies, status updates, and support call scheduling stay together in each ticket.</p></div>}
            </section>
          </div>
        ) : (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Support call schedule</h2><p className="mt-1 text-sm text-slate-500">Requests and scheduled calls linked to support tickets.</p></div>
            {allMeetings.length ? <div className="divide-y divide-slate-100">{allMeetings.map((meeting) => <article key={meeting.id} className="grid gap-3 p-5 md:grid-cols-[1fr_auto] md:items-center"><div><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-bold text-teal-800">{meeting.ticket_number}</span><StatusPill value={meeting.status} />{meeting.company_name && <span className="text-xs text-slate-500">{meeting.company_name}</span>}</div><h3 className="mt-2 font-semibold text-slate-900">{meeting.agenda}</h3><p className="mt-1 text-sm text-slate-600">{formatDateTime(meeting.scheduled_at)} · {meeting.duration_minutes} minutes</p>{meeting.meeting_link && <a className="mt-1 inline-block text-sm font-medium text-teal-800 underline" href={meeting.meeting_link} target="_blank" rel="noreferrer">Join meeting</a>}</div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => { setSelectedTicketId(meeting.ticket_id); setActiveTab('tickets'); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Open ticket</button>{isPlatformAdmin && meeting.status === 'REQUESTED' && <button type="button" onClick={() => void updateMeeting(meeting, { status: 'CONFIRMED' })} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white">Confirm</button>}</div></article>)}</div> : <div className="py-16 text-center"><CalendarClock className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-800">No support calls yet</p><p className="mt-1 text-sm text-slate-500">Schedule a call from a ticket to coordinate with the client.</p></div>}
          </section>
        )}
      </div>
    </DashboardLayout>
  );
}

function MetricCard({ icon: Icon, label: title, value, note }: { icon: typeof Ticket; label: string; value: number; note: string }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">{title}</p><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><Icon className="h-4 w-4" /></span></div><p className="mt-3 text-2xl font-semibold tabular-nums text-slate-950">{value.toLocaleString()}</p><p className="mt-1 text-xs text-slate-500">{note}</p></div>;
}

function MeetingCard({ meeting, isPlatformAdmin, onUpdate }: {
  meeting: SupportMeeting;
  isPlatformAdmin: boolean;
  onUpdate: (change: Record<string, unknown>) => void;
}) {
  return <article className="rounded-lg border border-slate-200 bg-slate-50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><StatusPill value={meeting.status} /><span className="text-xs text-slate-500">{formatDateTime(meeting.scheduled_at)} · {meeting.duration_minutes} min</span></div>
      {meeting.meeting_link && <a href={meeting.meeting_link} target="_blank" rel="noreferrer" className="text-xs font-semibold text-teal-800 underline">Join call</a>}
    </div>
    <p className="mt-2 text-sm font-medium text-slate-800">{meeting.agenda}</p>
    {meeting.notes && <p className="mt-1 text-xs text-slate-500">{meeting.notes}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      {!isPlatformAdmin && meeting.status === 'PROPOSED' && <button type="button" onClick={() => onUpdate({ status: 'CONFIRMED' })} className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white">Accept time</button>}
      {!isPlatformAdmin && ['PROPOSED', 'CONFIRMED'].includes(meeting.status) && <button type="button" onClick={() => onUpdate({ status: 'RESCHEDULE_REQUESTED' })} className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700">Request reschedule</button>}
      {!isPlatformAdmin && ['REQUESTED', 'PROPOSED'].includes(meeting.status) && <button type="button" onClick={() => onUpdate({ status: 'CANCELLED' })} className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700">Cancel request</button>}
      {isPlatformAdmin && meeting.status === 'REQUESTED' && <button type="button" onClick={() => onUpdate({ status: 'CONFIRMED' })} className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white">Confirm call</button>}
      {isPlatformAdmin && ['REQUESTED', 'PROPOSED', 'CONFIRMED', 'RESCHEDULE_REQUESTED'].includes(meeting.status) && <button type="button" onClick={() => onUpdate({ status: 'CANCELLED' })} className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700">Cancel</button>}
      {isPlatformAdmin && meeting.status === 'CONFIRMED' && <button type="button" onClick={() => onUpdate({ status: 'COMPLETED' })} className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700">Mark completed</button>}
    </div>
  </article>;
}

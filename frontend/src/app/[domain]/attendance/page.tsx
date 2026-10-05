'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { CalendarDays, CheckCircle2, Clock3, Coffee, LogIn, LogOut, Timer } from 'lucide-react';

interface AttendanceRecord {
  id: string;
  date: string;
  check_in: string;
  check_out: string;
  status: string;
  timeline_events?: Array<{ type: string; label: string; timestamp: string }>;
  break_duration_minutes?: number;
  total_working_minutes?: number;
  user_name?: string;
  intern_id?: string;
}

interface LeaveRequest {
  id: string;
  user_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  reason: string;
  comments?: string;
  status: string;
  total_days?: number;
  decision_reason?: string;
  user_name?: string;
  intern_id?: string;
}

interface LeaveBalance {
  code: string;
  name: string;
  allocated_days: number;
  approved_days: number;
  pending_days: number;
  available_days: number;
  allow_half_day: boolean;
  requires_attachment: boolean;
}

interface LeaveTypePolicy {
  code: string;
  name: string;
  description: string | null;
  default_allocation_days: number;
  is_enabled: boolean;
  requires_attachment: boolean;
  allow_half_day: boolean;
}

interface AttendancePayload {
  today: AttendanceRecord | null;
  history: AttendanceRecord[];
  summary: {
    totalInterns: number;
    present: number;
    absent: number;
    onLeave: number;
    notCheckedIn: number;
  };
  leaveRequests: LeaveRequest[];
  leaveBalances: LeaveBalance[];
  leaveTypes: LeaveTypePolicy[];
  canApproveLeave: boolean;
  canApplyLeave: boolean;
  canViewAttendance: boolean;
  canManageLeaveSettings: boolean;
}

type LeaveFormState = { leaveType: string; startDate: string; endDate: string; halfDay: boolean; reason: string; comments: string; attachmentUrl: string };

function LeaveSelfService({
  leaveBalances, leaveRequests, userId, leaveForm, setLeaveForm, onSubmit, onCancel,
}: {
  leaveBalances: LeaveBalance[];
  leaveRequests: LeaveRequest[];
  userId: string;
  leaveForm: LeaveFormState;
  setLeaveForm: React.Dispatch<React.SetStateAction<LeaveFormState>>;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onCancel: (leaveId: string) => void;
}) {
  const selectedBalance = leaveBalances.find((balance) => balance.code === leaveForm.leaveType) || null;
  const requestedDays = leaveForm.halfDay ? 0.5 : leaveForm.startDate && leaveForm.endDate
    ? Math.max(1, Math.round((new Date(`${leaveForm.endDate}T00:00:00`).getTime() - new Date(`${leaveForm.startDate}T00:00:00`).getTime()) / 86400000 + 1))
    : 0;
  const ownRequests = leaveRequests.filter((request) => request.user_id === userId);
  const leaveOptions = leaveBalances.length > 0 ? leaveBalances : [];

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(280px,0.85fr)_minmax(320px,1fr)_minmax(300px,1fr)]">
      <section className="card">
        <h3 className="mb-4 font-semibold">Leave balance</h3>
        {leaveBalances.length ? <div className="space-y-3">{leaveBalances.map((balance) => <div key={balance.code} className="border-b border-slate-100 pb-3 last:border-0 last:pb-0">
          <div className="flex items-center justify-between gap-3"><p className="font-medium text-slate-900">{balance.name}</p><span className="text-sm font-semibold tabular-nums text-teal-800">{balance.available_days} available</span></div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500"><span>{balance.allocated_days} allocated</span><span>{balance.approved_days} used</span><span>{balance.pending_days} pending</span></div>
        </div>)}</div> : <p className="text-sm text-slate-500">No leave balances are configured for your account.</p>}
      </section>

      <section className="card">
        <h3 className="mb-4 font-semibold">Request leave</h3>
        {leaveOptions.length ? <form onSubmit={onSubmit} className="space-y-3">
          <label className="block text-sm font-medium text-slate-700">Leave type<select className="input-field mt-1" value={leaveForm.leaveType} onChange={(event) => setLeaveForm({ ...leaveForm, leaveType: event.target.value, halfDay: false })} required>
            {leaveOptions.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
          </select></label>
          {selectedBalance && <p className="-mt-2 text-xs text-slate-500">{selectedBalance.available_days} day(s) available</p>}
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Start date<input className="input-field mt-1" type="date" value={leaveForm.startDate} onChange={(event) => setLeaveForm({ ...leaveForm, startDate: event.target.value })} required /></label>
            <label className="text-sm font-medium text-slate-700">End date<input className="input-field mt-1" type="date" min={leaveForm.startDate || undefined} value={leaveForm.endDate} onChange={(event) => setLeaveForm({ ...leaveForm, endDate: event.target.value })} required /></label></div>
          {selectedBalance?.allow_half_day && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={leaveForm.halfDay} onChange={(event) => setLeaveForm({ ...leaveForm, halfDay: event.target.checked })} />Request a half day</label>}
          <p className="text-sm text-slate-600">Duration: <strong>{requestedDays || 'Select dates'}{requestedDays ? ` day${requestedDays === 1 ? '' : 's'}` : ''}</strong></p>
          <label className="block text-sm font-medium text-slate-700">Reason<textarea className="input-field mt-1" rows={3} value={leaveForm.reason} onChange={(event) => setLeaveForm({ ...leaveForm, reason: event.target.value })} required /></label>
          <label className="block text-sm font-medium text-slate-700">Additional comments<textarea className="input-field mt-1" rows={2} value={leaveForm.comments} onChange={(event) => setLeaveForm({ ...leaveForm, comments: event.target.value })} /></label>
          {selectedBalance?.requires_attachment && <label className="block text-sm font-medium text-slate-700">Required document URL<input className="input-field mt-1" type="url" value={leaveForm.attachmentUrl} onChange={(event) => setLeaveForm({ ...leaveForm, attachmentUrl: event.target.value })} required /></label>}
          <button type="submit" disabled={!requestedDays} className="btn-primary disabled:cursor-not-allowed disabled:opacity-50">Submit request</button>
        </form> : <p className="text-sm text-slate-500">Leave types are not enabled for your account.</p>}
      </section>

      <section className="card">
        <h3 className="mb-4 font-semibold">My requests</h3>
        <div className="divide-y divide-slate-100">{ownRequests.map((request) => <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div><p className="text-sm font-medium text-slate-900">{request.leave_type} · {Number(request.total_days || 0)} day(s)</p><p className="mt-1 text-xs text-slate-500">{new Date(request.start_date).toLocaleDateString()} – {new Date(request.end_date).toLocaleDateString()} · {request.status}</p>{request.decision_reason && <p className="mt-1 text-xs text-slate-500">Decision: {request.decision_reason}</p>}</div>
          {request.status === 'PENDING' && <button type="button" onClick={() => onCancel(request.id)} className="text-sm font-medium text-rose-700 hover:text-rose-900">Cancel</button>}
        </div>)}{!ownRequests.length && <p className="py-4 text-sm text-slate-500">No leave requests yet.</p>}</div>
      </section>
    </div>
  );
}

export default function AttendancePage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const { user } = useAuth();
  const [message, setMessage] = useState('');
  const [today, setToday] = useState<AttendanceRecord | null>(null);
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [summary, setSummary] = useState<AttendancePayload['summary'] | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypePolicy[]>([]);
  const [canApproveLeave, setCanApproveLeave] = useState(false);
  const [canApplyLeave, setCanApplyLeave] = useState(false);
  const [canViewAttendance, setCanViewAttendance] = useState(false);
  const [canManageLeaveSettings, setCanManageLeaveSettings] = useState(false);
  const [leaveForm, setLeaveForm] = useState<LeaveFormState>({ leaveType: 'SICK', startDate: '', endDate: '', halfDay: false, reason: '', comments: '', attachmentUrl: '' });
  const [rejectingLeaveId, setRejectingLeaveId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [pendingAttendanceAction, setPendingAttendanceAction] = useState('');

  const load = async () => {
    try {
      const payload = await apiClient.get<AttendancePayload>(`/${params.domain}/attendance`);
      setToday(payload.today);
      setHistory(payload.history);
      setSummary(payload.summary);
      setLeaveRequests(payload.leaveRequests);
      setLeaveBalances(payload.leaveBalances || []);
      setLeaveForm((current) => payload.leaveBalances?.some((balance) => balance.code === current.leaveType)
        ? current
        : { ...current, leaveType: payload.leaveBalances?.[0]?.code || '' });
      setLeaveTypes(payload.leaveTypes || []);
      setCanApproveLeave(payload.canApproveLeave);
      setCanApplyLeave(payload.canApplyLeave);
      setCanViewAttendance(payload.canViewAttendance);
      setCanManageLeaveSettings(payload.canManageLeaveSettings);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Attendance and leave data could not be loaded');
    }
  };

  useEffect(() => { load(); }, [params.domain]);

  const handleAction = async (path: string) => {
    setPendingAttendanceAction(path);
    try {
      await apiClient.post(`/${params.domain}/attendance${path}`, {});
      setMessage(path === '/check-in' ? 'You’re checked in. Have a productive day!' : path === '/check-out' ? 'You’re checked out for today.' : 'Attendance updated successfully.');
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setPendingAttendanceAction('');
    }
  };

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const selectedBalance = leaveBalances.find((balance) => balance.code === leaveForm.leaveType);
      const inclusiveDays = leaveForm.startDate && leaveForm.endDate
        ? Math.max(1, Math.round((new Date(`${leaveForm.endDate}T00:00:00`).getTime() - new Date(`${leaveForm.startDate}T00:00:00`).getTime()) / 86400000 + 1))
        : 0;
      const requestPayload = {
        ...leaveForm,
        totalDays: leaveForm.halfDay ? 0.5 : inclusiveDays,
      };

      if (selectedBalance && Number(requestPayload.totalDays) > selectedBalance.available_days) {
        setMessage(`Insufficient ${selectedBalance.name} balance. Only ${selectedBalance.available_days} day(s) are available.`);
        return;
      }

      await apiClient.post(`/${params.domain}/attendance/leave`, requestPayload);
      setMessage('Leave request submitted');
      setLeaveForm({ leaveType: leaveBalances[0]?.code || 'SICK', startDate: '', endDate: '', halfDay: false, reason: '', comments: '', attachmentUrl: '' });
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Leave request failed');
    }
  };

  const cancelLeave = async (leaveId: string) => {
    try {
      await apiClient.patch(`/${params.domain}/attendance/leave/${leaveId}/cancel`, {});
      setMessage('Leave request cancelled');
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Cancellation failed');
    }
  };

  const saveLeavePolicy = async (policy: LeaveTypePolicy) => {
    try {
      await apiClient.patch(`/${params.domain}/attendance/leave-types/${encodeURIComponent(policy.code)}`, {
        name: policy.name,
        description: policy.description || '',
        defaultAllocationDays: Number(policy.default_allocation_days),
        isEnabled: policy.is_enabled,
        requiresAttachment: policy.requires_attachment,
        allowHalfDay: policy.allow_half_day,
      });
      setMessage(`${policy.name} policy saved. Default allocation applies to new intern assignments.`);
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Leave policy could not be saved');
    }
  };

  const updateLeavePolicy = (code: string, changes: Partial<LeaveTypePolicy>) => {
    setLeaveTypes((current) => current.map((policy) => policy.code === code ? { ...policy, ...changes } : policy));
  };

  const decideLeave = async (leaveId: string, action: 'approve' | 'reject', reason = '') => {
    try {
      await apiClient.patch(`/${params.domain}/attendance/leave/${leaveId}/decision`, { action, reason });
      setMessage(`Leave request ${action}d`);
      setRejectingLeaveId(null);
      setRejectionReason('');
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Decision failed');
    }
  };

  const timeline = today?.timeline_events || [];
  const isIntern = user?.role === 'INTERN';
  const selectedBalance = leaveBalances.find((balance) => balance.code === leaveForm.leaveType) || null;
  const hasCheckedIn = Boolean(today?.check_in);
  const isCheckedOut = Boolean(today?.check_out);
  const isOnBreak = today?.status === 'ON_BREAK';
  const formattedToday = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const workMinutes = Number(today?.total_working_minutes || 0);

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">{isIntern ? 'Your workday' : 'People operations'}</p>
          <h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">{isIntern ? 'Attendance & leave' : 'Attendance & Leave'}</h2>
          <p className="mt-2 text-sm text-slate-500">{isIntern ? 'Manage your check-in, breaks, and time-off requests.' : 'Company-level attendance tracking for interns and leave review'}</p>
        </div>
        {isIntern && <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600 shadow-sm"><CalendarDays className="h-4 w-4 text-teal-700" />{formattedToday}</div>}
      </div>

      {message && <div role="status" className={`mb-4 rounded-xl border px-4 py-3 text-sm ${/failed|could not|unable|error|insufficient|already|must |no active/i.test(message) ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-teal-200 bg-teal-50 text-teal-800'}`}>{message}</div>}

      {isIntern ? (
        <div className="space-y-6">
          <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 p-6 text-white shadow-lg sm:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${isOnBreak ? 'bg-amber-300/15 text-amber-200' : hasCheckedIn && !isCheckedOut ? 'bg-emerald-300/15 text-emerald-200' : 'bg-white/10 text-slate-200'}`}>
                    <span className={`h-2 w-2 rounded-full ${isOnBreak ? 'bg-amber-300' : hasCheckedIn && !isCheckedOut ? 'bg-emerald-300' : 'bg-slate-400'}`} />
                    {(today?.status || 'NOT_CHECKED_IN').replace(/_/g, ' ')}
                  </span>
                  {today?.check_in && <span className="text-sm text-slate-300">Checked in at {new Date(today.check_in).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
                </div>
                <h3 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">{isCheckedOut ? 'Workday complete' : isOnBreak ? 'Enjoy your break' : hasCheckedIn ? 'You’re checked in' : 'Ready to start your day?'}</h3>
                <p className="mt-2 max-w-lg text-sm leading-6 text-slate-300">{isCheckedOut ? 'Your attendance has been recorded for today.' : isOnBreak ? 'Remember to end your break when you return.' : hasCheckedIn ? 'Keep your attendance up to date as your workday progresses.' : 'Check in to start recording your workday.'}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button type="button" onClick={() => handleAction('/check-in')} disabled={hasCheckedIn || Boolean(pendingAttendanceAction)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-45"><LogIn className="h-4 w-4" />{pendingAttendanceAction === '/check-in' ? 'Checking in…' : 'Check in'}</button>
                <button type="button" onClick={() => handleAction(isOnBreak ? '/break/end' : '/break/start')} disabled={!hasCheckedIn || isCheckedOut || Boolean(pendingAttendanceAction)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-45"><Coffee className="h-4 w-4" />{pendingAttendanceAction === '/break/start' || pendingAttendanceAction === '/break/end' ? 'Updating…' : isOnBreak ? 'End break' : 'Start break'}</button>
                <button type="button" onClick={() => handleAction('/check-out')} disabled={!hasCheckedIn || isCheckedOut || isOnBreak || Boolean(pendingAttendanceAction)} className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-1"><LogOut className="h-4 w-4" />{pendingAttendanceAction === '/check-out' ? 'Checking out…' : 'Check out'}</button>
              </div>
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-3">
            <div className="card"><div className="flex items-center gap-3"><span className="rounded-xl bg-teal-50 p-3 text-teal-700"><LogIn className="h-5 w-5" /></span><div><p className="text-sm text-slate-500">Check-in time</p><p className="mt-1 text-xl font-bold text-slate-900">{today?.check_in ? new Date(today.check_in).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}</p></div></div></div>
            <div className="card"><div className="flex items-center gap-3"><span className="rounded-xl bg-amber-50 p-3 text-amber-700"><Coffee className="h-5 w-5" /></span><div><p className="text-sm text-slate-500">Break taken</p><p className="mt-1 text-xl font-bold text-slate-900">{today?.break_duration_minutes || 0}<span className="ml-1 text-sm font-medium text-slate-500">min</span></p></div></div></div>
            <div className="card"><div className="flex items-center gap-3"><span className="rounded-xl bg-blue-50 p-3 text-blue-700"><Timer className="h-5 w-5" /></span><div><p className="text-sm text-slate-500">Hours worked</p><p className="mt-1 text-xl font-bold text-slate-900">{workMinutes ? `${Math.floor(workMinutes / 60)}h ${workMinutes % 60}m` : hasCheckedIn && !isCheckedOut ? 'In progress' : '0h 0m'}</p></div></div></div>
          </section>

          <section className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="card">
              <div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold text-slate-900">Today&apos;s activity</h3><p className="mt-1 text-sm text-slate-500">A timeline of your attendance events.</p></div><Clock3 className="h-5 w-5 text-slate-400" /></div>
              {timeline.length ? <div className="mt-5 space-y-0">{timeline.map((event, index) => (
                <div key={`${event.type}-${index}`} className="relative flex gap-4 pb-5 last:pb-0">
                  {index < timeline.length - 1 && <span className="absolute left-[9px] top-5 h-full w-px bg-slate-200" />}
                  <span className={`relative mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${event.type === 'CHECK_OUT' ? 'bg-slate-100 text-slate-500' : 'bg-teal-50 text-teal-700'}`}><CheckCircle2 className="h-3.5 w-3.5" /></span>
                  <div className="flex flex-1 items-center justify-between gap-3"><p className="text-sm font-semibold text-slate-800">{event.label}</p><p className="text-xs text-slate-500">{new Date(event.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p></div>
                </div>
              ))}</div> : <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center"><Clock3 className="mx-auto h-6 w-6 text-slate-400" /><p className="mt-2 text-sm font-medium text-slate-700">No activity recorded yet</p><p className="mt-1 text-xs text-slate-500">Your check-in and break events will appear here.</p></div>}
            </div>
            <div className="card">
              <div className="flex items-center justify-between"><div><h3 className="font-semibold text-slate-900">Time-off balance</h3><p className="mt-1 text-sm text-slate-500">Available leave by type.</p></div><CalendarDays className="h-5 w-5 text-slate-400" /></div>
              {leaveBalances.length ? <div className="mt-4 space-y-4">{leaveBalances.slice(0, 4).map((balance) => <div key={balance.code}><div className="flex items-center justify-between gap-3 text-sm"><span className="font-medium text-slate-700">{balance.name}</span><span className="font-semibold tabular-nums text-slate-900">{balance.available_days} <span className="font-normal text-slate-500">days</span></span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-500" style={{ width: `${balance.allocated_days ? Math.min(100, Math.max(0, balance.available_days / balance.allocated_days * 100)) : 0}%` }} /></div></div>)}</div> : <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No leave balances are configured yet.</p>}
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {canManageLeaveSettings && (
            <section className="card overflow-x-auto">
              <div className="mb-4"><h3 className="font-semibold text-slate-900">Leave policies</h3><p className="mt-1 text-sm text-slate-500">Configure leave types and defaults used for new intern assignments.</p></div>
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="pb-3 pr-4">Leave type</th><th className="pb-3 px-3">Default days</th><th className="pb-3 px-3">Enabled</th><th className="pb-3 px-3">Half day</th><th className="pb-3 px-3">Attachment</th><th className="pb-3 pl-3">Action</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{leaveTypes.map((policy) => <tr key={policy.code}>
                  <td className="py-3 pr-4"><p className="font-medium text-slate-900">{policy.name}</p><p className="text-xs text-slate-500">{policy.code}</p></td>
                  <td className="px-3 py-3"><input aria-label={`${policy.name} default allocation`} className="input-field w-24 py-1.5" type="number" min="0" max="365" step="0.5" value={policy.default_allocation_days} onChange={(event) => updateLeavePolicy(policy.code, { default_allocation_days: Number(event.target.value) })} /></td>
                  <td className="px-3 py-3"><input aria-label={`${policy.name} enabled`} type="checkbox" checked={policy.is_enabled} onChange={(event) => updateLeavePolicy(policy.code, { is_enabled: event.target.checked })} /></td>
                  <td className="px-3 py-3"><input aria-label={`${policy.name} half-day allowed`} type="checkbox" checked={policy.allow_half_day} onChange={(event) => updateLeavePolicy(policy.code, { allow_half_day: event.target.checked })} /></td>
                  <td className="px-3 py-3"><input aria-label={`${policy.name} attachment required`} type="checkbox" checked={policy.requires_attachment} onChange={(event) => updateLeavePolicy(policy.code, { requires_attachment: event.target.checked })} /></td>
                  <td className="py-3 pl-3"><button type="button" onClick={() => saveLeavePolicy(policy)} className="text-sm font-semibold text-teal-800 hover:text-teal-950">Save</button></td>
                </tr>)}</tbody>
              </table>
            </section>
          )}

          {summary && (
            <div className="grid gap-4 md:grid-cols-5">
              <div className="card">
                <p className="text-sm text-slate-500">Total Interns</p>
                <p className="text-2xl font-bold">{summary.totalInterns}</p>
              </div>
              <div className="card">
                <p className="text-sm text-slate-500">Present</p>
                <p className="text-2xl font-bold">{summary.present}</p>
              </div>
              <div className="card">
                <p className="text-sm text-slate-500">Absent</p>
                <p className="text-2xl font-bold">{summary.absent}</p>
              </div>
              <div className="card">
                <p className="text-sm text-slate-500">On Leave</p>
                <p className="text-2xl font-bold">{summary.onLeave}</p>
              </div>
              <div className="card">
                <p className="text-sm text-slate-500">Not Checked In</p>
                <p className="text-2xl font-bold">{summary.notCheckedIn}</p>
              </div>
            </div>
          )}

          <div className="card overflow-x-auto">
            <h3 className="font-semibold mb-4">Attendance History</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-gray-500">
                  <th className="pb-3 pr-4">Intern</th>
                  <th className="pb-3 pr-4">Date</th>
                  <th className="pb-3 pr-4">Status</th>
                  <th className="pb-3 pr-4">Break</th>
                  <th className="pb-3">Working</th>
                </tr>
              </thead>
              <tbody>
                {history.map((record) => (
                  <tr key={record.id} className="border-b last:border-0">
                    <td className="py-3 pr-4">{record.user_name || record.intern_id || 'Intern'}</td>
                    <td className="py-3 pr-4">{new Date(record.date).toLocaleDateString()}</td>
                    <td className="py-3 pr-4">{record.status}</td>
                    <td className="py-3 pr-4">{record.break_duration_minutes || 0} min</td>
                    <td className="py-3">{record.total_working_minutes ? `${Math.floor(record.total_working_minutes / 60)}h ${record.total_working_minutes % 60}m` : '0h 0m'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card overflow-x-auto">
            <h3 className="font-semibold mb-4">Leave Requests</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-gray-500">
                  <th className="pb-3 pr-4">Intern</th>
                  <th className="pb-3 pr-4">Leave Type</th>
                  <th className="pb-3 pr-4">Dates</th>
                  <th className="pb-3 pr-4">Status</th>
                  <th className="pb-3">Action</th>
                </tr>
              </thead>
              <tbody>
                {leaveRequests.map((request) => (
                  <tr key={request.id} className="border-b last:border-0">
                    <td className="py-3 pr-4">{request.user_name || request.intern_id || 'Intern'}</td>
                    <td className="py-3 pr-4">{request.leave_type}</td>
                    <td className="py-3 pr-4">{new Date(request.start_date).toLocaleDateString()} - {new Date(request.end_date).toLocaleDateString()}</td>
                    <td className="py-3 pr-4"><span>{request.status}</span>{request.decision_reason && <span className="mt-1 block text-xs text-slate-500">{request.decision_reason}</span>}</td>
                    <td className="py-3">
                      {canApproveLeave && request.status === 'PENDING' && request.user_id !== user?.id ? (
                        <div className="flex gap-2">
                          <button onClick={() => decideLeave(request.id, 'approve')} className="btn-primary">Approve</button>
                          {rejectingLeaveId === request.id ? (
                            <div className="flex min-w-64 flex-col gap-2">
                              <input
                                aria-label="Reason for rejecting leave"
                                className="input-field py-1.5"
                                value={rejectionReason}
                                onChange={(event) => setRejectionReason(event.target.value)}
                                placeholder="Reason for rejection"
                              />
                              <div className="flex gap-2">
                                <button
                                  onClick={() => decideLeave(request.id, 'reject', rejectionReason)}
                                  disabled={rejectionReason.trim().length < 3}
                                  className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Confirm rejection
                                </button>
                                <button
                                  onClick={() => { setRejectingLeaveId(null); setRejectionReason(''); }}
                                  className="text-sm text-slate-600"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              onClick={() => { setRejectingLeaveId(request.id); setRejectionReason(''); }}
                              className="btn-secondary"
                            >
                              Reject
                            </button>
                          )}
                        </div>
                      ) : <span className="text-slate-500">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {canApplyLeave && user?.id && (
        <section className="mt-6">
          <div className="mb-4">
            <h3 className="text-xl font-semibold text-slate-900">My Leave</h3>
            <p className="mt-1 text-sm text-slate-500">Check your balance, request time off, and track decisions.</p>
          </div>
          <LeaveSelfService
            leaveBalances={leaveBalances}
            leaveRequests={leaveRequests}
            userId={user.id}
            leaveForm={leaveForm}
            setLeaveForm={setLeaveForm}
            onSubmit={submitLeave}
            onCancel={cancelLeave}
          />
        </section>
      )}
    </DashboardLayout>
  );
}

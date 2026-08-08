'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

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
  leave_type: string;
  start_date: string;
  end_date: string;
  reason: string;
  comments?: string;
  status: string;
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
  canApproveLeave: boolean;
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
  const [canApproveLeave, setCanApproveLeave] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ leaveType: 'SICK', startDate: '', endDate: '', totalDays: '', reason: '', comments: '' });

  const load = async () => {
    try {
      const payload = await apiClient.get<AttendancePayload>(`/${params.domain}/attendance`);
      setToday(payload.today);
      setHistory(payload.history);
      setSummary(payload.summary);
      setLeaveRequests(payload.leaveRequests);
      setLeaveBalances(payload.leaveBalances || []);
      setCanApproveLeave(payload.canApproveLeave);
    } catch {
      // ignore load errors for now
    }
  };

  useEffect(() => { load(); }, [params.domain]);

  const handleAction = async (path: string) => {
    try {
      await apiClient.post(`/${params.domain}/attendance${path}`, {});
      setMessage('Action completed successfully');
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const selectedBalance = leaveBalances.find((balance) => balance.code === leaveForm.leaveType);
      const requestPayload = {
        ...leaveForm,
        totalDays: Number(leaveForm.totalDays || (leaveForm.startDate && leaveForm.endDate ? Math.max(1, Math.round((new Date(leaveForm.endDate).getTime() - new Date(leaveForm.startDate).getTime()) / 86400000 + 1)) : 0)),
        leaveType: leaveForm.leaveType,
      };

      if (selectedBalance && Number(requestPayload.totalDays) > selectedBalance.available_days) {
        setMessage(`Insufficient ${selectedBalance.name} balance. Only ${selectedBalance.available_days} day(s) are available.`);
        return;
      }

      await apiClient.post(`/${params.domain}/attendance/leave`, requestPayload);
      setMessage('Leave request submitted');
      setLeaveForm({ leaveType: leaveBalances[0]?.code || 'SICK', startDate: '', endDate: '', totalDays: '', reason: '', comments: '' });
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Leave request failed');
    }
  };

  const decideLeave = async (leaveId: string, action: 'approve' | 'reject') => {
    try {
      await apiClient.patch(`/${params.domain}/attendance/leave/${leaveId}/decision`, { action, reason: action === 'reject' ? 'Not approved' : '' });
      setMessage(`Leave request ${action}d`);
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Decision failed');
    }
  };

  const timeline = today?.timeline_events || [];
  const isIntern = user?.role === 'INTERN';
  const selectedBalance = leaveBalances.find((balance) => balance.code === leaveForm.leaveType) || null;
  const defaultLeaveOptions = [
    { code: 'SICK', name: 'Sick Leave' },
    { code: 'CASUAL', name: 'Casual Leave' },
    { code: 'WFH', name: 'WFH Leave' },
    { code: 'FLEXI', name: 'Flexi Leave' },
    { code: 'PAID', name: 'Paid Leave' },
  ];
  const leaveOptions = leaveBalances.length > 0
    ? leaveBalances.map((balance) => ({ code: balance.code, name: balance.name }))
    : defaultLeaveOptions;

  return (
    <DashboardLayout domain={params.domain}>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-2xl font-bold">Attendance & Leave</h2>
          <p className="text-sm text-slate-500">Company-level attendance tracking for interns and leave review</p>
        </div>
      </div>

      {message && <div className="card mb-4 bg-blue-50 text-blue-700 text-sm">{message}</div>}

      {isIntern ? (
        <div className="grid gap-6 lg:grid-cols-[1.3fr_0.9fr]">
          <div className="card">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-semibold">Today&apos;s Attendance</h3>
                <p className="text-sm text-slate-500">Status: {today?.status || 'NOT_CHECKED_IN'}</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => handleAction('/check-in')} className="btn-primary">Check In</button>
                <button onClick={() => handleAction('/break/start')} className="btn-secondary">Start Break</button>
                <button onClick={() => handleAction('/break/end')} className="btn-secondary">End Break</button>
                <button onClick={() => handleAction('/check-out')} className="btn-secondary">Check Out</button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs uppercase text-slate-400">Check In</p>
                <p className="font-medium">{today?.check_in ? new Date(today.check_in).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs uppercase text-slate-400">Break Minutes</p>
                <p className="font-medium">{today?.break_duration_minutes || 0} min</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs uppercase text-slate-400">Working Time</p>
                <p className="font-medium">{today?.total_working_minutes ? `${Math.floor(today.total_working_minutes / 60)}h ${today.total_working_minutes % 60}m` : '0h 0m'}</p>
              </div>
            </div>
            <div className="mt-6">
              <h4 className="font-semibold mb-3">Today&apos;s Timeline</h4>
              <div className="space-y-2">
                {timeline.map((event, index) => (
                  <div key={`${event.type}-${index}`} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
                    <div className="mt-1 h-2.5 w-2.5 rounded-full bg-blue-600" />
                    <div>
                      <p className="font-medium">{event.label}</p>
                      <p className="text-sm text-slate-500">{new Date(event.timestamp).toLocaleString()}</p>
                    </div>
                  </div>
                ))}
                {timeline.length === 0 && <p className="text-sm text-slate-500">No activity recorded yet.</p>}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="card">
              <h3 className="font-semibold mb-4">Leave Balance</h3>
              {leaveBalances.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {leaveBalances.map((balance) => (
                    <div key={balance.code} className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                      <div className="flex items-center justify-between">
                        <p className="font-medium">{balance.name}</p>
                        <span className="rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-700">{balance.available_days} available</span>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-600">
                        <div><span className="block text-slate-400">Allocated</span>{balance.allocated_days}</div>
                        <div><span className="block text-slate-400">Used</span>{balance.approved_days}</div>
                        <div><span className="block text-slate-400">Pending</span>{balance.pending_days}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">No leave balances configured yet.</p>
              )}
            </div>

            <div className="card">
              <h3 className="font-semibold mb-4">Submit Leave</h3>
              <form onSubmit={submitLeave} className="space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Leave Type</label>
                  <select
                    className="input-field"
                    value={leaveForm.leaveType}
                    onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}
                    required
                  >
                    {leaveOptions.map((option) => (
                      <option key={option.code} value={option.code}>{option.name}</option>
                    ))}
                  </select>
                  {selectedBalance && (
                    <p className="mt-1 text-xs text-slate-500">Available balance: {selectedBalance.available_days} day(s)</p>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">Start Date</label>
                    <input className="input-field" type="date" value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} required />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-700">End Date</label>
                    <input className="input-field" type="date" value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} required />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">Total Days</label>
                  <input
                    className="input-field"
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={leaveForm.totalDays}
                    onChange={(e) => setLeaveForm({ ...leaveForm, totalDays: e.target.value })}
                    placeholder={selectedBalance ? String(selectedBalance.available_days) : '1'}
                    required
                  />
                </div>
                <textarea className="input-field" rows={3} placeholder="Reason" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} required />
                <textarea className="input-field" rows={2} placeholder="Additional comments" value={leaveForm.comments} onChange={(e) => setLeaveForm({ ...leaveForm, comments: e.target.value })} />
                <button type="submit" className="btn-primary">Request Leave</button>
              </form>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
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
                    <td className="py-3 pr-4">{request.status}</td>
                    <td className="py-3">
                      {canApproveLeave ? (
                        <div className="flex gap-2">
                          <button onClick={() => decideLeave(request.id, 'approve')} className="btn-primary">Approve</button>
                          <button onClick={() => decideLeave(request.id, 'reject')} className="btn-secondary">Reject</button>
                        </div>
                      ) : <span className="text-slate-500">No approval access</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}

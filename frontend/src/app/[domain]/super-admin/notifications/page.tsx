'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

interface PlatformNotification {
  company: string;
  domain: string;
  status: string;
  message: string;
  action: string;
  timestamp: string;
}

export default function NotificationsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [notifications, setNotifications] = useState<PlatformNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [broadcast, setBroadcast] = useState({ title: '', message: '', type: 'INFO' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setNotifications([]);
      setError('');
      setMessage('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    const loadNotifications = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await apiClient.get<{ notifications: PlatformNotification[] }>('/platform/notifications');
        if (isMounted) {
          setNotifications(data.notifications || []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load notifications');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadNotifications();

    return () => {
      isMounted = false;
    };
  }, [token, user?.role]);

  const handleBroadcast = async () => {
    setSending(true);
    setMessage('');
    setError('');
    try {
      const result = await apiClient.post<{ message: string; recipientCount: number }>('/platform/notifications/broadcast', {
        title: broadcast.title,
        message: broadcast.message,
        type: broadcast.type,
      });
      setMessage(`${result.message} Delivered to ${result.recipientCount} recipients.`);
      setBroadcast({ title: '', message: '', type: 'INFO' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send notification broadcast');
    } finally {
      setSending(false);
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Notifications</h1>
          <p className="text-sm text-slate-500">Create platform-wide alerts and monitor recent system announcements.</p>
        </div>

        {message ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div> : null}
        {error ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

        <div className="grid gap-6 xl:grid-cols-[1fr_1.3fr]">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Broadcast message</h2>
            <div className="mt-5 space-y-4">
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">Title</span>
                <input
                  value={broadcast.title}
                  onChange={(event) => setBroadcast((prev) => ({ ...prev, title: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">Message</span>
                <textarea
                  value={broadcast.message}
                  onChange={(event) => setBroadcast((prev) => ({ ...prev, message: event.target.value }))}
                  className="min-h-[140px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
              <label className="block text-sm text-slate-600">
                <span className="mb-1 block font-medium text-slate-700">Type</span>
                <select
                  value={broadcast.type}
                  onChange={(event) => setBroadcast((prev) => ({ ...prev, type: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <option value="INFO">Info</option>
                  <option value="WARNING">Warning</option>
                  <option value="ALERT">Alert</option>
                </select>
              </label>
              <button
                onClick={handleBroadcast}
                disabled={sending || !broadcast.title || !broadcast.message}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sending ? 'Sending…' : 'Send broadcast'}
              </button>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Recent notifications</h2>
            {loading ? (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-slate-600">Loading notifications...</div>
            ) : (
              <div className="mt-5 space-y-3">
                {notifications.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">No platform notifications yet.</div>
                ) : (
                  notifications.map((item, index) => (
                    <div key={`${item.domain}-${index}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-900">{item.company}</p>
                          <p className="text-sm text-slate-500">{item.domain}</p>
                        </div>
                        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-600">{item.status}</span>
                      </div>
                      <p className="mt-3 text-sm text-slate-700">{item.message}</p>
                      <p className="mt-3 text-xs text-slate-500">{new Date(item.timestamp).toLocaleString()}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

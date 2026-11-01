'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SABadge, SAEmpty, SASkeleton,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { Bell, Send, Info, AlertTriangle, Zap, MessageSquare } from 'lucide-react';
import { formatDateTime } from '@/lib/date-format';

interface PlatformNotification {
  id?: string;
  company: string; domain: string; status: string;
  message: string; action: string; timestamp: string;
  is_active?: boolean;
}

const TYPE_ICONS: Record<string, React.ReactNode> = {
  INFO:    <Info size={14} />,
  WARNING: <AlertTriangle size={14} />,
  ALERT:   <Zap size={14} />,
};
const TYPE_COLORS: Record<string, string> = {
  INFO: '#2563eb', WARNING: '#d97706', ALERT: '#e11d48',
};

export default function NotificationsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [notifications, setNotifications] = useState<PlatformNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [broadcast, setBroadcast] = useState({ title: '', message: '', type: 'INFO' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<{ notifications: PlatformNotification[] }>('/platform/notifications')
      .then(d => setNotifications(d.notifications ?? []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  const handleBroadcast = async () => {
    if (!broadcast.title || !broadcast.message) { setError('Title and message are required.'); return; }
    setSending(true); setMsg(''); setError('');
    try {
      const res = await api.post<{ message: string; recipientCount: number }>('/platform/notifications/broadcast', broadcast);
      setMsg(`${res.message} Delivered to ${res.recipientCount} recipients.`);
      setBroadcast({ title: '', message: '', type: 'INFO' });
      const fresh = await api.get<{ notifications: PlatformNotification[] }>('/platform/notifications');
      setNotifications(fresh.notifications ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Broadcast failed'); }
    finally { setSending(false); }
  };

  const disableNotification = async (id: string) => {
    try {
      await api.patch(`/platform/notifications/${id}/status`, { isActive: false });
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, status: 'INACTIVE' } : n));
      setMsg('Notification disabled.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not disable notification'); }
  };

  const deleteNotification = async (id: string) => {
    try {
      await api.delete(`/platform/notifications/${id}`);
      setNotifications(prev => prev.filter(n => n.id !== id));
      setMsg('Notification deleted.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete notification'); }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<Bell size={18} />} iconColor="amber"
          title="Notifications" subtitle="Broadcast platform-wide alerts and monitor recent system announcements." />

        {msg && <SAAlert type="success">{msg}</SAAlert>}
        {error && <SAAlert type="error">{error}</SAAlert>}

        {notifications.length > 0 ? (
          <div className="sa-stats-row">
            <SAStatCard icon={<Bell size={16} />} iconColor="amber"
              value={notifications.length} label="Total Notifications" />
            <SAStatCard icon={<Info size={16} />} iconColor="blue"
              value={notifications.filter(n => n.status === 'INFO' || n.action === 'INFO').length} label="Info" />
            <SAStatCard icon={<AlertTriangle size={16} />} iconColor="amber"
              value={notifications.filter(n => n.status === 'WARNING').length} label="Warnings" />
            <SAStatCard icon={<Zap size={16} />} iconColor="rose"
              value={notifications.filter(n => n.status === 'ALERT').length} label="Alerts" />
          </div>
        ) : (
          <SAEmpty icon={<Bell size={20} />} title="No notifications found"
            sub="No platform or company notifications have been created yet." />
        )}

        <div className="sa-grid-2">
          {/* Broadcast form */}
          <SACard title="Send Broadcast" subtitle="Push a message to all active platform users">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div className="sa-field">
                <label className="sa-label">Notification Type</label>
                <select className="sa-input" value={broadcast.type}
                  onChange={e => setBroadcast(p => ({ ...p, type: e.target.value }))}>
                  <option value="INFO">Info</option>
                  <option value="WARNING">Warning</option>
                  <option value="ALERT">Alert</option>
                </select>
              </div>
              <div className="sa-field">
                <label className="sa-label">Title *</label>
                <input className="sa-input" placeholder="Scheduled maintenance on Nov 20…"
                  value={broadcast.title}
                  onChange={e => setBroadcast(p => ({ ...p, title: e.target.value }))} />
              </div>
              <div className="sa-field">
                <label className="sa-label">Message *</label>
                <textarea className="sa-textarea" placeholder="Describe the notification in detail…"
                  style={{ minHeight: '7rem' }} value={broadcast.message}
                  onChange={e => setBroadcast(p => ({ ...p, message: e.target.value }))} />
              </div>

              {/* preview */}
              {(broadcast.title || broadcast.message) && (
                <div style={{
                  padding: '0.85rem 1rem', borderRadius: '0.6rem',
                  border: `1.5px solid ${TYPE_COLORS[broadcast.type]}22`,
                  background: `${TYPE_COLORS[broadcast.type]}08`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem',
                    color: TYPE_COLORS[broadcast.type], fontWeight: 600, fontSize: '0.82rem' }}>
                    {TYPE_ICONS[broadcast.type]}
                    {broadcast.title || 'Preview'}
                  </div>
                  {broadcast.message && (
                    <p style={{ margin: 0, fontSize: '0.8rem', color: '#374151', lineHeight: 1.5 }}>{broadcast.message}</p>
                  )}
                </div>
              )}

              <button className="sa-btn primary lg" disabled={sending} onClick={handleBroadcast}>
                <Send size={14} /> {sending ? 'Sending…' : 'Send Broadcast'}
              </button>
            </div>
          </SACard>

          {/* Recent notifications */}
          <SACard title="Recent Notifications" subtitle={`${notifications.length} platform events`}>
            {loading ? <SASkeleton rows={4} /> : notifications.length === 0 ? (
              <SAEmpty icon={<MessageSquare size={20} />} title="No notifications yet"
                sub="Broadcasts you send will appear here." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '60vh', overflowY: 'auto' }}>
                {notifications.map((n, i) => (
                  <div key={n.id ?? i} style={{ padding: '0.85rem 1rem', background: '#f8fafc',
                    border: '1px solid #e2e8f0', borderRadius: '0.6rem' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.4rem' }}>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.84rem', color: '#0f172a' }}>{n.company}</p>
                        <p style={{ margin: 0, fontSize: '0.72rem', color: '#94a3b8' }}>{n.domain}</p>
                      </div>
                      <SABadge status={n.status || n.action || 'INFO'} />
                    </div>
                    <p style={{ margin: 0, fontSize: '0.82rem', color: '#374151', lineHeight: 1.5 }}>{n.message}</p>
                    <p style={{ margin: '0.4rem 0 0', fontSize: '0.72rem', color: '#94a3b8' }}>
                      {formatDateTime(n.timestamp)}
                    </p>
                    {n.id && (
                      <div style={{ marginTop: '0.55rem', display: 'flex', gap: '0.45rem' }}>
                        <button className="sa-btn ghost sm" onClick={() => disableNotification(n.id!)}>
                          {n.is_active === false ? 'Enable' : 'Disable'}
                        </button>
                        <button className="sa-btn red sm" onClick={() => deleteNotification(n.id!)}>Delete</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SACard>
        </div>
      </SAPage>
    </DashboardLayout>
  );
}

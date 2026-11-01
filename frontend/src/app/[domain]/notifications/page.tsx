'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { SAPage, SAPageHeader, SACard, SAAlert, SASkeleton, SAEmpty } from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { Bell, Info, MessageSquare } from 'lucide-react';
import { formatDateTime } from '@/lib/date-format';

interface TenantNotification {
  id: string;
  user_id: string;
  title: string;
  message: string | null;
  type: string;
  is_read: boolean;
  created_at: string;
}

export default function TenantNotificationsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [notifications, setNotifications] = useState<TenantNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || !params.domain) {
      setLoading(false);
      return;
    }

    api.get<TenantNotification[]>(`/${params.domain}/notifications`)
      .then((rows) => setNotifications(rows ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to fetch notifications'))
      .finally(() => setLoading(false));
  }, [api, params.domain, token, user]);

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader
          icon={<Bell size={18} />}
          iconColor="amber"
          title="Notifications"
          subtitle="Your company-wide announcements and platform messages."
        />

        {error && <SAAlert type="error">{error}</SAAlert>}

        <SACard title="Inbox" subtitle={`${notifications.length} message${notifications.length === 1 ? '' : 's'}`}>
          {loading ? (
            <SASkeleton rows={5} />
          ) : notifications.length === 0 ? (
            <SAEmpty icon={<MessageSquare size={20} />} title="No notifications" sub="No messages have been received yet." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {notifications.map((n) => (
                <div key={n.id} style={{ border: '1px solid #e2e8f0', borderRadius: '0.75rem', background: '#f8fafc', padding: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '1.8rem', height: '1.8rem', borderRadius: '999px', background: '#dbeafe', color: '#1d4ed8' }}>
                        <Info size={13} />
                      </span>
                      <div>
                        <p style={{ margin: 0, fontWeight: 700, fontSize: '0.88rem', color: '#0f172a' }}>{n.title}</p>
                        <p style={{ margin: '0.2rem 0 0', fontSize: '0.72rem', color: '#64748b' }}>{formatDateTime(n.created_at)}</p>
                      </div>
                    </div>
                    <span className="sa-badge active" style={{ fontSize: '0.67rem' }}>{n.type || 'INFO'}</span>
                  </div>
                  <p style={{ margin: '0.72rem 0 0', color: '#475569', lineHeight: 1.55, fontSize: '0.82rem' }}>{n.message || 'No detailed message was provided.'}</p>
                </div>
              ))}
            </div>
          )}
        </SACard>
      </SAPage>
    </DashboardLayout>
  );
}

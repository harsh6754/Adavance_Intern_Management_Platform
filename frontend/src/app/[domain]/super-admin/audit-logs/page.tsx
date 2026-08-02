'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

interface AuditLogItem {
  id: string;
  company: string;
  domain: string;
  user_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: unknown;
  ip_address: string | null;
  created_at: string;
}

export default function AuditLogsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setLogs([]);
      setError('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    const loadLogs = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await apiClient.get<{ auditLogs: AuditLogItem[] }>('/platform/audit-logs');
        if (isMounted) {
          setLogs(data.auditLogs || []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load audit logs');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadLogs();

    return () => {
      isMounted = false;
    };
  }, [token, user?.role]);

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Audit Logs</h1>
          <p className="text-sm text-slate-500">Track administrative actions and platform security events in one place.</p>
        </div>

        {error ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Recent Audit Events</h2>
          {loading ? (
            <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-slate-600">Loading audit logs...</div>
          ) : logs.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">No audit events found.</div>
          ) : (
            <div className="mt-5 space-y-3">
              {logs.map((entry) => (
                <div key={entry.id} className="rounded-3xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900">{entry.company}</p>
                      <p className="text-sm text-slate-500">{entry.domain} — {entry.action}</p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-600">{new Date(entry.created_at).toLocaleString()}</span>
                  </div>
                  {entry.entity_type ? (
                    <p className="mt-3 text-sm text-slate-600">Entity: {entry.entity_type} {entry.entity_id ?? ''}</p>
                  ) : null}
                  {entry.details ? (
                    <pre className="mt-3 overflow-x-auto rounded-xl bg-white p-3 text-xs text-slate-700">{JSON.stringify(entry.details, null, 2)}</pre>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}

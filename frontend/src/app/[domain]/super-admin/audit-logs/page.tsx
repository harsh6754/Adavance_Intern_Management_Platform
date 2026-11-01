'use client';

import { useEffect, useState, useMemo } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SAEmpty, SASkeleton, SASearch,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { FileText, Activity, Shield, Clock, ChevronDown, ChevronUp } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/date-format';

interface AuditLog {
  id: string; company: string; domain: string; user_id: string | null;
  action: string; entity_type: string | null; entity_id: string | null;
  details: unknown; ip_address: string | null; created_at: string;
}

const ACTION_COLOR: Record<string, string> = {
  CREATE: '#059669', UPDATE: '#2563eb', DELETE: '#e11d48',
  LOGIN: '#7c3aed', LOGOUT: '#94a3b8', APPROVE: '#059669',
  REJECT: '#e11d48', SUSPEND: '#d97706',
};

function actionColor(action: string) {
  const key = Object.keys(ACTION_COLOR).find(k => action.toUpperCase().includes(k));
  return key ? ACTION_COLOR[key] : '#64748b';
}

export default function AuditLogsPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<{ auditLogs: AuditLog[] }>('/platform/audit-logs')
      .then(d => setLogs(d.auditLogs ?? []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return logs.filter(l =>
      l.company.toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      l.domain.toLowerCase().includes(q) ||
      (l.entity_type ?? '').toLowerCase().includes(q)
    );
  }, [logs, search]);

  const uniqueActions = useMemo(() => [...new Set(logs.map(l => l.action))].length, [logs]);
  const uniqueCompanies = useMemo(() => [...new Set(logs.map(l => l.domain))].length, [logs]);

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<FileText size={18} />} iconColor="slate"
          title="Audit Logs" subtitle="Track all administrative actions, security events, and platform changes." />

        {error && <SAAlert type="error">{error}</SAAlert>}

        <div className="sa-stats-row">
          <SAStatCard icon={<Activity size={16} />} iconColor="slate" value={logs.length} label="Total Events" />
          <SAStatCard icon={<Shield size={16} />} iconColor="blue" value={uniqueActions} label="Unique Actions" />
          <SAStatCard icon={<FileText size={16} />} iconColor="violet" value={uniqueCompanies} label="Companies" />
          <SAStatCard icon={<Clock size={16} />} iconColor="amber"
            value={formatDate(logs[0]?.created_at)}
            label="Latest Event" />
        </div>

        <SACard title="Event Log" subtitle="Click any row to expand details"
          actions={<SASearch value={search} onChange={setSearch} placeholder="Search events…" />}
          flush>
          {loading ? <SASkeleton rows={6} /> : filtered.length === 0 ? (
            <SAEmpty icon={<FileText size={20} />} title="No audit events found"
              sub={search ? 'Try a different search term.' : 'Events will appear as platform actions occur.'} />
          ) : (
            <div className="sa-table-wrap">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Time</th><th>Company</th><th>Action</th>
                    <th>Entity</th><th>IP Address</th><th style={{ width: 32 }} />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(log => (
                    <>
                      <tr key={log.id} onClick={() => setExpanded(expanded === log.id ? null : log.id)}
                        style={{ cursor: 'pointer' }}>
                        <td>
                          <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                            {formatDateTime(log.created_at)}
                          </span>
                        </td>
                        <td>
                          <strong>{log.company}</strong>
                          <div className="muted">{log.domain}</div>
                        </td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                            fontSize: '0.78rem', fontWeight: 700, color: actionColor(log.action),
                            background: `${actionColor(log.action)}12`, borderRadius: '0.35rem',
                            padding: '0.2rem 0.55rem' }}>
                            {log.action}
                          </span>
                        </td>
                        <td>
                          {log.entity_type
                            ? <span style={{ fontSize: '0.78rem', color: '#374151' }}>
                                {log.entity_type}{log.entity_id ? ` #${log.entity_id.slice(0, 8)}` : ''}
                              </span>
                            : <span className="muted">—</span>}
                        </td>
                        <td><span className="muted">{log.ip_address ?? '—'}</span></td>
                        <td style={{ textAlign: 'center', color: '#94a3b8' }}>
                          {log.details
                            ? expanded === log.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                            : null}
                        </td>
                      </tr>
                      {expanded === log.id && log.details && (
                        <tr key={`${log.id}-detail`}>
                          <td colSpan={6} style={{ padding: 0 }}>
                            <pre style={{
                              margin: 0, padding: '0.75rem 1rem',
                              background: '#0f172a', color: '#e2e8f0',
                              fontSize: '0.75rem', lineHeight: 1.6,
                              overflowX: 'auto', borderRadius: '0 0 0.4rem 0.4rem',
                            }}>
                              {JSON.stringify(log.details, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SACard>
      </SAPage>
    </DashboardLayout>
  );
}

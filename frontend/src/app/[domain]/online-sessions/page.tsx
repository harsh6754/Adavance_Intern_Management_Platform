'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { confirmAction } from '@/lib/swal';
import {
  Video, Plus, X, Check, Clock, Users, Calendar,
  AlertTriangle, CheckCircle2, PlayCircle, XCircle,
  ChevronDown, ChevronUp, ExternalLink, Loader2, RefreshCw,
  Search, Info, Copy,
} from 'lucide-react';

/* ================================================================
   TYPES
================================================================ */
interface InternOption {
  userId: string; internId: string;
  firstName: string; lastName: string;
  teamId: string | null; teamName: string | null; departmentName: string | null;
}

interface Participant {
  id: string; internId: string | null;
  firstName: string; lastName: string; joinedAt: string | null;
}

interface Session {
  id: string; title: string; description: string;
  meetingType: 'INSTANT' | 'SCHEDULED';
  startTime: string; endTime: string;
  meetingUrl: string; hostName: string; hostUserId: string;
  status: 'DRAFT' | 'SCHEDULED' | 'UPCOMING' | 'LIVE' | 'COMPLETED' | 'CANCELLED' | 'ENDED';
  participantCount?: number;
  participants?: Participant[];
}

interface JoinResult {
  sessionId: string; title: string; meetingUrl: string;
  joinToken: string; expiresAt: string; isHost: boolean; status: string;
}

/* ================================================================
   STATUS CONFIG
================================================================ */
const STATUS_CFG: Record<string, { label: string; bg: string; color: string; dot: string }> = {
  DRAFT:     { label: 'Draft',     bg: '#f8fafc', color: '#64748b', dot: '#94a3b8' },
  SCHEDULED: { label: 'Scheduled', bg: '#eff6ff', color: '#1d4ed8', dot: '#3b82f6' },
  UPCOMING:  { label: 'Upcoming',  bg: '#eff6ff', color: '#1d4ed8', dot: '#3b82f6' },
  LIVE:      { label: 'Live',      bg: '#f0fdf4', color: '#15803d', dot: '#22c55e' },
  COMPLETED: { label: 'Completed', bg: '#f8fafc', color: '#475569', dot: '#94a3b8' },
  ENDED:     { label: 'Ended',     bg: '#f8fafc', color: '#475569', dot: '#94a3b8' },
  CANCELLED: { label: 'Cancelled', bg: '#fff1f2', color: '#be123c', dot: '#e11d48' },
};

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CFG[status] ?? STATUS_CFG.DRAFT;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
      padding: '0.2rem 0.65rem', borderRadius: 9999,
      fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase',
      background: cfg.bg, color: cfg.color,
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: cfg.dot,
        ...(status === 'LIVE' ? { boxShadow: `0 0 0 3px ${cfg.dot}44`, animation: 'livePulse 1.5s infinite' } : {}),
      }} />
      {cfg.label}
    </span>
  );
}

/* ================================================================
   SESSION CARD
================================================================ */
function SessionCard({
  session, isIntern, domain, onCancel, onDelete, onJoin, onRefresh, onShare,
}: {
  session: Session; isIntern: boolean; domain: string;
  onCancel: (id: string) => void;
  onDelete: (id: string) => void;
  onJoin: (id: string) => void;
  onRefresh: (id: string) => void;
  onShare: (session: Session) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const canJoin = session.status === 'LIVE' || session.status === 'UPCOMING' || session.status === 'SCHEDULED';
  const canCancel = !isIntern && (session.status === 'DRAFT' || session.status === 'SCHEDULED' || session.status === 'UPCOMING');
  const canDelete = !isIntern && (session.status === 'DRAFT' || session.status === 'CANCELLED');
  const dur = session.endTime && session.startTime
    ? Math.round((new Date(session.endTime).getTime() - new Date(session.startTime).getTime()) / 60000)
    : null;

  return (
    <div style={{
      background: '#fff', border: '1px solid #e2e8f0', borderRadius: '0.85rem',
      overflow: 'hidden', transition: 'box-shadow 0.15s ease',
    }}>
      {/* LIVE accent bar */}
      {session.status === 'LIVE' && (
        <div style={{ height: 3, background: 'linear-gradient(90deg,#22c55e,#16a34a)', width: '100%' }} />
      )}

      <div style={{ padding: '1rem 1.25rem' }}>
        {/* header row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.65rem' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                {session.title}
              </p>
              <StatusBadge status={session.status} />
              {session.meetingType === 'INSTANT' && (
                <span style={{ fontSize: '0.68rem', fontWeight: 600, padding: '0.15rem 0.5rem',
                  borderRadius: 9999, background: '#fdf4ff', color: '#7e22ce',
                  border: '1px solid #e9d5ff', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Instant
                </span>
              )}
            </div>
            {session.description && (
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: '#64748b', lineHeight: 1.45 }}>
                {session.description}
              </p>
            )}
          </div>
        </div>

        {/* meta row */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', marginBottom: '0.85rem' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: '#475569' }}>
            <Calendar size={12} />
            {new Date(session.startTime).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: '#475569' }}>
            <Clock size={12} />
            {new Date(session.startTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            {session.endTime && ` – ${new Date(session.endTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}
            {dur ? ` (${dur}m)` : ''}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: '#475569' }}>
            <Users size={12} />
            {isIntern ? `Host: ${session.hostName}` : `${session.participantCount ?? 0} participant${session.participantCount !== 1 ? 's' : ''}`}
          </span>
        </div>

        {/* DRAFT warning */}
        {session.status === 'DRAFT' && !isIntern && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.75rem',
            padding: '0.55rem 0.75rem', background: '#fffbeb', border: '1px solid #fde68a',
            borderRadius: '0.5rem', fontSize: '0.78rem', color: '#92400e' }}>
            <AlertTriangle size={13} style={{ flexShrink: 0 }} />
            Draft — no interns selected. Interns cannot see this session yet.
          </div>
        )}

        {/* action buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {canJoin && (
            <button onClick={() => onJoin(session.id)} style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              height: '2.1rem', padding: '0 1rem', borderRadius: '0.45rem', border: 'none',
              background: session.status === 'LIVE'
                ? 'linear-gradient(135deg,#22c55e,#16a34a)'
                : 'linear-gradient(135deg,#2563eb,#1e40af)',
              color: '#fff', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer',
              boxShadow: session.status === 'LIVE' ? '0 3px 10px rgba(34,197,94,0.3)' : '0 3px 10px rgba(37,99,235,0.25)',
              fontFamily: 'inherit',
            }}>
              <PlayCircle size={13} />
              {session.status === 'LIVE' ? 'Join Live' : 'Join Session'}
            </button>
          )}
          {!isIntern && (
            <button onClick={() => setExpanded(v => !v)} style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
              height: '2.1rem', padding: '0 0.75rem', borderRadius: '0.45rem',
              border: '1px solid #e2e8f0', background: '#f8fafc',
              color: '#475569', fontSize: '0.78rem', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
            }}>
              <Users size={12} />
              Participants
              {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          )}
          {!isIntern && session.meetingUrl && (
            <button onClick={() => onShare(session)} title="Copy meeting invite" style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
              height: '2.1rem', padding: '0 0.75rem', borderRadius: '0.45rem',
              border: '1px solid #dbeafe', background: '#eff6ff',
              color: '#1d4ed8', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
            }}>
              <Copy size={12} /> Copy invite
            </button>
          )}
          <button onClick={() => onRefresh(session.id)} title="Refresh status" style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: '2.1rem', height: '2.1rem', borderRadius: '0.45rem',
            border: '1px solid #e2e8f0', background: '#f8fafc', color: '#94a3b8',
            cursor: 'pointer', fontFamily: 'inherit',
          }}>
            <RefreshCw size={12} />
          </button>
          {canCancel && (
            <button onClick={() => onCancel(session.id)} style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
              height: '2.1rem', padding: '0 0.75rem', borderRadius: '0.45rem',
              border: '1px solid #fecdd3', background: '#fff1f2',
              color: '#be123c', fontSize: '0.78rem', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
            }}>
              <XCircle size={12} /> Cancel
            </button>
          )}
          {canDelete && (
            <button onClick={() => onDelete(session.id)} style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
              height: '2.1rem', padding: '0 0.75rem', borderRadius: '0.45rem',
              border: '1px solid #e2e8f0', background: '#f8fafc',
              color: '#64748b', fontSize: '0.78rem', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
            }}>
              Delete
            </button>
          )}
        </div>
      </div>

      {/* participant panel */}
      {expanded && session.participants && (
        <div style={{ borderTop: '1px solid #f1f5f9', padding: '0.85rem 1.25rem', background: '#f8fafc' }}>
          <p style={{ margin: '0 0 0.6rem', fontSize: '0.75rem', fontWeight: 700,
            textTransform: 'uppercase', letterSpacing: '0.06em', color: '#94a3b8' }}>
            Participants ({session.participants.length})
          </p>
          {session.participants.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>No participants yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {session.participants.map(p => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                    background: 'linear-gradient(135deg,#2563eb,#1e40af)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: '#fff', fontSize: '0.68rem', fontWeight: 700,
                  }}>
                    {p.firstName[0]}{p.lastName[0]}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 600, color: '#0f172a' }}>
                      {p.firstName} {p.lastName}
                    </p>
                    {p.internId && (
                      <p style={{ margin: 0, fontSize: '0.7rem', color: '#94a3b8' }}>{p.internId}</p>
                    )}
                  </div>
                  {p.joinedAt ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem',
                      fontSize: '0.7rem', color: '#15803d', fontWeight: 600 }}>
                      <CheckCircle2 size={11} /> Joined
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>Not joined</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ================================================================
   INTERN PICKER
================================================================ */
function InternPicker({ interns, selected, onChange }: {
  interns: InternOption[]; selected: string[]; onChange: (ids: string[]) => void;
}) {
  const [q, setQ] = useState('');
  const filtered = interns.filter(i =>
    `${i.firstName} ${i.lastName} ${i.internId ?? ''}`.toLowerCase().includes(q.toLowerCase())
  );
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
  const allSelected = filtered.length > 0 && filtered.every(i => selected.includes(i.userId));
  const toggleAll = () => onChange(allSelected ? [] : filtered.map(i => i.userId));

  return (
    <div style={{ border: '1.5px solid #e2e8f0', borderRadius: '0.6rem', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.75rem',
        borderBottom: '1px solid #f1f5f9', background: '#f8fafc' }}>
        <Search size={13} style={{ color: '#94a3b8', flexShrink: 0 }} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search interns…"
          style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: '0.82rem', color: '#0f172a' }} />
        {filtered.length > 0 && (
          <button type="button" onClick={toggleAll}
            style={{ fontSize: '0.72rem', fontWeight: 600, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>
            {allSelected ? 'Deselect all' : 'Select all'}
          </button>
        )}
      </div>
      <div style={{ maxHeight: '13rem', overflowY: 'auto' }}>
        {interns.length === 0 ? (
          <p style={{ padding: '1rem', textAlign: 'center', fontSize: '0.8rem', color: '#94a3b8', margin: 0 }}>
            No interns in your management scope.
          </p>
        ) : filtered.length === 0 ? (
          <p style={{ padding: '1rem', textAlign: 'center', fontSize: '0.8rem', color: '#94a3b8', margin: 0 }}>
            No interns match your search.
          </p>
        ) : filtered.map(intern => {
          const checked = selected.includes(intern.userId);
          return (
            <label key={intern.userId} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem',
              padding: '0.55rem 0.85rem', cursor: 'pointer',
              background: checked ? '#eff6ff' : 'transparent', borderBottom: '1px solid #f8fafc' }}>
              <div style={{ width: 17, height: 17, borderRadius: '0.3rem', flexShrink: 0,
                border: `1.5px solid ${checked ? '#2563eb' : '#cbd5e1'}`,
                background: checked ? '#2563eb' : '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {checked && <Check size={10} color="#fff" />}
              </div>
              <input type="checkbox" checked={checked} onChange={() => toggle(intern.userId)} style={{ display: 'none' }} />
              <div style={{ flex: 1 }}>
                <p style={{ margin: 0, fontSize: '0.83rem', fontWeight: 600, color: '#0f172a' }}>
                  {intern.firstName} {intern.lastName}
                </p>
                <p style={{ margin: 0, fontSize: '0.71rem', color: '#94a3b8' }}>
                  {intern.internId}{intern.teamName ? ` · ${intern.teamName}` : ''}
                </p>
              </div>
            </label>
          );
        })}
      </div>
      {selected.length > 0 && (
        <div style={{ padding: '0.4rem 0.85rem', background: '#eff6ff', borderTop: '1px solid #bfdbfe',
          fontSize: '0.73rem', color: '#1d4ed8', fontWeight: 600 }}>
          {selected.length} intern{selected.length !== 1 ? 's' : ''} selected
        </div>
      )}
    </div>
  );
}

/* ================================================================
   JOIN MODAL
================================================================ */
function JoinModal({ result, onClose }: { result: JoinResult; onClose: () => void }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9100, background: 'rgba(15,23,42,0.65)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ width: 'min(100%,460px)', background: '#fff', borderRadius: '0.9rem',
        padding: '2rem 2rem 1.5rem', boxShadow: '0 24px 64px rgba(15,23,42,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <div style={{ width: 42, height: 42, borderRadius: '0.6rem', flexShrink: 0,
            background: 'linear-gradient(135deg,#22c55e,#16a34a)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
            <Video size={18} />
          </div>
          <div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>{result.title}</p>
            <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748b' }}>
              {result.isHost ? 'You are the host' : 'You are a participant'}
            </p>
          </div>
        </div>

        <div style={{ padding: '0.75rem', background: '#f0fdf4', border: '1px solid #86efac',
          borderRadius: '0.6rem', marginBottom: '1.25rem' }}>
          <p style={{ margin: '0 0 0.3rem', fontSize: '0.72rem', fontWeight: 700, color: '#15803d',
            textTransform: 'uppercase', letterSpacing: '0.06em' }}>Access Authorised</p>
          <p style={{ margin: 0, fontSize: '0.8rem', color: '#166534', lineHeight: 1.5 }}>
            Your join token expires at {new Date(result.expiresAt).toLocaleTimeString()}.
            Click the button below to enter the session.
          </p>
        </div>

        <a href={result.meetingUrl} target="_blank" rel="noreferrer"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
            width: '100%', height: '2.75rem', borderRadius: '0.55rem',
            background: 'linear-gradient(135deg,#22c55e,#16a34a)', color: '#fff',
            fontWeight: 700, fontSize: '0.9rem', textDecoration: 'none',
            boxShadow: '0 4px 14px rgba(34,197,94,0.3)', fontFamily: 'inherit' }}>
          <ExternalLink size={15} /> Open Meeting Room
        </a>

        <button onClick={onClose} style={{ width: '100%', marginTop: '0.65rem', height: '2.2rem',
          borderRadius: '0.5rem', border: '1px solid #e2e8f0', background: '#f8fafc',
          color: '#475569', fontSize: '0.82rem', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
          Close
        </button>
      </div>
    </div>
  );
}

/* ================================================================
   MAIN PAGE
================================================================ */
export default function OnlineSessionsPage({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { user } = useAuth();
  const api = useApi();
  const isIntern = user?.role === 'INTERN';
  const canCreate = !isIntern && (
    user?.role === 'SUPER_ADMIN' ||
    (user?.permissions ?? []).some((permission) => [
      'CONDUCT_ONLINE_SESSION',
      'CREATE_ONLINE_SESSION',
      'SCHEDULE_ONLINE_SESSION',
    ].includes(permission))
  );

  /* data */
  const [sessions, setSessions]     = useState<Session[]>([]);
  const [eligibleInterns, setEligibleInterns] = useState<InternOption[]>([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState('');
  const [msg, setMsg]               = useState('');

  /* create-form state */
  const [showForm, setShowForm]     = useState(false);
  const [title, setTitle]           = useState('');
  const [description, setDesc]      = useState('');
  const [meetingType, setMeetingType] = useState<'INSTANT'|'SCHEDULED'>('SCHEDULED');
  const [startTime, setStartTime]   = useState('');
  const [endTime, setEndTime]       = useState('');
  const [selectedInterns, setSelectedInterns] = useState<string[]>([]);
  const [creating, setCreating]     = useState(false);

  /* join modal */
  const [joinResult, setJoinResult] = useState<JoinResult | null>(null);
  const [joining, setJoining]       = useState<string | null>(null);

  /* ── load sessions ── */
  const loadSessions = useCallback(async () => {
    try {
      const ep = isIntern ? `/${params.domain}/sessions/me` : `/${params.domain}/sessions`;
      const data = await api.get<Session[]>(ep);
      setSessions(data ?? []);
    } catch (err) {
      setSessions([]);
      setError(err instanceof Error ? err.message : 'Failed to load sessions.');
    }
  }, [api, params.domain, isIntern]);

  useEffect(() => {
    setLoading(true);
    const tasks: Promise<void>[] = [loadSessions().finally(() => setLoading(false))];
    if (canCreate) {
      tasks.push(
        api.get<InternOption[]>(`/${params.domain}/sessions/eligible-interns`)
          .then(setEligibleInterns).catch(() => {})
      );
    }
    Promise.all(tasks);
  }, [params.domain, canCreate, loadSessions, api]);

  /* refresh single session (load participants) */
  const refreshSession = async (id: string) => {
    try {
      const detail = await api.get<Session>(`/${params.domain}/sessions/${id}`);
      setSessions(prev => prev.map(s => s.id === id ? { ...s, ...detail } : s));
    } catch {}
  };

  /* instant-meeting defaults */
  const applyInstantDefaults = () => {
    const now = new Date();
    const end = new Date(now.getTime() + 60 * 60000);
    const fmt = (d: Date) => {
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    setStartTime(fmt(now));
    setEndTime(fmt(end));
  };

  const handleMeetingTypeChange = (t: 'INSTANT'|'SCHEDULED') => {
    setMeetingType(t);
    if (t === 'INSTANT') applyInstantDefaults();
    else { setStartTime(''); setEndTime(''); }
  };

  /* create */
  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(''); setMsg('');
    if (!title.trim()) { setError('Session title is required.'); return; }
    if (!startTime)    { setError('Start time is required.'); return; }
    if (!endTime)      { setError('End time is required.'); return; }
    if (new Date(endTime) <= new Date(startTime)) { setError('End time must be after start time.'); return; }

    setCreating(true);
    try {
      const res = await api.post<{
        id: string; joinCode: string; status: string; participantCount: number;
        draftWarning?: string; warning?: string;
      }>(`/${params.domain}/sessions`, {
        title: title.trim(), description: description.trim(),
        meetingType, startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
        internIds: selectedInterns,
      });
      const notices = [res.draftWarning, res.warning].filter(Boolean).join(' ');
      setMsg(`Session created${notices ? ` — ${notices}` : '.'}`);
      setTitle(''); setDesc(''); setStartTime(''); setEndTime('');
      setSelectedInterns([]); setMeetingType('SCHEDULED'); setShowForm(false);
      if (meetingType === 'INSTANT') {
        router.push(`/${params.domain}/online-sessions/${res.id}?code=${encodeURIComponent(res.joinCode)}`);
        return;
      }
      await loadSessions();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create session.'); }
    finally { setCreating(false); }
  };

  const handleShare = async (session: Session) => {
    try {
      await navigator.clipboard.writeText(session.meetingUrl);
      setMsg(`Invite link for "${session.title}" copied.`);
      setError('');
    } catch {
      setError('Could not copy the invite link. Open the meeting room and copy its address from the browser.');
    }
  };

  /* join */
  const handleJoin = async (id: string) => {
    setJoining(id); setError('');
    try {
      const res = await api.get<JoinResult>(`/${params.domain}/sessions/${id}/join`);
      setJoinResult(res);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not join session.'); }
    finally { setJoining(null); }
  };

  /* cancel */
  const handleCancel = async (id: string) => {
    if (!(await confirmAction('Cancel this session? Participants will be notified.', { confirmText: 'Cancel session' }))) return;
    try {
      await api.post(`/${params.domain}/sessions/${id}/cancel`, {});
      setMsg('Session cancelled.');
      await loadSessions();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to cancel.'); }
  };

  /* delete */
  const handleDelete = async (id: string) => {
    if (!(await confirmAction('Delete this draft session?', { confirmText: 'Delete draft' }))) return;
    try {
      await api.delete(`/${params.domain}/sessions/${id}`);
      setMsg('Session deleted.');
      setSessions(prev => prev.filter(s => s.id !== id));
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete.'); }
  };

  const liveSessions       = sessions.filter(s => s.status === 'LIVE');
  const upcomingSessions   = sessions.filter(s => s.status === 'UPCOMING' || s.status === 'SCHEDULED');
  const pastSessions       = sessions.filter(s => s.status === 'COMPLETED' || s.status === 'ENDED');
  const cancelledSessions  = sessions.filter(s => s.status === 'CANCELLED');
  const draftSessions      = sessions.filter(s => s.status === 'DRAFT');

  return (
    <DashboardLayout domain={params.domain}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', padding: '0 0 3rem' }}>

        {/* page header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ width: 42, height: 42, borderRadius: '0.65rem',
              background: 'linear-gradient(135deg,#2563eb,#1e40af)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff',
              boxShadow: '0 4px 14px rgba(37,99,235,0.28)', flexShrink: 0 }}>
              <Video size={18} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.03em' }}>
                Online Sessions
              </h1>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>
                {isIntern ? 'Sessions you have been invited to attend.' : 'Schedule, manage, and join virtual sessions with your interns.'}
              </p>
            </div>
          </div>
          {canCreate && (
            <button onClick={() => setShowForm(v => !v)} style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.45rem',
              height: '2.4rem', padding: '0 1.1rem', borderRadius: '0.55rem', border: 'none',
              background: showForm ? '#f1f5f9' : 'linear-gradient(135deg,#2563eb,#1e40af)',
              color: showForm ? '#374151' : '#fff', fontSize: '0.85rem', fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit',
              boxShadow: showForm ? 'none' : '0 3px 12px rgba(37,99,235,0.28)',
            }}>
              {showForm ? <><X size={14} /> Close</> : <><Plus size={14} /> New Session</>}
            </button>
          )}
        </div>

        {/* alerts */}
        {error && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', padding: '0.75rem 1rem',
            background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '0.6rem',
            fontSize: '0.83rem', color: '#be123c' }}>
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            {error}
          </div>
        )}
        {msg && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', padding: '0.75rem 1rem',
            background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '0.6rem',
            fontSize: '0.83rem', color: '#15803d' }}>
            <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            {msg}
          </div>
        )}

        {/* create form */}
        {showForm && canCreate && (
          <form onSubmit={handleCreate} style={{
            background: '#fff', border: '1px solid #e2e8f0', borderRadius: '0.9rem',
            padding: '1.5rem', boxShadow: '0 1px 4px rgba(15,23,42,0.05)',
          }}>
            <p style={{ margin: '0 0 1.25rem', fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
              Create Session
            </p>

            {/* meeting type toggle */}
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.1rem' }}>
              {(['INSTANT','SCHEDULED'] as const).map(t => (
                <button key={t} type="button" onClick={() => handleMeetingTypeChange(t)} style={{
                  padding: '0.4rem 1rem', borderRadius: '0.45rem', border: '1.5px solid',
                  borderColor: meetingType === t ? '#2563eb' : '#e2e8f0',
                  background: meetingType === t ? '#eff6ff' : '#f8fafc',
                  color: meetingType === t ? '#1d4ed8' : '#475569',
                  fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                }}>
                  {t === 'INSTANT' ? '⚡ Instant' : '📅 Scheduled'}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
              {/* title spans full width */}
              <div style={{ gridColumn: 'span 2', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.77rem', fontWeight: 600, color: '#374151' }}>
                  Session Title <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input value={title} onChange={e => setTitle(e.target.value)}
                  placeholder="e.g. React Project Discussion"
                  style={{ height: '2.65rem', padding: '0 0.85rem', border: '1.5px solid #e2e8f0',
                    borderRadius: '0.5rem', background: '#f8fafc', fontSize: '0.88rem',
                    color: '#0f172a', outline: 'none', fontFamily: 'inherit' }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.77rem', fontWeight: 600, color: '#374151' }}>
                  Start Date &amp; Time <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input type="datetime-local" value={startTime} onChange={e => setStartTime(e.target.value)}
                  style={{ height: '2.65rem', padding: '0 0.85rem', border: '1.5px solid #e2e8f0',
                    borderRadius: '0.5rem', background: '#f8fafc', fontSize: '0.85rem',
                    color: '#0f172a', outline: 'none', fontFamily: 'inherit' }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.77rem', fontWeight: 600, color: '#374151' }}>
                  End Date &amp; Time <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input type="datetime-local" value={endTime} onChange={e => setEndTime(e.target.value)}
                  style={{ height: '2.65rem', padding: '0 0.85rem', border: '1.5px solid #e2e8f0',
                    borderRadius: '0.5rem', background: '#f8fafc', fontSize: '0.85rem',
                    color: '#0f172a', outline: 'none', fontFamily: 'inherit' }} />
              </div>

              <div style={{ gridColumn: 'span 2', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.77rem', fontWeight: 600, color: '#374151' }}>
                  Select Interns
                  <span style={{ marginLeft: '0.35rem', fontWeight: 400, color: '#94a3b8' }}>
                    (only interns in your management scope)
                  </span>
                </label>
                <InternPicker interns={eligibleInterns} selected={selectedInterns} onChange={setSelectedInterns} />
                {selectedInterns.length === 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem',
                    fontSize: '0.75rem', color: '#b45309', marginTop: '0.2rem' }}>
                    <Info size={12} />
                    No interns selected — session will be saved as a Draft.
                  </div>
                )}
              </div>

              <div style={{ gridColumn: 'span 2', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.77rem', fontWeight: 600, color: '#374151' }}>Description</label>
                <textarea value={description} onChange={e => setDesc(e.target.value)}
                  placeholder="Agenda, topics, or pre-read links…" rows={3}
                  style={{ padding: '0.55rem 0.85rem', border: '1.5px solid #e2e8f0', borderRadius: '0.5rem',
                    background: '#f8fafc', fontSize: '0.85rem', color: '#0f172a', outline: 'none',
                    resize: 'vertical', fontFamily: 'inherit' }} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.1rem' }}>
              <button type="button" onClick={() => setShowForm(false)} style={{
                height: '2.4rem', padding: '0 1rem', borderRadius: '0.5rem',
                border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569',
                fontSize: '0.85rem', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
                Cancel
              </button>
              <button type="submit" disabled={creating} style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                height: '2.4rem', padding: '0 1.25rem', borderRadius: '0.5rem', border: 'none',
                background: 'linear-gradient(135deg,#2563eb,#1e40af)', color: '#fff',
                fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                boxShadow: '0 3px 10px rgba(37,99,235,0.28)', opacity: creating ? 0.7 : 1 }}>
                {creating ? <Loader2 size={14} style={{ animation: 'spin 0.7s linear infinite' }} /> : <Plus size={14} />}
                {creating ? 'Creating…' : 'Create Session'}
              </button>
            </div>
          </form>
        )}

        {/* sessions list */}
        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.55rem',
            padding: '3rem', color: '#64748b', fontSize: '0.85rem' }}>
            <Loader2 size={16} style={{ animation: 'spin 0.7s linear infinite' }} /> Loading sessions…
          </div>
        ) : sessions.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem',
            background: '#fff', border: '1px solid #e2e8f0', borderRadius: '0.9rem' }}>
            <Video size={40} style={{ color: '#e2e8f0', marginBottom: '0.75rem' }} />
            <p style={{ margin: 0, fontWeight: 600, color: '#64748b', fontSize: '0.9rem' }}>
              {isIntern ? 'No sessions yet.' : 'No sessions created yet.'}
            </p>
            <p style={{ margin: '0.3rem 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>
              {isIntern ? 'Sessions assigned to you will appear here.' : 'Click "New Session" to schedule your first session.'}
            </p>
          </div>
        ) : (
          <>
            {/* LIVE */}
            {liveSessions.length > 0 && (
              <Section title="🔴 Live Now" count={liveSessions.length}>
                {liveSessions.map(s => (
                  <SessionCard key={s.id} session={s} isIntern={isIntern} domain={params.domain}
                    onCancel={handleCancel} onDelete={handleDelete}
                    onJoin={handleJoin} onRefresh={refreshSession} onShare={handleShare} />
                ))}
              </Section>
            )}

            {/* UPCOMING */}
            {upcomingSessions.length > 0 && (
              <Section title="Upcoming" count={upcomingSessions.length}>
                {upcomingSessions.map(s => (
                  <SessionCard key={s.id} session={s} isIntern={isIntern} domain={params.domain}
                    onCancel={handleCancel} onDelete={handleDelete}
                    onJoin={handleJoin} onRefresh={refreshSession} onShare={handleShare} />
                ))}
              </Section>
            )}

            {/* DRAFT */}
            {!isIntern && draftSessions.length > 0 && (
              <Section title="Drafts" count={draftSessions.length}>
                {draftSessions.map(s => (
                  <SessionCard key={s.id} session={s} isIntern={isIntern} domain={params.domain}
                    onCancel={handleCancel} onDelete={handleDelete}
                    onJoin={handleJoin} onRefresh={refreshSession} onShare={handleShare} />
                ))}
              </Section>
            )}

            {/* PAST */}
            {pastSessions.length > 0 && (
              <Section title="Past Sessions" count={pastSessions.length} collapsed>
                {pastSessions.map(s => (
                  <SessionCard key={s.id} session={s} isIntern={isIntern} domain={params.domain}
                    onCancel={handleCancel} onDelete={handleDelete}
                    onJoin={handleJoin} onRefresh={refreshSession} onShare={handleShare} />
                ))}
              </Section>
            )}

            {/* CANCELLED */}
            {!isIntern && cancelledSessions.length > 0 && (
              <Section title="Cancelled" count={cancelledSessions.length} collapsed>
                {cancelledSessions.map(s => (
                  <SessionCard key={s.id} session={s} isIntern={isIntern} domain={params.domain}
                    onCancel={handleCancel} onDelete={handleDelete}
                    onJoin={handleJoin} onRefresh={refreshSession} onShare={handleShare} />
                ))}
              </Section>
            )}
          </>
        )}
      </div>

      {/* join modal */}
      {joinResult && <JoinModal result={joinResult} onClose={() => setJoinResult(null)} />}
    </DashboardLayout>
  );
}

/* section wrapper with optional collapse */
function Section({ title, count, collapsed = false, children }: {
  title: string; count: number; collapsed?: boolean; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(!collapsed);
  return (
    <div>
      <button type="button" onClick={() => setOpen(v => !v)} style={{
        display: 'flex', alignItems: 'center', gap: '0.5rem', width: '100%',
        background: 'none', border: 'none', cursor: 'pointer', padding: '0.2rem 0', marginBottom: '0.65rem',
        fontFamily: 'inherit',
      }}>
        <span style={{ fontWeight: 700, fontSize: '0.82rem', textTransform: 'uppercase',
          letterSpacing: '0.06em', color: '#64748b' }}>{title}</span>
        <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.1rem 0.5rem',
          borderRadius: 9999, background: '#f1f5f9', color: '#64748b' }}>{count}</span>
        <span style={{ color: '#94a3b8', marginLeft: 'auto' }}>
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {children}
        </div>
      )}
    </div>
  );
}

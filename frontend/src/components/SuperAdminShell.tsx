'use client';

import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';

/* ─── Page wrapper ───────────────────────────────────────── */
export function SAPage({ children }: { children: React.ReactNode }) {
  return <div className="sa-page">{children}</div>;
}

/* ─── Page header ────────────────────────────────────────── */
export function SAPageHeader({
  icon, iconColor = 'blue', title, subtitle, children,
}: {
  icon: React.ReactNode;
  iconColor?: string;
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="sa-page-header">
      <div className="sa-page-header-left">
        <div className={`sa-page-icon ${iconColor}`}>{icon}</div>
        <div>
          <h1 className="sa-page-title">{title}</h1>
          {subtitle && <p className="sa-page-sub">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="sa-page-actions">{children}</div>}
    </div>
  );
}

/* ─── Stat card ──────────────────────────────────────────── */
export function SAStatCard({
  icon, iconColor = 'blue', value, label, sub,
}: {
  icon: React.ReactNode;
  iconColor?: string;
  value: React.ReactNode;
  label: string;
  sub?: string;
}) {
  return (
    <div className="sa-stat-card">
      <div className={`sa-stat-icon ${iconColor}`}>{icon}</div>
      <p className="sa-stat-value">{value}</p>
      <p className="sa-stat-label">{label}</p>
      {sub && <p className="sa-stat-sub">{sub}</p>}
    </div>
  );
}

/* ─── Card ───────────────────────────────────────────────── */
export function SACard({
  title, subtitle, actions, flush, children,
}: {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  flush?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="sa-card">
      {title && (
        <div className="sa-card-header">
          <div>
            {title && <p className="sa-card-title">{title}</p>}
            {subtitle && <p className="sa-card-sub">{subtitle}</p>}
          </div>
          {actions && <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>{actions}</div>}
        </div>
      )}
      <div className={flush ? 'sa-card-body--flush' : 'sa-card-body'}>{children}</div>
    </div>
  );
}

/* ─── Alert ──────────────────────────────────────────────── */
const ALERT_ICONS = {
  error:   <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />,
  success: <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />,
  info:    <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />,
  warning: <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />,
};

export function SAAlert({ type, children }: { type: 'error' | 'success' | 'info' | 'warning'; children: React.ReactNode }) {
  return (
    <div className={`sa-alert ${type}`}>
      {ALERT_ICONS[type]}
      <span>{children}</span>
    </div>
  );
}

/* ─── Badge ──────────────────────────────────────────────── */
const STATUS_MAP: Record<string, string> = {
  ACTIVE: 'active', PENDING: 'pending', SUSPENDED: 'suspended', REJECTED: 'rejected',
  VERIFIED: 'verified', SUBMITTED: 'submitted', UNDER_REVIEW: 'review',
  REUPLOAD_REQUESTED: 'amber', DRAFT: 'draft', PUBLISHED: 'published',
};

export function SABadge({ status, custom }: { status: string; custom?: string }) {
  const cls = custom || STATUS_MAP[status.toUpperCase()] || 'draft';
  return <span className={`sa-badge ${cls}`}>{status.replace(/_/g, ' ')}</span>;
}

/* ─── Empty state ────────────────────────────────────────── */
export function SAEmpty({ icon, title, sub }: { icon: React.ReactNode; title: string; sub?: string }) {
  return (
    <div className="sa-empty">
      <div className="sa-empty-icon">{icon}</div>
      <p className="sa-empty-title">{title}</p>
      {sub && <p className="sa-empty-sub">{sub}</p>}
    </div>
  );
}

/* ─── Loading skeleton rows ──────────────────────────────── */
export function SASkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', padding: '1rem' }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="sa-skeleton" style={{ height: '2.2rem', width: `${80 + (i % 3) * 7}%` }} />
      ))}
    </div>
  );
}

/* ─── Search bar ─────────────────────────────────────────── */
import { Search } from 'lucide-react';

export function SASearch({
  value, onChange, placeholder = 'Search…',
}: {
  value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  return (
    <div className="sa-search-wrap">
      <Search size={14} />
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

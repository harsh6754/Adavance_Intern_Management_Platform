'use client';

import { useEffect, useState, useCallback } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SABadge,
  SAEmpty, SASkeleton, SASearch,
} from '@/components/SuperAdminShell';
import DocumentVerificationModal, {
  type DocToVerify,
  type ScanResult,
} from '@/components/DocumentVerificationModal';
import { useApi, useAuth } from '@/lib/auth-context';
import { confirmAction } from '@/lib/swal';
import { formatDate } from '@/lib/date-format';
import {
  Building2, Users, CheckCircle2, AlertCircle,
  FileText, Shield, RefreshCw, Eye,
} from 'lucide-react';

/* ================================================================
   TYPES
================================================================ */
interface CompanyRow {
  id: string;
  name: string;
  domain: string;
  companyCode?: string;
  status: string;
  registrationDate: string;
  updatedAt: string;
  employeeCount: number;
  internCount: number;
  totalUsers: number;
}

interface CompanyDoc {
  id: string;
  document_type: string;
  document_name: string;
  is_required: boolean;
  status: string;
  latest_file_url: string | null;
  latest_file_name: string | null;
  latest_mime_type: string | null;
  versions: {
    id: string;
    version_number: number;
    file_name: string | null;
    file_url: string;
    submitted_at: string;
    review_status: string;
  }[];
}

interface DocReview {
  company: {
    id: string;
    name: string;
    domain: string;
    companyCode: string;
    status: string;
  };
  documents: CompanyDoc[];
  summary: {
    totalDocuments: number;
    requiredDocuments: number;
    verifiedRequiredDocuments: number;
    canApprove: boolean;
  };
}

/* ================================================================
   STATUS PROGRESS BAR (required docs verified)
================================================================ */
function DocProgress({ verified, total }: { verified: number; total: number }) {
  const pct = total ? Math.round((verified / total) * 100) : 0;
  const color = pct === 100 ? '#22c55e' : pct >= 50 ? '#f59e0b' : '#e11d48';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
      <div style={{ flex: 1, height: 5, background: '#e2e8f0', borderRadius: 9999, overflow: 'hidden', minWidth: 60 }}>
        <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 9999, transition: 'width 0.4s ease' }} />
      </div>
      <span style={{ fontSize: '0.72rem', fontWeight: 600, color, minWidth: 28 }}>{verified}/{total}</span>
    </div>
  );
}

/* ================================================================
   DOCUMENT ROW CARD inside the review panel
================================================================ */
function DocRowCard({
  doc,
  onOpen,
}: {
  doc: CompanyDoc;
  onOpen: (doc: CompanyDoc) => void;
}) {
  const statusColor: Record<string, string> = {
    VERIFIED: '#15803d',
    REJECTED: '#be123c',
    SUBMITTED: '#1d4ed8',
    UNDER_REVIEW: '#b45309',
    REUPLOAD_REQUESTED: '#c2410c',
    PENDING: '#475569',
  };
  const dotColor = statusColor[doc.status] ?? '#94a3b8';

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '0.75rem',
      padding: '0.75rem 1rem',
      background: '#f8fafc',
      border: '1px solid #e2e8f0',
      borderRadius: '0.6rem',
      transition: 'box-shadow 0.15s ease',
    }}>
      {/* status dot */}
      <div style={{
        width: 8, height: 8, borderRadius: '50%',
        background: dotColor, flexShrink: 0,
        boxShadow: `0 0 0 3px ${dotColor}22`,
      }} />

      {/* name + meta */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.83rem', color: '#0f172a',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {doc.document_name}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.15rem' }}>
          <SABadge status={doc.status} />
          {doc.is_required
            ? <span className="sa-badge required">Required</span>
            : <span className="sa-badge optional">Optional</span>}
        </div>
      </div>

      {/* open button */}
      <button
        className="sa-btn primary sm"
        onClick={() => onOpen(doc)}
        style={{ flexShrink: 0 }}
      >
        <Eye size={12} />
        {doc.latest_file_url ? 'View & Verify' : 'Review'}
      </button>
    </div>
  );
}

/* ================================================================
   PAGE
================================================================ */
export default function PlatformCompaniesPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();

  /* companies list */
  const [companies, setCompanies]   = useState<CompanyRow[]>([]);
  const [filtered, setFiltered]     = useState<CompanyRow[]>([]);
  const [search, setSearch]         = useState('');
  const [loading, setLoading]       = useState(true);

  /* selected company review */
  const [selected, setSelected]     = useState<string | null>(null);
  const [review, setReview]         = useState<DocReview | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);

  /* modal */
  const [modalDoc, setModalDoc]     = useState<CompanyDoc | null>(null);

  /* messages */
  const [error, setError]   = useState('');
  const [msg, setMsg]       = useState('');

  /* ── load companies ─────────────────────────────── */
  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<CompanyRow[]>('/platform/companies')
      .then(d => {
        const list = d ?? [];
        setCompanies(list);
        setFiltered(list);
        if (list[0]) setSelected(list[0].domain);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  /* ── filter ─────────────────────────────────────── */
  useEffect(() => {
    const q = search.toLowerCase();
    setFiltered(companies.filter(c =>
      c.name.toLowerCase().includes(q) || c.domain.toLowerCase().includes(q)
    ));
  }, [search, companies]);

  /* ── load review when selection changes ─────────── */
  useEffect(() => {
    if (!selected) { setReview(null); return; }
    setReviewLoading(true);
    api.get<DocReview>(`/company/${selected}/documents`)
      .then(setReview)
      .catch(e => setMsg(e.message))
      .finally(() => setReviewLoading(false));
  }, [selected, api]);

  /* ── scan handler (passed to modal) ─────────────── */
  const handleScan = useCallback(async (docId: string): Promise<ScanResult> => {
    if (!selected) throw new Error('No company selected');
    return api.post<ScanResult>(`/company/${selected}/documents/${docId}/scan`, {});
  }, [selected, api]);

  /* ── verify handler (passed to modal) ───────────── */
  const handleVerify = useCallback(async (
    docId: string,
    status: 'VERIFIED' | 'REJECTED' | 'REUPLOAD_REQUESTED',
    notes?: string,
  ) => {
    if (!selected) return;
    await api.patch(`/company/${selected}/documents/${docId}/status`, {
      status,
      reviewNotes: notes ?? (status === 'VERIFIED' ? 'Document verified.' : 'Document requires attention.'),
    });
    setMsg(`Document ${status.toLowerCase().replace(/_/g, ' ')}.`);
    /* refresh review panel */
    const fresh = await api.get<DocReview>(`/company/${selected}/documents`);
    setReview(fresh);
  }, [selected, api]);

  /* ── activate company ────────────────────────────── */
  const activateCompany = async () => {
    if (!selected) return;
    try {
      await api.patch(`/company/${selected}/status`, { status: 'ACTIVE' });
      setMsg('Company activated successfully.');
      const [r, list] = await Promise.all([
        api.get<DocReview>(`/company/${selected}/documents`),
        api.get<CompanyRow[]>('/platform/companies'),
      ]);
      setReview(r);
      setCompanies(list ?? []);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed'); }
  };

  /* ── derived stats ───────────────────────────────── */
  const total    = companies.length;
  const active   = companies.filter(c => c.status === 'ACTIVE').length;
  const pending  = companies.filter(c => c.status === 'PENDING').length;
  const totalEmp = companies.reduce((s, c) => s + (c.employeeCount || 0), 0);

  /* ── open doc in modal ───────────────────────────── */
  const openModal = (doc: CompanyDoc) => setModalDoc(doc);
  const closeModal = () => setModalDoc(null);

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
          <SAPageHeader
          icon={<Building2 size={18} />}
          iconColor="blue"
          title="Companies"
          subtitle="Review onboarding requests, verify KYC documents, and manage company access."
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 500 }}>{total} total companies</span>
          </div>
        </SAPageHeader>

        {error && <SAAlert type="error">{error}</SAAlert>}
        {msg   && <SAAlert type="success">{msg}</SAAlert>}

        {/* ── stat cards ── */}
        <div className="sa-stats-row">
          <SAStatCard icon={<Building2 size={16} />}    iconColor="blue"    value={total}    label="Total Companies" />
          <SAStatCard icon={<CheckCircle2 size={16} />} iconColor="emerald" value={active}   label="Active" />
          <SAStatCard icon={<AlertCircle size={16} />}  iconColor="amber"   value={pending}  label="Pending Review" />
          <SAStatCard icon={<Users size={16} />}        iconColor="violet"  value={totalEmp} label="Total Employees" />
        </div>

        {loading ? (
          <SACard><SASkeleton rows={6} /></SACard>
        ) : (
          <div className="sa-split">

            {/* ── LEFT: company table ── */}
            <SACard
              title="All Companies"
              subtitle="Click a row to load its document checklist"
              actions={<SASearch value={search} onChange={setSearch} placeholder="Search companies…" />}
              flush
            >
              <div className="sa-table-wrap">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Status</th>
                      <th>Employees</th>
                      <th>Interns</th>
                      <th>Registered</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={5}>
                          <SAEmpty icon={<Building2 size={20} />} title="No companies found" />
                        </td>
                      </tr>
                    ) : filtered.map(co => (
                      <tr
                        key={co.id}
                        className={selected === co.domain ? 'selected' : ''}
                        style={{ cursor: 'pointer' }}
                      >
                        <td onClick={() => setSelected(co.domain)}>
                          <strong>{co.name}</strong>
                          <div className="muted">{co.domain}</div>
                        </td>
                        <td><SABadge status={co.status} /></td>
                        <td>{co.employeeCount}</td>
                        <td>{co.internCount}</td>
                        <td>
                          <span className="muted">
                            {formatDate(co.registrationDate)}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {co.status === 'ACTIVE' ? (
                            <button className="sa-btn slate sm" onClick={async (e) => { e.stopPropagation(); try { await api.patch(`/company/${co.domain}/status`, { status: 'SUSPENDED' }); setMsg('Company suspended'); const list = await api.get<CompanyRow[]>('/platform/companies'); setCompanies(list ?? []); } catch (err:any) { setMsg(err?.message || 'Failed'); } }}>
                              Deactivate
                            </button>
                          ) : (
                            <button className="sa-btn emerald sm" onClick={async (e) => { e.stopPropagation(); try { await api.patch(`/company/${co.domain}/status`, { status: 'ACTIVE' }); setMsg('Company activated'); const list = await api.get<CompanyRow[]>('/platform/companies'); setCompanies(list ?? []); } catch (err:any) { setMsg(err?.message || 'Failed'); } }}>
                              Activate
                            </button>
                          )}

                          <button style={{ marginLeft: 8 }} className="sa-btn red sm" onClick={async (e) => {
                            e.stopPropagation();
                            if (!(await confirmAction(`Delete company "${co.name}" and all tenant data? This cannot be undone.`, { confirmText: 'Delete company' }))) return;
                            try {
                              await api.delete(`/company/${co.id}`);
                              setMsg('Company deleted');
                              const list = await api.get<CompanyRow[]>('/platform/companies');
                              setCompanies(list ?? []);
                            } catch (err:any) { setMsg(err?.message || 'Delete failed'); }
                          }}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SACard>

            {/* ── RIGHT: document review panel ── */}
            <SACard
              title="KYC Document Review"
              subtitle={review ? review.company.name : 'Select a company'}
              actions={review ? (
                <button
                  className="sa-btn emerald sm"
                  disabled={!review.summary.canApprove}
                  onClick={activateCompany}
                  title={review.summary.canApprove ? 'All required docs verified' : 'Verify all required docs first'}
                >
                  <Shield size={12} /> Activate
                </button>
              ) : undefined}
            >
              {reviewLoading ? (
                <SASkeleton rows={5} />
              ) : !review ? (
                <SAEmpty
                  icon={<FileText size={20} />}
                  title="No company selected"
                  sub="Click any row in the table to load its document checklist."
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>

                  {/* summary strip */}
                  <div style={{
                    display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
                    gap: '0.6rem',
                  }}>
                    {[
                      { label: 'Total Docs',  val: review.summary.totalDocuments },
                      { label: 'Required',    val: review.summary.requiredDocuments },
                      { label: 'Verified',    val: review.summary.verifiedRequiredDocuments },
                    ].map(s => (
                      <div key={s.label} style={{
                        textAlign: 'center', padding: '0.65rem 0.5rem',
                        background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.55rem',
                      }}>
                        <p style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: '#0f172a', lineHeight: 1 }}>
                          {s.val}
                        </p>
                        <p style={{ margin: '0.2rem 0 0', fontSize: '0.65rem', fontWeight: 600,
                          textTransform: 'uppercase', letterSpacing: '0.06em', color: '#64748b' }}>
                          {s.label}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* required docs progress bar */}
                  <div style={{ padding: '0.6rem 0.75rem', background: '#f8fafc',
                    border: '1px solid #e2e8f0', borderRadius: '0.55rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between',
                      marginBottom: '0.4rem', fontSize: '0.72rem', fontWeight: 600, color: '#64748b' }}>
                      <span>Required documents verified</span>
                      <span style={{
                        color: review.summary.canApprove ? '#15803d' : '#b45309',
                        fontWeight: 700,
                      }}>
                        {review.summary.canApprove ? '✓ Ready to activate' : 'Pending verification'}
                      </span>
                    </div>
                    <DocProgress
                      verified={review.summary.verifiedRequiredDocuments}
                      total={review.summary.requiredDocuments}
                    />
                  </div>

                  {/* document list */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    {/* Required docs first */}
                    {[
                      ...review.documents.filter(d => d.is_required),
                      ...review.documents.filter(d => !d.is_required),
                    ].map(doc => (
                      <DocRowCard key={doc.id} doc={doc} onOpen={openModal} />
                    ))}
                  </div>

                  {/* activate CTA if ready */}
                  {review.summary.canApprove && (
                    <div style={{
                      padding: '0.85rem 1rem',
                      background: '#f0fdf4', border: '1.5px solid #86efac',
                      borderRadius: '0.65rem', display: 'flex',
                      alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#15803d' }}>
                        <CheckCircle2 size={16} />
                        <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 600 }}>
                          All required documents verified
                        </p>
                      </div>
                      <button className="sa-btn emerald sm" onClick={activateCompany}>
                        <Shield size={12} /> Activate Company
                      </button>
                    </div>
                  )}
                </div>
              )}
            </SACard>
          </div>
        )}
      </SAPage>

      {/* ── DOCUMENT VERIFICATION MODAL ── */}
      {modalDoc && review && (
        <DocumentVerificationModal
          doc={modalDoc as unknown as DocToVerify}
          companyName={review.company.name}
          domain={selected ?? ''}
          onClose={closeModal}
          onScan={handleScan}
          onVerify={async (docId, status, notes) => {
            await handleVerify(docId, status, notes);
            /* update the open modal doc's status in the review list so
               the dot colour reflects the change without closing */
            setReview(prev => prev ? {
              ...prev,
              documents: prev.documents.map(d =>
                d.id === docId ? { ...d, status } : d
              ),
            } : prev);
          }}
        />
      )}
    </DashboardLayout>
  );
}

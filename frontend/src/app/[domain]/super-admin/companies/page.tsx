'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
  Building2, Users, CheckCircle2, AlertCircle, BriefcaseBusiness,
  FileText, Shield, RefreshCw, Eye, Clock3, CircleAlert, Globe2, Mail,
  ExternalLink, ArrowLeft,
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
    email: string;
    companyType: string | null;
    hrName: string | null;
    hrEmail: string | null;
    hrPhone: string | null;
    registrationDetails: {
      legalName?: string;
      registrationNumber?: string;
      industry?: string;
      employeeCountRange?: string;
      yearFounded?: number;
      businessDescription?: string;
      gstNumber?: string | null;
      phone?: string;
      address?: string;
      city?: string;
      state?: string;
      country?: string;
      postalCode?: string | null;
      website?: string | null;
    };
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
   DOCUMENT ROW CARD inside the review panel
================================================================ */
function DocRowCard({
  doc,
  onOpen,
}: {
  doc: CompanyDoc;
  onOpen: (doc: CompanyDoc) => void;
}) {
  const statusStyle: Record<string, { label: string; className: string; icon: typeof Clock3 }> = {
    VERIFIED: { label: 'Verified', className: 'border-emerald-200 bg-emerald-50 text-emerald-700', icon: CheckCircle2 },
    REJECTED: { label: 'Rejected', className: 'border-rose-200 bg-rose-50 text-rose-700', icon: CircleAlert },
    SUBMITTED: { label: 'Submitted', className: 'border-blue-200 bg-blue-50 text-blue-700', icon: FileText },
    UNDER_REVIEW: { label: 'In review', className: 'border-amber-200 bg-amber-50 text-amber-700', icon: Clock3 },
    REUPLOAD_REQUESTED: { label: 'Update requested', className: 'border-orange-200 bg-orange-50 text-orange-700', icon: AlertCircle },
    PENDING: { label: 'Awaiting upload', className: 'border-slate-200 bg-slate-100 text-slate-600', icon: Clock3 },
  };
  const status = statusStyle[doc.status] || statusStyle.PENDING;
  const StatusIcon = status.icon;

  return (
    <article className="group flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 transition hover:border-blue-200 hover:shadow-sm sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition group-hover:bg-blue-50 group-hover:text-blue-700">
          <FileText className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="truncate text-sm font-semibold text-slate-900">{doc.document_name}</h4>
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${doc.is_required ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
              {doc.is_required ? 'Required' : 'Optional'}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${status.className}`}>
              <StatusIcon className="h-3 w-3" />{status.label}
            </span>
            {doc.latest_file_name && (
              <span className="max-w-full truncate text-xs text-slate-500" title={doc.latest_file_name}>
                {doc.latest_file_name}
              </span>
            )}
            {doc.versions?.length > 0 && (
              <span className="text-xs text-slate-400">{doc.versions.length} {doc.versions.length === 1 ? 'file' : 'versions'}</span>
            )}
          </div>
        </div>
      </div>
      <button
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 transition hover:border-blue-300 hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        onClick={() => onOpen(doc)}
      >
        <Eye className="h-3.5 w-3.5" />
        {doc.latest_file_url ? 'Review document' : 'Review status'}
      </button>
    </article>
  );
}

/* ================================================================
   PAGE
================================================================ */
export default function PlatformCompaniesPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const searchParams = useSearchParams();
  const reviewDomain = searchParams.get('review');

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
        const requestedCompany = list.find((company) => company.domain === reviewDomain);
        setSelected(requestedCompany?.domain || null);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api, reviewDomain]);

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
          title={reviewDomain ? review?.company.name || 'Company KYC Review' : 'Companies'}
          subtitle={reviewDomain
            ? 'Review this company’s submitted information and verification documents.'
            : 'Review onboarding requests, verify KYC documents, and manage company access.'}
        >
          {reviewDomain
            ? <Link href={`/${params.domain}/super-admin/companies`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"><ArrowLeft className="h-3.5 w-3.5" />All companies</Link>
            : <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 500 }}>{total} total companies</span>
            </div>}
        </SAPageHeader>

        {error && <SAAlert type="error">{error}</SAAlert>}
        {msg   && <SAAlert type="success">{msg}</SAAlert>}

        {/* ── stat cards ── */}
        {!reviewDomain && <div className="sa-stats-row">
          <SAStatCard icon={<Building2 size={16} />}    iconColor="blue"    value={total}    label="Total Companies" />
          <SAStatCard icon={<CheckCircle2 size={16} />} iconColor="emerald" value={active}   label="Active" />
          <SAStatCard icon={<AlertCircle size={16} />}  iconColor="amber"   value={pending}  label="Pending Review" />
          <SAStatCard icon={<Users size={16} />}        iconColor="violet"  value={totalEmp} label="Total Employees" />
        </div>}

        {loading ? (
          <SACard><SASkeleton rows={6} /></SACard>
        ) : (
          <div className={reviewDomain ? 'grid grid-cols-1' : 'sa-split'}>

            {/* ── LEFT: company table ── */}
            {!reviewDomain && <SACard
              title="All Companies"
              subtitle="Open a company’s KYC review in a new tab"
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
                        <td colSpan={6}>
                          <SAEmpty icon={<Building2 size={20} />} title="No companies found" />
                        </td>
                      </tr>
                    ) : filtered.map(co => (
                      <tr
                        key={co.id}
                        className={selected === co.domain ? 'selected' : ''}
                      >
                        <td>
                          <Link
                            href={`/${params.domain}/super-admin/companies?review=${encodeURIComponent(co.domain)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-blue-700"
                            title={`Open ${co.name} KYC review in a new tab`}
                          >
                            {co.name}
                            <ExternalLink className="h-3 w-3 text-slate-400 transition group-hover:text-blue-600" />
                          </Link>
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
            </SACard>}

            {/* ── RIGHT: document review panel ── */}
            {(reviewDomain || selected) && <SACard
              title="KYC Document Review"
              subtitle={review ? `Review submitted records for ${review.company.domain}.` : 'The requested company could not be found.'}
              actions={review ? (
                <button
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none"
                  disabled={!review.summary.canApprove}
                  onClick={activateCompany}
                  title={review.summary.canApprove ? 'All required docs verified' : 'Verify all required docs first'}
                >
                  <Shield size={14} /> Activate company
                </button>
              ) : undefined}
            >
              {reviewLoading ? (
                <SASkeleton rows={5} />
              ) : !review ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-white text-slate-400 shadow-sm"><Building2 className="h-6 w-6" /></span>
                  <h3 className="mt-4 text-sm font-semibold text-slate-900">Company not found</h3>
                  <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-slate-500">Return to the company list and open a valid company review.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-gradient-to-r from-slate-50 to-white p-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-800"><Building2 className="h-5 w-5" /></span>
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-semibold text-slate-950">{review.company.name}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1"><Globe2 className="h-3 w-3" />{review.company.domain}</span>
                          <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{review.company.email}</span>
                        </div>
                      </div>
                    </div>
                    <SABadge status={review.company.status} />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Documents', value: review.summary.totalDocuments, accent: 'text-slate-950', detail: 'Submitted' },
                      { label: 'Required', value: review.summary.requiredDocuments, accent: 'text-violet-700', detail: 'For approval' },
                      { label: 'Verified', value: review.summary.verifiedRequiredDocuments, accent: 'text-emerald-700', detail: 'Required files' },
                    ].map(metric => (
                      <div key={metric.label} className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                        <div className="flex items-start justify-between gap-1">
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">{metric.label}</p>
                            <p className={`mt-1 text-2xl font-bold tracking-tight ${metric.accent}`}>{metric.value}</p>
                          </div>
                          {metric.label === 'Verified' && <CheckCircle2 className={`h-4 w-4 ${review.summary.canApprove ? 'text-emerald-600' : 'text-slate-300'}`} />}
                        </div>
                        <p className="mt-1 text-[10px] text-slate-400">{metric.detail}</p>
                      </div>
                    ))}
                  </div>

                  <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                      <BriefcaseBusiness className="h-4 w-4 text-slate-500" />
                      <h3 className="text-xs font-semibold text-slate-800">Application profile</h3>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 sm:grid-cols-3">
                      {[
                        ['Legal name', review.company.registrationDetails.legalName],
                        ['Registration number', review.company.registrationDetails.registrationNumber],
                        ['Company type', review.company.companyType],
                        ['Industry', review.company.registrationDetails.industry],
                        ['Company size', review.company.registrationDetails.employeeCountRange],
                        ['Year established', review.company.registrationDetails.yearFounded],
                        ['Company email', review.company.email],
                        ['Primary phone', review.company.registrationDetails.phone],
                        ['HR contact', review.company.hrName],
                        ['HR email', review.company.hrEmail],
                        ['HR phone', review.company.hrPhone],
                        ['GST number', review.company.registrationDetails.gstNumber],
                        ['Website', review.company.registrationDetails.website],
                      ].map(([label, value]) => (
                        <div key={label} className="min-w-0">
                          <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-slate-400">{label}</p>
                          <p className="mt-0.5 break-words text-xs font-medium text-slate-700">{value || '—'}</p>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
                      <div>
                        <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-slate-400">Registered address</p>
                        <p className="mt-0.5 text-xs leading-5 text-slate-700">{[
                          review.company.registrationDetails.address,
                          review.company.registrationDetails.city,
                          review.company.registrationDetails.state,
                          review.company.registrationDetails.postalCode,
                          review.company.registrationDetails.country,
                        ].filter(Boolean).join(', ') || '—'}</p>
                      </div>
                      <div>
                        <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-slate-400">Business description</p>
                        <p className="mt-0.5 whitespace-pre-wrap text-xs leading-5 text-slate-700">{review.company.registrationDetails.businessDescription || '—'}</p>
                      </div>
                    </div>
                  </section>

                  <section className={`rounded-xl border p-4 ${review.summary.canApprove ? 'border-emerald-200 bg-emerald-50/70' : 'border-amber-200 bg-amber-50/60'}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {review.summary.canApprove
                          ? <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                          : <Clock3 className="h-4 w-4 text-amber-700" />}
                        <div>
                          <p className={`text-xs font-semibold ${review.summary.canApprove ? 'text-emerald-900' : 'text-amber-900'}`}>
                            {review.summary.canApprove ? 'Verification complete' : 'Verification in progress'}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-600">
                            {review.summary.verifiedRequiredDocuments} of {review.summary.requiredDocuments} required documents verified
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-bold text-slate-700">
                        {review.summary.requiredDocuments
                          ? `${Math.round(review.summary.verifiedRequiredDocuments / review.summary.requiredDocuments * 100)}%`
                          : '0%'}
                      </span>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/80">
                      <div className={`h-full rounded-full transition-all duration-500 ${review.summary.canApprove ? 'bg-emerald-500' : 'bg-amber-500'}`}
                        style={{ width: `${review.summary.requiredDocuments ? Math.min(100, review.summary.verifiedRequiredDocuments / review.summary.requiredDocuments * 100) : 0}%` }} />
                    </div>
                  </section>

                  <section>
                    <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900">Verification documents</h3>
                        <p className="mt-0.5 text-[11px] text-slate-500">Required documents are reviewed before activation.</p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{review.documents.length} files</span>
                    </div>
                    <div className="space-y-2">
                    {[
                      ...review.documents.filter(d => d.is_required),
                      ...review.documents.filter(d => !d.is_required),
                    ].map(doc => (
                      <DocRowCard key={doc.id} doc={doc} onOpen={openModal} />
                    ))}
                    </div>
                  </section>

                  {/* activate CTA if ready */}
                  {review.summary.canApprove && (
                    <div className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-2.5 text-emerald-800">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white"><CheckCircle2 className="h-5 w-5" /></span>
                        <div>
                          <p className="text-xs font-semibold">Ready for activation</p>
                          <p className="mt-0.5 text-[11px] text-emerald-700">All required documents have been verified.</p>
                        </div>
                      </div>
                      <button className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800" onClick={activateCompany}>
                        <Shield size={14} /> Activate company
                      </button>
                    </div>
                  )}
                </div>
              )}
            </SACard>}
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

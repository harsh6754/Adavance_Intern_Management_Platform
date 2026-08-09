'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SAStatCard, SACard, SAAlert, SABadge, SAEmpty, SASkeleton, SASearch,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import {
  Building2, Users, GraduationCap, CheckCircle2, FileText,
  ExternalLink, AlertCircle, RefreshCw, Shield,
} from 'lucide-react';

interface CompanyRow {
  id: string; name: string; domain: string; companyCode?: string;
  status: string; registrationDate: string; updatedAt: string;
  employeeCount: number; internCount: number; totalUsers: number;
}
interface DocVersion {
  id: string; version_number: number; file_name: string | null;
  file_url: string; submitted_at: string; review_status: string;
}
interface CompanyDoc {
  id: string; document_type: string; document_name: string;
  is_required: boolean; status: string; latest_file_url: string | null;
  latest_file_name: string | null; versions: DocVersion[];
}
interface ScanResult {
  documentId: string;
  expectedType: string;
  detectedType: string;
  classification: 'MATCH' | 'MISMATCH' | 'REVIEW_REQUIRED';
  confidence: number;
  ocrConfidence: number;
  status: string;
  message: string;
}

interface DocReview {
  company: { id: string; name: string; domain: string; companyCode: string; status: string };
  documents: CompanyDoc[];
  summary: { totalDocuments: number; requiredDocuments: number; verifiedRequiredDocuments: number; canApprove: boolean };
}

export default function PlatformCompaniesPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [filtered, setFiltered] = useState<CompanyRow[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [review, setReview] = useState<DocReview | null>(null);
  const [scanResults, setScanResults] = useState<Record<string, ScanResult>>({});
  const [loading, setLoading] = useState(true);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [scanLoading, setScanLoading] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<CompanyRow[]>('/platform/companies')
      .then(d => { const list = d || []; setCompanies(list); setFiltered(list); if (list[0]) setSelected(list[0].domain); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  useEffect(() => {
    const q = search.toLowerCase();
    setFiltered(companies.filter(c => c.name.toLowerCase().includes(q) || c.domain.toLowerCase().includes(q)));
  }, [search, companies]);

  useEffect(() => {
    if (!selected) { setReview(null); return; }
    setReviewLoading(true);
    api.get<DocReview>(`/company/${selected}/documents`)
      .then(setReview).catch(e => setMsg(e.message)).finally(() => setReviewLoading(false));
  }, [selected, api]);

  const scanDocument = async (docId: string) => {
    if (!selected) return;

    setScanLoading(prev => ({ ...prev, [docId]: true }));
    try {
      const result = await api.post<ScanResult>(`/company/${selected}/documents/${docId}/scan`, {});
      setScanResults(prev => ({ ...prev, [docId]: result }));
      setMsg(`Scan complete: ${result.classification}.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setScanLoading(prev => ({ ...prev, [docId]: false }));
    }
  };

  const updateDoc = async (docId: string, status: 'VERIFIED' | 'REJECTED' | 'REUPLOAD_REQUESTED') => {
    if (!selected) return;
    try {
      await api.patch(`/company/${selected}/documents/${docId}/status`, {
        status, reviewNotes: status === 'VERIFIED' ? 'Document verified.' : 'Document requires attention.',
      });
      setMsg('Document status updated.');
      const r = await api.get<DocReview>(`/company/${selected}/documents`);
      setReview(r);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed'); }
  };

  const activateCompany = async () => {
    if (!selected) return;
    try {
      await api.patch(`/company/${selected}/status`, { status: 'ACTIVE' });
      setMsg('Company activated successfully.');
      const [r, list] = await Promise.all([
        api.get<DocReview>(`/company/${selected}/documents`),
        api.get<CompanyRow[]>('/platform/companies'),
      ]);
      setReview(r); setCompanies(list || []);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed'); }
  };

  const total = companies.length;
  const active = companies.filter(c => c.status === 'ACTIVE').length;
  const pending = companies.filter(c => c.status === 'PENDING').length;
  const totalEmp = companies.reduce((s, c) => s + (c.employeeCount || 0), 0);

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<Building2 size={18} />} iconColor="blue"
          title="Companies" subtitle="Review onboarding requests, verify documents, and manage company access.">
          <div className="sa-stat-label" style={{ color: '#64748b' }}>{total} total companies</div>
        </SAPageHeader>

        {error && <SAAlert type="error">{error}</SAAlert>}
        {msg && <SAAlert type="success">{msg}</SAAlert>}

        <div className="sa-stats-row">
          <SAStatCard icon={<Building2 size={16} />} iconColor="blue" value={total} label="Total Companies" />
          <SAStatCard icon={<CheckCircle2 size={16} />} iconColor="emerald" value={active} label="Active" />
          <SAStatCard icon={<AlertCircle size={16} />} iconColor="amber" value={pending} label="Pending Review" />
          <SAStatCard icon={<Users size={16} />} iconColor="violet" value={totalEmp} label="Total Employees" />
        </div>

        {loading ? (
          <SACard><SASkeleton rows={6} /></SACard>
        ) : (
          <div className="sa-split">
            {/* company list */}
            <SACard title="All Companies" subtitle="Click a row to review its documents"
              actions={<SASearch value={search} onChange={setSearch} placeholder="Search companies…" />}
              flush>
              <div className="sa-table-wrap">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Company</th><th>Status</th><th>Employees</th>
                      <th>Interns</th><th>Registered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr><td colSpan={5}>
                        <SAEmpty icon={<Building2 size={20} />} title="No companies found" />
                      </td></tr>
                    ) : filtered.map(co => (
                      <tr key={co.id} className={selected === co.domain ? 'selected' : ''}
                        onClick={() => setSelected(co.domain)}
                        style={{ cursor: 'pointer' }}>
                        <td>
                          <strong>{co.name}</strong>
                          <div className="muted">{co.domain}</div>
                        </td>
                        <td><SABadge status={co.status} /></td>
                        <td>{co.employeeCount}</td>
                        <td>{co.internCount}</td>
                        <td><span className="muted">{new Date(co.registrationDate).toLocaleDateString()}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SACard>

            {/* document review panel */}
            <SACard
              title="Document Review"
              subtitle={review ? review.company.name : 'Select a company'}
              actions={review ? (
                <button className="sa-btn emerald sm"
                  disabled={!review.summary.canApprove} onClick={activateCompany}>
                  <Shield size={12} /> Activate
                </button>
              ) : undefined}>
              {reviewLoading ? (
                <SASkeleton rows={4} />
              ) : !review ? (
                <SAEmpty icon={<FileText size={20} />} title="No company selected"
                  sub="Click a company in the table to load its documents." />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* summary pills */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.6rem' }}>
                    {[
                      { label: 'Total', val: review.summary.totalDocuments },
                      { label: 'Required', val: review.summary.requiredDocuments },
                      { label: 'Verified', val: review.summary.verifiedRequiredDocuments },
                    ].map(s => (
                      <div key={s.label} style={{ textAlign: 'center', padding: '0.6rem', background: '#f8fafc',
                        border: '1px solid #e2e8f0', borderRadius: '0.5rem' }}>
                        <p style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: '#0f172a' }}>{s.val}</p>
                        <p style={{ margin: 0, fontSize: '0.68rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{s.label}</p>
                      </div>
                    ))}
                  </div>

                  {/* document cards */}
                  {review.documents.map(doc => (
                    <div key={doc.id} style={{ border: '1px solid #e2e8f0', borderRadius: '0.65rem', overflow: 'hidden' }}>
                      <div style={{ padding: '0.75rem 1rem', background: '#f8fafc',
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <div>
                          <p style={{ margin: 0, fontWeight: 600, fontSize: '0.84rem', color: '#0f172a' }}>{doc.document_name}</p>
                          <p style={{ margin: 0, fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{doc.document_type}</p>
                        </div>
                        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                          <SABadge status={doc.status} />
                          {doc.is_required
                            ? <span className="sa-badge required">Required</span>
                            : <span className="sa-badge optional">Optional</span>}
                        </div>
                      </div>
                      <div style={{ padding: '0.75rem 1rem' }}>
                        {doc.latest_file_url ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.6rem' }}>
                            <a href={doc.latest_file_url} target="_blank" rel="noreferrer"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                fontSize: '0.78rem', color: '#2563eb', textDecoration: 'none' }}>
                              <ExternalLink size={12} /> {doc.latest_file_name || 'View document'}
                            </a>
                            <span className="muted">|</span>
                            <iframe src={doc.latest_file_url} title={doc.document_name}
                              style={{ width: '100%', maxWidth: '280px', height: '160px', border: '1px solid #cbd5e1', borderRadius: '0.45rem' }} />
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.78rem', color: '#94a3b8', marginBottom: '0.6rem' }}>No file uploaded yet</p>
                        )}

                        {scanResults[doc.id] && (
                          <div style={{ marginBottom: '0.7rem', padding: '0.7rem', background: '#f8fafc', borderRadius: '0.55rem', border: '1px solid #cbd5e1' }}>
                            <p style={{ margin: '0 0 0.2rem', fontWeight: 700, fontSize: '0.78rem', color: '#0f172a' }}>
                              Scan result: {scanResults[doc.id].classification}
                            </p>
                            <p style={{ margin: 0, fontSize: '0.72rem', color: '#475569' }}>
                              Expected: {scanResults[doc.id].expectedType} · Confidence {Math.round(scanResults[doc.id].confidence * 100)}%
                            </p>
                          </div>
                        )}

                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <button className="sa-btn blue sm" onClick={() => scanDocument(doc.id)} disabled={!!scanLoading[doc.id]}>
                            <RefreshCw size={11} /> {scanLoading[doc.id] ? 'Scanning…' : 'Scan & Verify'}
                          </button>
                          <button className="sa-btn emerald sm" onClick={() => updateDoc(doc.id, 'VERIFIED')}>
                            <CheckCircle2 size={11} /> Verify
                          </button>
                          <button className="sa-btn red sm" onClick={() => updateDoc(doc.id, 'REJECTED')}>Reject</button>
                          <button className="sa-btn amber sm" onClick={() => updateDoc(doc.id, 'REUPLOAD_REQUESTED')}>
                            <RefreshCw size={11} /> Re-upload
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SACard>
          </div>
        )}
      </SAPage>
    </DashboardLayout>
  );
}

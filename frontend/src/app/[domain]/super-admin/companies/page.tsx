'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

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

interface CompanyDocumentVersion {
  id: string;
  company_document_id: string;
  version_number: number;
  file_name: string | null;
  file_url: string;
  mime_type: string | null;
  submitted_by: string | null;
  submitted_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_status: string;
  review_notes: string | null;
  created_at: string;
}

interface CompanyDocument {
  id: string;
  company_id: string;
  document_type: string;
  document_name: string;
  is_required: boolean;
  status: string;
  current_version: number;
  latest_file_name: string | null;
  latest_file_url: string | null;
  latest_mime_type: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  versions: CompanyDocumentVersion[];
}

interface CompanyDocumentReview {
  company: {
    id: string;
    name: string;
    domain: string;
    companyCode: string;
    status: string;
  };
  documents: CompanyDocument[];
  summary: {
    totalDocuments: number;
    requiredDocuments: number;
    verifiedRequiredDocuments: number;
    canApprove: boolean;
  };
}

const statusStyles: Record<string, string> = {
  PENDING: 'bg-slate-100 text-slate-700',
  SUBMITTED: 'bg-blue-100 text-blue-700',
  UNDER_REVIEW: 'bg-amber-100 text-amber-700',
  VERIFIED: 'bg-emerald-100 text-emerald-700',
  REJECTED: 'bg-red-100 text-red-700',
  REUPLOAD_REQUESTED: 'bg-orange-100 text-orange-700',
  ACTIVE: 'bg-emerald-100 text-emerald-700',
  REJECTED_COMPANY: 'bg-red-100 text-red-700',
};

export default function PlatformCompaniesPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [companyReview, setCompanyReview] = useState<CompanyDocumentReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [error, setError] = useState('');
  const [reviewMessage, setReviewMessage] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setCompanies([]);
      setError('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    setLoading(true);
    setError('');

    apiClient.get<CompanyRow[]>('/platform/companies')
      .then((data) => {
        if (isMounted) {
          setCompanies(data || []);
          if (data?.[0]?.domain && !selectedDomain) {
            setSelectedDomain(data[0].domain);
          }
        }
      })
      .catch((err) => {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load companies');
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [token, user?.role]);

  useEffect(() => {
    if (!selectedDomain) {
      setCompanyReview(null);
      return;
    }

    let isMounted = true;
    setReviewLoading(true);
    setReviewMessage('');

    apiClient.get<CompanyDocumentReview>(`/company/${selectedDomain}/documents`)
      .then((data) => {
        if (isMounted) {
          setCompanyReview(data);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setReviewMessage(err instanceof Error ? err.message : 'Failed to load company verification records');
        }
      })
      .finally(() => {
        if (isMounted) {
          setReviewLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [apiClient, selectedDomain]);

  const updateDocumentStatus = async (documentId: string, status: 'VERIFIED' | 'REJECTED' | 'REUPLOAD_REQUESTED') => {
    if (!selectedDomain) return;

    try {
      const payload = { status, reviewNotes: status === 'REJECTED' ? 'Document does not meet the required verification criteria.' : 'Document verified successfully.' };
      await apiClient.patch(`/company/${selectedDomain}/documents/${documentId}/status`, payload);
      setReviewMessage('Document review updated successfully.');
      const refreshed = await apiClient.get<CompanyDocumentReview>(`/company/${selectedDomain}/documents`);
      setCompanyReview(refreshed);
    } catch (err) {
      setReviewMessage(err instanceof Error ? err.message : 'Failed to update review status');
    }
  };

  const activateCompany = async () => {
    if (!selectedDomain) return;

    try {
      await apiClient.patch(`/company/${selectedDomain}/status`, { status: 'ACTIVE' });
      setReviewMessage('Company activated successfully.');
      const refreshed = await apiClient.get<CompanyDocumentReview>(`/company/${selectedDomain}/documents`);
      const companyList = await apiClient.get<CompanyRow[]>('/platform/companies');
      setCompanyReview(refreshed);
      setCompanies(companyList || []);
    } catch (err) {
      setReviewMessage(err instanceof Error ? err.message : 'Failed to activate company');
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Companies</h1>
            <p className="text-sm text-slate-500">Review company onboarding and verify each uploaded compliance document.</p>
          </div>
          <div className="rounded-3xl bg-slate-50 px-4 py-3 text-sm text-slate-600">Total companies: {companies.length}</div>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}

        {loading ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-600">Loading companies...</div>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
            <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-4 py-3">Company</th>
                    <th className="px-4 py-3">Domain</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Employees</th>
                    <th className="px-4 py-3">Interns</th>
                    <th className="px-4 py-3">Users</th>
                    <th className="px-4 py-3">Registered</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((company) => (
                    <tr
                      key={company.id}
                      onClick={() => setSelectedDomain(company.domain)}
                      className={`cursor-pointer border-t border-slate-200 even:bg-slate-50 ${selectedDomain === company.domain ? 'bg-blue-50' : ''}`}
                    >
                      <td className="px-4 py-4 font-medium text-slate-900">{company.name}</td>
                      <td className="px-4 py-4 text-slate-600">{company.domain}</td>
                      <td className="px-4 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] ${statusStyles[company.status] || 'bg-slate-100 text-slate-700'}`}>
                          {company.status}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-slate-600">{company.employeeCount}</td>
                      <td className="px-4 py-4 text-slate-600">{company.internCount}</td>
                      <td className="px-4 py-4 text-slate-600">{company.totalUsers}</td>
                      <td className="px-4 py-4 text-slate-600">{new Date(company.registrationDate).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Verification Review</h2>
                  <p className="text-sm text-slate-500">Document-level approval flow</p>
                </div>
                {companyReview ? (
                  <button
                    className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-emerald-300"
                    onClick={activateCompany}
                    disabled={!companyReview.summary.canApprove}
                  >
                    Activate company
                  </button>
                ) : null}
              </div>

              {reviewMessage ? (
                <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700">{reviewMessage}</div>
              ) : null}

              {reviewLoading ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">Loading document verification checklist...</div>
              ) : companyReview ? (
                <div className="space-y-5">
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">{companyReview.company.name}</p>
                        <p className="text-sm text-slate-500">{companyReview.company.domain} • {companyReview.company.companyCode}</p>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] ${statusStyles[companyReview.company.status] || 'bg-slate-100 text-slate-700'}`}>
                        {companyReview.company.status}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs text-slate-600">
                      <div className="rounded-xl bg-white p-2">
                        <div className="text-lg font-bold text-slate-900">{companyReview.summary.totalDocuments}</div>
                        <div>Total</div>
                      </div>
                      <div className="rounded-xl bg-white p-2">
                        <div className="text-lg font-bold text-slate-900">{companyReview.summary.requiredDocuments}</div>
                        <div>Required</div>
                      </div>
                      <div className="rounded-xl bg-white p-2">
                        <div className="text-lg font-bold text-slate-900">{companyReview.summary.verifiedRequiredDocuments}</div>
                        <div>Verified</div>
                      </div>
                    </div>
                  </div>

                  {companyReview.documents.map((doc) => (
                    <div key={doc.id} className="rounded-2xl border border-slate-200 p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-semibold text-slate-900">{doc.document_name}</p>
                          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">{doc.document_type}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] ${statusStyles[doc.status] || 'bg-slate-100 text-slate-700'}`}>
                            {doc.status}
                          </span>
                          {doc.is_required ? <span className="rounded-full bg-red-50 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-red-600">Required</span> : <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600">Optional</span>}
                        </div>
                      </div>

                      {doc.latest_file_url ? (
                        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
                          <p className="font-medium text-slate-700">Latest submission</p>
                          <p className="mt-1">{doc.latest_file_name || 'Uploaded file'}</p>
                          <a href={doc.latest_file_url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-blue-600 hover:underline">Open document</a>
                        </div>
                      ) : (
                        <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 text-sm text-slate-500">No file uploaded yet.</div>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        <button onClick={() => updateDocumentStatus(doc.id, 'VERIFIED')} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white">Verify</button>
                        <button onClick={() => updateDocumentStatus(doc.id, 'REJECTED')} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white">Reject</button>
                        <button onClick={() => updateDocumentStatus(doc.id, 'REUPLOAD_REQUESTED')} className="rounded-lg bg-amber-600 px-3 py-2 text-sm font-medium text-white">Request re-upload</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">Select a company to review its document verification checklist.</div>
              )}
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

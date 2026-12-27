'use client';

import { FormEvent, useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { Award, Download, Eye, FilePlus2, Send, Sparkles, X } from 'lucide-react';
import { formatDate } from '@/lib/date-format';

interface Certificate {
  id: string;
  title: string;
  description: string;
  status: string;
  intern_id?: string;
  intern_name?: string;
  issued_at?: string;
}

interface Template {
  id: string;
  name: string;
  title: string;
  body: string;
  footer?: string;
  scope: 'PLATFORM' | 'COMPANY' | 'PLATFORM_OVERRIDE';
  source_platform_template_id?: string | null;
  company_domain?: string | null;
  company_name?: string | null;
  is_deleted?: boolean;
}

interface InternOption {
  id: string;
  intern_id?: string;
  first_name: string;
  last_name: string;
  user_id: string;
}

function normalizeInternOptions(payload: unknown): InternOption[] {
  if (Array.isArray(payload)) return payload as InternOption[];
  if (payload && typeof payload === 'object') {
    const response = payload as { interns?: unknown; data?: unknown; items?: unknown };
    if (Array.isArray(response.interns)) return response.interns as InternOption[];
    if (Array.isArray(response.items)) return response.items as InternOption[];
    if (Array.isArray(response.data)) return response.data as InternOption[];
    if (response.data && typeof response.data === 'object') {
      const nested = response.data as { interns?: unknown; items?: unknown };
      if (Array.isArray(nested.interns)) return nested.interns as InternOption[];
      if (Array.isArray(nested.items)) return nested.items as InternOption[];
    }
  }
  return [];
}

export default function CertificatesPage({ params }: { params: { domain: string } }) {
  const apiClient = useApi();
  const { user, company } = useAuth();
  const [certs, setCerts] = useState<Certificate[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [interns, setInterns] = useState<InternOption[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [templateTitle, setTemplateTitle] = useState('');
  const [templateBody, setTemplateBody] = useState('Congratulations {{name}}!\n\nThis certificate confirms your successful completion of the internship.');
  const [templateFooter, setTemplateFooter] = useState('Signed by the company');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateScope, setTemplateScope] = useState<'PLATFORM' | 'COMPANY'>('COMPANY');
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [selectedInternIds, setSelectedInternIds] = useState<string[]>([]);
  const [issueToAll, setIssueToAll] = useState(false);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [isIssuing, setIsIssuing] = useState(false);
  const [formMessage, setFormMessage] = useState('');
  const [templateError, setTemplateError] = useState('');
  const [previewTemplate, setPreviewTemplate] = useState<Template | null>(null);
  const normalizedRole = (user?.role || '').toUpperCase();
  const isIntern = normalizedRole === 'INTERN';
  const isPlatformAdmin = normalizedRole === 'PLATFORM_ADMIN';
  const canManageTemplates = isPlatformAdmin
    || ['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'].includes(normalizedRole)
    || Boolean(user?.permissions?.includes('MANAGE_CERTIFICATE_TEMPLATES'));
  const canIssueCertificates = isPlatformAdmin
    || ['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'].includes(normalizedRole)
    || Boolean(user?.permissions?.includes('ISSUE_CERTIFICATES'));
  const templatesForIssuing = templates.filter((template) => template.scope === 'PLATFORM' || template.company_domain === params.domain);

  const escapeSvg = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const renderTemplatePreviewText = (value: string) =>
    value
      .replace(/{{name}}|{{full_name}}/gi, 'Jordan Lee')
      .replace(/{{first_name}}/gi, 'Jordan')
      .replace(/{{last_name}}/gi, 'Lee')
      .replace(/{{intern_id}}/gi, 'INT-2048')
      .replace(/{{company_name}}/gi, company?.name || params.domain);

  const getCertificateSvg = (cert: Certificate) => {
    const issuer = escapeSvg(company?.name || params.domain);
    const recipient = escapeSvg(cert.intern_name || '');
    const issuedDate = formatDate(cert.issued_at, '');
    const bodyLines = (cert.description || '').split('\n').map(escapeSvg);

    const bodyText = bodyLines
      .map((line, index) =>
        `<tspan x="600" dy="${index === 0 ? '0' : '1.4em'}">${line || ' '}</tspan>`
      )
      .join('');

    return `<?xml version="1.0" encoding="UTF-8"?>
      <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
        <defs>
          <style type="text/css"><![CDATA[
            .bg { fill: #f4f7fb; }
            .border { fill: none; stroke: #1e3a8a; stroke-width: 24; }
            .title { font: 700 56px Inter, system-ui, sans-serif; fill: #0f172a; }
            .issuer { font: 500 18px Inter, system-ui, sans-serif; fill: #475569; text-transform: uppercase; letter-spacing: 6px; }
            .subtitle { font: 500 22px Inter, system-ui, sans-serif; fill: #475569; }
            .recipient { font: 800 46px Inter, system-ui, sans-serif; fill: #111827; }
            .body { font: 400 24px Inter, system-ui, sans-serif; fill: #334155; }
            .footer { font: 500 18px Inter, system-ui, sans-serif; fill: #475569; }
            .seal { font: 700 20px Inter, system-ui, sans-serif; fill: #0f172a; }
          ]]></style>
        </defs>
        <rect class="bg" width="1200" height="900" rx="40"/>
        <rect class="border" x="30" y="30" width="1140" height="840" rx="30"/>
        <text x="600" y="130" text-anchor="middle" class="issuer">${issuer}</text>
        <text x="600" y="210" text-anchor="middle" class="title">${escapeSvg(cert.title)}</text>
        <text x="600" y="280" text-anchor="middle" class="subtitle">This is to certify that</text>
        <text x="600" y="360" text-anchor="middle" class="recipient">${recipient}</text>
        <text x="600" y="440" text-anchor="middle" class="body">
          ${bodyText}
        </text>
        <text x="120" y="760" class="footer">${issuedDate ? `Issued: ${escapeSvg(issuedDate)}` : ''}</text>
        <text x="1080" y="760" text-anchor="end" class="seal">Certificate</text>
      </svg>`;
  };

  const downloadCertificate = (cert: Certificate) => {
    const svg = getCertificateSvg(cert);
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 900;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        return;
      }
      ctx.fillStyle = '#f4f7fb';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0);
      canvas.toBlob((blob) => {
        if (blob) {
          const link = document.createElement('a');
          const filename = `${cert.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}_${(cert.intern_id || 'certificate').replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.png`;
          const pngUrl = URL.createObjectURL(blob);
          link.href = pngUrl;
          link.download = filename;
          link.click();
          URL.revokeObjectURL(pngUrl);
        }
        URL.revokeObjectURL(url);
      }, 'image/png');
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
    };
    image.src = url;
  };

  const loadData = async () => {
    setTemplateError('');
    const [certificateResult, templateResult, internResult] = await Promise.allSettled([
      apiClient.get<Certificate[]>(`/${params.domain}/certificates`),
      apiClient.get<Template[]>(`/${params.domain}/certificates/templates`),
      apiClient.get<unknown>(`/${params.domain}/interns`),
    ]);
    if (certificateResult.status === 'fulfilled') setCerts(certificateResult.value);
    if (templateResult.status === 'fulfilled') setTemplates(templateResult.value);
    else setTemplateError(templateResult.reason instanceof Error ? templateResult.reason.message : 'Certificate templates could not be loaded.');
    if (internResult.status === 'fulfilled') setInterns(normalizeInternOptions(internResult.value));
  };

  useEffect(() => {
    loadData();
  }, []);

  const resetTemplateForm = () => {
    setEditingTemplate(null);
    setTemplateName('');
    setTemplateTitle('');
    setTemplateBody('Congratulations {{name}}!\n\nThis certificate confirms your successful completion of the internship.');
    setTemplateFooter('Signed by the company');
    setTemplateScope('COMPANY');
  };

  const handleSaveTemplate = async (event: FormEvent) => {
    event.preventDefault();
    setIsSavingTemplate(true);
    setFormMessage('');

    try {
      const payload = {
        name: templateName.trim(),
        title: templateTitle.trim(),
        body: templateBody.trim(),
        footer: templateFooter.trim(),
        scope: editingTemplate?.scope === 'PLATFORM_OVERRIDE' ? 'PLATFORM_OVERRIDE' : templateScope,
        ...(editingTemplate?.company_domain ? { companyDomain: editingTemplate.company_domain } : {}),
      };
      if (editingTemplate) {
        await apiClient.patch(`/${params.domain}/certificates/templates/${editingTemplate.id}`, payload);
        setFormMessage('Certificate template updated.');
      } else {
        await apiClient.post(`/${params.domain}/certificates/templates`, payload);
        setFormMessage(templateScope === 'PLATFORM' ? 'Shared platform default created.' : 'Company certificate template created.');
      }
      resetTemplateForm();
      await loadData();
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : 'Unable to save template.');
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const startEditingTemplate = (template: Template) => {
    setEditingTemplate(template);
    setTemplateName(template.name);
    setTemplateTitle(template.title);
    setTemplateBody(template.body);
    setTemplateFooter(template.footer || '');
    setTemplateScope(template.scope === 'PLATFORM' ? 'PLATFORM' : 'COMPANY');
    setFormMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteTemplate = async (template: Template) => {
    const scope = template.scope === 'PLATFORM' ? 'PLATFORM' : template.scope === 'PLATFORM_OVERRIDE' ? 'PLATFORM_OVERRIDE' : 'COMPANY';
    if (!window.confirm(`Delete "${template.name}"${scope === 'PLATFORM' ? ' from the shared platform defaults' : ` for ${template.company_name || company?.name || 'this company'}`}?`)) return;
    try {
      const companyDomain = template.company_domain ? `&companyDomain=${encodeURIComponent(template.company_domain)}` : '';
      await apiClient.delete(`/${params.domain}/certificates/templates/${template.id}?scope=${scope}${companyDomain}`);
      if (editingTemplate?.id === template.id) resetTemplateForm();
      setFormMessage(scope === 'PLATFORM' ? 'Shared default deleted.' : 'Company template deleted.');
      await loadData();
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : 'Unable to delete template.');
    }
  };

  const handleIssueCertificates = async (event: FormEvent) => {
    event.preventDefault();
    setIsIssuing(true);
    setFormMessage('');

    try {
      if (!selectedTemplateId) {
        setFormMessage('Please select a template first.');
        setIsIssuing(false);
        return;
      }

      await apiClient.post(`/${params.domain}/certificates/issue`, {
        templateId: selectedTemplateId,
        internIds: selectedInternIds,
        issueToAll: issueToAll || selectedInternIds.length === 0 && !issueToAll,
      });

      setFormMessage('Certificates issued successfully.');
      setSelectedInternIds([]);
      setIssueToAll(false);
      loadData();
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : 'Unable to issue certificates.');
    } finally {
      setIsIssuing(false);
    }
  };

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-sm font-semibold uppercase tracking-[0.18em] text-amber-700">{isIntern ? 'Your achievements' : 'Recognition center'}</p><h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">{isIntern ? 'My certificates' : 'Certificates'}</h2><p className="mt-2 text-sm text-slate-500">{isIntern ? 'Your internship milestones and achievements, ready to download and share.' : 'Create polished completion certificates and deliver recognition at scale.'}</p></div>
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900"><Award className="h-5 w-5" />{certs.length} {isIntern ? 'earned' : 'issued'}</div>
      </div>

      {templateError && <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{templateError}</div>}

      {canManageTemplates && (
        <section className="mb-8 grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
          <form onSubmit={handleSaveTemplate} className="card space-y-4 border-t-4 border-t-violet-500">
            <div>
              <div className="flex items-center gap-3"><div className="rounded-xl bg-violet-50 p-2.5 text-violet-700"><FilePlus2 className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">{editingTemplate ? 'Edit certificate template' : 'Create certificate template'}</h3><p className="mt-1 text-sm text-slate-500">Use {'{{name}}'}, {'{{intern_id}}'}, and {'{{company_name}}'} to personalize certificates.</p></div></div>
            </div>

            {formMessage && <p role="status" className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{formMessage}</p>}
            {isPlatformAdmin && (
              <label className="block text-sm font-medium text-slate-700">Template availability
                <select value={templateScope} onChange={(event) => setTemplateScope(event.target.value as 'PLATFORM' | 'COMPANY')} disabled={Boolean(editingTemplate)} className="input-field mt-1">
                  <option value="COMPANY">Selected company only ({company?.name || params.domain})</option>
                  <option value="PLATFORM">Shared platform default (all companies)</option>
                </select>
                <span className="mt-1 block text-xs font-normal text-slate-500">Company edits to a shared default create a private company override.</span>
              </label>
            )}
            <label className="block text-sm font-medium text-slate-700">Template name
              <input value={templateName} onChange={(event) => setTemplateName(event.target.value)} className="input-field mt-1" placeholder="Internship completion" required minLength={2} maxLength={255} />
            </label>
            <label className="block text-sm font-medium text-slate-700">Certificate title
              <input value={templateTitle} onChange={(event) => setTemplateTitle(event.target.value)} className="input-field mt-1" placeholder="Certificate of Completion" required minLength={2} maxLength={255} />
            </label>
            <label className="block text-sm font-medium text-slate-700">Certificate message
              <textarea value={templateBody} onChange={(event) => setTemplateBody(event.target.value)} className="input-field mt-1" rows={5} required maxLength={10000} />
            </label>
            <label className="block text-sm font-medium text-slate-700">Footer
              <input value={templateFooter} onChange={(event) => setTemplateFooter(event.target.value)} className="input-field mt-1" placeholder="Signed by the company" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={isSavingTemplate} className="btn-primary"><Sparkles className="mr-2 h-4 w-4" />{isSavingTemplate ? 'Saving…' : editingTemplate ? 'Save changes' : 'Create template'}</button>
              {editingTemplate && <button type="button" onClick={resetTemplateForm} className="btn-secondary">Cancel edit</button>}
            </div>
          </form>

          <div className="card overflow-hidden p-0">
            <div className="border-b border-slate-100 px-5 py-4 sm:px-6"><h3 className="font-semibold text-slate-900">{isPlatformAdmin ? 'Platform and company templates' : 'Available templates'}</h3><p className="mt-1 text-sm text-slate-500">{isPlatformAdmin ? 'Manage shared defaults and company-specific templates from one place.' : 'Shared defaults are available to your company; edits stay company-specific.'}</p></div>
            <div className="divide-y divide-slate-100">
              {templates.map((template) => (
                <div key={`${template.company_domain || 'platform'}-${template.id}`} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-slate-900">{template.name}</p><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${template.scope === 'PLATFORM' ? 'bg-violet-50 text-violet-800' : template.scope === 'PLATFORM_OVERRIDE' ? 'bg-blue-50 text-blue-800' : 'bg-slate-100 text-slate-700'}`}>{template.scope === 'PLATFORM' ? 'Platform default' : template.scope === 'PLATFORM_OVERRIDE' ? 'Company override' : 'Company template'}</span></div>
                    <p className="mt-1 truncate text-sm text-slate-600">{template.title}</p>
                    {isPlatformAdmin && template.company_name && <p className="mt-1 text-xs text-slate-500">{template.company_name} · {template.company_domain}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => setPreviewTemplate(template)} className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-sm"><Eye className="h-4 w-4" />Preview</button>
                    <button type="button" onClick={() => startEditingTemplate(template)} className="btn-secondary px-3 py-2 text-sm">Edit</button>
                    <button type="button" onClick={() => void deleteTemplate(template)} className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50">Delete</button>
                  </div>
                </div>
              ))}
              {templates.length === 0 && <p className="px-6 py-10 text-center text-sm text-slate-500">No templates yet. Create a template to get started.</p>}
            </div>
          </div>
        </section>
      )}

      {canIssueCertificates && (
        <div className="grid gap-6 lg:grid-cols-2 mb-8">
          <form onSubmit={handleIssueCertificates} className="card space-y-4 border-t-4 border-t-amber-500">
            <div>
              <div className="flex items-center gap-3"><div className="rounded-xl bg-amber-50 p-2.5 text-amber-600"><Send className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Issue certificates</h3><p className="mt-1 text-sm text-slate-500">Send certificates to one intern or all interns in bulk.</p></div></div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Template</label>
              <select value={selectedTemplateId} onChange={(e) => setSelectedTemplateId(e.target.value)} className="w-full border rounded px-3 py-2" required>
                <option value="">Choose a template</option>
                {templatesForIssuing.map((template) => (
                  <option key={template.id} value={template.id}>{template.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Interns</label>
              <select multiple value={selectedInternIds} onChange={(e) => setSelectedInternIds(Array.from(e.target.selectedOptions, (option) => option.value))} className="input-field min-h-[140px]">
                {interns.map((intern) => (
                  <option key={intern.user_id} value={intern.id}>{intern.first_name} {intern.last_name} {intern.intern_id ? `(${intern.intern_id})` : ''}</option>
                ))}
              </select>
              <p className="text-xs text-gray-500 mt-1">Hold Ctrl/Cmd to select multiple interns.</p>
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-600">
              <input type="checkbox" checked={issueToAll} onChange={(e) => setIssueToAll(e.target.checked)} />
              Issue to all interns automatically
            </label>

            <button type="submit" disabled={isIssuing} className="btn-primary px-4 py-2"><Send className="mr-2 h-4 w-4" />
              {isIssuing ? 'Issuing...' : 'Issue Certificate'}
            </button>
          </form>
        </div>
      )}

      <div className="mb-4 flex items-end justify-between"><div><h3 className="text-xl font-bold text-slate-900">Issued certificates</h3><p className="mt-1 text-sm text-slate-500">A record of recognition shared with your interns.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{certs.length} records</span></div>
      <div className="grid gap-5 md:grid-cols-2">
        {certs.map((c) => (
          <div key={c.id} className={`card ${isIntern ? 'border-amber-200 bg-gradient-to-br from-white via-white to-amber-50/60' : 'border-t-4 border-t-amber-400'}`}>
            {isIntern ? (
              <div>
                <div className="mb-6 flex items-start justify-between gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700"><Award className="h-6 w-6" /></div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${c.status === 'ISSUED' ? 'bg-emerald-50 text-emerald-800' : 'bg-blue-50 text-blue-800'}`}>{c.status.replace(/_/g, ' ')}</span>
                </div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{company?.name || params.domain}</p>
                <h3 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">{c.title}</h3>
                <p className="mt-2 text-sm font-medium text-slate-700">{c.intern_name || `${user?.firstName || ''} ${user?.lastName || ''}`.trim()}</p>
                <div className="mt-5 whitespace-pre-line border-t border-amber-100 pt-5 text-sm leading-6 text-slate-600">{c.description}</div>
                <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    {c.issued_at && <p className="text-sm font-medium text-slate-700">Issued {formatDate(c.issued_at)}</p>}
                    <p className="mt-1 text-xs text-slate-500">A record of your internship achievement</p>
                  </div>
                  <button type="button" onClick={() => downloadCertificate(c)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"><Download className="h-4 w-4" />
                    Download
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="font-semibold">{c.title}</h3>
                  <p className="text-sm text-gray-600 mt-1 whitespace-pre-line">{c.description}</p>
                  {c.intern_name && <p className="text-xs text-gray-400 mt-2">{c.intern_name}</p>}
                </div>
                <span className={`px-2 py-1 rounded text-xs ${
                  c.status === 'ISSUED' ? 'bg-green-100 text-green-700' :
                  c.status === 'APPROVED' ? 'bg-blue-100 text-blue-700' : 'bg-yellow-100 text-yellow-700'
                }`}>{c.status}</span>
              </div>
            )}
          </div>
        ))}
        {certs.length === 0 && <div className="card col-span-2 py-12 text-center"><div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700"><Award className="h-7 w-7" /></div><h3 className="mt-4 font-semibold text-slate-900">{isIntern ? 'Your next milestone is ahead' : 'No certificates issued yet'}</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">{isIntern ? 'Certificates awarded during your internship will be saved here. Keep making progress on your tasks and learning goals.' : 'Issued certificates will appear here once recognition has been shared.'}</p></div>}
      </div>

      {previewTemplate && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="certificate-template-preview-title">
          <section className="my-auto w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-violet-700">Template preview</p>
                <h2 id="certificate-template-preview-title" className="mt-1 text-lg font-semibold text-slate-950">{previewTemplate.name}</h2>
              </div>
              <button type="button" onClick={() => setPreviewTemplate(null)} className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900" aria-label="Close certificate preview"><X className="h-5 w-5" /></button>
            </header>
            <div className="bg-slate-100 p-4 sm:p-8">
              <div className="mx-auto flex min-h-[420px] max-w-3xl flex-col items-center justify-center border-[10px] border-double border-amber-300 bg-white px-6 py-10 text-center shadow-lg sm:min-h-[500px] sm:px-14">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">{company?.name || params.domain}</p>
                <div className="my-7 h-px w-24 bg-amber-400" />
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-700">Certificate of achievement</p>
                <h3 className="mt-4 text-3xl font-serif font-bold text-slate-900 sm:text-4xl">{renderTemplatePreviewText(previewTemplate.title)}</h3>
                <p className="mt-8 text-sm text-slate-500">Presented to</p>
                <p className="mt-2 text-2xl font-semibold text-slate-900 sm:text-3xl">Jordan Lee</p>
                <p className="mt-6 max-w-2xl whitespace-pre-line text-base leading-7 text-slate-600">{renderTemplatePreviewText(previewTemplate.body)}</p>
                <div className="mt-10 w-full border-t border-slate-200 pt-5">
                  <p className="text-sm font-medium text-slate-700">{renderTemplatePreviewText(previewTemplate.footer || ' ' )}</p>
                  <p className="mt-2 text-xs text-slate-400">Sample preview · INT-2048</p>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </DashboardLayout>
  );
}

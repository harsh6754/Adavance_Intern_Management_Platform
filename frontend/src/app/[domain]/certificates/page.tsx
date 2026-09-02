'use client';

import { FormEvent, useEffect, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';
import { Award, FilePlus2, Send, Sparkles, Download } from 'lucide-react';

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
}

interface InternOption {
  id: string;
  intern_id?: string;
  first_name: string;
  last_name: string;
  user_id: string;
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
  const [selectedInternIds, setSelectedInternIds] = useState<string[]>([]);
  const [issueToAll, setIssueToAll] = useState(false);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [isIssuing, setIsIssuing] = useState(false);
  const [formMessage, setFormMessage] = useState('');
  const normalizedRole = (user?.role || '').toUpperCase();
  const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
  const isIntern = normalizedRole === 'INTERN';

  const escapeSvg = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const getCertificateSvg = (cert: Certificate) => {
    const issuer = escapeSvg(company?.name || params.domain);
    const recipient = escapeSvg(cert.intern_name || '');
    const issuedDate = cert.issued_at ? new Date(cert.issued_at).toLocaleDateString() : '';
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

  const loadData = () => {
    apiClient.get<Certificate[]>(`/${params.domain}/certificates`).then(setCerts).catch(() => {});
    apiClient.get<Template[]>(`/${params.domain}/certificates/templates`).then(setTemplates).catch(() => {});
    apiClient.get<InternOption[]>(`/${params.domain}/interns`).then(setInterns).catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateTemplate = async (event: FormEvent) => {
    event.preventDefault();
    setIsSavingTemplate(true);
    setFormMessage('');

    try {
      await apiClient.post(`/${params.domain}/certificates/templates`, {
        name: templateName.trim(),
        title: templateTitle.trim(),
        body: templateBody.trim(),
        footer: templateFooter.trim(),
      });
      setFormMessage('Template created successfully.');
      setTemplateName('');
      setTemplateTitle('');
      setTemplateBody('Congratulations {{name}}!\n\nThis certificate confirms your successful completion of the internship.');
      setTemplateFooter('Signed by the company');
      loadData();
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : 'Unable to create template.');
    } finally {
      setIsSavingTemplate(false);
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
        <div><p className="text-sm font-semibold uppercase tracking-[0.18em] text-amber-600">Recognition center</p><h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Certificates</h2><p className="mt-2 text-sm text-slate-500">Create polished completion certificates and deliver recognition at scale.</p></div>
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800"><Award className="h-5 w-5" />{certs.length} issued</div>
      </div>

      {isSuperAdmin && (
        <div className="grid gap-6 lg:grid-cols-2 mb-8">
          <form onSubmit={handleCreateTemplate} className="card space-y-4 border-t-4 border-t-violet-500">
            <div>
              <div className="flex items-center gap-3"><div className="rounded-xl bg-violet-50 p-2.5 text-violet-600"><FilePlus2 className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Create certificate template</h3><p className="mt-1 text-sm text-slate-500">Use {'{name}'} or {'{intern_id}'} to auto-fill intern details.</p></div></div>
            </div>

            {formMessage && <p className="text-sm text-green-700">{formMessage}</p>}

            <div>
              <label className="block text-sm font-medium mb-1">Template Name</label>
              <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} className="w-full border rounded px-3 py-2" placeholder="e.g. Internship Completion" required />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Certificate Title</label>
              <input value={templateTitle} onChange={(e) => setTemplateTitle(e.target.value)} className="w-full border rounded px-3 py-2" placeholder="Certificate of Completion" required />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Template Body</label>
              <textarea value={templateBody} onChange={(e) => setTemplateBody(e.target.value)} className="w-full border rounded px-3 py-2" rows={6} required />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Footer</label>
              <input value={templateFooter} onChange={(e) => setTemplateFooter(e.target.value)} className="w-full border rounded px-3 py-2" placeholder="Signed by the company" />
            </div>
            <button type="submit" disabled={isSavingTemplate} className="btn-primary px-4 py-2"><Sparkles className="mr-2 h-4 w-4" />
              {isSavingTemplate ? 'Saving...' : 'Save Template'}
            </button>
          </form>

          <form onSubmit={handleIssueCertificates} className="card space-y-4 border-t-4 border-t-amber-500">
            <div>
              <div className="flex items-center gap-3"><div className="rounded-xl bg-amber-50 p-2.5 text-amber-600"><Send className="h-5 w-5" /></div><div><h3 className="text-lg font-semibold text-slate-900">Issue certificates</h3><p className="mt-1 text-sm text-slate-500">Send certificates to one intern or all interns in bulk.</p></div></div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Template</label>
              <select value={selectedTemplateId} onChange={(e) => setSelectedTemplateId(e.target.value)} className="w-full border rounded px-3 py-2" required>
                <option value="">Choose a template</option>
                {templates.map((template) => (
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
          <div key={c.id} className="card border-t-4 border-t-amber-400">
            {isIntern ? (
              <div className="p-6 bg-white rounded-3xl border border-slate-200 shadow-sm">
                <div className="text-center mb-8">
                  <p className="text-xs uppercase tracking-[0.35em] text-slate-500">{company?.name || params.domain}</p>
                  <h3 className="text-3xl font-bold text-slate-900 mt-4">{c.title}</h3>
                  <p className="text-sm text-slate-500 mt-2">Issued to</p>
                  <p className="text-2xl font-semibold text-slate-900 mt-2">{c.intern_name}</p>
                </div>
                <div className="border-t border-slate-200 pt-6 text-slate-700 whitespace-pre-line">{c.description}</div>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    {c.issued_at && <p className="text-xs uppercase tracking-[0.24em] text-slate-500">Issued on {new Date(c.issued_at).toLocaleDateString()}</p>}
                    <p className="text-xs text-slate-500">Status: {c.status}</p>
                  </div>
                  <button type="button" onClick={() => downloadCertificate(c)} className="btn-primary px-4 py-2"><Download className="mr-2 h-4 w-4" />
                    Download Certificate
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
        {certs.length === 0 && <div className="card col-span-2 text-gray-500 text-center py-8">No certificates yet</div>}
      </div>
    </DashboardLayout>
  );
}

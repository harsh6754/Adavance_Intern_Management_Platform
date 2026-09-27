'use client';

import { useEffect, useRef, useState } from 'react';
import { Bold, Italic, Link2, List, ListOrdered, Mail, PenLine, Save, Underline } from 'lucide-react';
import { useApi, useAuth } from '@/lib/auth-context';
import { SAAlert, SACard, SAPage, SAPageHeader, SASkeleton } from './SuperAdminShell';

type EmailTemplateKey = 'registration_received' | 'company_approved' | 'company_rejected'
  | 'document_approved' | 'document_rejected' | 'company_activated' | 'account_credentials';

interface EmailTemplate {
  key: EmailTemplateKey;
  label: string;
  subject: string;
  html: string;
}

interface EmailSignature {
  name: string;
  title: string;
  email: string;
}

interface PlatformEmailConfiguration {
  templates: EmailTemplate[];
  signature: EmailSignature;
}

const EMAIL_PLACEHOLDERS: Record<EmailTemplateKey, string> = {
  registration_received: '{{companyName}}, {{companyCode}}, {{domain}}, {{companyType}}, {{companyEmail}}, {{adminName}}, {{reviewUrl}}',
  company_approved: '{{companyName}}, {{portalUrl}}',
  company_rejected: '{{companyName}}, {{reason}}',
  document_approved: '{{companyName}}, {{documentName}}',
  document_rejected: '{{companyName}}, {{documentName}}, {{reason}}',
  company_activated: '{{companyName}}, {{portalUrl}}',
  account_credentials: '{{companyName}}, {{companyDomain}}, {{recipientName}}, {{recipientEmail}}, {{accountType}}, {{role}}, {{loginId}}, {{password}}, {{portalUrl}}',
};

function RichEmailEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const editorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && editor.innerHTML !== value) editor.innerHTML = value;
  }, [value]);

  const runCommand = (command: string, commandValue?: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand(command, false, commandValue);
    onChange(editor.innerHTML);
  };

  const tools = [
    { label: 'Bold', icon: <Bold size={15} />, command: 'bold' },
    { label: 'Italic', icon: <Italic size={15} />, command: 'italic' },
    { label: 'Underline', icon: <Underline size={15} />, command: 'underline' },
    { label: 'Bulleted list', icon: <List size={15} />, command: 'insertUnorderedList' },
    { label: 'Numbered list', icon: <ListOrdered size={15} />, command: 'insertOrderedList' },
  ];

  return (
    <div style={{ overflow: 'hidden', border: '1px solid #cbd5e1', borderRadius: 6, background: '#fff' }}>
      <div role="toolbar" aria-label="Email body formatting" style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: 8, borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
        {tools.map(tool => (
          <button key={tool.command} type="button" className="sa-btn ghost sm" title={tool.label} aria-label={tool.label}
            onMouseDown={event => event.preventDefault()} onClick={() => runCommand(tool.command)}>
            {tool.icon}
          </button>
        ))}
        <button type="button" className="sa-btn ghost sm" title="Insert link" aria-label="Insert link"
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            const url = window.prompt('Enter the link URL (or use {{portalUrl}}):');
            if (url) runCommand('createLink', url);
          }}>
          <Link2 size={15} />
        </button>
      </div>
      <div ref={editorRef} contentEditable suppressContentEditableWarning role="textbox" aria-label="Email body editor" aria-multiline="true"
        onInput={event => onChange(event.currentTarget.innerHTML)}
        style={{ minHeight: '15rem', maxHeight: '32rem', overflowY: 'auto', padding: '1rem', outline: 'none', lineHeight: 1.6 }} />
    </div>
  );
}

export default function PlatformEmailTemplates() {
  const { user, token } = useAuth();
  const api = useApi();
  const [emailConfig, setEmailConfig] = useState<PlatformEmailConfiguration>({
    templates: [],
    signature: { name: '', title: '', email: '' },
  });
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<EmailTemplateKey>('registration_received');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<PlatformEmailConfiguration>('/platform/email-templates')
      .then(setEmailConfig)
      .catch((loadError) => setError(loadError.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  const handleSave = async () => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const updated = await api.put<PlatformEmailConfiguration>('/platform/email-templates', emailConfig);
      setEmailConfig(updated);
      setMessage('Email templates and approval signature saved.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save email templates.');
    } finally {
      setSaving(false);
    }
  };

  const selectedTemplate = emailConfig.templates.find(template => template.key === selectedTemplateKey);

  return (
    <SAPage>
      <SAPageHeader icon={<Mail size={18} />} iconColor="blue"
        title="Email Templates"
        subtitle="Manage company notifications and employee or intern account credential emails." />

      {message && <SAAlert type="success">{message}</SAAlert>}
      {error && <SAAlert type="error">{error}</SAAlert>}

      <SACard title="Notification Templates" subtitle="Edit subjects and format email bodies with the visual editor.">
        {loading ? <SASkeleton rows={5} /> : (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            <div className="sa-field">
              <label className="sa-label" htmlFor="email-template-select">Notification</label>
              <select id="email-template-select" className="sa-input" value={selectedTemplateKey}
                onChange={event => setSelectedTemplateKey(event.target.value as EmailTemplateKey)}>
                {emailConfig.templates.map(template => (
                  <option key={template.key} value={template.key}>{template.label}</option>
                ))}
              </select>
            </div>

            {selectedTemplate && (
              <>
                <div className="sa-field">
                  <label className="sa-label" htmlFor="email-template-subject">Subject</label>
                  <input id="email-template-subject" className="sa-input" maxLength={250}
                    value={selectedTemplate.subject}
                    onChange={event => setEmailConfig(current => ({
                      ...current,
                      templates: current.templates.map(template => template.key === selectedTemplateKey
                        ? { ...template, subject: event.target.value } : template),
                    }))} />
                </div>
                <div className="sa-field">
                  <label className="sa-label" htmlFor="email-template-body">Email body</label>
                  <RichEmailEditor key={selectedTemplateKey} value={selectedTemplate.html}
                    onChange={html => setEmailConfig(current => ({
                      ...current,
                      templates: current.templates.map(template => template.key === selectedTemplateKey
                        ? { ...template, html } : template),
                    }))} />
                  <p style={{ margin: '0.35rem 0 0', color: '#64748b', fontSize: '0.75rem' }}>
                    Available values: {EMAIL_PLACEHOLDERS[selectedTemplateKey]}
                  </p>
                </div>
              </>
            )}

            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
              <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', margin: '0 0 0.4rem', fontSize: '0.95rem', color: '#0f172a' }}>
                <PenLine size={15} /> Approval email signature
              </h2>
              <p style={{ margin: '0 0 1rem', color: '#64748b', fontSize: '0.78rem' }}>
                This sign-off is appended to company approval, document approval, and company activation emails only.
              </p>
              <div className="sa-grid-2">
                <div className="sa-field">
                  <label className="sa-label" htmlFor="email-signer-name">Signer name</label>
                  <input id="email-signer-name" className="sa-input" maxLength={255}
                    value={emailConfig.signature.name}
                    onChange={event => setEmailConfig(current => ({ ...current, signature: { ...current.signature, name: event.target.value } }))} />
                </div>
                <div className="sa-field">
                  <label className="sa-label" htmlFor="email-signer-title">Signer title</label>
                  <input id="email-signer-title" className="sa-input" maxLength={255}
                    value={emailConfig.signature.title}
                    onChange={event => setEmailConfig(current => ({ ...current, signature: { ...current.signature, title: event.target.value } }))} />
                </div>
                <div className="sa-field">
                  <label className="sa-label" htmlFor="email-signer-email">Signer email</label>
                  <input id="email-signer-email" type="email" className="sa-input" maxLength={255}
                    value={emailConfig.signature.email}
                    onChange={event => setEmailConfig(current => ({ ...current, signature: { ...current.signature, email: event.target.value } }))} />
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="sa-btn primary" disabled={saving || loading} onClick={handleSave}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save Email Templates'}
              </button>
            </div>
          </div>
        )}
      </SACard>
    </SAPage>
  );
}
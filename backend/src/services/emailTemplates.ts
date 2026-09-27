import { query, queryOne } from '../db';
import sanitizeHtml from 'sanitize-html';

export type EmailTemplateKey =
  | 'registration_received'
  | 'company_approved'
  | 'company_rejected'
  | 'document_approved'
  | 'document_rejected'
  | 'company_activated'
  | 'account_credentials';

export interface EmailTemplate {
  key: EmailTemplateKey;
  label: string;
  subject: string;
  html: string;
}

export interface EmailSignature {
  name: string;
  title: string;
  email: string;
}

export const DEFAULT_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    key: 'registration_received',
    label: 'New company registration (to platform admin)',
    subject: 'New Company Registration: {{companyName}}',
    html: '<h1>New company registration</h1><p>A company has submitted a registration request.</p><p><strong>Company:</strong> {{companyName}}<br><strong>Company code:</strong> {{companyCode}}<br><strong>Domain:</strong> {{domain}}<br><strong>Type:</strong> {{companyType}}<br><strong>Company email:</strong> {{companyEmail}}<br><strong>Company admin:</strong> {{adminName}}</p><p><a href="{{reviewUrl}}">Review registration</a></p>',
  },
  {
    key: 'company_approved',
    label: 'Company request approved',
    subject: 'Registration approved: {{companyName}}',
    html: '<h1>Registration approved</h1><p>Your registration request for <strong>{{companyName}}</strong> has been approved by the platform administrator.</p><p>You can now sign in and complete your company setup.</p><p><a href="{{portalUrl}}">Open your company portal</a></p>',
  },
  {
    key: 'company_rejected',
    label: 'Company request rejected',
    subject: 'Registration decision: {{companyName}}',
    html: '<h1>Registration decision</h1><p>Your registration request for <strong>{{companyName}}</strong> was not approved.</p><p><strong>Review notes:</strong> {{reason}}</p><p>Please contact the platform administrator if you need further information.</p>',
  },
  {
    key: 'document_approved',
    label: 'Company document approved',
    subject: 'Document approved: {{documentName}}',
    html: '<h1>Document approved</h1><p>The document <strong>{{documentName}}</strong> submitted by {{companyName}} has been verified.</p>',
  },
  {
    key: 'document_rejected',
    label: 'Company document rejected',
    subject: 'Document review: {{documentName}}',
    html: '<h1>Document needs attention</h1><p>The document <strong>{{documentName}}</strong> submitted by {{companyName}} was not approved.</p><p><strong>Review notes:</strong> {{reason}}</p><p>Please upload a corrected document for review.</p>',
  },
  {
    key: 'company_activated',
    label: 'Company activated',
    subject: 'Your company portal is active: {{companyName}}',
    html: '<h1>Company portal activated</h1><p>The company portal for <strong>{{companyName}}</strong> is now active.</p><p><a href="{{portalUrl}}">Open your company portal</a></p>',
  },
  {
    key: 'account_credentials',
    label: 'Employee and intern account credentials',
    subject: '{{companyName}} {{accountType}} account details',
    html: '<h1>Your {{accountType}} account is ready</h1><p>Hello {{recipientName}},</p><p>Your {{role}} profile has been created for <strong>{{companyName}}</strong> ({{companyDomain}}).</p><p><strong>Email:</strong> {{recipientEmail}}<br><strong>Login ID:</strong> {{loginId}}<br><strong>Temporary password:</strong> {{password}}</p><p><a href="{{portalUrl}}">Open your company portal</a></p><p>For your security, change your password after signing in.</p>',
  },
];

export const DEFAULT_EMAIL_SIGNATURE: EmailSignature = {
  name: 'Platform Administration',
  title: 'Platform Administrator',
  email: '',
};

const SIGNED_TEMPLATE_KEYS = new Set<EmailTemplateKey>([
  'company_approved',
  'document_approved',
  'company_activated',
]);

let emailTablesReady: Promise<void> | null = null;

export async function ensureEmailTemplateTables(): Promise<void> {
  if (!emailTablesReady) {
    emailTablesReady = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS platform_email_templates (
          template_key VARCHAR(60) PRIMARY KEY,
          subject TEXT NOT NULL,
          html_body TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS platform_email_signature (
          id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
          signer_name VARCHAR(255) NOT NULL DEFAULT '',
          signer_title VARCHAR(255) NOT NULL DEFAULT '',
          signer_email VARCHAR(255) NOT NULL DEFAULT '',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    })();
  }

  try {
    await emailTablesReady;
  } catch (error) {
    emailTablesReady = null;
    throw error;
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] as string);
}

function interpolate(template: string, values: Record<string, unknown>): string {
  return template.replace(/{{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*}}/g, (_match, key: string) => escapeHtml(values[key]));
}

export async function getEmailTemplate(key: EmailTemplateKey): Promise<EmailTemplate> {
  await ensureEmailTemplateTables();
  const fallback = DEFAULT_EMAIL_TEMPLATES.find((template) => template.key === key)!;
  const saved = await queryOne<{ subject: string; html_body: string }>(
    'SELECT subject, html_body FROM platform_email_templates WHERE template_key = $1',
    [key]
  );
  return saved ? { ...fallback, subject: saved.subject, html: saved.html_body } : fallback;
}

export async function renderConfiguredEmail(
  key: EmailTemplateKey,
  values: Record<string, unknown>
): Promise<{ subject: string; html: string }> {
  const template = await getEmailTemplate(key);
  let html = sanitizeHtml(interpolate(template.html, values), {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'u', 'hr']),
    allowedAttributes: { a: ['href', 'name', 'target'] },
    allowedSchemes: ['http', 'https', 'mailto'],
  });
  let subject = interpolate(template.subject, values).replace(/[\r\n]+/g, ' ').trim();

  if (SIGNED_TEMPLATE_KEYS.has(key)) {
    const signature = await queryOne<{ signer_name: string; signer_title: string; signer_email: string }>(
      'SELECT signer_name, signer_title, signer_email FROM platform_email_signature WHERE id = TRUE'
    );
    const signer: EmailSignature = {
      name: signature?.signer_name ?? 'Platform Administration',
      title: signature?.signer_title ?? 'Platform Administrator',
      email: signature?.signer_email ?? '',
    };
    const lines = [signer.name, signer.title, signer.email].filter(Boolean).map(escapeHtml);
    if (lines.length) {
      html += `<div style="margin-top:28px;padding-top:16px;border-top:1px solid #dbe2ea;color:#334155;line-height:1.6">${lines.join('<br>')}</div>`;
    }
  }

  return {
    subject,
    html: `<div style="max-width:640px;margin:0 auto;padding:28px;font:15px/1.65 Arial,sans-serif;color:#1e293b">${html}<p style="margin-top:28px;padding-top:14px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px">Automated notification from ${escapeHtml(process.env.APP_NAME || 'Advanced Intern Employee Dashboard')}.</p></div>`,
  };
}

export async function getPlatformEmailConfiguration(): Promise<{ templates: EmailTemplate[]; signature: EmailSignature }> {
  await ensureEmailTemplateTables();
  const savedTemplates = await query<{ template_key: EmailTemplateKey; subject: string; html_body: string }>(
    'SELECT template_key, subject, html_body FROM platform_email_templates'
  );
  const byKey = new Map(savedTemplates.map((template) => [template.template_key, template]));
  const signature = await queryOne<{ signer_name: string; signer_title: string; signer_email: string }>(
    'SELECT signer_name, signer_title, signer_email FROM platform_email_signature WHERE id = TRUE'
  );

  return {
    templates: DEFAULT_EMAIL_TEMPLATES.map((template) => {
      const saved = byKey.get(template.key);
      return saved ? { ...template, subject: saved.subject, html: saved.html_body } : template;
    }),
    signature: signature
      ? { name: signature.signer_name, title: signature.signer_title, email: signature.signer_email }
      : DEFAULT_EMAIL_SIGNATURE,
  };
}
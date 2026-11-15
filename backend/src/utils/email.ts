import nodemailer from 'nodemailer';
import { query, queryOne, tenantTable } from '../db';
import { renderConfiguredEmail } from '../services/emailTemplates';

interface CompanyRegistrationData {
  companyName: string;
  companyEmail: string;
  adminName: string;
  companyCode: string;
  domain: string;
  companyType: string;
}

let transporter: nodemailer.Transporter | null = null;

function getTransporter() {
  if (transporter) {
    return transporter;
  }

  const emailService = process.env.EMAIL_SERVICE || 'gmail';
  const emailUser = process.env.EMAIL_USER;
  const emailPassword = process.env.EMAIL_PASSWORD;
  const smtpHost = process.env.SMTP_HOST;
  const smtpPort = process.env.SMTP_PORT;
  const smtpUser = process.env.SMTP_USER;
  const smtpPassword = process.env.SMTP_PASSWORD;

  // Use SMTP configuration if provided, otherwise use Gmail
  if (smtpHost && smtpPort) {
    transporter = nodemailer.createTransport({
      host: smtpHost,
      port: parseInt(smtpPort, 10),
      secure: process.env.SMTP_SECURE === 'true', // true for 465, false for other ports
      auth: {
        user: smtpUser || emailUser,
        pass: smtpPassword || emailPassword,
      },
    });
  } else if (emailUser && emailPassword) {
    transporter = nodemailer.createTransport({
      service: emailService,
      auth: {
        user: emailUser,
        pass: emailPassword,
      },
    });
  } else {
    throw new Error('Email configuration missing. Please set EMAIL_USER and EMAIL_PASSWORD or SMTP_* environment variables.');
  }

  return transporter;
}

export async function sendAccountCredentialsEmail(data: {
  companyName: string;
  companyDomain: string;
  recipientName: string;
  recipientEmail: string;
  accountType: 'Employee' | 'Intern';
  role: string;
  loginId: string;
  password: string;
  portalUrl: string;
}): Promise<void> {
  const configured = await renderConfiguredEmail('account_credentials', {
    companyName: data.companyName,
    companyDomain: data.companyDomain,
    recipientName: data.recipientName,
    recipientEmail: data.recipientEmail,
    accountType: data.accountType,
    role: data.role,
    loginId: data.loginId,
    password: data.password,
    portalUrl: data.portalUrl,
  });
  const text = configured.html
    .replace(/<\/(p|h1|h2|li|div)>/gi, '\n')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();

  const info = await getTransporter().sendMail({
    from: {
      name: data.companyName,
      address: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    },
    to: data.recipientEmail,
    subject: configured.subject,
    html: configured.html,
    text,
  });
  console.log(`${data.accountType} credentials email sent to ${data.recipientEmail}:`, info.messageId);
}

export async function sendCompanyRegistrationNotification(data: CompanyRegistrationData): Promise<void> {
  let adminEmail = process.env.ADMIN_EMAIL_ADDRESS?.trim();
  if (!adminEmail) {
    try {
      const platform = await queryOne<{ schema_name: string; email: string }>(
        "SELECT schema_name, email FROM companies WHERE domain = 'platform'"
      );
      adminEmail = platform?.email;
      if (platform?.schema_name) {
        const platformAdmin = await queryOne<{ email: string }>(
          `SELECT email FROM ${tenantTable(platform.schema_name, 'users')}
           WHERE role = 'PLATFORM_ADMIN' AND is_active = true
           ORDER BY created_at ASC LIMIT 1`
        );
        adminEmail = platformAdmin?.email || adminEmail;
      }
    } catch (error) {
      console.warn('Could not resolve platform administrator email from the database:', error);
    }
  }

  if (!adminEmail) {
    console.warn('No platform administrator email is configured. Skipping registration notification.');
    return;
  }

  const transporter = getTransporter();

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #2c3e50;
            border-bottom: 3px solid #3498db;
            padding-bottom: 10px;
          }
          .details {
            background-color: #ffffff;
            padding: 15px;
            margin: 15px 0;
            border-left: 4px solid #3498db;
          }
          .detail-row {
            margin: 10px 0;
          }
          .label {
            font-weight: bold;
            color: #2c3e50;
          }
          .value {
            color: #555;
          }
          .action-button {
            display: inline-block;
            background-color: #3498db;
            color: white;
            padding: 10px 20px;
            text-decoration: none;
            border-radius: 5px;
            margin-top: 15px;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>New Company Registration</h1>
          
          <p>A new company has registered for the Advanced Intern Employee Dashboard. Please review and approve the registration.</p>
          
          <div class="details">
            <div class="detail-row">
              <span class="label">Company Name:</span>
              <span class="value">${data.companyName}</span>
            </div>
            <div class="detail-row">
              <span class="label">Company Code:</span>
              <span class="value">${data.companyCode}</span>
            </div>
            <div class="detail-row">
              <span class="label">Company Domain:</span>
              <span class="value">${data.domain}</span>
            </div>
            <div class="detail-row">
              <span class="label">Company Type:</span>
              <span class="value">${data.companyType}</span>
            </div>
            <div class="detail-row">
              <span class="label">Company Email:</span>
              <span class="value">${data.companyEmail}</span>
            </div>
            <div class="detail-row">
              <span class="label">Admin Name:</span>
              <span class="value">${data.adminName}</span>
            </div>
            <div class="detail-row">
              <span class="label">Registration Time:</span>
              <span class="value">${new Date().toLocaleString()}</span>
            </div>
          </div>

          <p style="margin-top: 20px;">
            <strong>Action Required:</strong> Please log in to the admin dashboard to review the company details, verify documents, and approve or reject this registration.
          </p>

          <a href="${process.env.ADMIN_PORTAL_URL || 'http://localhost:3000'}/platform/super-admin/companies" class="action-button">
            Review Registration
          </a>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email. Contact your system administrator for support.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const configured = await renderConfiguredEmail('registration_received', {
    companyName: data.companyName,
    companyEmail: data.companyEmail,
    adminName: data.adminName,
    companyCode: data.companyCode,
    domain: data.domain,
    companyType: data.companyType,
    reviewUrl: `${process.env.ADMIN_PORTAL_URL || 'http://localhost:3000'}/platform/super-admin/companies`,
  });
  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: adminEmail,
    subject: configured.subject,
    html: configured.html,
    text: configured.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`Admin notification email sent to ${adminEmail}:`, info.messageId);
  } catch (error) {
    console.error('Error sending admin notification email:', error);
    throw error;
  }
}

export async function sendCompanyApprovalNotification(companyEmail: string, companyName: string, portalUrl: string): Promise<void> {
  const transporter = getTransporter();

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #27ae60;
            border-bottom: 3px solid #27ae60;
            padding-bottom: 10px;
          }
          .message-box {
            background-color: #d4edda;
            color: #155724;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
          }
          .action-button {
            display: inline-block;
            background-color: #27ae60;
            color: white;
            padding: 10px 20px;
            text-decoration: none;
            border-radius: 5px;
            margin-top: 15px;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Company Registration Approved ✓</h1>
          
          <div class="message-box">
            <p>Congratulations! Your company registration has been approved by the platform administrator.</p>
          </div>

          <p>You can now sign in and complete your company setup. Use your registered email and password to access your dashboard.</p>

          <a href="${portalUrl}" class="action-button">
            Go to Your Dashboard
          </a>

          <p style="margin-top: 20px; color: #7f8c8d; font-size: 14px;">
            If you have any questions or need assistance, please contact our support team.
          </p>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const configured = await renderConfiguredEmail('company_approved', { companyName, portalUrl });
  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: companyEmail,
    subject: configured.subject,
    html: configured.html,
    text: configured.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`Approval email sent to ${companyEmail}:`, info.messageId);
  } catch (error) {
    console.error('Error sending approval email:', error);
    throw error;
  }
}

export async function sendCompanyRejectionNotification(companyEmail: string, companyName: string, reason?: string): Promise<void> {
  const transporter = getTransporter();

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #e74c3c;
            border-bottom: 3px solid #e74c3c;
            padding-bottom: 10px;
          }
          .message-box {
            background-color: #f8d7da;
            color: #721c24;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Registration Decision</h1>
          
          <div class="message-box">
            <p>Your company registration for "${companyName}" has been reviewed by the platform administrator.</p>
          </div>

          <p>Unfortunately, your registration was not approved at this time.</p>
          
          ${reason ? `
            <h3>Reason for Rejection:</h3>
            <p>${reason}</p>
          ` : ''}

          <p>Please contact our support team for more information or to discuss your registration further.</p>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email. Contact our support team for assistance.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const configured = await renderConfiguredEmail('company_rejected', {
    companyName,
    reason: reason || 'No additional review notes were provided.',
  });
  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: companyEmail,
    subject: configured.subject,
    html: configured.html,
    text: configured.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`Rejection email sent to ${companyEmail}:`, info.messageId);
  } catch (error) {
    console.error('Error sending rejection email:', error);
    throw error;
  }
}

export async function sendDocumentApprovalEmail(
  companyEmail: string,
  companyName: string,
  documentName: string
): Promise<void> {
  const transporter = getTransporter();

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #27ae60;
            border-bottom: 3px solid #27ae60;
            padding-bottom: 10px;
          }
          .message-box {
            background-color: #d4edda;
            color: #155724;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
          }
          .detail-box {
            background-color: #ffffff;
            padding: 15px;
            border-left: 4px solid #27ae60;
            margin: 15px 0;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Document Approved ✓</h1>
          
          <div class="message-box">
            <p>Good news! Your document has been approved by the platform administrator.</p>
          </div>

          <div class="detail-box">
            <strong>Document Name:</strong> ${documentName}<br/>
            <strong>Company:</strong> ${companyName}<br/>
            <strong>Status:</strong> Verified
          </div>

          <p>Thank you for submitting the required documents. We are processing your registration. You will be notified once all documents are verified and your account is activated.</p>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email. Contact our support team for assistance.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const configured = await renderConfiguredEmail('document_approved', { companyEmail, companyName, documentName });
  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: companyEmail,
    subject: configured.subject,
    html: configured.html,
    text: configured.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`Document approval email sent to ${companyEmail}:`, info.messageId);
  } catch (error) {
    console.error('Error sending document approval email:', error);
    throw error;
  }
}

export async function sendDocumentRejectionEmail(
  companyEmail: string,
  companyName: string,
  documentName: string,
  reason?: string
): Promise<void> {
  const transporter = getTransporter();

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #e74c3c;
            border-bottom: 3px solid #e74c3c;
            padding-bottom: 10px;
          }
          .message-box {
            background-color: #f8d7da;
            color: #721c24;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
          }
          .detail-box {
            background-color: #ffffff;
            padding: 15px;
            border-left: 4px solid #e74c3c;
            margin: 15px 0;
          }
          .reason-box {
            background-color: #fff3cd;
            color: #856404;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
            border-left: 4px solid #ffc107;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Document Review Status</h1>
          
          <div class="message-box">
            <p>Your document has been reviewed by the platform administrator.</p>
          </div>

          <div class="detail-box">
            <strong>Document Name:</strong> ${documentName}<br/>
            <strong>Company:</strong> ${companyName}<br/>
            <strong>Status:</strong> Requires Reupload
          </div>

          ${
            reason
              ? `
            <div class="reason-box">
              <strong>Reason for Rejection:</strong><br/>
              ${reason}
            </div>
          `
              : ''
          }

          <p>Please review the feedback above and resubmit the document. If you have any questions or need clarification, please contact our support team.</p>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email. Contact our support team for assistance.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const configured = await renderConfiguredEmail('document_rejected', {
    companyName,
    documentName,
    reason: reason || 'No additional review notes were provided.',
  });
  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: companyEmail,
    subject: configured.subject,
    html: configured.html,
    text: configured.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`Document rejection email sent to ${companyEmail}:`, info.messageId);
  } catch (error) {
    console.error('Error sending document rejection email:', error);
    throw error;
  }
}

export async function sendCompanyActivationEmail(
  companyEmail: string,
  companyName: string,
  portalUrl: string
): Promise<void> {
  console.log('[EMAIL] Starting sendCompanyActivationEmail...');
  
  let transporter;
  try {
    transporter = getTransporter();
    console.log('[EMAIL] Transporter initialized successfully');
  } catch (error: any) {
    console.error('[EMAIL] Failed to initialize transporter:', error?.message);
    throw error;
  }

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #27ae60;
            border-bottom: 3px solid #27ae60;
            padding-bottom: 10px;
          }
          .message-box {
            background-color: #d4edda;
            color: #155724;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
          }
          .action-button {
            display: inline-block;
            background-color: #27ae60;
            color: white;
            padding: 10px 20px;
            text-decoration: none;
            border-radius: 5px;
            margin-top: 15px;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Company Activated ✓</h1>
          
          <div class="message-box">
            <p>Congratulations! Your company account has been activated and is now ready to use.</p>
          </div>

          <p>All required documents have been verified by the platform administrator. You can now access your company dashboard and begin managing your employees, interns, and other operations.</p>

          <a href="${portalUrl}" class="action-button">
            Access Your Dashboard
          </a>

          <p style="margin-top: 20px; color: #7f8c8d; font-size: 14px;">
            If you have any questions or need assistance, please contact our support team.
          </p>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const configured = await renderConfiguredEmail('company_activated', { companyName, portalUrl });
  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: companyEmail,
    subject: configured.subject,
    html: configured.html,
    text: configured.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
  };

  try {
    console.log('[EMAIL] Mail options prepared, attempting to send...');
    const info = await transporter.sendMail(mailOptions);
    console.log(`[EMAIL] Company activation email sent successfully`);
    console.log(`[EMAIL] Message ID: ${info.messageId}`);
  } catch (error: any) {
    console.error('[EMAIL] sendMail failed:', error?.message);
    console.error('[EMAIL] Error code:', error?.code);
    console.error('[EMAIL] Error response:', error?.response);
    throw error;
  }
}

export async function sendHierarchyPermissionRequestEmail(data: {
  companyName: string;
  companyDomain: string;
  requesterName: string;
  requesterEmail: string;
}): Promise<void> {
  const platform = await queryOne<{ schema_name: string }>(
    "SELECT schema_name FROM public.companies WHERE domain = 'platform'"
  );
  const admins = platform?.schema_name
    ? await query<{ email: string }>(
      `SELECT email FROM ${tenantTable(platform.schema_name, 'users')}
       WHERE role = 'PLATFORM_ADMIN' AND is_active = TRUE AND email IS NOT NULL`
    )
    : [];
  const recipients = [...new Set([
    process.env.ADMIN_EMAIL_ADDRESS?.trim(),
    ...admins.map((admin) => admin.email.trim()),
  ].filter((email): email is string => Boolean(email)))];
  if (recipients.length === 0) {
    throw new Error('No Platform Admin email address is configured.');
  }

  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] as string);
  const companyName = escapeHtml(data.companyName);
  const companyDomain = escapeHtml(data.companyDomain);
  const requesterName = escapeHtml(data.requesterName);
  const requesterEmail = escapeHtml(data.requesterEmail);
  const info = await getTransporter().sendMail({
    from: {
      name: 'Hierarchy Access Requests',
      address: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    },
    to: recipients,
    subject: `Hierarchy editing permission requested: ${data.companyName}`,
    text: `${data.requesterName} (${data.requesterEmail}) from ${data.companyName} (${data.companyDomain}) requested permission to manage company role hierarchies.`,
    html: `<h1>Company hierarchy access request</h1>
      <p><strong>${requesterName}</strong> (${requesterEmail}) from <strong>${companyName}</strong> (${companyDomain}) requested permission to create and manage company role hierarchies.</p>
      <p>Review and approve or reject this request in Platform Admin &gt; Roles &amp; hierarchy.</p>`,
  });
  console.log(`Hierarchy permission request email sent to Platform Admin (${info.messageId}).`);
}

export async function sendHierarchyPermissionDecisionEmail(data: {
  companyName: string;
  companyDomain: string;
  requesterName: string;
  requesterEmail: string;
  decision: 'APPROVED' | 'REJECTED';
}): Promise<void> {
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] as string);
  const approved = data.decision === 'APPROVED';
  const companyName = escapeHtml(data.companyName);
  const companyDomain = escapeHtml(data.companyDomain);
  const requesterName = escapeHtml(data.requesterName);
  const info = await getTransporter().sendMail({
    from: {
      name: 'Hierarchy Access Requests',
      address: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    },
    to: data.requesterEmail,
    subject: `Hierarchy editing request ${approved ? 'approved' : 'rejected'}: ${data.companyName}`,
    text: `Hello ${data.requesterName}, your request for ${data.companyName} (${data.companyDomain}) to manage company role hierarchies was ${approved ? 'approved' : 'rejected'} by the Platform Admin.${approved ? ' You can now open Hierarchy Studio to create and manage company hierarchies.' : ' You can contact the Platform Admin if you need more information.'}`,
    html: `<h1>Company hierarchy access ${approved ? 'approved' : 'rejected'}</h1>
      <p>Hello ${requesterName},</p>
      <p>Your request for <strong>${companyName}</strong> (${companyDomain}) to manage company role hierarchies was ${approved ? 'approved' : 'rejected'} by the Platform Admin.</p>
      ${approved
        ? '<p>You can now open Hierarchy Studio to create and manage company hierarchies. Other company employees will continue to have read-only access.</p>'
        : '<p>You can contact the Platform Admin if you need more information.</p>'}`,
  });
  console.log(`Hierarchy permission decision email sent to ${data.requesterEmail} (${info.messageId}).`);
}

export async function sendCompanyDeactivationEmail(
  companyEmail: string,
  companyName: string,
  reason?: string
): Promise<void> {
  console.log('[EMAIL] Starting sendCompanyDeactivationEmail...');
  
  let transporter;
  try {
    transporter = getTransporter();
    console.log('[EMAIL] Transporter initialized successfully');
  } catch (error: any) {
    console.error('[EMAIL] Failed to initialize transporter:', error?.message);
    throw error;
  }

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #e74c3c;
            border-bottom: 3px solid #e74c3c;
            padding-bottom: 10px;
          }
          .message-box {
            background-color: #f8d7da;
            color: #721c24;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
          }
          .reason-box {
            background-color: #fff3cd;
            color: #856404;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
            border-left: 4px solid #ffc107;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Company Deactivated</h1>
          
          <div class="message-box">
            <p>Your company account has been deactivated by the platform administrator.</p>
          </div>

          ${
            reason
              ? `
            <div class="reason-box">
              <strong>Reason for Deactivation:</strong><br/>
              ${reason}
            </div>
          `
              : ''
          }

          <p>Your company's access to the platform has been temporarily suspended. All employees will be unable to log in until your account is reactivated.</p>

          <p>If you believe this is an error or would like to discuss this decision, please contact our support team as soon as possible.</p>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email. Contact our support team for assistance.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: companyEmail,
    subject: `Company Deactivated: ${companyName}`,
    html: htmlContent,
    text: `Your company account has been deactivated. ${reason ? `Reason: ${reason}` : 'Please contact support for details.'}`,
  };

  try {
    console.log('[EMAIL] Mail options prepared, attempting to send...');
    const info = await transporter.sendMail(mailOptions);
    console.log(`[EMAIL] Company deactivation email sent successfully`);
    console.log(`[EMAIL] Message ID: ${info.messageId}`);
  } catch (error: any) {
    console.error('[EMAIL] sendMail failed:', error?.message);
    console.error('[EMAIL] Error code:', error?.code);
    console.error('[EMAIL] Error response:', error?.response);
    throw error;
  }
}

export async function sendCompanyDeletedEmail(
  companyEmail: string,
  companyName: string,
  reason?: string
): Promise<void> {
  console.log('[EMAIL] Starting sendCompanyDeletedEmail...');
  
  let transporter;
  try {
    transporter = getTransporter();
    console.log('[EMAIL] Transporter initialized successfully');
  } catch (error: any) {
    console.error('[EMAIL] Failed to initialize transporter:', error?.message);
    throw error;
  }

  const htmlContent = `
    <html>
      <head>
        <style>
          body {
            font-family: Arial, sans-serif;
            line-height: 1.6;
            color: #333;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
            border: 1px solid #ddd;
            border-radius: 5px;
          }
          h1 {
            color: #c0392b;
            border-bottom: 3px solid #c0392b;
            padding-bottom: 10px;
          }
          .message-box {
            background-color: #f8d7da;
            color: #721c24;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
          }
          .reason-box {
            background-color: #fff3cd;
            color: #856404;
            padding: 15px;
            border-radius: 5px;
            margin: 15px 0;
            border-left: 4px solid #ffc107;
          }
          .footer {
            color: #7f8c8d;
            font-size: 12px;
            margin-top: 20px;
            border-top: 1px solid #ddd;
            padding-top: 10px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Company Account Deleted</h1>
          
          <div class="message-box">
            <p>Your company account has been permanently deleted by the platform administrator.</p>
          </div>

          ${
            reason
              ? `
            <div class="reason-box">
              <strong>Reason for Deletion:</strong><br/>
              ${reason}
            </div>
          `
              : ''
          }

          <p>All company data, including employee records, documents, and historical information has been permanently removed from our system. This action cannot be undone.</p>

          <p>If you have any questions or believe this was done in error, please contact our support team immediately.</p>

          <div class="footer">
            <p>This is an automated email notification. Please do not reply to this email. Contact our support team for assistance.</p>
          </div>
        </div>
      </body>
    </html>
  `;

  const mailOptions = {
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'noreply@dashboard.com',
    to: companyEmail,
    subject: `Company Deleted: ${companyName}`,
    html: htmlContent,
    text: `Your company account has been deleted. ${reason ? `Reason: ${reason}` : 'Please contact support for details.'}`,
  };

  try {
    console.log('[EMAIL] Mail options prepared, attempting to send...');
    const info = await transporter.sendMail(mailOptions);
    console.log(`[EMAIL] Company deletion email sent successfully`);
    console.log(`[EMAIL] Message ID: ${info.messageId}`);
  } catch (error: any) {
    console.error('[EMAIL] sendMail failed:', error?.message);
    console.error('[EMAIL] Error code:', error?.code);
    console.error('[EMAIL] Error response:', error?.response);
    throw error;
  }
}

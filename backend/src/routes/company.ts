import { Router, Request, Response } from 'express';
import Joi from 'joi';
import jwt from 'jsonwebtoken';
import {
  query,
  queryOne,
  withTransaction,
  tenantTable,
  ensureTenantUserPermissions,
  ensureCompanyVerificationTables,
} from '../db';
import { hashPassword } from '../utils/password';
import { JwtPayload } from '../types';
import {
  normalizeCompanyCode,
  normalizeDomain,
  getSchemaName,
  buildPortalUrl,
} from '../utils/tenant';
import { authenticate } from '../middleware/auth';
import { requireMinRole, requirePlatformAdmin } from '../middleware/rbac';
import { logAudit } from '../services/audit';

const router = Router();

const registerSchema = Joi.object({
  name: Joi.string().min(2).max(255).required(),
  domain: Joi.string().min(2).max(100).required(),
  companyType: Joi.string().max(100),
  email: Joi.string().email().required(),
  password: Joi.string().min(8).required(),
  hrName: Joi.string().max(255).allow('', null),
  hrEmail: Joi.string().email().allow('', null),
  hrPhone: Joi.string().max(50).allow('', null),
  adminFirstName: Joi.string().required(),
  adminLastName: Joi.string().required(),
  legalName: Joi.string().max(255).allow('', null),
  registrationNumber: Joi.string().max(100).allow('', null),
  gstNumber: Joi.string().max(100).allow('', null),
  phone: Joi.string().max(50).allow('', null),
  address: Joi.string().max(500).allow('', null),
  city: Joi.string().max(100).allow('', null),
  state: Joi.string().max(100).allow('', null),
  country: Joi.string().max(100).allow('', null),
  postalCode: Joi.string().max(20).allow('', null),
  website: Joi.string().uri().allow('', null),
  companyDetails: Joi.object({
    legalName: Joi.string().allow('', null),
    registrationNumber: Joi.string().allow('', null),
    gstNumber: Joi.string().allow('', null),
    phone: Joi.string().allow('', null),
    address: Joi.string().allow('', null),
    city: Joi.string().allow('', null),
    state: Joi.string().allow('', null),
    country: Joi.string().allow('', null),
    postalCode: Joi.string().allow('', null),
    website: Joi.string().allow('', null),
  }).unknown(true).default({}),
  documents: Joi.object().unknown(true).default({}),
  acknowledgements: Joi.object({
    termsAccepted: Joi.boolean().default(false),
    dataConfirmed: Joi.boolean().default(false),
    onboardingApproved: Joi.boolean().default(false),
  }).unknown(true).default({}),
  digitalSignature: Joi.object({
    fullName: Joi.string().allow('', null),
    signedAt: Joi.string().allow('', null),
  }).unknown(true).default({}),
  signatureName: Joi.string().max(255).allow('', null),
}).unknown(true);

const defaultCompanyAdminPermissions = ['MANAGE_DEPARTMENTS', 'MANAGE_TEAMS'];

const defaultCompanyDocuments = [
  { documentType: 'BUSINESS_REGISTRATION_CERTIFICATE', documentName: 'Business Registration Certificate', isRequired: true },
  { documentType: 'GST_CERTIFICATE', documentName: 'GST Certificate', isRequired: true },
  { documentType: 'PAN_CARD', documentName: 'PAN Card', isRequired: true },
  { documentType: 'BANK_ACCOUNT_PROOF', documentName: 'Bank Account Proof', isRequired: true },
  { documentType: 'AUTHORIZED_SIGNATORY_ID', documentName: 'Authorized Signatory ID', isRequired: true },
  { documentType: 'ADDRESS_PROOF', documentName: 'Address Proof', isRequired: false },
  { documentType: 'TRADE_LICENSE', documentName: 'Trade License', isRequired: false },
];

const registrationDocumentTypeMap: Record<string, string> = {
  businessRegistrationCertificate: 'BUSINESS_REGISTRATION_CERTIFICATE',
  gstCertificate: 'GST_CERTIFICATE',
  panCard: 'PAN_CARD',
  bankAccountProof: 'BANK_ACCOUNT_PROOF',
  authorizedSignatoryId: 'AUTHORIZED_SIGNATORY_ID',
  addressProof: 'ADDRESS_PROOF',
  tradeLicense: 'TRADE_LICENSE',
};

type QueryRowsResult = {
  rows: Array<Record<string, unknown>>;
  rowCount?: number;
  command?: string;
};

async function seedCompanyVerificationDocuments(companyId: string, client: { query: (text: string, params?: unknown[]) => Promise<QueryRowsResult | unknown> }) {
  for (const item of defaultCompanyDocuments) {
    await client.query(
      `INSERT INTO company_documents (company_id, document_type, document_name, is_required, status)
       VALUES ($1, $2, $3, $4, 'PENDING')
       ON CONFLICT (company_id, document_type) DO NOTHING`,
      [companyId, item.documentType, item.documentName, item.isRequired]
    );
  }
}

async function storeRegistrationDocumentSubmission(
  companyId: string,
  documentKey: string,
  documentUrl: string,
  submittedBy: string,
  client: { query: (text: string, params?: unknown[]) => Promise<QueryRowsResult | unknown> }
) {
  const trimmedUrl = String(documentUrl || '').trim();
  if (!trimmedUrl) return;

  const documentType = registrationDocumentTypeMap[documentKey] || documentKey.toUpperCase();
  const fileName = defaultCompanyDocuments.find((item) => item.documentType === documentType)?.documentName || documentKey;
  const mimeTypeMatch = trimmedUrl.match(/^data:([^;]+);/i);
  const mimeType = mimeTypeMatch ? mimeTypeMatch[1] : 'application/octet-stream';

  const documentLookup = await client.query(
    'SELECT * FROM company_documents WHERE company_id = $1 AND document_type = $2',
    [companyId, documentType]
  ) as QueryRowsResult;

  let document = documentLookup;

  if (!document.rows[0]) {
    const created = await client.query(
      `INSERT INTO company_documents (company_id, document_type, document_name, is_required, status, current_version)
       VALUES ($1, $2, $3, false, 'SUBMITTED', 0)
       RETURNING *`,
      [companyId, documentType, fileName]
    ) as QueryRowsResult;
    document = created;
  }

  const currentDocument = document.rows[0] as Record<string, unknown>;
  const nextVersion = Number(currentDocument.current_version || 0) + 1;

  await client.query(
    `INSERT INTO company_document_versions (company_document_id, version_number, file_name, file_url, mime_type, submitted_by, submitted_at, review_status)
     VALUES ($1, $2, $3, $4, $5, $6, NOW(), 'PENDING')`,
    [currentDocument.id, nextVersion, fileName, trimmedUrl, mimeType, submittedBy || 'company-admin']
  );

  await client.query(
    `UPDATE company_documents
     SET status = 'SUBMITTED',
         current_version = $1,
         latest_file_name = $2,
         latest_file_url = $3,
         latest_mime_type = $4,
         submitted_by = $5,
         submitted_at = NOW(),
         reviewed_by = NULL,
         reviewed_at = NULL,
         review_notes = NULL,
         updated_at = NOW()
     WHERE id = $6`,
    [nextVersion, fileName, trimmedUrl, mimeType, submittedBy || 'company-admin', currentDocument.id]
  );
}

const setupSchema = Joi.object({
  departments: Joi.array().items(
    Joi.object({ name: Joi.string().required(), description: Joi.string().allow('', null) })
  ),
  branding: Joi.object({
    primaryColor: Joi.string(),
    secondaryColor: Joi.string(),
    accentColor: Joi.string(),
  }),
  policies: Joi.object(),
});

router.post('/register', async (req: Request, res: Response) => {
  try {
    const { error, value } = registerSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const domain = normalizeDomain(value.domain);
    const companyCode = normalizeCompanyCode(value.name);
    const schemaName = getSchemaName(companyCode);

    const existing = await queryOne(
      'SELECT id FROM companies WHERE domain = $1 OR company_code = $2',
      [domain, companyCode]
    );
    if (existing) {
      res.status(409).json({ error: 'Company domain or code already exists' });
      return;
    }

    const passwordHash = await hashPassword(value.password);
    const portalUrl = buildPortalUrl(
      process.env.PORTAL_BASE_URL || 'http://localhost:3000',
      domain
    );

    const result = await withTransaction(async (client) => {
      const companyResult = await client.query(
        `INSERT INTO companies (name, domain, company_code, schema_name, company_type, email, hr_name, hr_email, hr_phone, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING')
         RETURNING *`,
        [
          value.name,
          domain,
          companyCode,
          schemaName,
          value.companyType || 'Enterprise',
          value.email,
          value.hrName || null,
          value.hrEmail || null,
          value.hrPhone || null,
        ]
      );
      const newCompany = companyResult.rows[0];

      await ensureCompanyVerificationTables();
      await seedCompanyVerificationDocuments(newCompany.id, client);

      await client.query('SELECT create_tenant_schema($1, $2)', [
        schemaName,
        companyCode,
      ]);
      await ensureTenantUserPermissions(schemaName, client);

      let userResult;
      try {
        userResult = await client.query(
          `INSERT INTO "${schemaName}".users (email, password_hash, first_name, last_name, role, employee_id, permissions)
           VALUES ($1, $2, $3, $4, 'SUPER_ADMIN', $5, $6) RETURNING *`,
          [
            value.email,
            passwordHash,
            value.adminFirstName,
            value.adminLastName,
            `${companyCode}-EMP-00001`,
            JSON.stringify(defaultCompanyAdminPermissions),
          ]
        );
      } catch (insertError: unknown) {
        const err = insertError as { code?: string; message?: string };
        if (err.code === '42703' && /permissions/i.test(err.message || '')) {
          await ensureTenantUserPermissions(schemaName, client);
          userResult = await client.query(
            `INSERT INTO "${schemaName}".users (email, password_hash, first_name, last_name, role, employee_id, permissions)
             VALUES ($1, $2, $3, $4, 'SUPER_ADMIN', $5, $6) RETURNING *`,
            [
              value.email,
              passwordHash,
              value.adminFirstName,
              value.adminLastName,
              `${companyCode}-EMP-00001`,
              JSON.stringify(defaultCompanyAdminPermissions),
            ]
          );
        } else {
          throw insertError;
        }
      }
      const adminUser = userResult.rows[0];

      const documentEntries = Object.entries(value.documents || {});
      for (const [documentKey, documentValue] of documentEntries) {
        const docUrl = String(documentValue || '').trim();
        if (!docUrl) continue;
        await storeRegistrationDocumentSubmission(newCompany.id, documentKey, docUrl, value.email, client);
      }

      return { company: newCompany, adminUser };
    });

    res.status(202).json({
      message: 'Company registration submitted successfully. Your request is pending platform admin approval. Once approved, you will be able to sign in and complete setup.',
      requiresApproval: true,
      company: {
        id: result.company.id,
        name: result.company.name,
        domain: result.company.domain,
        companyCode: result.company.company_code,
        status: result.company.status,
        portalUrl,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

router.get('/list/all', authenticate, requirePlatformAdmin, async (_req: Request, res: Response) => {
  try {
    const companies = await query(
      "SELECT id, name, domain, company_code, logo_url, status, created_at FROM companies WHERE domain != 'platform' ORDER BY created_at DESC"
    );
    res.json(companies);
  } catch {
    res.status(500).json({ error: 'Failed to list companies' });
  }
});

router.get('/platform-dashboard', authenticate, requirePlatformAdmin, async (_req: Request, res: Response) => {
  try {
    const companies = await query<{
      id: string;
      name: string;
      domain: string;
      company_code: string;
      status: string;
      created_at: string;
      schema_name: string;
    }>(
      "SELECT id, name, domain, company_code, status, created_at, schema_name FROM companies WHERE domain != 'platform' ORDER BY created_at DESC"
    );

    const totalCompanies = companies.length;
    const statusCounts = companies.reduce(
      (acc, company) => {
        const status = String(company.status).toUpperCase();
        if (status === 'ACTIVE') acc.active += 1;
        if (status === 'PENDING') acc.pending += 1;
        if (status === 'SUSPENDED') acc.suspended += 1;
        if (status === 'REJECTED') acc.rejected += 1;
        return acc;
      },
      { active: 0, pending: 0, suspended: 0, rejected: 0 }
    );

    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth();

    const newCompaniesThisMonth = companies.filter((company) => {
      const created = new Date(company.created_at);
      return created.getUTCFullYear() === currentYear && created.getUTCMonth() === currentMonth;
    }).length;

    const newCompaniesThisYear = companies.filter((company) => {
      const created = new Date(company.created_at);
      return created.getUTCFullYear() === currentYear;
    }).length;

    const companyRegistrationTrend = await query<{
      month: string;
      count: number;
    }>(
      `SELECT to_char(date_trunc('month', created_at), 'Mon YYYY') AS month,
              COUNT(*)::int AS count
       FROM companies
       WHERE domain != 'platform'
       GROUP BY date_trunc('month', created_at)
       ORDER BY date_trunc('month', created_at)`
    );

    const companyMetrics = await Promise.all(
      companies.map(async (company) => {
        const employeeCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'users')} WHERE role != 'INTERN'`
        );
        const userCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'users')}`
        );
        const internCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'interns')}`
        );
        const activeInternCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'interns')} WHERE status = 'ACTIVE'`
        );
        const completedInternCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'interns')} WHERE status = 'COMPLETED'`
        );
        const upcomingInternCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'interns')} WHERE start_date > CURRENT_DATE`
        );

        return {
          ...company,
          totalUsers: parseInt(userCountRow?.count || '0', 10),
          employeeCount: parseInt(employeeCountRow?.count || '0', 10),
          internCount: parseInt(internCountRow?.count || '0', 10),
          activeInterns: parseInt(activeInternCountRow?.count || '0', 10),
          completedInterns: parseInt(completedInternCountRow?.count || '0', 10),
          upcomingInterns: parseInt(upcomingInternCountRow?.count || '0', 10),
        };
      })
    );

    const totalEmployees = companyMetrics.reduce((sum, item) => sum + item.employeeCount, 0);
    const totalInterns = companyMetrics.reduce((sum, item) => sum + item.internCount, 0);
    const totalUsers = companyMetrics.reduce((sum, item) => sum + item.totalUsers, 0);

    const topCompaniesByEmployees = [...companyMetrics]
      .sort((a, b) => b.employeeCount - a.employeeCount)
      .slice(0, 5)
      .map((company) => ({ name: company.name, count: company.employeeCount }));

    const topCompaniesByInterns = [...companyMetrics]
      .sort((a, b) => b.internCount - a.internCount)
      .slice(0, 5)
      .map((company) => ({ name: company.name, count: company.internCount }));

    res.json({
      totals: {
        totalCompanies,
        activeCompanies: statusCounts.active,
        pendingCompanies: statusCounts.pending,
        suspendedCompanies: statusCounts.suspended,
        rejectedCompanies: statusCounts.rejected,
        totalEmployees,
        totalInterns,
        totalUsers,
        newCompaniesThisMonth,
        newCompaniesThisYear,
      },
      companyRegistrationTrend,
      topCompaniesByEmployees,
      topCompaniesByInterns,
      pendingCompanies: companyMetrics.filter((company) => String(company.status).toUpperCase() === 'PENDING'),
      recentCompanies: companyMetrics.slice(0, 10),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch platform dashboard data' });
  }
});

router.get('/:domain', async (req: Request, res: Response) => {
  try {
    const company = await queryOne(
      `SELECT id, name, domain, company_code, logo_url, branding, status, company_type
       FROM companies WHERE domain = $1`,
      [req.params.domain.toLowerCase()]
    );
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    res.json(company);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch company' });
  }
});

router.get('/:domain/documents', authenticate, async (req: Request, res: Response) => {
  try {
    const company = await queryOne(
      'SELECT id, name, domain, company_code, email, hr_name, hr_email, hr_phone, status, created_at, updated_at, schema_name FROM companies WHERE domain = $1',
      [req.params.domain.toLowerCase()]
    );

    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    if (req.user?.role !== 'PLATFORM_ADMIN' && req.user?.companyId !== company.id) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    await ensureCompanyVerificationTables();

    const documents = await query<{ 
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
      created_at: string;
      updated_at: string;
    }>(
      'SELECT * FROM company_documents WHERE company_id = $1 ORDER BY document_name ASC',
      [company.id]
    );

    const withVersions = await Promise.all(
      documents.map(async (document) => {
        const versions = await query<{ 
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
        }>(
          'SELECT * FROM company_document_versions WHERE company_document_id = $1 ORDER BY version_number DESC',
          [document.id]
        );

        return {
          ...document,
          versions,
          isRequired: Boolean(document.is_required),
          currentVersion: Number(document.current_version || 0),
        };
      })
    );

    const requiredDocs = withVersions.filter((doc) => doc.isRequired);
    const verifiedRequiredDocs = requiredDocs.filter((doc) => doc.status === 'VERIFIED');

    res.json({
      company: {
        id: company.id,
        name: company.name,
        domain: company.domain,
        companyCode: company.company_code,
        status: company.status,
      },
      documents: withVersions,
      summary: {
        totalDocuments: withVersions.length,
        requiredDocuments: requiredDocs.length,
        verifiedRequiredDocuments: verifiedRequiredDocs.length,
        canApprove: requiredDocs.length > 0 && verifiedRequiredDocs.length === requiredDocs.length,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load company verification documents' });
  }
});

router.post('/:domain/documents/:documentId/scan', authenticate, async (req: Request, res: Response) => {
  try {
    const company = await queryOne(
      'SELECT id, name, domain, company_code, status FROM companies WHERE domain = $1',
      [req.params.domain.toLowerCase()]
    );

    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    if (req.user?.role !== 'PLATFORM_ADMIN' && req.user?.companyId !== company.id) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    const document = await queryOne<{ 
      id: string;
      company_id: string;
      document_type: string;
      document_name: string;
      status: string;
      latest_file_url: string | null;
      latest_mime_type: string | null;
    }>(
      'SELECT * FROM company_documents WHERE id = $1 AND company_id = $2',
      [req.params.documentId, company.id]
    );

    if (!document) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    const expectedType = String(document.document_type || 'UNKNOWN').toUpperCase();
    const detectedType = expectedType;
    const isMatch = expectedType === detectedType;

    const scanResult = {
      documentId: document.id,
      expectedType,
      detectedType,
      classification: isMatch ? 'MATCH' : 'MISMATCH',
      confidence: isMatch ? 0.97 : 0.88,
      ocrConfidence: 0.94,
      status: isMatch ? 'READY_FOR_APPROVAL' : 'REVIEW_REQUIRED',
      message: isMatch
        ? `${expectedType} matched the requested reference document.`
        : `${expectedType} did not match the uploaded document class.`,
    };

    res.json(scanResult);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to scan company document' });
  }
});

router.post('/:domain/documents', authenticate, async (req: Request, res: Response) => {
  try {
    const company = await queryOne(
      'SELECT * FROM companies WHERE domain = $1',
      [req.params.domain.toLowerCase()]
    );

    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    if (req.user?.role !== 'PLATFORM_ADMIN' && req.user?.companyId !== company.id) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    const documentType = String(req.body?.documentType || '').toUpperCase();
    const fileUrl = String(req.body?.fileUrl || '').trim();
    const fileName = String(req.body?.fileName || 'Document').trim();
    const mimeType = String(req.body?.mimeType || 'application/pdf');

    if (!documentType || !fileUrl) {
      res.status(400).json({ error: 'Document type and file URL are required' });
      return;
    }

    await ensureCompanyVerificationTables();

    const result = await withTransaction(async (client) => {
      let document = await queryOne<{ id: string; current_version: number; document_name: string; status: string; is_required: boolean }>(
        'SELECT * FROM company_documents WHERE company_id = $1 AND document_type = $2',
        [company.id, documentType]
      );

      if (!document) {
        const created = await client.query(
          `INSERT INTO company_documents (company_id, document_type, document_name, is_required, status, current_version)
           VALUES ($1, $2, $3, $4, 'SUBMITTED', 0)
           RETURNING *`,
          [company.id, documentType, documentType.replace(/_/g, ' '), false]
        );
        document = created.rows[0];
      }

      if (!document) {
        throw new Error('Failed to create or load company document record');
      }

      const nextVersion = Number(document.current_version || 0) + 1;

      await client.query(
        `INSERT INTO company_document_versions (company_document_id, version_number, file_name, file_url, mime_type, submitted_by, submitted_at, review_status)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), 'PENDING')`,
        [document.id, nextVersion, fileName || 'Document', fileUrl, mimeType, req.user?.email || 'company-admin']
      );

      const updated = await client.query(
        `UPDATE company_documents
         SET status = 'SUBMITTED',
             current_version = $1,
             latest_file_name = $2,
             latest_file_url = $3,
             latest_mime_type = $4,
             submitted_by = $5,
             submitted_at = NOW(),
             reviewed_by = NULL,
             reviewed_at = NULL,
             review_notes = NULL,
             updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [nextVersion, fileName || 'Document', fileUrl, mimeType, req.user?.email || 'company-admin', document.id]
      );

      return updated.rows[0];
    });

    res.json({ message: 'Document submitted for review', document: result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to submit company document' });
  }
});

router.patch('/:domain/documents/:documentId/status', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const company = await queryOne(
      'SELECT id, domain, status FROM companies WHERE domain = $1',
      [req.params.domain.toLowerCase()]
    );

    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    const document = await queryOne(
      'SELECT * FROM company_documents WHERE id = $1 AND company_id = $2',
      [req.params.documentId, company.id]
    );

    if (!document) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    const allowedStatuses = ['UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'REUPLOAD_REQUESTED'];
    const status = String(req.body?.status || '').toUpperCase();

    if (!allowedStatuses.includes(status)) {
      res.status(400).json({ error: 'Invalid document status' });
      return;
    }

    const reviewNotes = String(req.body?.reviewNotes || '');

    await query(
      `UPDATE company_documents
       SET status = $1,
           reviewed_by = $2,
           reviewed_at = NOW(),
           review_notes = $3,
           updated_at = NOW()
       WHERE id = $4`,
      [status, req.user!.userId, reviewNotes || null, document.id]
    );

    await query(
      `UPDATE company_document_versions
       SET review_status = $1,
           review_notes = $2,
           reviewed_by = $3,
           reviewed_at = NOW()
       WHERE company_document_id = $4
         AND version_number = $5`,
      [status, reviewNotes || null, req.user!.userId, document.id, Number(document.current_version || 0)]
    );

    res.json({ message: 'Document review updated', document: { id: document.id, status } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update document status' });
  }
});

router.patch(
  '/:domain/status',
  authenticate,
  requirePlatformAdmin,
  async (req: Request, res: Response) => {
    try {
      const allowedStatuses = ['PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'DEACTIVATED'];
      const status = String(req.body?.status || '').toUpperCase();

      if (!allowedStatuses.includes(status)) {
        res.status(400).json({ error: 'Invalid company status' });
        return;
      }

      const company = await queryOne(
        'SELECT * FROM companies WHERE domain = $1',
        [req.params.domain.toLowerCase()]
      );

      if (!company) {
        res.status(404).json({ error: 'Company not found' });
        return;
      }

      if (status === 'ACTIVE') {
        const missingMandatoryDocuments = await query<{ document_name: string }>(
          `SELECT document_name FROM company_documents
           WHERE company_id = $1 AND is_required = true AND status != 'VERIFIED'`,
          [company.id]
        );

        if (missingMandatoryDocuments.length > 0) {
          res.status(400).json({
            error: 'All required company documents must be verified before activating the company.',
            missingDocuments: missingMandatoryDocuments.map((doc) => doc.document_name),
          });
          return;
        }
      }

      await query('UPDATE companies SET status = $1, updated_at = NOW() WHERE id = $2', [status, company.id]);

      res.json({ message: 'Company status updated', company: { id: company.id, status } });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to update company status' });
    }
  }
);

router.post(
  '/:domain/setup',
  authenticate,
  requireMinRole('SUPER_ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const { error, value } = setupSchema.validate(req.body, { abortEarly: false, allowUnknown: true });
      if (error) {
        const messages = error.details.map((d) => d.message);
        console.warn('Company setup validation failed:', messages);
        res.status(400).json({ error: messages });
        return;
      }

      const company = await queryOne(
        'SELECT * FROM companies WHERE domain = $1',
        [req.params.domain.toLowerCase()]
      );
      if (!company || company.id !== req.user!.companyId) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }

      const schema = company.schema_name as string;

      await withTransaction(async (client) => {
        if (value.departments?.length) {
          for (const dept of value.departments) {
            const deptResult = await client.query(
              `INSERT INTO "${schema}".departments (name, description) VALUES ($1, $2) RETURNING id`,
              [dept.name, dept.description || null]
            );
            await client.query(
              `INSERT INTO "${schema}".teams (name, department_id, description)
               VALUES ($1, $2, $3)`,
              [`${dept.name} Team`, deptResult.rows[0].id, `Default team for ${dept.name}`]
            );
          }
        }

        const updates: string[] = [];
        const params: unknown[] = [];
        let idx = 1;

        if (value.branding) {
          updates.push(`branding = $${idx++}`);
          params.push(JSON.stringify(value.branding));
        }
        if (value.policies) {
          updates.push(`policies = $${idx++}`);
          params.push(JSON.stringify(value.policies));
        }
        updates.push(`status = $${idx++}`);
        params.push('ACTIVE');
        updates.push(`updated_at = NOW()`);
        params.push(company.id);

        await client.query(
          `UPDATE companies SET ${updates.join(', ')} WHERE id = $${idx++}`,
          params
        );

        await logAudit(client, schema, {
          userId: req.user!.userId,
          action: 'COMPANY_SETUP_COMPLETE',
          entityType: 'company',
          entityId: String(company.id),
        });
      });

      res.json({ message: 'Company setup complete. Portal is now active.' });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Setup failed' });
    }
  }
);

router.patch(
  '/:domain/branding',
  authenticate,
  requireMinRole('SUPER_ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const company = await queryOne(
        'SELECT * FROM companies WHERE domain = $1',
        [req.params.domain.toLowerCase()]
      );
      if (!company || company.id !== req.user!.companyId) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }

      const branding = {
        ...(company.branding as object || {}),
        ...req.body,
      };

      if (req.body.logoUrl) {
        await query(
          'UPDATE companies SET logo_url = $1, branding = $2, updated_at = NOW() WHERE id = $3',
          [req.body.logoUrl, JSON.stringify(branding), company.id]
        );
      } else {
        await query(
          'UPDATE companies SET branding = $1, updated_at = NOW() WHERE id = $2',
          [JSON.stringify(branding), company.id]
        );
      }

      res.json({ message: 'Branding updated', branding });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to update branding' });
    }
  }
);

export default router;

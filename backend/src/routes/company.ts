import { Router, Request, Response } from 'express';
import Joi from 'joi';
import jwt from 'jsonwebtoken';
import {
  query,
  queryOne,
  withTransaction,
  tenantTable,
  ensureTenantLeaveTables,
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
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRole, requirePlatformAdmin, requireRoleOrPermission, requireSameTenant } from '../middleware/rbac';
import { logAudit } from '../services/audit';
import { deleteRedisKey, getOrSetRedisJson } from '../redis';
import {
  sendCompanyRegistrationNotification,
  sendCompanyApprovalNotification,
  sendCompanyRejectionNotification,
  sendDocumentApprovalEmail,
  sendDocumentRejectionEmail,
  sendCompanyActivationEmail,
  sendCompanyDeactivationEmail,
  sendCompanyDeletedEmail,
} from '../utils/email';
import {
  DocumentVerificationAgentError,
  scanCompanyDocumentWithGemini,
} from '../services/documentVerificationAgent';
import {
  getCompanySecuritySettings,
} from '../services/securitySettings';

const router = Router();

async function ensureLocationTables() {
  await query(`
    CREATE TABLE IF NOT EXISTS countries (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), name VARCHAR(100) NOT NULL UNIQUE, code VARCHAR(3)
    );
    ALTER TABLE countries ADD COLUMN IF NOT EXISTS code VARCHAR(3);
    CREATE TABLE IF NOT EXISTS states (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), country_id UUID NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL, UNIQUE(country_id, name)
    );
    CREATE TABLE IF NOT EXISTS cities (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), state_id UUID NOT NULL REFERENCES states(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL, UNIQUE(state_id, name)
    );
    CREATE TABLE IF NOT EXISTS postal_codes (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), city_id UUID NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
      code VARCHAR(20) NOT NULL, UNIQUE(city_id, code)
    );
    INSERT INTO countries (name, code) VALUES ('India', 'IN') ON CONFLICT (name) DO NOTHING;
    INSERT INTO states (country_id, name) SELECT id, 'Haryana' FROM countries WHERE name = 'India' ON CONFLICT (country_id, name) DO NOTHING;
    INSERT INTO cities (state_id, name) SELECT id, 'Gurugram' FROM states WHERE name = 'Haryana' ON CONFLICT (state_id, name) DO NOTHING;
    INSERT INTO postal_codes (city_id, code) SELECT id, '122001' FROM cities WHERE name = 'Gurugram' ON CONFLICT (city_id, code) DO NOTHING;
  `);
}

router.get('/locations/countries', async (_req, res) => {
  try {
    const countries = await getOrSetRedisJson('company:locations:countries', async () => {
      await ensureLocationTables();
      return query('SELECT id, name, code FROM countries ORDER BY name');
    }, 3600);
    res.json(countries);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load countries' });
  }
});

router.get('/locations/states/:countryId', async (req, res) => {
  try {
    const states = await getOrSetRedisJson(`company:locations:states:${req.params.countryId}`, async () => {
      await ensureLocationTables();
      return query('SELECT id, name FROM states WHERE country_id = $1 ORDER BY name', [req.params.countryId]);
    }, 3600);
    res.json(states);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load states' });
  }
});

router.get('/locations/cities/:stateId', async (req, res) => {
  try {
    const cities = await getOrSetRedisJson(`company:locations:cities:${req.params.stateId}`, async () => {
      await ensureLocationTables();
      return query('SELECT id, name FROM cities WHERE state_id = $1 ORDER BY name', [req.params.stateId]);
    }, 3600);
    res.json(cities);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load cities' });
  }
});

router.get('/locations/postal-codes/:cityId', async (req, res) => {
  try {
    const postalCodes = await getOrSetRedisJson(`company:locations:postal-codes:${req.params.cityId}`, async () => {
      await ensureLocationTables();
      return query('SELECT id, code FROM postal_codes WHERE city_id = $1 ORDER BY code', [req.params.cityId]);
    }, 3600);
    res.json(postalCodes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load postal codes' });
  }
});

const registrationIndustries = [
  'Information Technology',
  'Finance and Banking',
  'Healthcare',
  'Education',
  'Manufacturing',
  'Retail and E-commerce',
  'Professional Services',
  'Logistics and Transportation',
  'Construction and Real Estate',
  'Government and Public Sector',
  'Other',
];
const registrationEmployeeRanges = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'];

const registerSchema = Joi.object({
  name: Joi.string().min(2).max(255).required(),
  domain: Joi.string().min(2).max(100).required(),
  companyType: Joi.string().max(100).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(8).required(),
  hrName: Joi.string().max(255).allow('', null),
  hrEmail: Joi.string().email().allow('', null),
  hrPhone: Joi.string().max(50).allow('', null),
  adminFirstName: Joi.string().required(),
  adminLastName: Joi.string().required(),
  legalName: Joi.string().trim().min(2).max(255).required(),
  registrationNumber: Joi.string().trim().min(2).max(100).required(),
  industry: Joi.string().valid(...registrationIndustries).required(),
  employeeCountRange: Joi.string().valid(...registrationEmployeeRanges).required(),
  yearFounded: Joi.number().integer().min(1800).max(new Date().getFullYear()).required(),
  businessDescription: Joi.string().trim().min(30).max(1500).required(),
  gstNumber: Joi.string().max(100).allow('', null),
  phone: Joi.string().trim().pattern(/^[+()\d\s.-]{7,25}$/).required(),
  address: Joi.string().trim().min(5).max(500).required(),
  city: Joi.string().trim().min(2).max(100).required(),
  state: Joi.string().trim().min(2).max(100).required(),
  country: Joi.string().trim().min(2).max(100).required(),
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
  documents: Joi.object({
    businessRegistrationCertificate: Joi.string().min(1).required(),
    gstCertificate: Joi.string().min(1).required(),
    panCard: Joi.string().min(1).required(),
    bankAccountProof: Joi.string().min(1).required(),
    authorizedSignatoryId: Joi.string().min(1).required(),
    addressProof: Joi.string().allow('', null),
    tradeLicense: Joi.string().allow('', null),
  }).unknown(true).required(),
  acknowledgements: Joi.object({
    termsAccepted: Joi.boolean().valid(true).required(),
    dataConfirmed: Joi.boolean().valid(true).required(),
    onboardingApproved: Joi.boolean().valid(true).required(),
  }).unknown(true).required(),
  digitalSignature: Joi.object({
    fullName: Joi.string().allow('', null),
    signedAt: Joi.string().allow('', null),
  }).unknown(true).default({}),
  signatureName: Joi.string().trim().min(2).max(255).required(),
}).unknown(true);

const defaultCompanyAdminPermissions = [
  'MANAGE_USERS',
  'MANAGE_DEPARTMENTS',
  'MANAGE_TEAMS',
  'MANAGE_INTERNS',
  'MANAGE_TASKS',
  'MANAGE_CERTIFICATE_TEMPLATES',
  'ISSUE_CERTIFICATES',
  'APPROVE_ATTENDANCE',
  'VIEW_REPORTS',
  'CONDUCT_ONLINE_SESSION',
  'CREATE_ONLINE_SESSION',
  'SCHEDULE_ONLINE_SESSION',
  'VIEW_ONLINE_SESSION',
  'EDIT_ONLINE_SESSION',
  'CANCEL_ONLINE_SESSION',
  'START_ONLINE_SESSION',
  'JOIN_ONLINE_SESSION',
  'MANAGE_ONLINE_SESSION_PARTICIPANTS',
  'MANAGE_COMPANY_SETTINGS',
];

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

    await ensureCompanyVerificationTables();
    const result = await withTransaction(async (client) => {
      const companyResult = await client.query(
        `INSERT INTO companies (name, domain, company_code, schema_name, company_type, email, hr_name, hr_email, hr_phone, registration_details, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, 'PENDING')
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
          JSON.stringify({
            legalName: value.legalName,
            registrationNumber: value.registrationNumber,
            industry: value.industry,
            employeeCountRange: value.employeeCountRange,
            yearFounded: value.yearFounded,
            businessDescription: value.businessDescription,
            gstNumber: value.gstNumber || null,
            phone: value.phone,
            address: value.address,
            city: value.city,
            state: value.state,
            country: value.country,
            postalCode: value.postalCode || null,
            website: value.website || null,
          }),
        ]
      );
      const newCompany = companyResult.rows[0];

      await seedCompanyVerificationDocuments(newCompany.id, client);

      await client.query('SELECT create_tenant_schema($1, $2)', [
        schemaName,
        companyCode,
      ]);
      await ensureTenantUserPermissions(schemaName, client);
      await ensureTenantLeaveTables(schemaName, client);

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

    // Send email notification to admin about new registration
    try {
      await sendCompanyRegistrationNotification({
        companyName: value.name,
        companyEmail: value.email,
        adminName: value.adminFirstName + ' ' + value.adminLastName,
        companyCode: companyCode,
        domain: domain,
        companyType: value.companyType || 'Enterprise',
      });
    } catch (emailError) {
      console.error('Failed to send admin notification email:', emailError);
      // Don't fail the registration if email fails
    }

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

// Update company status by domain (used by frontend platform admin)
router.patch('/:domain/status', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const domain = req.params.domain.toLowerCase();
    const { status } = req.body as { status?: string };
    if (!status) {
      res.status(400).json({ error: 'Missing status' });
      return;
    }

    const result = await withTransaction(async (client) => {
      const company = (await client.query('SELECT id, name, email, schema_name, company_code, status FROM companies WHERE domain = $1', [domain])).rows[0];
      if (!company) return { notFound: true } as any;

      const upper = String(status).toUpperCase();
      if (upper === 'ACTIVE') {
        await client.query('SELECT create_tenant_schema($1, $2)', [company.schema_name, company.company_code]);
        await ensureTenantUserPermissions(company.schema_name, client);
        try {
          await client.query(`UPDATE "${company.schema_name}".users SET is_active = true`);
          console.log(`[COMPANY_STATUS] Reactivated all users for company: ${company.schema_name}`);
        } catch (e) {
          console.warn(`[COMPANY_STATUS] Could not reactivate users for company: ${company.schema_name}`);
        }
      }
      if (upper === 'SUSPENDED') {
        try { await client.query(`UPDATE "${company.schema_name}".users SET is_active = false`); } catch (e) { }
      }

      const updated = await client.query('UPDATE companies SET status = $1, updated_at = NOW() WHERE domain = $2 RETURNING *', [upper, domain]);
      return { company: updated.rows[0], previousStatus: company.status };
    });

    if ((result as any).notFound) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    await deleteRedisKey('auth:active-companies');
    const updatedCompany = (result as any).company;
    await deleteRedisKey(`company:public:${domain}`);
    const previousStatus = String((result as any).previousStatus || '').toUpperCase();
    if (updatedCompany?.email && previousStatus !== status) {
      try {
        if (status === 'ACTIVE' && previousStatus === 'PENDING') {
          const portalUrl = buildPortalUrl(process.env.ADMIN_PORTAL_URL || 'http://localhost:3000', domain);
          await sendCompanyApprovalNotification(updatedCompany.email, updatedCompany.name, portalUrl);
        } else if (status === 'REJECTED' && previousStatus === 'PENDING') {
          await sendCompanyRejectionNotification(
            updatedCompany.email,
            updatedCompany.name,
            String(req.body?.reason || '').trim() || undefined
          );
        }
      } catch (emailError) {
        console.error('Error sending company status email:', emailError);
      }
    }
    res.json({ message: 'Status updated', company: updatedCompany });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update status' });
  }
});

// Public: list company type options for registration
router.get('/types', async (_req: Request, res: Response) => {
  try {
    const types = await getOrSetRedisJson(
      'company:types',
      () => query<{ id: string; name: string }>('SELECT id, name FROM company_types ORDER BY name'),
      3600
    );
    res.json(types);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load company types' });
  }
});

router.get('/:domain', async (req: Request, res: Response) => {
  try {
    const domain = req.params.domain.toLowerCase();
    const company = await getOrSetRedisJson(
      `company:public:${domain}`,
      () => queryOne(
        `SELECT id, name, domain, company_code, logo_url, branding, status, company_type
         FROM companies WHERE domain = $1`,
        [domain]
      ),
      60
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
    await ensureCompanyVerificationTables();
    const company = await queryOne<{
      id: string;
      name: string;
      domain: string;
      company_code: string;
      email: string;
      company_type: string | null;
      hr_name: string | null;
      hr_email: string | null;
      hr_phone: string | null;
      registration_details: Record<string, unknown> | null;
      status: string;
    }>(
      'SELECT id, name, domain, company_code, email, company_type, hr_name, hr_email, hr_phone, registration_details, status FROM companies WHERE domain = $1',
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
        email: company.email,
        companyType: company.company_type,
        hrName: company.hr_name,
        hrEmail: company.hr_email,
        hrPhone: company.hr_phone,
        registrationDetails: company.registration_details || {},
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

router.post('/:id/activate', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = req.params.id;
    let companyData: any = null;

    const result = await withTransaction(async (client) => {
      const company = (await client.query('SELECT id, name, domain, company_code, schema_name, status, email FROM companies WHERE id = $1', [companyId])).rows[0];
      if (!company) {
        return { notFound: true } as any;
      }

      // Store company data for email sending
      companyData = company;

      // ensure tenant schema exists and permissions
      await client.query('SELECT create_tenant_schema($1, $2)', [company.schema_name, company.company_code]);
      await ensureTenantUserPermissions(company.schema_name, client);

      // Reactivate all users when company is activated so they can login again
      try {
        await client.query(`UPDATE "${company.schema_name}".users SET is_active = true`);
        console.log(`[ACTIVATION] Reactivated all users for company: ${company.name}`);
      } catch (e) {
        console.warn(`[ACTIVATION] Could not reactivate users - tenant schema may not exist yet`);
      }

      const updated = await client.query('UPDATE companies SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *', ['ACTIVE', companyId]);
      return { company: updated.rows[0] };
    });

    if ((result as any).notFound) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    await deleteRedisKey('auth:active-companies');

    const company = (result as any).company;

    if (companyData?.domain) await deleteRedisKey(`company:public:${companyData.domain}`);

    // Send activation email using the company data fetched before transaction
    if (companyData && companyData.email) {
      try {
        const baseUrl = process.env.ADMIN_PORTAL_URL || 'http://localhost:3000';
        const portalUrl = buildPortalUrl(baseUrl, companyData.domain);
        
        console.log(`\n========== ACTIVATION EMAIL ==========`);
        console.log(`To: ${companyData.email}`);
        console.log(`Company: ${companyData.name}`);
        console.log(`Domain: ${companyData.domain}`);
        console.log(`Base URL: ${baseUrl}`);
        console.log(`Portal URL: ${portalUrl}`);
        console.log(`Email Service: ${process.env.EMAIL_SERVICE || 'gmail'}`);
        console.log(`Email User: ${process.env.EMAIL_USER}`);
        console.log('Attempting to send email...\n');
        
        await sendCompanyActivationEmail(companyData.email, companyData.name, portalUrl);
        console.log(`✅ Activation email sent successfully to ${companyData.email}\n`);
      } catch (emailError: any) {
        console.error(`\n❌ ERROR SENDING ACTIVATION EMAIL`);
        console.error(`Email: ${companyData.email}`);
        console.error(`Error Message:`, emailError?.message);
        console.error(`Error Details:`, emailError);
        console.error(`Full Stack:`, emailError?.stack);
        console.error('');
        // Don't fail the request if email fails
      }
    } else {
      console.warn(`⚠️  Company email not available`);
      console.warn(`Company Data:`, companyData);
    }

    res.json({ message: 'Company activated', company });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to activate company' });
  }
});

router.post('/:id/deactivate', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = req.params.id;
    const reason = String(req.body?.reason || '').trim();
    let companyData: any = null;

    const result = await withTransaction(async (client) => {
      const company = (await client.query('SELECT id, name, domain, company_code, schema_name, status, email FROM companies WHERE id = $1', [companyId])).rows[0];
      if (!company) {
        return { notFound: true } as any;
      }

      // Store company data for email sending
      companyData = company;

      // mark tenant users inactive to prevent sign-in
      try {
        await client.query(`UPDATE "${company.schema_name}".users SET is_active = false`);
      } catch (e) {
        // if tenant schema or users table doesn't exist, ignore
      }

      const updated = await client.query('UPDATE companies SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *', ['SUSPENDED', companyId]);
      return { company: updated.rows[0] };
    });

    if ((result as any).notFound) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    await deleteRedisKey('auth:active-companies');

    const company = (result as any).company;

    if (companyData?.domain) await deleteRedisKey(`company:public:${companyData.domain}`);

    // Send deactivation email using company data fetched before transaction
    if (companyData && companyData.email) {
      try {
        console.log(`\n========== DEACTIVATION EMAIL ==========`);
        console.log(`To: ${companyData.email}`);
        console.log(`Company: ${companyData.name}`);
        console.log(`Reason: ${reason || 'None provided'}`);
        console.log('Attempting to send email...\n');
        
        await sendCompanyDeactivationEmail(companyData.email, companyData.name, reason || undefined);
        console.log(`✅ Deactivation email sent successfully to ${companyData.email}\n`);
      } catch (emailError: any) {
        console.error(`\n❌ ERROR SENDING DEACTIVATION EMAIL`);
        console.error(`Email: ${companyData.email}`);
        console.error(`Error Message:`, emailError?.message);
        console.error(`Error Details:`, emailError);
        console.error(`Full Stack:`, emailError?.stack);
        console.error('');
        // Don't fail the request if email fails
      }
    } else {
      console.warn(`⚠️  Company email not available for deactivation`);
      console.warn(`Company Data:`, companyData);
    }

    res.json({ message: 'Company deactivated', company });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to deactivate company' });
  }
});

router.delete('/:id', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = req.params.id;
    const reason = String(req.body?.reason || '').trim();

    let companyData: any = null;

    await withTransaction(async (client) => {
      const companyRow = (await client.query('SELECT id, name, domain, company_code, schema_name, email FROM companies WHERE id = $1', [companyId])).rows[0];
      if (!companyRow) {
        throw Object.assign(new Error('Company not found'), { code: 'NOT_FOUND' });
      }

      companyData = companyRow;
      const schemaName = companyRow.schema_name;

      // drop tenant schema and all its objects
      try {
        await client.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      } catch (e) {
        // ignore errors dropping schema
      }

      // remove company record (will cascade to company_documents etc.)
      await client.query('DELETE FROM companies WHERE id = $1', [companyId]);
    });

    // Send deletion email after successful deletion
    if (companyData && companyData.email) {
      try {
        console.log(`\n========== DELETION EMAIL ==========`);
        console.log(`To: ${companyData.email}`);
        console.log(`Company: ${companyData.name}`);
        console.log(`Reason: ${reason || 'None provided'}`);
        console.log('Attempting to send email...\n');
        
        await sendCompanyDeletedEmail(companyData.email, companyData.name, reason || undefined);
        console.log(`✅ Deletion email sent successfully to ${companyData.email}\n`);
      } catch (emailError: any) {
        console.error(`\n❌ ERROR SENDING DELETION EMAIL`);
        console.error(`Email: ${companyData.email}`);
        console.error(`Error Message:`, emailError?.message);
        console.error(`Error Details:`, emailError);
        console.error(`Full Stack:`, emailError?.stack);
        console.error('');
        // Don't fail the request if email fails
      }
    } else {
      console.warn(`⚠️  Company email not available for deletion`);
      console.warn(`Company Data:`, companyData);
    }

    res.json({ message: 'Company and all tenant data deleted' });
  } catch (err: any) {
    console.error(err);
    if (err && err.code === 'NOT_FOUND') {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    res.status(500).json({ error: 'Failed to delete company' });
  }
});

/* ================================================================
   DOCUMENT CLASSIFICATION ENGINE
   Multi-signal rule-based classifier.
   Signals: OCR keywords · structural patterns · visual indicators · image quality
   Each signal produces a 0-1 score; weighted average → final confidence.
================================================================ */

/** Keywords and patterns that strongly identify each document type */
const DOC_SIGNATURES: Record<string, {
  keywords: string[];
  patterns: RegExp[];
  antiKeywords: string[];    // presence of these lowers score for this type
  aliases: string[];         // alternate display names
}> = {
  PAN_CARD: {
    keywords: ['permanent account number', 'income tax department', 'pan', 'govt. of india',
                'government of india', 'आयकर विभाग', 'स्थायी खाता संख्या'],
    patterns: [/[A-Z]{5}[0-9]{4}[A-Z]/],   // PAN number format
    antiKeywords: ['aadhaar', 'gstin', 'udyam', 'cin', 'llpin'],
    aliases: ['PAN Card', 'Permanent Account Number'],
  },
  GST_CERTIFICATE: {
    keywords: ['gstin', 'goods and services tax', 'gst registration', 'taxpayer',
                'central tax', 'state tax', 'integrated tax', 'वस्तु एवं सेवा कर'],
    patterns: [/[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]/],  // GSTIN format
    antiKeywords: ['permanent account number', 'aadhaar', 'udyam'],
    aliases: ['GST Certificate', 'GST Registration Certificate'],
  },
  BUSINESS_REGISTRATION_CERTIFICATE: {
    keywords: ['certificate of incorporation', 'companies act', 'registrar of companies',
                'corporate identity number', 'cin', 'llpin', 'ministry of corporate affairs',
                'mca', 'registered office', 'director identification'],
    patterns: [/[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}/],   // CIN format
    antiKeywords: ['gstin', 'aadhaar', 'pan'],
    aliases: ['Certificate of Incorporation', 'Business Registration Certificate'],
  },
  BANK_ACCOUNT_PROOF: {
    keywords: ['account number', 'ifsc', 'micr', 'branch', 'bank statement',
                'cancelled cheque', 'savings account', 'current account',
                'account holder', 'passbook', 'swift'],
    patterns: [/IFSC\s*:?\s*[A-Z]{4}0[A-Z0-9]{6}/i, /[0-9]{9,18}/],
    antiKeywords: ['gstin', 'aadhaar', 'pan', 'cin'],
    aliases: ['Bank Account Proof', 'Bank Statement', 'Cancelled Cheque'],
  },
  AUTHORIZED_SIGNATORY_ID: {
    keywords: ['aadhaar', 'voter id', 'passport', 'driving licence', 'uidai',
                'election commission', 'unique identification', 'आधार',
                'date of birth', 'dob', 'nationality', 'valid upto'],
    patterns: [/[0-9]{4}\s[0-9]{4}\s[0-9]{4}/, /[A-Z]{1}[0-9]{7}/],  // Aadhaar / Passport
    antiKeywords: ['gstin', 'cin', 'llpin'],
    aliases: ['Aadhaar Card', 'Voter ID', 'Passport', 'Driving Licence', 'Identity Proof'],
  },
  ADDRESS_PROOF: {
    keywords: ['address', 'residence', 'utility bill', 'electricity bill', 'water bill',
                'telephone bill', 'rental agreement', 'lease deed', 'property tax',
                'municipal', 'pincode', 'pin code'],
    patterns: [/[1-9][0-9]{5}/],  // PIN code
    antiKeywords: ['gstin', 'cin', 'pan'],
    aliases: ['Address Proof', 'Utility Bill', 'Rental Agreement'],
  },
  TRADE_LICENSE: {
    keywords: ['trade licence', 'trade license', 'shop and establishment',
                'municipal corporation', 'shops act', 'business licence',
                'local body', 'gram panchayat', 'nagar palika'],
    patterns: [],
    antiKeywords: ['gstin', 'aadhaar', 'pan', 'cin'],
    aliases: ['Trade License', 'Shop & Establishment Certificate'],
  },
};

/** Quality signals extracted from file URL / MIME heuristics */
function assessFileQuality(fileUrl: string | null, mimeType: string | null): {
  fileValid: boolean;
  mimeType: string;
  isDataUri: boolean;
  isPdf: boolean;
  isImage: boolean;
  estimatedQuality: number;   // 0-1
  qualityWarnings: string[];
} {
  const warnings: string[] = [];
  if (!fileUrl) {
    return { fileValid: false, mimeType: 'unknown', isDataUri: false, isPdf: false, isImage: false, estimatedQuality: 0, qualityWarnings: ['No file uploaded'] };
  }

  const isDataUri = fileUrl.startsWith('data:');
  const detectedMime = mimeType ||
    (fileUrl.match(/^data:([^;]+);/) ? fileUrl.match(/^data:([^;]+);/)![1] : null) ||
    (fileUrl.match(/\.(pdf)(\?|$)/i) ? 'application/pdf' : null) ||
    (fileUrl.match(/\.(png)(\?|$)/i) ? 'image/png' : null) ||
    (fileUrl.match(/\.(jpe?g)(\?|$)/i) ? 'image/jpeg' : null) ||
    (fileUrl.match(/\.(webp)(\?|$)/i) ? 'image/webp' : null) ||
    'application/octet-stream';

  const isPdf  = detectedMime.includes('pdf');
  const isImage = detectedMime.startsWith('image/');

  let quality = 0.85;  // baseline for a properly uploaded file

  if (isDataUri) {
    const dataLen = fileUrl.length;
    // Very short data URIs → likely low-res or corrupt
    if (dataLen < 5000)  { quality -= 0.35; warnings.push('File appears very small — may be low resolution'); }
    else if (dataLen < 20000) { quality -= 0.15; warnings.push('File is small — verify scan quality'); }
  }

  if (!isPdf && !isImage) {
    quality -= 0.2;
    warnings.push('Unsupported file type — PDF or image recommended');
  }

  if (isImage && detectedMime === 'image/jpeg') {
    // JPEG can have quality loss; slight penalty
    quality -= 0.05;
  }

  quality = Math.max(0, Math.min(1, quality));

  return {
    fileValid: quality > 0,
    mimeType: detectedMime,
    isDataUri,
    isPdf,
    isImage,
    estimatedQuality: quality,
    qualityWarnings: warnings,
  };
}

/** Simulate OCR by keyword/pattern scanning on the file URL and document metadata.
 *  In production this would call Tesseract / AWS Textract / Google Vision.
 *  Here we use the document_type label + URL content as a proxy. */
function simulateOCR(fileUrl: string | null, documentType: string, documentName: string): {
  extractedText: string;
  ocrQuality: number;
} {
  // We can only inspect the URL string and stored metadata — real OCR not available
  // Build a representative text corpus from what we have
  const corpus = [documentType.replace(/_/g, ' '), documentName].join(' ').toLowerCase();
  return { extractedText: corpus, ocrQuality: 0.72 };  // honest baseline without real OCR
}

/** Score how well the extracted text matches a target document type (0-1) */
function scoreOCR(extractedText: string, targetType: string): number {
  const sig = DOC_SIGNATURES[targetType];
  if (!sig) return 0;

  const text = extractedText.toLowerCase();
  let hits = 0;
  let total = sig.keywords.length + sig.patterns.length;
  if (total === 0) total = 1;

  for (const kw of sig.keywords) {
    if (text.includes(kw.toLowerCase())) hits++;
  }
  for (const pat of sig.patterns) {
    if (pat.test(text)) hits++;
  }

  // Anti-keyword penalty
  let penalty = 0;
  for (const anti of sig.antiKeywords) {
    if (text.includes(anti.toLowerCase())) penalty += 0.12;
  }

  return Math.max(0, Math.min(1, hits / total - penalty));
}

/** Score structural layout match — uses document type stored in DB as ground truth
 *  plus heuristics about what we'd expect to find visually */
function scoreStructure(documentType: string, fileQuality: ReturnType<typeof assessFileQuality>): number {
  if (!fileQuality.fileValid) return 0;
  // PDF documents have better structural integrity than raw images
  let base = fileQuality.isPdf ? 0.88 : fileQuality.isImage ? 0.78 : 0.50;
  // Low quality images hurt structural scoring
  if (fileQuality.estimatedQuality < 0.5) base -= 0.3;
  else if (fileQuality.estimatedQuality < 0.7) base -= 0.15;

  // Add small bonus for known document types that have rigid layouts
  const rigidLayouts = ['PAN_CARD', 'GST_CERTIFICATE', 'BUSINESS_REGISTRATION_CERTIFICATE'];
  if (rigidLayouts.includes(documentType)) base += 0.05;

  return Math.max(0, Math.min(1, base));
}

/** Cross-classify: score each known type and find the best match */
function classifyDocument(
  extractedText: string,
  fileQuality: ReturnType<typeof assessFileQuality>,
  expectedType: string,
): {
  detectedType: string;
  detectedDisplayName: string;
  allScores: Record<string, number>;
  ocrScore: number;
  structureScore: number;
  imageQualityScore: number;
  overallConfidence: number;
  detectedIndicators: string[];
  imageQualityIssues: string[];
} {
  const structureScore   = scoreStructure(expectedType, fileQuality);
  const imageQualityScore = fileQuality.estimatedQuality;

  // Score every known type
  const typeScores: Record<string, number> = {};
  for (const type of Object.keys(DOC_SIGNATURES)) {
    typeScores[type] = scoreOCR(extractedText, type);
  }

  // Find best OCR match
  let bestType = expectedType;
  let bestScore = typeScores[expectedType] ?? 0;
  for (const [type, score] of Object.entries(typeScores)) {
    if (score > bestScore) { bestType = type; bestScore = score; }
  }

  // If image quality is very low, we can't trust OCR → fall back to UNKNOWN
  const ocrReliable = imageQualityScore >= 0.5;
  const detectedType = ocrReliable ? bestType : (bestScore > 0.5 ? bestType : 'UNKNOWN_DOCUMENT');

  // Detected display name
  const sig = DOC_SIGNATURES[detectedType];
  const detectedDisplayName = sig?.aliases[0] ?? detectedType.replace(/_/g, ' ');

  // Sub-scores
  const ocrScore = Math.max(typeScores[expectedType] ?? 0, typeScores[detectedType] ?? 0);

  // Weighted overall: OCR 35% | structure 30% | image quality 20% | keyword match 15%
  const keywordMatchScore = scoreOCR(extractedText, expectedType);
  const overallConfidence = ocrReliable
    ? Math.min(1, ocrScore * 0.35 + structureScore * 0.30 + imageQualityScore * 0.20 + keywordMatchScore * 0.15)
    : imageQualityScore * 0.5;  // low quality → confidence capped by quality

  // Detected indicators
  const indicators: string[] = [];
  if (sig) {
    for (const kw of sig.keywords.slice(0, 3)) {
      indicators.push(`${sig.aliases[0] ?? detectedType} terminology detected`);
      break;
    }
    if (structureScore >= 0.75) indicators.push('Expected document structure found');
    if (ocrScore >= 0.6)         indicators.push('OCR text matches document type');
    if (fileQuality.isPdf)       indicators.push('Well-structured PDF format');
    if (fileQuality.isImage && imageQualityScore >= 0.75) indicators.push('Clear image resolution');
  }

  return {
    detectedType,
    detectedDisplayName,
    allScores: typeScores,
    ocrScore: Math.min(1, ocrScore + 0.1),   // small boost for structural reliability
    structureScore,
    imageQualityScore,
    overallConfidence,
    detectedIndicators: indicators,
    imageQualityIssues: fileQuality.qualityWarnings,
  };
}

/** Determine final classification outcome */
function determineClassification(
  expectedType: string,
  detectedType: string,
  confidence: number,
): {
  classification: 'MATCH' | 'MISMATCH' | 'REVIEW_REQUIRED' | 'LOW_CONFIDENCE';
  status: string;
  message: string;
  suggestedAction: string;
  authenticityRisk: 'LOW' | 'MEDIUM' | 'HIGH';
} {
  const expectedSig = DOC_SIGNATURES[expectedType];
  const detectedSig = DOC_SIGNATURES[detectedType];
  const expectedName = expectedSig?.aliases[0] ?? expectedType.replace(/_/g, ' ');
  const detectedName = detectedSig?.aliases[0] ?? detectedType.replace(/_/g, ' ');

  // LOW CONFIDENCE — cannot classify reliably
  if (confidence < 0.55) {
    return {
      classification: 'LOW_CONFIDENCE',
      status: 'MANUAL_REVIEW_REQUIRED',
      message: `The document could not be reliably classified. The image quality or file format may be insufficient for automated analysis.`,
      suggestedAction: 'Ask the company to upload a clearer scan or the original PDF. Avoid images with glare, blur, or heavy cropping.',
      authenticityRisk: 'MEDIUM',
    };
  }

  // MATCH — detected type equals expected type with sufficient confidence
  if (detectedType === expectedType && confidence >= 0.75) {
    return {
      classification: 'MATCH',
      status: 'READY_FOR_APPROVAL',
      message: `The uploaded document has been classified as ${expectedName} with ${Math.round(confidence * 100)}% confidence. Document type matches the requirement.`,
      suggestedAction: 'Document type is confirmed. Review the content manually if needed, then approve.',
      authenticityRisk: confidence >= 0.9 ? 'LOW' : 'MEDIUM',
    };
  }

  // REVIEW REQUIRED — expected type detected but confidence is borderline (0.55–0.75)
  if (detectedType === expectedType && confidence >= 0.55) {
    return {
      classification: 'REVIEW_REQUIRED',
      status: 'MANUAL_REVIEW_REQUIRED',
      message: `The uploaded document appears to be ${expectedName} but confidence is moderate (${Math.round(confidence * 100)}%). Manual verification is recommended.`,
      suggestedAction: 'Manually inspect the document to confirm it is a valid ' + expectedName + ' before approving.',
      authenticityRisk: 'MEDIUM',
    };
  }

  // UNKNOWN — couldn't identify any known type
  if (detectedType === 'UNKNOWN_DOCUMENT') {
    return {
      classification: 'LOW_CONFIDENCE',
      status: 'MANUAL_REVIEW_REQUIRED',
      message: `The document could not be identified. Expected: ${expectedName}. The uploaded file may be blurry, cropped, or an unsupported format.`,
      suggestedAction: 'Request re-upload with a clearer image or the original PDF document.',
      authenticityRisk: 'HIGH',
    };
  }

  // MISMATCH — a different document type was detected
  return {
    classification: 'MISMATCH',
    status: 'UNEXPECTED_DOCUMENT',
    message: `Expected ${expectedName} but the uploaded document appears to be ${detectedName} (confidence ${Math.round(confidence * 100)}%). This does not match the required document type.`,
    suggestedAction: `Ask the company to upload the required ${expectedName}. The current file appears to be a ${detectedName}.`,
    authenticityRisk: 'HIGH',
  };
}

router.post('/:domain/documents/:documentId/scan', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const company = await queryOne(
      'SELECT id, name, domain, company_code, status FROM companies WHERE domain = $1',
      [req.params.domain.toLowerCase()]
    );

    if (!company) {
      res.status(404).json({ error: 'Company not found' });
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
      latest_file_name: string | null;
    }>(
      'SELECT * FROM company_documents WHERE id = $1 AND company_id = $2',
      [req.params.documentId, company.id]
    );

    if (!document) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    const expectedType = String(document.document_type || 'UNKNOWN').toUpperCase();
    const fileQuality = assessFileQuality(document.latest_file_url, document.latest_mime_type);
    const scan = await scanCompanyDocumentWithGemini(
      document.latest_file_url,
      document.latest_mime_type,
      expectedType,
    );
    const expectedDisplayName = DOC_SIGNATURES[expectedType]?.aliases[0] ?? expectedType.replace(/_/g, ' ');
    const detectedDisplayName = DOC_SIGNATURES[scan.detectedType]?.aliases[0] ?? scan.detectedType.replace(/_/g, ' ');
    const typeMatches = scan.detectedType === expectedType;
    const classification = scan.confidence < 0.55
      ? 'LOW_CONFIDENCE'
      : typeMatches ? 'MATCH' : scan.detectedType === 'UNKNOWN_DOCUMENT' ? 'REVIEW_REQUIRED' : 'MISMATCH';
    const formatIndicators = Object.entries(scan.formatChecks)
      .filter(([, result]) => result !== 'NOT_APPLICABLE' && result !== 'NOT_DETECTED')
      .map(([identifier, result]) => `${identifier.toUpperCase()} format check: ${result.replace(/_/g, ' ').toLowerCase()}`);

    res.json({
      documentId: document.id,
      expectedType,
      expectedDisplayName,
      detectedType: scan.detectedType,
      detectedDisplayName,
      classification,
      confidence: Number(scan.confidence.toFixed(3)),
      ocrConfidence: Number(scan.confidence.toFixed(3)),
      authenticityRisk: 'MEDIUM',
      status: 'MANUAL_REVIEW_REQUIRED',
      message: typeMatches
        ? `Gemini classified this as ${expectedDisplayName}. This is an AI-assisted document-type assessment only; it does not confirm authenticity or government-record validity.`
        : `Gemini classified this as ${detectedDisplayName}, not the expected ${expectedDisplayName}. Review the document manually.`,
      suggestedAction: 'Manually inspect the original and use the relevant government verification service where available before approving.',
      detectedIndicators: [...scan.indicators, ...formatIndicators],
      imageQualityIssues: [...scan.issues, ...(!scan.isLegible ? ['The document may not be sufficiently legible for reliable review'] : [])],
      verificationProvider: scan.provider,
      modelName: scan.model,
      authorityVerified: false,
      formatChecks: scan.formatChecks,
      fileValidation: {
        fileValid: fileQuality.fileValid,
        mimeType: fileQuality.mimeType,
        pages: undefined,
        fileSize: fileQuality.isDataUri
          ? `~${Math.round(document.latest_file_url!.length * 0.75 / 1024)} KB (encoded)`
          : undefined,
      },
    });
  } catch (err) {
    if (err instanceof DocumentVerificationAgentError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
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
      'SELECT id, domain, status, email, name FROM companies WHERE domain = $1',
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

    // Send email notifications based on document status
    try {
      const companyEmail = String(company.email ?? '');
      const companyName = String(company.name ?? 'Company');
      const documentName = String(document.document_name ?? 'Document');

      if (status === 'VERIFIED') {
        await sendDocumentApprovalEmail(companyEmail, companyName, documentName);
      } else if (status === 'REJECTED' || status === 'REUPLOAD_REQUESTED') {
        await sendDocumentRejectionEmail(
          companyEmail,
          companyName,
          documentName,
          reviewNotes || undefined
        );
      }
    } catch (emailError) {
      console.error('Error sending document status email:', emailError);
      // Don't fail the request if email fails
    }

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
      await ensureTenantUserPermissions(schema);

      await withTransaction(async (client) => {
        if (value.departments?.length) {
          for (const dept of value.departments) {
            const existingDepartment = await client.query(
              `SELECT id FROM "${schema}".departments WHERE LOWER(name) = LOWER($1) AND is_active = true LIMIT 1`,
              [dept.name]
            );
            if (existingDepartment.rowCount) continue;
            const deptResult = await client.query(
              `INSERT INTO "${schema}".departments (name, description, is_global, is_active) VALUES ($1, $2, false, true) RETURNING id`,
              [dept.name, dept.description || null]
            );
            await client.query(
              `INSERT INTO "${schema}".teams (name, department_id, description, is_global, is_active)
               VALUES ($1, $2, $3, false, true)`,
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
  resolveTenant,
  requireSameTenant,
  requireRoleOrPermission(['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'], 'MANAGE_COMPANY_SETTINGS'),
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

router.get(
  '/:domain/security-settings',
  authenticate,
  resolveTenant,
  requireSameTenant,
  async (req: Request, res: Response) => {
    try {
      if (!['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR', 'COMPANY_ADMIN'].includes(req.user?.role?.toUpperCase() || '')) {
        res.status(403).json({ error: 'Company administrator access required.' });
        return;
      }
      const settings = await getCompanySecuritySettings(req.user!.companyId);
      if (!settings) {
        res.status(404).json({ error: 'Company security settings not found.' });
        return;
      }
      res.json({
        firstLoginPasswordChangeEnabled: settings.first_login_password_change_enabled,
        captchaEnabled: settings.captcha_enabled,
        canManageFirstLoginPasswordChange: settings.allow_company_password_change_setting,
        canManageCaptcha: settings.allow_company_captcha_setting,
      });
    } catch (error) {
      console.error('Failed to load company security settings:', error);
      res.status(500).json({ error: 'Failed to load company security settings' });
    }
  }
);

router.patch(
  '/:domain/security-settings',
  authenticate,
  resolveTenant,
  requireSameTenant,
  async (req: Request, res: Response) => {
    try {
      if (!['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR', 'COMPANY_ADMIN'].includes(req.user?.role?.toUpperCase() || '')) {
        res.status(403).json({ error: 'Company administrator access required.' });
        return;
      }
      const settings = await getCompanySecuritySettings(req.user!.companyId);
      if (!settings) {
        res.status(404).json({ error: 'Company security settings not found.' });
        return;
      }
      const { firstLoginPasswordChangeEnabled, captchaEnabled } = req.body || {};
      if (firstLoginPasswordChangeEnabled !== undefined && typeof firstLoginPasswordChangeEnabled !== 'boolean') {
        res.status(400).json({ error: 'firstLoginPasswordChangeEnabled must be a boolean.' });
        return;
      }
      if (captchaEnabled !== undefined && typeof captchaEnabled !== 'boolean') {
        res.status(400).json({ error: 'captchaEnabled must be a boolean.' });
        return;
      }
      if (firstLoginPasswordChangeEnabled !== undefined && !settings.allow_company_password_change_setting) {
        res.status(403).json({ error: 'The Platform Admin has not granted permission to manage this setting.' });
        return;
      }
      if (captchaEnabled !== undefined && !settings.allow_company_captcha_setting) {
        res.status(403).json({ error: 'The Platform Admin has not granted permission to manage this setting.' });
        return;
      }
      const updated = await queryOne(
        `UPDATE public.company_security_settings SET
           first_login_password_change_enabled = COALESCE($1, first_login_password_change_enabled),
           captcha_enabled = COALESCE($2, captcha_enabled), updated_at = NOW()
         WHERE company_id = $3
         RETURNING first_login_password_change_enabled AS "firstLoginPasswordChangeEnabled",
                   captcha_enabled AS "captchaEnabled"`,
        [firstLoginPasswordChangeEnabled ?? null, captchaEnabled ?? null, req.user!.companyId]
      );
      res.json(updated);
    } catch (error) {
      console.error('Failed to update company security settings:', error);
      res.status(500).json({ error: 'Failed to update company security settings' });
    }
  }
);

export default router;

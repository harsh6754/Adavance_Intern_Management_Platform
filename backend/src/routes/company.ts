import { Router, Request, Response } from 'express';
import Joi from 'joi';
import jwt from 'jsonwebtoken';
import { query, queryOne, withTransaction, tenantTable } from '../db';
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
});

const defaultCompanyAdminPermissions = ['MANAGE_DEPARTMENTS', 'MANAGE_TEAMS'];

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

      await client.query('SELECT create_tenant_schema($1, $2)', [
        schemaName,
        companyCode,
      ]);

      const userResult = await client.query(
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
      const adminUser = userResult.rows[0];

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

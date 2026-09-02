import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requirePlatformAdmin } from '../middleware/rbac';
import { ensureTenantUserPermissions, query, queryOne, tenantTable } from '../db';

const router = Router();

async function ensurePlatformNotificationsTable() {
  await query(
    `CREATE TABLE IF NOT EXISTS platform_notifications (
       id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
       title VARCHAR(255) NOT NULL,
       message TEXT NOT NULL,
       type VARCHAR(50) DEFAULT 'INFO',
       is_active BOOLEAN DEFAULT true,
       created_at TIMESTAMPTZ DEFAULT NOW(),
       updated_at TIMESTAMPTZ DEFAULT NOW()
     )`
  );

  await query(
    `ALTER TABLE IF EXISTS platform_notifications
     ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true`
  );
}

const COMPANY_QUERY = "SELECT id, name, domain, company_code, logo_url, status, created_at, updated_at, schema_name FROM companies WHERE domain != 'platform' ORDER BY created_at DESC";

async function ensurePlatformRolesTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS platform_roles (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(50) NOT NULL UNIQUE,
      description TEXT,
      permissions JSONB NOT NULL DEFAULT '[]',
      is_default BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await query(`INSERT INTO platform_roles (name, description, is_default) VALUES
    ('VP', 'Vice President', true), ('DIRECTOR', 'Director', false),
    ('PRIMARY_ADMIN', 'Company administrator', false), ('MANAGER', 'Manager', false),
    ('TEAM_LEAD', 'Team lead', false), ('INTERN', 'Intern', false)
    ON CONFLICT (name) DO NOTHING`);
}

router.get('/roles', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    await ensurePlatformRolesTable();
    const globalRoles = await query('SELECT id, name, description, permissions, is_default, created_at FROM platform_roles ORDER BY name');
    const companies = await query<{ name: string; domain: string; schema_name: string }>("SELECT name, domain, schema_name FROM companies WHERE domain != 'platform'");
    const companyRoles = (await Promise.all(companies.map(async (company) => {
      try {
        await ensureTenantUserPermissions(company.schema_name);
        const rows = await query(`SELECT id, name, description, permissions, is_global, is_default, created_at FROM ${tenantTable(company.schema_name, 'roles')} WHERE is_global = false ORDER BY name`);
        return rows.map((role) => ({ ...role, companyName: company.name, companyDomain: company.domain }));
      } catch {
        return [];
      }
    }))).flat();
    res.json({ globalRoles, companyRoles });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load platform roles' });
  }
});

router.post('/roles', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformRolesTable();
    const name = String(req.body?.name || '').trim().toUpperCase();
    const description = String(req.body?.description || '').trim();
    const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions.filter((permission: unknown) => typeof permission === 'string') : [];
    const isDefault = Boolean(req.body?.isDefault);
    if (!/^[A-Z][A-Z0-9 _-]{1,48}$/.test(name)) {
      res.status(400).json({ error: 'Role name must be 2-49 characters and use letters, numbers, spaces, _ or -.' });
      return;
    }
    if (isDefault) await query('UPDATE platform_roles SET is_default = false');
    const role = await queryOne(`INSERT INTO platform_roles (name, description, permissions, is_default) VALUES ($1, $2, $3, $4) RETURNING id, name, description, permissions, is_default, created_at`, [name, description, JSON.stringify(permissions), isDefault]);
    const companies = await query<{ schema_name: string }>("SELECT schema_name FROM companies WHERE domain != 'platform'");
    for (const company of companies) {
      await ensureTenantUserPermissions(company.schema_name);
      if (isDefault) await query(`UPDATE ${tenantTable(company.schema_name, 'roles')} SET is_default = false WHERE is_global = true`);
      await query(`INSERT INTO ${tenantTable(company.schema_name, 'roles')} (name, description, permissions, is_system, is_global, is_default) VALUES ($1, $2, $3, true, true, $4) ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, permissions = EXCLUDED.permissions, is_global = true, is_default = EXCLUDED.is_default`, [name, description, JSON.stringify(permissions), isDefault]);
    }
    res.status(201).json(role);
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'This platform role already exists' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Failed to create platform role' });
  }
});

router.patch('/roles/:id', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformRolesTable();
    const existing = await queryOne<{ name: string }>('SELECT name FROM platform_roles WHERE id = $1', [req.params.id]);
    if (!existing) { res.status(404).json({ error: 'Platform role not found' }); return; }
    const name = String(req.body?.name || '').trim().toUpperCase();
    const description = String(req.body?.description || '').trim();
    const isDefault = Boolean(req.body?.isDefault);
    if (!/^[A-Z][A-Z0-9 _-]{1,48}$/.test(name)) { res.status(400).json({ error: 'Invalid role name' }); return; }
    if (isDefault) await query('UPDATE platform_roles SET is_default = false');
    const updated = await queryOne(`UPDATE platform_roles SET name = $1, description = $2, is_default = $3, updated_at = NOW() WHERE id = $4 RETURNING id, name, description, permissions, is_default, created_at`, [name, description, isDefault, req.params.id]);
    const companies = await query<{ schema_name: string }>("SELECT schema_name FROM companies WHERE domain != 'platform'");
    for (const company of companies) {
      await ensureTenantUserPermissions(company.schema_name);
      if (isDefault) await query(`UPDATE ${tenantTable(company.schema_name, 'roles')} SET is_default = false WHERE is_global = true`);
      await query(`UPDATE ${tenantTable(company.schema_name, 'roles')} SET name = $1, description = $2, is_default = $3, updated_at = NOW() WHERE name = $4 AND is_global = true`, [name, description, isDefault, existing.name]);
    }
    res.json(updated);
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') { res.status(409).json({ error: 'This platform role already exists' }); return; }
    res.status(500).json({ error: 'Failed to update platform role' });
  }
});

router.delete('/roles/:id', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformRolesTable();
    const existing = await queryOne<{ name: string }>('SELECT name FROM platform_roles WHERE id = $1', [req.params.id]);
    if (!existing) { res.status(404).json({ error: 'Platform role not found' }); return; }
    const companies = await query<{ schema_name: string }>("SELECT schema_name FROM companies WHERE domain != 'platform'");
    for (const company of companies) {
      await ensureTenantUserPermissions(company.schema_name);
      const assigned = await queryOne<{ count: string }>(`SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'users')} WHERE role = $1`, [existing.name]);
      if (assigned && Number(assigned.count) > 0) { res.status(409).json({ error: 'Reassign employees using this role before deleting it' }); return; }
    }
    await query('DELETE FROM platform_roles WHERE id = $1', [req.params.id]);
    for (const company of companies) await query(`DELETE FROM ${tenantTable(company.schema_name, 'roles')} WHERE name = $1 AND is_global = true`, [existing.name]);
    res.json({ message: 'Platform role deleted successfully' });
  } catch (err) { res.status(500).json({ error: 'Failed to delete platform role' }); }
});

async function buildCompanyCounts(company: { schema_name: string }) {
  try {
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

    return {
      employeeCount: parseInt(employeeCountRow?.count || '0', 10),
      totalUsers: parseInt(userCountRow?.count || '0', 10),
      internCount: parseInt(internCountRow?.count || '0', 10),
      activeInternCount: parseInt(activeInternCountRow?.count || '0', 10),
    };
  } catch (err) {
    console.warn(`Could not load tenant metrics for ${company.schema_name}; returning zero counts`, err);
    return {
      employeeCount: 0,
      totalUsers: 0,
      internCount: 0,
      activeInternCount: 0,
    };
  }
}

router.get('/dashboard', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const companies = await query<{
      id: string;
      name: string;
      domain: string;
      company_code: string;
      logo_url: string;
      status: string;
      created_at: string;
      updated_at: string;
      schema_name: string;
    }>(COMPANY_QUERY);

    const companyMetrics = await Promise.all(companies.map(async (company) => {
      const counts = await buildCompanyCounts(company);
      return {
        ...company,
        ...counts,
      };
    }));

    const totals = {
      totalCompanies: companies.length,
      activeCompanies: companies.filter((company) => company.status === 'ACTIVE').length,
      pendingCompanies: companies.filter((company) => company.status === 'PENDING').length,
      suspendedCompanies: companies.filter((company) => company.status === 'SUSPENDED').length,
      rejectedCompanies: companies.filter((company) => company.status === 'REJECTED').length,
      totalEmployees: companyMetrics.reduce((sum, item) => sum + item.employeeCount, 0),
      totalInterns: companyMetrics.reduce((sum, item) => sum + item.internCount, 0),
      totalUsers: companyMetrics.reduce((sum, item) => sum + item.totalUsers, 0),
      newCompaniesThisMonth: companies.filter((company) => {
        const created = new Date(company.created_at);
        const now = new Date();
        return created.getUTCFullYear() === now.getUTCFullYear() && created.getUTCMonth() === now.getUTCMonth();
      }).length,
      newCompaniesThisYear: companies.filter((company) => {
        const created = new Date(company.created_at);
        const now = new Date();
        return created.getUTCFullYear() === now.getUTCFullYear();
      }).length,
    };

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

    const topCompaniesByEmployees = [...companyMetrics]
      .sort((a, b) => b.employeeCount - a.employeeCount)
      .slice(0, 5)
      .map((company) => ({ name: company.name, count: company.employeeCount }));

    const topCompaniesByInterns = [...companyMetrics]
      .sort((a, b) => b.internCount - a.internCount)
      .slice(0, 5)
      .map((company) => ({ name: company.name, count: company.internCount }));

    res.json({ totals, companyRegistrationTrend, topCompaniesByEmployees, topCompaniesByInterns, recentCompanies: companyMetrics.slice(0, 10) });
  } catch (err) {
    console.warn('Platform dashboard fell back to empty output', err);
    res.json({
      totals: {
        totalCompanies: 0,
        activeCompanies: 0,
        pendingCompanies: 0,
        suspendedCompanies: 0,
        rejectedCompanies: 0,
        totalEmployees: 0,
        totalInterns: 0,
        totalUsers: 0,
        newCompaniesThisMonth: 0,
        newCompaniesThisYear: 0,
      },
      companyRegistrationTrend: [],
      topCompaniesByEmployees: [],
      topCompaniesByInterns: [],
      recentCompanies: [],
      pendingCompanies: [],
    });
  }
});

router.get('/companies', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const companies = await query<{
      id: string;
      name: string;
      domain: string;
      company_code: string;
      logo_url?: string;
      status: string;
      created_at: string;
      updated_at: string;
      schema_name: string;
    }>(COMPANY_QUERY);

    const companyDetails = await Promise.all(companies.map(async (company) => {
      const counts = await buildCompanyCounts(company);
      return {
        id: company.id,
        name: company.name,
        domain: company.domain,
        companyCode: company.company_code,
        logoUrl: company.logo_url,
        status: company.status,
        registrationDate: company.created_at,
        updatedAt: company.updated_at,
        employeeCount: counts.employeeCount,
        internCount: counts.internCount,
        totalUsers: counts.totalUsers,
      };
    }));

    res.json(companyDetails);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load company roster' });
  }
});

// Platform admin: manage company types
router.post('/company-types', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const { name } = req.body as { name?: string };
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'Invalid name' });
      return;
    }
    const trimmed = String(name).trim();
    await query('INSERT INTO company_types (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [trimmed]);
    const types = await query<{ id: string; name: string }>('SELECT id, name FROM company_types ORDER BY name');
    res.json(types);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create company type' });
  }
});

router.get('/companies/:domain', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const company = await queryOne<{
      id: string;
      name: string;
      domain: string;
      company_code: string;
      email: string;
      hr_name: string;
      hr_email: string;
      hr_phone: string;
      status: string;
      created_at: string;
      updated_at: string;
      schema_name: string;
    }>(
      'SELECT id, name, domain, company_code, email, hr_name, hr_email, hr_phone, status, created_at, updated_at, schema_name FROM companies WHERE domain = $1',
      [req.params.domain.toLowerCase()]
    );

    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    const counts = await buildCompanyCounts(company);
    res.json({
      id: company.id,
      name: company.name,
      domain: company.domain,
      companyCode: company.company_code,
      email: company.email,
      hrName: company.hr_name,
      hrEmail: company.hr_email,
      hrPhone: company.hr_phone,
      status: company.status,
      registrationDate: company.created_at,
      updatedAt: company.updated_at,
      ...counts,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load company details' });
  }
});

router.get('/employees', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const companies = await query<{
      name: string;
      domain: string;
      schema_name: string;
    }>('SELECT name, domain, schema_name FROM companies WHERE domain != $1', ['platform']);

    const companyEmployees = await Promise.all(companies.map(async (company) => {
      try {
        const employeeCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'users')} WHERE role != 'INTERN'`
        );
        return {
          company: company.name,
          domain: company.domain,
          employeeCount: parseInt(employeeCountRow?.count || '0', 10),
        };
      } catch (err) {
        console.warn(`Falling back to zero employee analytics for ${company.schema_name}`, err);
        return {
          company: company.name,
          domain: company.domain,
          employeeCount: 0,
        };
      }
    }));

    const totalEmployees = companyEmployees.reduce((sum, row) => sum + row.employeeCount, 0);

    res.json({
      totalEmployees,
      distributionByCompany: companyEmployees.sort((a, b) => b.employeeCount - a.employeeCount),
    });
  } catch (err) {
    console.warn('Employee analytics fell back to empty output', err);
    res.json({ totalEmployees: 0, distributionByCompany: [] });
  }
});

router.get('/interns', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const companies = await query<{
      name: string;
      domain: string;
      schema_name: string;
    }>('SELECT name, domain, schema_name FROM companies WHERE domain != $1', ['platform']);

    const internCompanies = await Promise.all(companies.map(async (company) => {
      try {
        const internCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'interns')}`
        );
        const activeInternCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'interns')} WHERE status = 'ACTIVE'`
        );
        const completedInternCountRow = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(company.schema_name, 'interns')} WHERE status = 'COMPLETED'`
        );
        return {
          company: company.name,
          domain: company.domain,
          internCount: parseInt(internCountRow?.count || '0', 10),
          activeInternCount: parseInt(activeInternCountRow?.count || '0', 10),
          completedInternCount: parseInt(completedInternCountRow?.count || '0', 10),
        };
      } catch (err) {
        console.warn(`Falling back to zero intern analytics for ${company.schema_name}`, err);
        return {
          company: company.name,
          domain: company.domain,
          internCount: 0,
          activeInternCount: 0,
          completedInternCount: 0,
        };
      }
    }));

    const totalInterns = internCompanies.reduce((sum, row) => sum + row.internCount, 0);
    const totalActive = internCompanies.reduce((sum, row) => sum + row.activeInternCount, 0);
    const totalCompleted = internCompanies.reduce((sum, row) => sum + row.completedInternCount, 0);

    res.json({
      totalInterns,
      activeInterns: totalActive,
      completedInterns: totalCompleted,
      distributionByCompany: internCompanies.sort((a, b) => b.internCount - a.internCount),
    });
  } catch (err) {
    console.warn('Intern analytics fell back to empty output', err);
    res.json({ totalInterns: 0, activeInterns: 0, completedInterns: 0, distributionByCompany: [] });
  }
});

router.get('/analytics', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const companies = await query<{
      id: string;
      name: string;
      domain: string;
      status: string;
      created_at: string;
      schema_name: string;
    }>(COMPANY_QUERY);

    const roleTotals: Record<string, number> = { COMPANY_ADMINS: 0, EMPLOYEES: 0, INTERNS: 0 };

    await Promise.all(companies.map(async (company) => {
      try {
        const roleRows = await query<{ role: string; count: number }>(
          `SELECT role, COUNT(*)::int AS count FROM ${tenantTable(company.schema_name, 'users')} GROUP BY role`
        );
        roleRows.forEach((roleRow) => {
          const role = roleRow.role?.toUpperCase();
          if (role === 'INTERN') {
            roleTotals.INTERNS += roleRow.count;
          } else if (['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'].includes(role)) {
            roleTotals.COMPANY_ADMINS += roleRow.count;
          } else {
            roleTotals.EMPLOYEES += roleRow.count;
          }
        });
      } catch (err) {
        console.warn(`Falling back to empty role totals for ${company.schema_name}`, err);
      }
    }));

    const companyStatusDistribution = companies.reduce(
      (acc, company) => {
        const status = company.status.toUpperCase();
        acc[status] = (acc[status] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>
    );

    const registrationTrend = await query<{ month: string; count: number }>(
      `SELECT to_char(date_trunc('month', created_at), 'Mon YYYY') AS month,
              COUNT(*)::int AS count
       FROM companies
       WHERE domain != 'platform'
       GROUP BY date_trunc('month', created_at)
       ORDER BY date_trunc('month', created_at)`
    );

    res.json({
      userDistribution: [
        { label: 'Company Admins', value: roleTotals.COMPANY_ADMINS },
        { label: 'Employees', value: roleTotals.EMPLOYEES },
        { label: 'Interns', value: roleTotals.INTERNS },
      ],
      companyStatusDistribution: Object.entries(companyStatusDistribution).map(([label, value]) => ({ label, value })),
      registrationTrend,
    });
  } catch (err) {
    console.warn('Analytics summary fell back to empty output', err);
    res.json({
      userDistribution: [
        { label: 'Company Admins', value: 0 },
        { label: 'Employees', value: 0 },
        { label: 'Interns', value: 0 },
      ],
      companyStatusDistribution: [],
      registrationTrend: [],
    });
  }
});

router.get('/activity', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const events = await query<{
      name: string;
      domain: string;
      status: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT name, domain, status, created_at, updated_at
       FROM companies
       WHERE domain != 'platform'
       ORDER BY updated_at DESC
       LIMIT 10`
    );

    const timeline = events.map((event) => {
      let action = 'Registered';
      if (event.status === 'ACTIVE') action = 'Approved';
      if (event.status === 'SUSPENDED') action = 'Suspended';
      if (event.status === 'REJECTED') action = 'Rejected';
      if (event.status === 'PENDING') action = 'Registration submitted';
      return {
        company: event.name,
        domain: event.domain,
        status: event.status,
        action,
        timestamp: event.updated_at || event.created_at,
      };
    });

    res.json(timeline);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load platform activity' });
  }
});

router.get('/notifications', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    await ensurePlatformNotificationsTable();

    const companies = await query<{
      name: string;
      domain: string;
      status: string;
      updated_at: string;
      created_at: string;
    }>(
      `SELECT name, domain, status, created_at, updated_at
       FROM companies
       WHERE domain != 'platform'
       ORDER BY updated_at DESC
       LIMIT 30`
    );

    const platformNotifications = await query<{
      id: string;
      title: string;
      message: string;
      type: string;
      is_active: boolean;
      created_at: string;
    }>(
      `SELECT id, title, message, type, is_active, created_at
       FROM platform_notifications
       ORDER BY created_at DESC
       LIMIT 30`
    );

    const notifications = [
      ...platformNotifications.map((row) => ({
        id: row.id,
        company: 'Platform Admin',
        domain: 'platform',
        status: row.type,
        message: row.message,
        action: row.title,
        timestamp: row.created_at,
        is_active: row.is_active,
      })),
      ...companies.map((company) => {
        const status = company.status.toUpperCase();
        const action = status === 'PENDING'
          ? 'Pending approval'
          : status === 'ACTIVE'
          ? 'Company active'
          : status === 'SUSPENDED'
          ? 'Company suspended'
          : status === 'REJECTED'
          ? 'Company rejected'
          : 'Status updated';

        return {
          company: company.name,
          domain: company.domain,
          status: company.status,
          message: `${company.name} is currently ${company.status.toLowerCase()}.`,
          action,
          timestamp: company.updated_at || company.created_at,
        };
      })
    ];

    res.json({ notifications });
  } catch (err) {
    console.warn('Platform notifications fell back to empty output', err);
    res.json({ notifications: [] });
  }
});

router.patch('/notifications/:id/status', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformNotificationsTable();

    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      res.status(400).json({ error: 'isActive boolean is required' });
      return;
    }

    const result = await query(
      `UPDATE platform_notifications SET is_active = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
      [isActive, req.params.id]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }

    res.json({ message: isActive ? 'Notification enabled' : 'Notification disabled' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update notification status' });
  }
});

router.delete('/notifications/:id', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformNotificationsTable();

    const result = await query(
      `DELETE FROM platform_notifications WHERE id = $1 RETURNING id`,
      [req.params.id]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }

    res.json({ message: 'Notification deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete notification' });
  }
});

router.post('/notifications/broadcast', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformNotificationsTable();

    const { title, message, type = 'INFO' } = req.body;
    if (!title || !message) {
      res.status(400).json({ error: 'title and message are required' });
      return;
    }

    const platformRow = await query<{ id: string }>(
      `INSERT INTO platform_notifications (title, message, type, created_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING id`,
      [title, message, type]
    );

    const companies = await query<{ schema_name: string; name: string }>(
      `SELECT schema_name, name FROM companies WHERE domain != 'platform'`
    );

    let recipientCount = 0;

    for (const company of companies) {
      const users = await query<{ id: string }>(
        `SELECT id FROM ${tenantTable(company.schema_name, 'users')} WHERE is_active = true`
      );

      await Promise.all(users.map((user) =>
        query(
          `INSERT INTO ${tenantTable(company.schema_name, 'notifications')} (user_id, title, message, type)
           VALUES ($1, $2, $3, $4)`,
          [user.id, title, message, type]
        )
      ));

      recipientCount += users.length;
    }

    res.status(201).json({ message: 'Broadcast sent', recipientCount, notificationId: platformRow[0]?.id ?? null });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to send broadcast notifications' });
  }
});

router.get('/audit-logs', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const companies = await query<{
      name: string;
      domain: string;
      schema_name: string;
    }>('SELECT name, domain, schema_name FROM companies WHERE domain != $1', ['platform']);

    const auditEntries = await Promise.all(companies.map(async (company) => {
      try {
        const rows = await query<{
          id: string;
          user_id: string | null;
          action: string;
          entity_type: string | null;
          entity_id: string | null;
          details: unknown;
          ip_address: string | null;
          created_at: string;
        }>(
          `SELECT id, user_id, action, entity_type, entity_id, details, ip_address, created_at
           FROM ${tenantTable(company.schema_name, 'audit_logs')}
           ORDER BY created_at DESC
           LIMIT 20`
        );

        return rows.map((row) => ({
          company: company.name,
          domain: company.domain,
          ...row,
        }));
      } catch (err) {
        console.warn(`Unable to query audit logs for company ${company.name}`, err);
        return [];
      }
    }));

    const flattened = auditEntries.flat().sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 100);
    res.json({ auditLogs: flattened });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load audit logs' });
  }
});

router.get('/settings', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const platformCompany = await queryOne<{ branding: unknown; policies: unknown }>(
      `SELECT branding, policies FROM companies WHERE domain = 'platform'`
    );

    res.json({
      branding: platformCompany?.branding || {},
      policies: platformCompany?.policies || {},
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load platform settings' });
  }
});

router.patch('/settings', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const { branding, policies } = req.body;
    const platformBranding = branding ? JSON.stringify(branding) : undefined;
    const platformPolicies = policies ? JSON.stringify(policies) : undefined;

    const result = await query(
      `INSERT INTO companies (domain, company_code, schema_name, name, status, branding, policies, created_at, updated_at)
       VALUES ('platform', 'PLATFORM', 'platform', 'Platform Admin', 'ACTIVE', $1, $2, NOW(), NOW())
       ON CONFLICT (domain) DO UPDATE SET
         branding = COALESCE($1, companies.branding),
         policies = COALESCE($2, companies.policies),
         updated_at = NOW()
       RETURNING branding, policies`,
      [platformBranding || null, platformPolicies || null]
    );

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update platform settings' });
  }
});

export default router;

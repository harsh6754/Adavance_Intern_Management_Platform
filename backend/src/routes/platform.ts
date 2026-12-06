import { Router } from 'express';
import sanitizeHtml from 'sanitize-html';
import { authenticate } from '../middleware/auth';
import { requirePlatformAdmin } from '../middleware/rbac';
import { sendHierarchyPermissionDecisionEmail } from '../utils/email';
import { ensurePlatformOrganizationCatalog, ensureTenantUserPermissions, query, queryOne, tenantTable, withTransaction } from '../db';
import {
  DEFAULT_EMAIL_TEMPLATES,
  ensureEmailTemplateTables,
  getPlatformEmailConfiguration,
  type EmailTemplateKey,
} from '../services/emailTemplates';
import {
  clearCompanyRoleHierarchy,
  ensureCompanyHierarchyAccessRequests,
  ensurePlatformRoleHierarchy,
  getPlatformRoleHierarchies,
  getEffectiveRoleHierarchy,
  getPlatformRoleHierarchy,
  RoleHierarchyValidationError,
  savePlatformRoleHierarchyNamed,
  savePlatformRoleHierarchy,
  setPlatformRoleHierarchyDefault,
  updatePlatformRoleHierarchyNamed,
} from '../utils/hierarchy';
import { ensureSecuritySettingsTables } from '../services/securitySettings';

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

router.get('/role-hierarchy', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    await ensurePlatformRolesTable();
    await ensurePlatformRoleHierarchy();
    await ensureCompanyHierarchyAccessRequests();
    const [globalHierarchy, companies] = await Promise.all([
      getPlatformRoleHierarchy(),
      query<{ id: string; name: string; domain: string; schema_name: string; allow_company_role_hierarchy: boolean }>(
        `SELECT id, name, domain, schema_name, allow_company_role_hierarchy
         FROM public.companies WHERE domain != 'platform' ORDER BY name`
      ),
    ]);
    const requests = await query<{ company_id: string; status: string }>(
      `SELECT DISTINCT ON (company_id) company_id, status
       FROM public.company_hierarchy_access_requests
       ORDER BY company_id, created_at DESC`
    );
    const requestStatus = new Map(requests.map((request) => [request.company_id, request.status]));
    const companySettings = await Promise.all(companies.map(async (company) => {
      try {
        const hierarchy = await getEffectiveRoleHierarchy(company.schema_name);
        return {
          id: company.id,
          name: company.name,
          domain: company.domain,
          allowCompanyRoleHierarchy: company.allow_company_role_hierarchy,
          hasCompanyHierarchy: hierarchy.isCompanyDefault,
          hierarchyAccessRequestStatus: requestStatus.get(company.id) || null,
        };
      } catch (error) {
        console.error(`Failed to load hierarchy settings for company ${company.domain}:`, error);
        throw error;
      }
    }));
    res.json({
      hierarchy: globalHierarchy,
      companies: companySettings,
    });
  } catch (err) {
    console.error('Failed to load role hierarchy settings:', err);
    res.status(500).json({ error: 'Failed to load role hierarchy settings' });
  }
});

router.put('/role-hierarchy', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformRolesTable();
    const hierarchy = await savePlatformRoleHierarchy(req.body?.roles, req.user!.userId);
    res.json({ hierarchy });
  } catch (err) {
    if (err instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error('Failed to save platform role hierarchy:', err);
    res.status(500).json({ error: 'Failed to save platform role hierarchy' });
  }
});

router.get('/role-hierarchies', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    const hierarchies = await getPlatformRoleHierarchies();
    res.json({ hierarchies, defaultId: hierarchies.find((hierarchy) => hierarchy.isDefault)?.id || null });
  } catch (error) {
    console.error('Failed to load saved platform hierarchies:', error);
    res.status(500).json({ error: 'Failed to load saved platform hierarchies' });
  }
});

router.post('/role-hierarchies', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformRolesTable();
    const hierarchy = await savePlatformRoleHierarchyNamed(req.body?.name, req.body?.roles, req.user!.userId);
    res.status(201).json({ hierarchy });
  } catch (error) {
    if (error instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    if ((error as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'A hierarchy with this name already exists.' });
      return;
    }
    console.error('Failed to save named platform hierarchy:', error);
    res.status(500).json({ error: 'Failed to save named platform hierarchy' });
  }
});

router.put('/role-hierarchies/:hierarchyId', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const hierarchy = await updatePlatformRoleHierarchyNamed(req.params.hierarchyId, req.body?.roles, req.user!.userId);
    res.json({ hierarchy });
  } catch (error) {
    if (error instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error('Failed to update saved platform hierarchy:', error);
    res.status(500).json({ error: 'Failed to update saved platform hierarchy' });
  }
});

router.patch('/role-hierarchies/:hierarchyId/default', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const hierarchy = await setPlatformRoleHierarchyDefault(req.params.hierarchyId, req.user!.userId);
    res.json({ hierarchy });
  } catch (error) {
    if (error instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error('Failed to set platform hierarchy default:', error);
    res.status(500).json({ error: 'Failed to set platform hierarchy default' });
  }
});

router.get('/role-hierarchy/requests', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    await ensureCompanyHierarchyAccessRequests();
    const requests = await query(
      `SELECT request.id, request.company_id AS "companyId", company.name AS "companyName",
              company.domain AS "companyDomain", request.requester_name AS "requesterName",
              request.requester_email AS "requesterEmail", request.status,
              request.created_at AS "createdAt"
       FROM public.company_hierarchy_access_requests request
       JOIN public.companies company ON company.id = request.company_id
       WHERE request.status = 'PENDING'
       ORDER BY request.created_at ASC`
    );
    res.json({ requests });
  } catch (error) {
    console.error('Failed to load company hierarchy access requests:', error);
    res.status(500).json({ error: 'Failed to load company hierarchy access requests' });
  }
});

router.patch('/role-hierarchy/requests/:requestId', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }
    await ensureCompanyHierarchyAccessRequests();
    const request = await queryOne<{
      id: string;
      company_id: string;
      requester_name: string;
      requester_email: string;
      company_name: string;
      company_domain: string;
    }>(
      `SELECT request.id, request.company_id, request.requester_name, request.requester_email,
              company.name AS company_name, company.domain AS company_domain
       FROM public.company_hierarchy_access_requests request
       JOIN public.companies company ON company.id = request.company_id
       WHERE request.id = $1 AND request.status = 'PENDING'`,
      [req.params.requestId]
    );
    if (!request) {
      res.status(404).json({ error: 'Pending hierarchy permission request not found.' });
      return;
    }
    await withTransaction(async (client) => {
      const status = decision === 'approve' ? 'APPROVED' : 'REJECTED';
      await client.query(
        `UPDATE public.company_hierarchy_access_requests
         SET status = $1, reviewed_by = $2, reviewed_at = NOW() WHERE id = $3`,
        [status, req.user!.userId, request.id]
      );
      if (decision === 'approve') {
        await client.query(
          `UPDATE public.companies SET allow_company_role_hierarchy = TRUE, updated_at = NOW()
           WHERE id = $1`,
          [request.company_id]
        );
      }
    });
    const status = decision === 'approve' ? 'APPROVED' : 'REJECTED';
    let notificationSent = true;
    let notificationError: string | undefined;
    try {
      await sendHierarchyPermissionDecisionEmail({
        companyName: request.company_name,
        companyDomain: request.company_domain,
        requesterName: request.requester_name,
        requesterEmail: request.requester_email,
        decision: status,
      });
    } catch (error) {
      notificationSent = false;
      notificationError = error instanceof Error ? error.message : 'Unable to send the decision email.';
      console.error('Hierarchy access decision email failed:', error);
    }
    res.json({
      message: decision === 'approve' ? 'Company hierarchy editing permission granted.' : 'Request rejected.',
      notificationSent,
      notificationError,
    });
  } catch (error) {
    console.error('Failed to decide company hierarchy access request:', error);
    res.status(500).json({ error: 'Failed to decide company hierarchy access request' });
  }
});

router.patch('/role-hierarchy/companies/:companyId', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const enabled = req.body?.allowCompanyRoleHierarchy;
    if (typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'allowCompanyRoleHierarchy must be a boolean.' });
      return;
    }
    if (enabled) {
      res.status(400).json({ error: 'Approve a pending company hierarchy access request to grant editing permission.' });
      return;
    }
    await ensurePlatformRoleHierarchy();
    const company = await queryOne<{ id: string }>(
      `UPDATE public.companies SET allow_company_role_hierarchy = $1, updated_at = NOW()
       WHERE id = $2 AND domain != 'platform' RETURNING id`,
      [enabled, req.params.companyId]
    );
    if (!company) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    res.json({ message: enabled ? 'Company hierarchy customization enabled.' : 'Company hierarchy customization disabled.' });
  } catch (err) {
    console.error('Failed to update company hierarchy permission:', err);
    res.status(500).json({ error: 'Failed to update company hierarchy permission' });
  }
});

router.delete('/role-hierarchy/companies/:companyId', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const company = await queryOne<{ schema_name: string }>(
      `SELECT schema_name FROM public.companies WHERE id = $1 AND domain != 'platform'`,
      [req.params.companyId]
    );
    if (!company) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    await clearCompanyRoleHierarchy(company.schema_name);
    res.json({ message: 'Company now uses the platform default hierarchy.' });
  } catch (err) {
    console.error('Failed to reset company role hierarchy:', err);
    res.status(500).json({ error: 'Failed to reset company role hierarchy' });
  }
});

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

async function syncOrganizationCatalogToCompanies() {
  const companies = await query<{ schema_name: string }>("SELECT schema_name FROM companies WHERE domain != 'platform'");
  const errors: string[] = [];
  for (const company of companies) {
    try {
      await ensureTenantUserPermissions(company.schema_name);
    } catch (error) {
      console.error(`Failed to sync organization defaults to ${company.schema_name}:`, error);
      errors.push(company.schema_name);
    }
  }
  return errors;
}

router.post('/organization-catalog/promote', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const companyDomain = String(req.body?.companyDomain || '').toLowerCase();
    const kind = String(req.body?.kind || '');
    const id = String(req.body?.id || '');
    if (!companyDomain || !id || !['department', 'team'].includes(kind)) {
      res.status(400).json({ error: 'Company domain, entry ID, and kind are required.' });
      return;
    }
    const company = await queryOne<{ schema_name: string }>(
      'SELECT schema_name FROM companies WHERE domain = $1 AND domain != $2',
      [companyDomain, 'platform']
    );
    if (!company) { res.status(404).json({ error: 'Company not found.' }); return; }
    await ensureTenantUserPermissions(company.schema_name);
    const schema = company.schema_name;

    if (kind === 'department') {
      const localDepartment = await queryOne<{ id: string; name: string; description: string | null; is_global: boolean }>(
        `SELECT id, name, description, is_global FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_active = true`, [id]
      );
      if (!localDepartment) { res.status(404).json({ error: 'Active department not found.' }); return; }
      if (localDepartment.is_global) { res.status(409).json({ error: 'This department is already a platform default.' }); return; }
      const existingGlobal = await queryOne<{ id: string }>(
        'SELECT id FROM platform_departments WHERE LOWER(name) = LOWER($1) AND is_active = true', [localDepartment.name]
      );
      const globalDepartment = existingGlobal || await queryOne<{ id: string }>(
        `INSERT INTO platform_departments (name, description) VALUES ($1, $2) RETURNING id`,
        [localDepartment.name, localDepartment.description]
      );
      const mappedElsewhere = await queryOne(
        `SELECT id FROM ${tenantTable(schema, 'departments')} WHERE global_id = $1`, [globalDepartment!.id]
      );
      if (mappedElsewhere) { res.status(409).json({ error: 'This company already has the matching platform default department.' }); return; }
      await query(
        `UPDATE ${tenantTable(schema, 'departments')} SET global_id = $1, is_global = true WHERE id = $2`,
        [globalDepartment!.id, localDepartment.id]
      );
    } else {
      const localTeam = await queryOne<{ id: string; name: string; description: string | null; department_id: string; is_global: boolean }>(
        `SELECT id, name, description, department_id, is_global FROM ${tenantTable(schema, 'teams')} WHERE id = $1 AND is_active = true`, [id]
      );
      if (!localTeam) { res.status(404).json({ error: 'Active team not found.' }); return; }
      if (localTeam.is_global) { res.status(409).json({ error: 'This team is already a platform default.' }); return; }
      const localDepartment = await queryOne<{ id: string; name: string; description: string | null; global_id: string | null; is_global: boolean }>(
        `SELECT id, name, description, global_id, is_global FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_active = true`, [localTeam.department_id]
      );
      if (!localDepartment) { res.status(409).json({ error: 'The team department is not active.' }); return; }
      let globalDepartment = localDepartment.global_id
        ? { id: localDepartment.global_id }
        : await queryOne<{ id: string }>('SELECT id FROM platform_departments WHERE LOWER(name) = LOWER($1) AND is_active = true', [localDepartment.name]);
      if (!globalDepartment) {
        globalDepartment = await queryOne<{ id: string }>(
          'INSERT INTO platform_departments (name, description) VALUES ($1, $2) RETURNING id',
          [localDepartment.name, localDepartment.description]
        );
      }
      if (!localDepartment.is_global) {
        const mappedDepartment = await queryOne(
          `SELECT id FROM ${tenantTable(schema, 'departments')} WHERE global_id = $1`, [globalDepartment!.id]
        );
        if (mappedDepartment) { res.status(409).json({ error: 'This company already has the matching platform default department.' }); return; }
        await query(`UPDATE ${tenantTable(schema, 'departments')} SET global_id = $1, is_global = true WHERE id = $2`, [globalDepartment!.id, localDepartment.id]);
      }
      let globalTeam = await queryOne<{ id: string }>(
        'SELECT id FROM platform_teams WHERE department_id = $1 AND LOWER(name) = LOWER($2) AND is_active = true',
        [globalDepartment!.id, localTeam.name]
      );
      if (!globalTeam) {
        globalTeam = await queryOne<{ id: string }>(
          'INSERT INTO platform_teams (department_id, name, description) VALUES ($1, $2, $3) RETURNING id',
          [globalDepartment!.id, localTeam.name, localTeam.description]
        );
      }
      const mappedTeam = await queryOne(
        `SELECT id FROM ${tenantTable(schema, 'teams')} WHERE global_id = $1`, [globalTeam!.id]
      );
      if (mappedTeam) { res.status(409).json({ error: 'This company already has the matching platform default team.' }); return; }
      await query(`UPDATE ${tenantTable(schema, 'teams')} SET global_id = $1, is_global = true WHERE id = $2`, [globalTeam!.id, localTeam.id]);
    }

    await query('UPDATE platform_organization_catalog_state SET version = version + 1 WHERE id = TRUE');
    const syncErrors = await syncOrganizationCatalogToCompanies();
    res.json({ message: `Company ${kind} promoted to a platform default.`, syncErrors });
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') { res.status(409).json({ error: 'A matching platform default already exists.' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Failed to promote company entry to a platform default' });
  }
});

router.get('/organization-catalog', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const departments = await query(
      `SELECT d.id, d.name, d.description, d.is_active, d.created_at,
              COALESCE(json_agg(json_build_object('id', t.id, 'name', t.name, 'description', t.description, 'is_active', t.is_active))
                FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS teams
       FROM platform_departments d
       LEFT JOIN platform_teams t ON t.department_id = d.id
       GROUP BY d.id ORDER BY d.name`
    );
    const companies = await query<{ name: string; domain: string; schema_name: string; status: string }>(
      "SELECT name, domain, schema_name, status FROM companies WHERE domain != 'platform' ORDER BY name"
    );
    const companyEntries = (await Promise.all(companies.map(async (company) => {
      try {
        await ensureTenantUserPermissions(company.schema_name);
        const rows = await query(
          `SELECT 'department' AS kind, id, name, description, NULL::text AS department_name
           FROM ${tenantTable(company.schema_name, 'departments')} WHERE is_global = false AND is_active = true
           UNION ALL
           SELECT 'team' AS kind, t.id, t.name, t.description, d.name AS department_name
           FROM ${tenantTable(company.schema_name, 'teams')} t
           JOIN ${tenantTable(company.schema_name, 'departments')} d ON d.id = t.department_id
           WHERE t.is_global = false AND t.is_active = true
           ORDER BY kind, name`
        );
        return rows.length ? { companyName: company.name, companyDomain: company.domain, companyStatus: company.status, entries: rows } : null;
      } catch (error) {
        console.warn(`Unable to load local organization entries for ${company.domain}:`, error);
        return null;
      }
    }))).filter(Boolean);
    res.json({ departments, companyEntries });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load department and team defaults' });
  }
});

router.post('/organization-catalog/departments', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name || name.length > 255) { res.status(400).json({ error: 'Department name is required (max 255 characters).' }); return; }
    const department = await queryOne(
      `INSERT INTO platform_departments (name, description) VALUES ($1, $2) RETURNING *`,
      [name, description || null]
    );
    await query('UPDATE platform_organization_catalog_state SET version = version + 1 WHERE id = TRUE');
    const syncErrors = await syncOrganizationCatalogToCompanies();
    res.status(201).json({ department, syncErrors });
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') { res.status(409).json({ error: 'A default department with this name already exists.' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Failed to create default department' });
  }
});

router.patch('/organization-catalog/departments/:id', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name || name.length > 255) { res.status(400).json({ error: 'Department name is required (max 255 characters).' }); return; }
    const department = await queryOne(
      `UPDATE platform_departments SET name = $1, description = $2, updated_at = NOW()
       WHERE id = $3 AND is_active = true RETURNING *`,
      [name, description || null, req.params.id]
    );
    if (!department) { res.status(404).json({ error: 'Default department not found.' }); return; }
    await query('UPDATE platform_organization_catalog_state SET version = version + 1 WHERE id = TRUE');
    const syncErrors = await syncOrganizationCatalogToCompanies();
    res.json({ department, syncErrors });
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') { res.status(409).json({ error: 'A default department with this name already exists.' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Failed to update default department' });
  }
});

router.delete('/organization-catalog/departments/:id', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const department = await queryOne(
      `UPDATE platform_departments SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND is_active = true RETURNING id`,
      [req.params.id]
    );
    if (!department) { res.status(404).json({ error: 'Default department not found.' }); return; }
    await query('UPDATE platform_teams SET is_active = false, updated_at = NOW() WHERE department_id = $1', [department.id]);
    await query('UPDATE platform_organization_catalog_state SET version = version + 1 WHERE id = TRUE');
    const syncErrors = await syncOrganizationCatalogToCompanies();
    res.json({ message: 'Default department retired from all companies.', syncErrors });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to retire default department' });
  }
});

router.post('/organization-catalog/teams', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const departmentId = String(req.body?.departmentId || '');
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name || name.length > 255 || !departmentId) { res.status(400).json({ error: 'Select a department and provide a team name (max 255 characters).' }); return; }
    const team = await queryOne(
      `INSERT INTO platform_teams (department_id, name, description)
       SELECT id, $2, $3 FROM platform_departments WHERE id = $1 AND is_active = true
       RETURNING *`,
      [departmentId, name, description || null]
    );
    if (!team) { res.status(400).json({ error: 'Selected default department is not active.' }); return; }
    await query('UPDATE platform_organization_catalog_state SET version = version + 1 WHERE id = TRUE');
    const syncErrors = await syncOrganizationCatalogToCompanies();
    res.status(201).json({ team, syncErrors });
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') { res.status(409).json({ error: 'This team already exists in that default department.' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Failed to create default team' });
  }
});

router.patch('/organization-catalog/teams/:id', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const departmentId = String(req.body?.departmentId || '');
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name || name.length > 255 || !departmentId) { res.status(400).json({ error: 'Select a department and provide a team name (max 255 characters).' }); return; }
    const team = await queryOne(
      `UPDATE platform_teams AS t SET department_id = d.id, name = $1, description = $2, updated_at = NOW()
       FROM platform_departments d
       WHERE t.id = $3 AND t.is_active = true AND d.id = $4 AND d.is_active = true
       RETURNING t.*`,
      [name, description || null, req.params.id, departmentId]
    );
    if (!team) { res.status(404).json({ error: 'Active default team or department not found.' }); return; }
    await query('UPDATE platform_organization_catalog_state SET version = version + 1 WHERE id = TRUE');
    const syncErrors = await syncOrganizationCatalogToCompanies();
    res.json({ team, syncErrors });
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') { res.status(409).json({ error: 'This team already exists in that default department.' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Failed to update default team' });
  }
});

router.delete('/organization-catalog/teams/:id', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    await ensurePlatformOrganizationCatalog();
    const team = await queryOne(
      `UPDATE platform_teams SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND is_active = true RETURNING id`,
      [req.params.id]
    );
    if (!team) { res.status(404).json({ error: 'Default team not found.' }); return; }
    await query('UPDATE platform_organization_catalog_state SET version = version + 1 WHERE id = TRUE');
    const syncErrors = await syncOrganizationCatalogToCompanies();
    res.json({ message: 'Default team retired from all companies.', syncErrors });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to retire default team' });
  }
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

router.get('/security-settings', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    await ensureSecuritySettingsTables();
    const [defaults, companies] = await Promise.all([
      queryOne(
        `SELECT first_login_password_change_enabled AS "firstLoginPasswordChangeEnabled",
                captcha_enabled AS "captchaEnabled"
         FROM public.platform_security_settings WHERE id = TRUE`
      ),
      query(
        `SELECT company.id, company.name, company.domain,
                setting.first_login_password_change_enabled AS "firstLoginPasswordChangeEnabled",
                setting.captcha_enabled AS "captchaEnabled",
                setting.allow_company_password_change_setting AS "allowCompanyPasswordChangeSetting",
                setting.allow_company_captcha_setting AS "allowCompanyCaptchaSetting"
         FROM public.companies company
         JOIN public.company_security_settings setting ON setting.company_id = company.id
         WHERE company.domain != 'platform' ORDER BY company.name`
      ),
    ]);
    res.json({ defaults, companies });
  } catch (error) {
    console.error('Failed to load platform security settings:', error);
    res.status(500).json({ error: 'Failed to load platform security settings' });
  }
});

router.patch('/security-settings', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const { firstLoginPasswordChangeEnabled, captchaEnabled } = req.body || {};
    if (typeof firstLoginPasswordChangeEnabled !== 'boolean' && typeof captchaEnabled !== 'boolean') {
      res.status(400).json({ error: 'Provide at least one security setting to update.' });
      return;
    }
    if (firstLoginPasswordChangeEnabled !== undefined && typeof firstLoginPasswordChangeEnabled !== 'boolean') {
      res.status(400).json({ error: 'firstLoginPasswordChangeEnabled must be a boolean.' });
      return;
    }
    if (captchaEnabled !== undefined && typeof captchaEnabled !== 'boolean') {
      res.status(400).json({ error: 'captchaEnabled must be a boolean.' });
      return;
    }
    await ensureSecuritySettingsTables();
    await query(
      `UPDATE public.platform_security_settings SET
         first_login_password_change_enabled = COALESCE($1, first_login_password_change_enabled),
         captcha_enabled = COALESCE($2, captcha_enabled), updated_at = NOW()
       WHERE id = TRUE`,
      [firstLoginPasswordChangeEnabled ?? null, captchaEnabled ?? null]
    );
    await query(
      `UPDATE public.company_security_settings SET
         first_login_password_change_enabled = COALESCE($1, first_login_password_change_enabled),
         captcha_enabled = COALESCE($2, captcha_enabled), updated_at = NOW()`,
      [firstLoginPasswordChangeEnabled ?? null, captchaEnabled ?? null]
    );
    res.json({ message: 'Security settings applied to all companies.' });
  } catch (error) {
    console.error('Failed to update global security settings:', error);
    res.status(500).json({ error: 'Failed to update global security settings' });
  }
});

router.patch('/security-settings/companies/:companyId', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const values: Array<[string, unknown]> = [
      ['first_login_password_change_enabled', req.body?.firstLoginPasswordChangeEnabled],
      ['captcha_enabled', req.body?.captchaEnabled],
      ['allow_company_password_change_setting', req.body?.allowCompanyPasswordChangeSetting],
      ['allow_company_captcha_setting', req.body?.allowCompanyCaptchaSetting],
    ];
    const requested = values.filter(([, value]) => value !== undefined);
    if (!requested.length || requested.some(([, value]) => typeof value !== 'boolean')) {
      res.status(400).json({ error: 'Provide one or more boolean company security settings.' });
      return;
    }
    await ensureSecuritySettingsTables();
    const columnMap: Record<string, string> = {
      first_login_password_change_enabled: 'first_login_password_change_enabled',
      captcha_enabled: 'captcha_enabled',
      allow_company_password_change_setting: 'allow_company_password_change_setting',
      allow_company_captcha_setting: 'allow_company_captcha_setting',
    };
    const updateSql = requested.map(([column], index) => `${columnMap[column]} = $${index + 1}`);
    const params = requested.map(([, value]) => value);
    params.push(req.params.companyId);
    const result = await queryOne(
      `UPDATE public.company_security_settings SET ${updateSql.join(', ')}, updated_at = NOW()
       WHERE company_id = $${params.length} AND company_id IN (
         SELECT id FROM public.companies WHERE domain != 'platform'
       ) RETURNING company_id`,
      params
    );
    if (!result) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    res.json({ message: 'Company security settings updated.' });
  } catch (error) {
    console.error('Failed to update company security settings:', error);
    res.status(500).json({ error: 'Failed to update company security settings' });
  }
});

router.get('/email-templates', authenticate, requirePlatformAdmin, async (_req, res) => {
  try {
    res.json(await getPlatformEmailConfiguration());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load email templates' });
  }
});

router.put('/email-templates', authenticate, requirePlatformAdmin, async (req, res) => {
  try {
    const templates = req.body?.templates;
    const signature = req.body?.signature;
    const allowedKeys = new Set(DEFAULT_EMAIL_TEMPLATES.map((template) => template.key));

    if (!Array.isArray(templates) || templates.length !== allowedKeys.size) {
      res.status(400).json({ error: `Provide all ${allowedKeys.size} email templates.` });
      return;
    }

    const seen = new Set<string>();
    for (const template of templates) {
      const key = String(template?.key || '');
      const subject = String(template?.subject || '').trim();
      const html = String(template?.html || '').trim();
      if (!allowedKeys.has(key as EmailTemplateKey) || seen.has(key)) {
        res.status(400).json({ error: 'Email template keys must be valid and unique.' });
        return;
      }
      if (!subject || subject.length > 250 || !html || html.length > 30000) {
        res.status(400).json({ error: 'Each template needs a subject (max 250 characters) and body (max 30000 characters).' });
        return;
      }
      seen.add(key);
    }

    if (!signature || typeof signature !== 'object') {
      res.status(400).json({ error: 'Provide the email signature details.' });
      return;
    }
    const signerName = String(signature.name || '').trim();
    const signerTitle = String(signature.title || '').trim();
    const signerEmail = String(signature.email || '').trim();
    if (signerName.length > 255 || signerTitle.length > 255 || signerEmail.length > 255) {
      res.status(400).json({ error: 'Signature fields must be 255 characters or fewer.' });
      return;
    }
    if (signerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(signerEmail)) {
      res.status(400).json({ error: 'Enter a valid signature email address.' });
      return;
    }

    await ensureEmailTemplateTables();
    await withTransaction(async (client) => {
      for (const template of templates) {
        await client.query(
          `INSERT INTO platform_email_templates (template_key, subject, html_body, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (template_key) DO UPDATE
           SET subject = EXCLUDED.subject, html_body = EXCLUDED.html_body, updated_at = NOW()`,
          [template.key, String(template.subject).trim(), sanitizeHtml(String(template.html), {
            allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'u', 'hr']),
            allowedAttributes: { a: ['href', 'name', 'target'] },
            allowedSchemes: ['http', 'https', 'mailto'],
          })]
        );
      }
      await client.query(
        `INSERT INTO platform_email_signature (id, signer_name, signer_title, signer_email, updated_at)
         VALUES (TRUE, $1, $2, $3, NOW())
         ON CONFLICT (id) DO UPDATE
         SET signer_name = EXCLUDED.signer_name, signer_title = EXCLUDED.signer_title,
             signer_email = EXCLUDED.signer_email, updated_at = NOW()`,
        [signerName, signerTitle, signerEmail]
      );
    });

    res.json(await getPlatformEmailConfiguration());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save email templates' });
  }
});

export default router;

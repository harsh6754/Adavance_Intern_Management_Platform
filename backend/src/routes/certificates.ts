import { Router, Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRole, requireSameTenant } from '../middleware/rbac';
import { createNotification } from '../services/audit';

const router = Router({ mergeParams: true });

const certSchema = Joi.object({
  internId: Joi.string().uuid().required(),
  title: Joi.string().required(),
  description: Joi.string().allow('', null),
});

const templateSchema = Joi.object({
  name: Joi.string().trim().min(2).max(255).required(),
  title: Joi.string().trim().min(2).max(255).required(),
  body: Joi.string().trim().min(1).max(10000).required(),
  footer: Joi.string().allow('', null),
  scope: Joi.string().valid('PLATFORM', 'COMPANY', 'PLATFORM_OVERRIDE'),
  companyDomain: Joi.string().trim().max(255),
});

const issueSchema = Joi.object({
  templateId: Joi.string().uuid().required(),
  internId: Joi.string().uuid(),
  internIds: Joi.array().items(Joi.string().uuid()),
  issueToAll: Joi.boolean().default(false),
});

function renderCertificateText(
  body: string,
  intern: { firstName: string; lastName: string; internId?: string },
  companyName: string
): string {
  const fullName = `${intern.firstName} ${intern.lastName}`.trim();
  return body
    .replace(/{{name}}/gi, fullName)
    .replace(/{{full_name}}/gi, fullName)
    .replace(/{{first_name}}/gi, intern.firstName)
    .replace(/{{last_name}}/gi, intern.lastName)
    .replace(/{{intern_id}}/gi, intern.internId || '')
    .replace(/{{company_name}}/gi, companyName);
}

interface CertificateTemplate {
  id: string;
  name: string;
  title: string;
  body: string;
  footer: string | null;
  scope: 'PLATFORM' | 'COMPANY' | 'PLATFORM_OVERRIDE';
  source_platform_template_id: string | null;
  is_deleted: boolean;
  company_domain?: string | null;
  company_name?: string | null;
}

const templateMigrations = new Map<string, Promise<void>>();

function ensureCertificateTemplateTables(schema: string): Promise<void> {
  const existing = templateMigrations.get(schema);
  if (existing) return existing;

  const migration = (async () => {
    await query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await query(`
      CREATE TABLE IF NOT EXISTS public.platform_certificate_templates (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        title VARCHAR(255) NOT NULL,
        body TEXT NOT NULL,
        footer TEXT,
        created_by UUID,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'certificate_templates')} (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        title VARCHAR(255) NOT NULL,
        body TEXT NOT NULL,
        footer TEXT,
        is_default BOOLEAN DEFAULT false,
        created_by UUID,
        source_platform_template_id UUID,
        is_deleted BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await query(`ALTER TABLE ${tenantTable(schema, 'certificate_templates')} ADD COLUMN IF NOT EXISTS source_platform_template_id UUID`);
    await query(`ALTER TABLE ${tenantTable(schema, 'certificate_templates')} ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false`);
    await query(`CREATE UNIQUE INDEX IF NOT EXISTS certificate_templates_platform_source_idx ON ${tenantTable(schema, 'certificate_templates')} (source_platform_template_id) WHERE source_platform_template_id IS NOT NULL`);
  })().catch((error: unknown) => {
    templateMigrations.delete(schema);
    throw error;
  });
  templateMigrations.set(schema, migration);
  return migration;
}

function isPlatformAdmin(req: Request): boolean {
  return req.user?.role?.toUpperCase() === 'PLATFORM_ADMIN';
}

function canManageTemplates(req: Request): boolean {
  const role = req.user?.role?.toUpperCase();
  return role === 'PLATFORM_ADMIN' || ['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'].includes(role || '')
    || Boolean(req.user?.permissions?.includes('MANAGE_CERTIFICATE_TEMPLATES'));
}

function canIssueCertificates(req: Request): boolean {
  const role = req.user?.role?.toUpperCase();
  return role === 'PLATFORM_ADMIN' || ['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'].includes(role || '')
    || Boolean(req.user?.permissions?.includes('ISSUE_CERTIFICATES'));
}

function requireCertificateTenant(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || !req.tenantSchema) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!isPlatformAdmin(req) && req.user.schemaName !== req.tenantSchema) {
    res.status(403).json({ error: 'Tenant access denied' });
    return;
  }
  next();
}

async function resolveCompanyDomain(domain: string) {
  return queryOne<{ schema_name: string; domain: string; name: string }>(
    `SELECT schema_name, domain, name FROM public.companies WHERE domain = $1 AND status = 'ACTIVE'`,
    [domain]
  );
}

async function tenantTemplateRows(schema: string, domain: string, companyName: string): Promise<CertificateTemplate[]> {
  await ensureCertificateTemplateTables(schema);
  const rows = await query<Omit<CertificateTemplate, 'scope'> & { source_platform_template_id: string | null }>(
    `SELECT id, name, title, body, footer, source_platform_template_id, is_deleted, created_at, updated_at
     FROM ${tenantTable(schema, 'certificate_templates')} ORDER BY created_at DESC`
  );
  return rows.map((row) => ({
    ...row,
    scope: row.source_platform_template_id ? 'PLATFORM_OVERRIDE' : 'COMPANY',
    company_domain: domain,
    company_name: companyName,
  }));
}

router.use('/:domain/certificates', authenticate, resolveTenant, requireCertificateTenant);

router.get('/:domain/certificates', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const isIntern = req.user!.role === 'INTERN';

    let certs;
    if (isIntern) {
      certs = await query(
        `SELECT c.* FROM ${tenantTable(schema, 'certificates')} c
         JOIN ${tenantTable(schema, 'interns')} i ON c.intern_id = i.id
         JOIN ${tenantTable(schema, 'users')} u ON i.user_id = u.id
         WHERE u.id = $1 ORDER BY c.created_at DESC`,
        [req.user!.userId]
      );
    } else {
      certs = await query(
        `SELECT c.*, i.intern_id, u.first_name || ' ' || u.last_name AS intern_name
         FROM ${tenantTable(schema, 'certificates')} c
         JOIN ${tenantTable(schema, 'interns')} i ON c.intern_id = i.id
         JOIN ${tenantTable(schema, 'users')} u ON i.user_id = u.id
         ORDER BY c.created_at DESC`
      );
    }
    res.json(certs);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch certificates' });
  }
});

router.get('/:domain/certificates/templates', async (req: Request, res: Response) => {
  try {
    await ensureCertificateTemplateTables(req.tenantSchema!);
    const platformTemplates = await query<Omit<CertificateTemplate, 'scope' | 'source_platform_template_id' | 'is_deleted'>>(
      `SELECT id, name, title, body, footer, created_at, updated_at
       FROM public.platform_certificate_templates ORDER BY created_at DESC`
    );
    let companyTemplates: CertificateTemplate[];
    if (isPlatformAdmin(req)) {
      const companies = await query<{ schema_name: string; domain: string; name: string }>(
        `SELECT schema_name, domain, name FROM public.companies ORDER BY name`
      );
      companyTemplates = (await Promise.all(companies.map((company) =>
        tenantTemplateRows(company.schema_name, company.domain, company.name)
      ))).flat().filter((template) => !template.is_deleted);
    } else {
      companyTemplates = await tenantTemplateRows(req.tenantSchema!, req.company?.domain || req.params.domain, req.company?.name || req.params.domain);
    }

    if (isPlatformAdmin(req)) {
      res.json([
        ...platformTemplates.map((template) => ({
          ...template,
          scope: 'PLATFORM' as const,
          source_platform_template_id: null,
          is_deleted: false,
          company_domain: null,
          company_name: null,
        })),
        ...companyTemplates,
      ]);
      return;
    }

    const overrides = new Map(companyTemplates
      .filter((template) => template.source_platform_template_id)
      .map((template) => [template.source_platform_template_id!, template]));
    const hiddenPlatformIds = new Set(companyTemplates
      .filter((template) => template.source_platform_template_id && template.is_deleted)
      .map((template) => template.source_platform_template_id!));
    const visiblePlatformTemplates = platformTemplates
      .filter((template) => !hiddenPlatformIds.has(template.id))
      .map((template) => overrides.get(template.id) || {
        ...template,
        scope: 'PLATFORM' as const,
        source_platform_template_id: null,
        is_deleted: false,
        company_domain: null,
        company_name: null,
      });
    res.json([
      ...visiblePlatformTemplates,
      ...companyTemplates.filter((template) => !template.source_platform_template_id && !template.is_deleted),
    ]);
  } catch (err) {
    console.error('Certificate template fetch failed:', err);
    res.status(500).json({ error: 'Failed to fetch certificate templates' });
  }
});

router.post('/:domain/certificates/templates', async (req: Request, res: Response) => {
  try {
    const { error, value } = templateSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    if (!canManageTemplates(req)) {
      res.status(403).json({ error: 'Certificate template management permission required' });
      return;
    }
    await ensureCertificateTemplateTables(req.tenantSchema!);

    const platformScope = value.scope === 'PLATFORM';
    if (platformScope && !isPlatformAdmin(req)) {
      res.status(403).json({ error: 'Only platform admins can create shared default templates' });
      return;
    }

    if (platformScope) {
      const template = await queryOne(
        `INSERT INTO public.platform_certificate_templates (name, title, body, footer, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING *, 'PLATFORM' AS scope`,
        [value.name, value.title, value.body, value.footer || null, req.user!.userId]
      );
      res.status(201).json(template);
      return;
    }

    let schema = req.tenantSchema!;
    let companyDomain = req.company?.domain || req.params.domain;
    let companyName = req.company?.name || req.params.domain;
    if (isPlatformAdmin(req) && value.companyDomain) {
      const targetCompany = await resolveCompanyDomain(value.companyDomain);
      if (!targetCompany) {
        res.status(404).json({ error: 'Company not found or not active' });
        return;
      }
      schema = targetCompany.schema_name;
      companyDomain = targetCompany.domain;
      companyName = targetCompany.name;
    }
    await ensureCertificateTemplateTables(schema);
    const template = await queryOne(
      `INSERT INTO ${tenantTable(schema, 'certificate_templates')} (name, title, body, footer, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *, 'COMPANY' AS scope, $6::text AS company_domain, $7::text AS company_name`,
      [value.name, value.title, value.body, value.footer || null, req.user!.userId, companyDomain, companyName]
    );
    res.status(201).json(template);
  } catch (err) {
    console.error('Certificate template request failed:', err);
    res.status(500).json({ error: 'Failed to create certificate template' });
  }
});

router.patch('/:domain/certificates/templates/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageTemplates(req)) {
      res.status(403).json({ error: 'Certificate template management permission required' });
      return;
    }
    await ensureCertificateTemplateTables(req.tenantSchema!);
    const { error, value } = templateSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const scope = value.scope || 'COMPANY';
    if (scope === 'PLATFORM' && isPlatformAdmin(req)) {
      const template = await queryOne(
        `UPDATE public.platform_certificate_templates
         SET name = $1, title = $2, body = $3, footer = $4, updated_at = NOW()
         WHERE id = $5 RETURNING *, 'PLATFORM' AS scope`,
        [value.name, value.title, value.body, value.footer || null, req.params.id]
      );
      if (!template) {
        res.status(404).json({ error: 'Platform certificate template not found' });
        return;
      }
      res.json(template);
      return;
    }

    if (scope === 'PLATFORM' && !isPlatformAdmin(req)) {
      await ensureCertificateTemplateTables(req.tenantSchema!);
      const template = await queryOne(
        `INSERT INTO ${tenantTable(req.tenantSchema!, 'certificate_templates')}
           (name, title, body, footer, created_by, source_platform_template_id, is_deleted)
         SELECT $1, $2, $3, $4, $5, platform_template.id, false
         FROM public.platform_certificate_templates platform_template
         WHERE platform_template.id = $6
         ON CONFLICT (source_platform_template_id) WHERE source_platform_template_id IS NOT NULL
         DO UPDATE SET name = EXCLUDED.name, title = EXCLUDED.title, body = EXCLUDED.body,
                       footer = EXCLUDED.footer, is_deleted = false, updated_at = NOW()
         RETURNING *, 'PLATFORM_OVERRIDE' AS scope`,
        [value.name, value.title, value.body, value.footer || null, req.user!.userId, req.params.id]
      );
      if (!template) {
        res.status(404).json({ error: 'Platform certificate template not found' });
        return;
      }
      res.json(template);
      return;
    }

    let schema = req.tenantSchema!;
    let companyDomain = req.company?.domain || req.params.domain;
    let companyName = req.company?.name || req.params.domain;
    if (isPlatformAdmin(req) && value.companyDomain) {
      const targetCompany = await resolveCompanyDomain(value.companyDomain);
      if (!targetCompany) {
        res.status(404).json({ error: 'Company not found or not active' });
        return;
      }
      schema = targetCompany.schema_name;
      companyDomain = targetCompany.domain;
      companyName = targetCompany.name;
    } else if (!isPlatformAdmin(req) && value.companyDomain && value.companyDomain !== companyDomain) {
      res.status(403).json({ error: 'You can only manage templates for your company' });
      return;
    }
    await ensureCertificateTemplateTables(schema);
    const template = await queryOne(
      `UPDATE ${tenantTable(schema, 'certificate_templates')}
       SET name = $1, title = $2, body = $3, footer = $4, updated_at = NOW()
       WHERE id = $5 AND is_deleted = false
       RETURNING *, CASE WHEN source_platform_template_id IS NULL THEN 'COMPANY' ELSE 'PLATFORM_OVERRIDE' END AS scope,
                 $6::text AS company_domain, $7::text AS company_name`,
      [value.name, value.title, value.body, value.footer || null, req.params.id, companyDomain, companyName]
    );
    if (!template) {
      res.status(404).json({ error: 'Company certificate template not found' });
      return;
    }
    res.json(template);
  } catch (err) {
    console.error('Certificate template update failed:', err);
    res.status(500).json({ error: 'Failed to update certificate template' });
  }
});

router.delete('/:domain/certificates/templates/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageTemplates(req)) {
      res.status(403).json({ error: 'Certificate template management permission required' });
      return;
    }
    await ensureCertificateTemplateTables(req.tenantSchema!);
    const scope = String(req.query.scope || 'COMPANY');
    if (scope === 'PLATFORM' && isPlatformAdmin(req)) {
      const result = await query(`DELETE FROM public.platform_certificate_templates WHERE id = $1 RETURNING id`, [req.params.id]);
      if (!result.length) {
        res.status(404).json({ error: 'Platform certificate template not found' });
        return;
      }
      res.json({ success: true });
      return;
    }

    if (scope === 'PLATFORM' && !isPlatformAdmin(req)) {
      await ensureCertificateTemplateTables(req.tenantSchema!);
      const result = await query(
        `INSERT INTO ${tenantTable(req.tenantSchema!, 'certificate_templates')}
           (name, title, body, footer, created_by, source_platform_template_id, is_deleted)
         SELECT name, title, body, footer, $1, id, true
         FROM public.platform_certificate_templates WHERE id = $2
         ON CONFLICT (source_platform_template_id) WHERE source_platform_template_id IS NOT NULL
         DO UPDATE SET is_deleted = true, updated_at = NOW()
         RETURNING id`,
        [req.user!.userId, req.params.id]
      );
      if (!result.length) {
        res.status(404).json({ error: 'Platform certificate template not found' });
        return;
      }
      res.json({ success: true });
      return;
    }

    let schema = req.tenantSchema!;
    let companyDomain = req.company?.domain || req.params.domain;
    if (isPlatformAdmin(req) && typeof req.query.companyDomain === 'string') {
      const targetCompany = await resolveCompanyDomain(req.query.companyDomain);
      if (!targetCompany) {
        res.status(404).json({ error: 'Company not found or not active' });
        return;
      }
      schema = targetCompany.schema_name;
      companyDomain = targetCompany.domain;
    } else if (!isPlatformAdmin(req) && typeof req.query.companyDomain === 'string' && req.query.companyDomain !== companyDomain) {
      res.status(403).json({ error: 'You can only manage templates for your company' });
      return;
    }
    await ensureCertificateTemplateTables(schema);
    const template = await queryOne<{ id: string; source_platform_template_id: string | null }>(
      `SELECT id, source_platform_template_id FROM ${tenantTable(schema, 'certificate_templates')} WHERE id = $1 AND is_deleted = false`,
      [req.params.id]
    );
    if (!template) {
      res.status(404).json({ error: 'Company certificate template not found' });
      return;
    }
    if (template.source_platform_template_id && !isPlatformAdmin(req)) {
      await query(
        `UPDATE ${tenantTable(schema, 'certificate_templates')} SET is_deleted = true, updated_at = NOW() WHERE id = $1`,
        [template.id]
      );
    } else {
      await query(`DELETE FROM ${tenantTable(schema, 'certificate_templates')} WHERE id = $1`, [template.id]);
    }
    res.json({ success: true, companyDomain });
  } catch (err) {
    console.error('Certificate template deletion failed:', err);
    res.status(500).json({ error: 'Failed to delete certificate template' });
  }
});

router.post('/:domain/certificates/issue', async (req: Request, res: Response) => {
  try {
    if (!canIssueCertificates(req)) {
      res.status(403).json({ error: 'Certificate issuance permission required' });
      return;
    }
    const { error, value } = issueSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    await ensureCertificateTemplateTables(schema);
    let template = await queryOne<{ id: string; title: string; body: string; footer?: string | null }>(
      `SELECT id, title, body, footer FROM ${tenantTable(schema, 'certificate_templates')} WHERE id = $1 AND is_deleted = false`,
      [value.templateId]
    );
    if (!template) {
      template = await queryOne<{ id: string; title: string; body: string; footer?: string | null }>(
        `SELECT platform_template.id, platform_template.title, platform_template.body, platform_template.footer
         FROM public.platform_certificate_templates platform_template
         WHERE platform_template.id = $1
           AND NOT EXISTS (
             SELECT 1 FROM ${tenantTable(schema, 'certificate_templates')} tenant_template
             WHERE tenant_template.source_platform_template_id = platform_template.id AND tenant_template.is_deleted = true
           )`,
        [value.templateId]
      );
    }

    if (!template) {
      res.status(404).json({ error: 'Certificate template not found' });
      return;
    }

    let interns: Array<{ id: string; intern_id: string; user_id: string; first_name: string; last_name: string }> = [];
    if (value.issueToAll) {
      interns = await query(
        `SELECT i.id, i.intern_id, u.id AS user_id, u.first_name, u.last_name
         FROM ${tenantTable(schema, 'interns')} i
         JOIN ${tenantTable(schema, 'users')} u ON i.user_id = u.id
         WHERE u.role = 'INTERN' ORDER BY u.first_name, u.last_name`
      );
    } else {
      const internIds = value.internIds && value.internIds.length > 0 ? value.internIds : value.internId ? [value.internId] : [];
      if (internIds.length === 0) {
        res.status(400).json({ error: 'Select at least one intern' });
        return;
      }

      interns = await query(
        `SELECT i.id, i.intern_id, u.id AS user_id, u.first_name, u.last_name
         FROM ${tenantTable(schema, 'interns')} i
         JOIN ${tenantTable(schema, 'users')} u ON i.user_id = u.id
         WHERE i.id = ANY($1::uuid[]) OR u.id = ANY($1::uuid[])`,
        [internIds]
      );
    }

    const createdCertificates = [] as Array<Record<string, unknown>>;
    for (const intern of interns) {
      const renderedBody = renderCertificateText(
        template.body,
        { firstName: intern.first_name, lastName: intern.last_name, internId: intern.intern_id },
        req.company?.name || req.params.domain
      );
      const fullBody = template.footer ? `${renderedBody}\n\n${template.footer}` : renderedBody;

      const cert = await queryOne(
        `INSERT INTO ${tenantTable(schema, 'certificates')} (intern_id, title, description, status, issued_at, approved_by)
         VALUES ($1, $2, $3, 'ISSUED', NOW(), $4) RETURNING *`,
        [intern.id, template.title, fullBody, req.user!.userId]
      );

      if (cert) {
        createdCertificates.push(cert);
        await createNotification(
          schema,
          intern.user_id,
          'Certificate Issued',
          `Your certificate "${template.title}" has been issued.`,
          'CERTIFICATE'
        );
      }
    }

    res.status(201).json(createdCertificates);
  } catch (err) {
    res.status(500).json({ error: 'Failed to issue certificates' });
  }
});

router.post('/:domain/certificates', requireMinRole('TEAM_LEAD'), async (req: Request, res: Response) => {
  try {
    const { error, value } = certSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const cert = await queryOne(
      `INSERT INTO ${tenantTable(schema, 'certificates')} (intern_id, title, description)
       VALUES ($1, $2, $3) RETURNING *`,
      [value.internId, value.title, value.description]
    );

    const intern = await queryOne<{ user_id: string }>(
      `SELECT user_id FROM ${tenantTable(schema, 'interns')} WHERE id = $1`,
      [value.internId]
    );
    if (intern) {
      await createNotification(
        schema,
        intern.user_id,
        'Certificate Request',
        `Certificate "${value.title}" is pending approval`,
        'CERTIFICATE'
      );
    }

    res.status(201).json(cert);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create certificate request' });
  }
});

router.patch('/:domain/certificates/:id/approve', requireMinRole('DIRECTOR'), async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const cert = await queryOne(
      `UPDATE ${tenantTable(schema, 'certificates')}
       SET status = 'ISSUED', approved_by = $1, issued_at = NOW()
       WHERE id = $2 RETURNING *`,
      [req.user!.userId, req.params.id]
    );
    if (!cert) {
      res.status(404).json({ error: 'Certificate not found' });
      return;
    }
    res.json(cert);
  } catch (err) {
    res.status(500).json({ error: 'Failed to approve certificate' });
  }
});

router.get('/:domain/notifications', authenticate, resolveTenant, requireSameTenant, async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const notifications = await query(
      `SELECT * FROM ${tenantTable(schema, 'notifications')}
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user!.userId]
    );
    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

router.get('/:domain/notifications/summary', authenticate, resolveTenant, requireSameTenant, async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const [notifications, unread] = await Promise.all([
      query(
        `SELECT id, title, message, type, is_read, created_at
         FROM ${tenantTable(schema, 'notifications')}
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 8`,
        [req.user!.userId]
      ),
      queryOne<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ${tenantTable(schema, 'notifications')}
         WHERE user_id = $1 AND is_read = false`,
        [req.user!.userId]
      ),
    ]);
    res.json({ notifications, unreadCount: unread?.count ?? 0 });
  } catch (err) {
    console.error('Failed to fetch notification summary:', err);
    res.status(500).json({ error: 'Failed to fetch notification summary' });
  }
});

router.patch('/:domain/notifications/read-all', authenticate, resolveTenant, requireSameTenant, async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const result = await query(
      `UPDATE ${tenantTable(schema, 'notifications')}
       SET is_read = true
       WHERE user_id = $1 AND is_read = false
       RETURNING id`,
      [req.user!.userId]
    );
    res.json({ updatedCount: result.length });
  } catch (err) {
    console.error('Failed to mark notifications as read:', err);
    res.status(500).json({ error: 'Failed to mark notifications as read' });
  }
});

router.patch('/:domain/notifications/:id/read', authenticate, resolveTenant, requireSameTenant, async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const notification = await queryOne<{ id: string }>(
      `UPDATE ${tenantTable(schema, 'notifications')}
       SET is_read = true
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [req.params.id, req.user!.userId]
    );
    if (!notification) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ message: 'Notification marked as read' });
  } catch (err) {
    console.error('Failed to mark notification as read:', err);
    res.status(500).json({ error: 'Failed to mark notification as read' });
  }
});

export default router;

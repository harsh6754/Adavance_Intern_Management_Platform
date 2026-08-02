import { Router, Request, Response } from 'express';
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
  name: Joi.string().required(),
  title: Joi.string().required(),
  body: Joi.string().required(),
  footer: Joi.string().allow('', null),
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

router.use('/:domain/certificates', authenticate, resolveTenant, requireSameTenant);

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

router.get('/:domain/certificates/templates', requireMinRole('SUPER_ADMIN'), async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const templates = await query(
      `SELECT * FROM ${tenantTable(schema, 'certificate_templates')} ORDER BY created_at DESC`
    );
    res.json(templates);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch certificate templates' });
  }
});

router.post('/:domain/certificates/templates', requireMinRole('SUPER_ADMIN'), async (req: Request, res: Response) => {
  try {
    const { error, value } = templateSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;

    try {
      const template = await queryOne(
        `INSERT INTO ${tenantTable(schema, 'certificate_templates')} (name, title, body, footer, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [value.name, value.title, value.body, value.footer || null, req.user!.userId]
      );

      res.status(201).json(template);
    } catch (err) {
      if (err instanceof Error && /relation .*certificate_templates.* does not exist/i.test(err.message)) {
        await query(`CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'certificate_templates')} (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          name VARCHAR(255) NOT NULL,
          title VARCHAR(255) NOT NULL,
          body TEXT NOT NULL,
          footer TEXT,
          is_default BOOLEAN DEFAULT false,
          created_by UUID,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )`);

        const template = await queryOne(
          `INSERT INTO ${tenantTable(schema, 'certificate_templates')} (name, title, body, footer, created_by)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [value.name, value.title, value.body, value.footer || null, req.user!.userId]
        );

        res.status(201).json(template);
        return;
      }

      console.error('Certificate template creation failed:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create certificate template' });
    }
  } catch (err) {
    console.error('Certificate template request failed:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create certificate template' });
  }
});

router.post('/:domain/certificates/issue', requireMinRole('SUPER_ADMIN'), async (req: Request, res: Response) => {
  try {
    const { error, value } = issueSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const template = await queryOne<{ id: string; title: string; body: string; footer?: string | null }>(
      `SELECT * FROM ${tenantTable(schema, 'certificate_templates')} WHERE id = $1`,
      [value.templateId]
    );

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

export default router;

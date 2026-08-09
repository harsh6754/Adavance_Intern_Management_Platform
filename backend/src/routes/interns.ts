import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, withTransaction, tenantTable, ensureTenantLeaveTables } from '../db';
import { hashPassword, generateTempPassword } from '../utils/password';
import { buildInternId, buildPortalUrl } from '../utils/tenant';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRole, requireSameTenant } from '../middleware/rbac';
import { requirePolicy } from '../middleware/abac';
import { logAudit, createNotification } from '../services/audit';
import { saveInternReportingAssignment, getInternReportingAssignment, getVisibleInternUserIds } from '../utils/hierarchy';

const router = Router({ mergeParams: true });

const internSchema = Joi.object({
  firstName: Joi.string().required(),
  lastName: Joi.string().required(),
  teamId: Joi.string().uuid().required(),
  departmentId: Joi.string().uuid().required(),
  internshipCycle: Joi.string().required(),
  startDate: Joi.date().iso(),
  endDate: Joi.date().iso(),
  skills: Joi.array().items(Joi.string()),
  vpUserId: Joi.string().uuid().allow(null),
  directorUserId: Joi.string().uuid().allow(null),
  managerUserId: Joi.string().uuid().allow(null),
  teamLeadUserId: Joi.string().uuid().allow(null),
  leaveConfig: Joi.array().items(
    Joi.object({
      code: Joi.string().required(),
      enabled: Joi.boolean().default(true),
      allocatedDays: Joi.number().min(0).default(0),
    })
  ).default([]),
});

router.use('/:domain/interns', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/interns', requireMinRole('TEAM_LEAD'), async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const visibleInternIds = req.user!.role === 'INTERN'
      ? [req.user!.userId]
      : await getVisibleInternUserIds(schema, req.user!);
    const interns = await query(
      `SELECT i.*, u.first_name, u.last_name, u.email, u.is_active,
              t.name AS team_name, d.name AS department_name
       FROM ${tenantTable(schema, 'interns')} i
       JOIN ${tenantTable(schema, 'users')} u ON i.user_id = u.id
       LEFT JOIN ${tenantTable(schema, 'teams')} t ON i.team_id = t.id
       LEFT JOIN ${tenantTable(schema, 'departments')} d ON i.department_id = d.id
       WHERE u.id = ANY($1::uuid[]) OR $2::boolean
       ORDER BY i.created_at DESC`,
      [visibleInternIds, req.user!.role === 'PLATFORM_ADMIN' || req.user!.role === 'SUPER_ADMIN' || req.user!.role === 'PRIMARY_ADMIN']
    );
    res.json(interns);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch interns' });
  }
});

router.get('/:domain/interns/me', async (req: Request, res: Response) => {
  try {
    if (req.user!.role !== 'INTERN') {
      res.status(403).json({ error: 'Intern access only' });
      return;
    }

    const schema = req.tenantSchema!;
    const intern = await queryOne(
      `SELECT i.*, u.first_name, u.last_name, u.email,
              t.name AS team_name, d.name AS department_name
       FROM ${tenantTable(schema, 'interns')} i
       JOIN ${tenantTable(schema, 'users')} u ON i.user_id = u.id
       LEFT JOIN ${tenantTable(schema, 'teams')} t ON i.team_id = t.id
       LEFT JOIN ${tenantTable(schema, 'departments')} d ON i.department_id = d.id
       WHERE u.id = $1`,
      [req.user!.userId]
    );
    const reporting = await getInternReportingAssignment(schema, req.user!.userId);
    res.json({ ...intern, reporting });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch intern profile' });
  }
});

router.patch('/:domain/interns/:id/assignments', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const assignmentSchema = Joi.object({
      vpUserId: Joi.string().uuid().allow(null),
      directorUserId: Joi.string().uuid().allow(null),
      managerUserId: Joi.string().uuid().allow(null),
      teamLeadUserId: Joi.string().uuid().allow(null),
    }).validate(req.body);

    if (assignmentSchema.error) {
      res.status(400).json({ error: assignmentSchema.error.details[0].message });
      return;
    }

    const existingIntern = await queryOne<{ user_id: string }>(
      `SELECT user_id FROM ${tenantTable(schema, 'interns')} WHERE id = $1`,
      [req.params.id]
    );

    if (!existingIntern) {
      res.status(404).json({ error: 'Intern not found' });
      return;
    }

    await saveInternReportingAssignment(schema, existingIntern.user_id, assignmentSchema.value);
    res.json({ message: 'Reporting hierarchy updated' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update reporting hierarchy' });
  }
});

router.post('/:domain/interns', requirePolicy('manageInterns'), async (req: Request, res: Response) => {
  try {
    const { error, value } = internSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const companyCode = req.user!.companyCode;
    const domain = req.params.domain;
    const tempPassword = generateTempPassword(12);
    const passwordHash = await hashPassword(tempPassword);

    // Ensure leave tables exist before the transaction queries them
    await ensureTenantLeaveTables(schema);

    const result = await withTransaction(async (client) => {
      const seqResult = await client.query(
        `UPDATE ${tenantTable(schema, 'intern_id_sequence')}
         SET last_number = last_number + 1 RETURNING last_number`
      );
      const seq = seqResult.rows[0].last_number as number;
      const internId = buildInternId(companyCode, seq);
      const placeholderEmail = `${internId.toLowerCase()}@${domain}.intern.local`;

      const userResult = await client.query(
        `INSERT INTO ${tenantTable(schema, 'users')}
         (email, password_hash, first_name, last_name, role, intern_id, department_id, team_id, must_change_password)
         VALUES ($1, $2, $3, $4, 'INTERN', $5, $6, $7, true) RETURNING *`,
        [
          placeholderEmail,
          passwordHash,
          value.firstName,
          value.lastName,
          internId,
          value.departmentId,
          value.teamId,
        ]
      );
      const user = userResult.rows[0];

      const internResult = await client.query(
        `INSERT INTO ${tenantTable(schema, 'interns')}
         (intern_id, user_id, team_id, department_id, internship_cycle, start_date, end_date, skills)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [
          internId,
          user.id,
          value.teamId,
          value.departmentId,
          value.internshipCycle,
          value.startDate,
          value.endDate,
          JSON.stringify(value.skills || []),
        ]
      );

      const leaveTypeRows = await client.query(
        `SELECT id, code, name, default_allocation_days FROM ${tenantTable(schema, 'leave_types')} WHERE is_enabled = true`
      );

      type LeaveConfigItem = {
        code: string;
        enabled?: boolean;
        allocatedDays?: number;
      };

      const selectedConfigs: LeaveConfigItem[] = Array.isArray(value.leaveConfig) && value.leaveConfig.length > 0
        ? value.leaveConfig as LeaveConfigItem[]
        : leaveTypeRows.rows.map((row: { code: string; default_allocation_days: number | string | null }) => ({
            code: row.code,
            enabled: true,
            allocatedDays: Number(row.default_allocation_days || 0),
          }));

      const selectedLeaves = new Map<string, number>(
        selectedConfigs
          .filter((item: LeaveConfigItem) => Boolean(item.enabled))
          .map((item: LeaveConfigItem) => [String(item.code).toUpperCase(), Number(item.allocatedDays || 0)])
      );

      for (const leaveType of leaveTypeRows.rows) {
        const allocatedDays = Number(selectedLeaves.get(String(leaveType.code).toUpperCase()) ?? 0);
        if (allocatedDays <= 0) continue;

        await client.query(
          `INSERT INTO ${tenantTable(schema, 'leave_balances')} (user_id, leave_type_id, allocated_days, approved_days, pending_days)
           VALUES ($1, $2, $3, 0, 0)
           ON CONFLICT (user_id, leave_type_id) DO UPDATE SET allocated_days = EXCLUDED.allocated_days, updated_at = NOW()`,
          [user.id, leaveType.id, allocatedDays]
        );
      }

      await saveInternReportingAssignment(schema, user.id, {
        vpUserId: value.vpUserId || null,
        directorUserId: value.directorUserId || null,
        managerUserId: value.managerUserId || null,
        teamLeadUserId: value.teamLeadUserId || null,
      });

      await logAudit(client, schema, {
        userId: req.user!.userId,
        action: 'INTERN_CREATED',
        entityType: 'intern',
        entityId: internResult.rows[0].id,
        details: { internId },
      });

      return { user, intern: internResult.rows[0], internId };
    });

    const portalUrl = buildPortalUrl(
      process.env.PORTAL_BASE_URL || 'http://localhost:3000',
      domain
    );

    res.status(201).json({
      intern: result.intern,
      credentials: {
        internId: result.internId,
        temporaryPassword: tempPassword,
        portalUrl,
        loginInstructions: `Select company "${domain}" and login with Intern ID: ${result.internId}`,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create intern' });
  }
});

export default router;

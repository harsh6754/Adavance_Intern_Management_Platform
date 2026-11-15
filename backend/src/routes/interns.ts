import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, withTransaction, tenantTable, ensureTenantLeaveTables } from '../db';
import { hashPassword, generateTempPassword } from '../utils/password';
import { buildInternId, buildPortalUrl } from '../utils/tenant';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRoleOrPermission, requireSameTenant } from '../middleware/rbac';
import { requirePolicy } from '../middleware/abac';
import { logAudit, createNotification } from '../services/audit';
import {
  ensureReportingHierarchy,
  getEffectiveRoleHierarchy,
  getRoleHierarchyRank,
  saveReportingLine,
  getInternReportingAssignment,
  getVisibleInternUserIds,
} from '../utils/hierarchy';
import { sendAccountCredentialsEmail } from '../utils/email';

const router = Router({ mergeParams: true });

const internSchema = Joi.object({
  email: Joi.string().trim().email().lowercase().required(),
  firstName: Joi.string().required(),
  lastName: Joi.string().required(),
  teamId: Joi.string().uuid().allow(null),
  departmentId: Joi.string().uuid().allow(null),
  internshipCycle: Joi.string().required(),
  startDate: Joi.date().iso(),
  endDate: Joi.date().iso(),
  skills: Joi.array().items(Joi.string()),
  reportsToUserId: Joi.string().uuid().allow(null),
  leaveConfig: Joi.array().items(
    Joi.object({
      code: Joi.string().required(),
      enabled: Joi.boolean().default(true),
      allocatedDays: Joi.number().min(0).default(0),
    })
  ).default([]),
});

router.use('/:domain/interns', authenticate, resolveTenant, requireSameTenant);

router.get(
  '/:domain/interns',
  requireMinRoleOrPermission('TEAM_LEAD', 'VIEW_INTERNS', 'MANAGE_INTERNS'),
  async (req: Request, res: Response) => {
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
  }
);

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
    const canManageReporting = ['SUPER_ADMIN', 'PRIMARY_ADMIN', 'DIRECTOR'].includes(req.user?.role || '') ||
      req.user?.permissions?.some((permission) => ['MANAGE_INTERNS', 'EDIT_INTERN'].includes(permission));
    if (!canManageReporting) {
      res.status(403).json({ error: 'Permission to manage intern reporting lines is required.' });
      return;
    }

    const { error, value } = Joi.object({
      reportsToUserId: Joi.string().uuid().required(),
    }).validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const intern = await queryOne<{ user_id: string }>(
      `SELECT user_id FROM ${tenantTable(schema, 'interns')} WHERE id = $1`,
      [req.params.id]
    );
    if (!intern) {
      res.status(404).json({ error: 'Intern not found' });
      return;
    }

    const supervisor = await queryOne<{ id: string; role: string }>(
      `SELECT id, role FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND is_active = true`,
      [value.reportsToUserId]
    );
    const [internLevel, supervisorLevel] = supervisor
      ? await Promise.all([
          getRoleHierarchyRank(schema, 'INTERN'),
          getRoleHierarchyRank(schema, supervisor.role),
        ])
      : [null, null];
    if (!supervisor || supervisor.id === intern.user_id || ['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(supervisor.role.toUpperCase()) || internLevel === null || supervisorLevel === null || supervisorLevel <= internLevel) {
      res.status(400).json({ error: "Select an active employee with a more senior role as the intern's direct manager." });
      return;
    }

    await saveReportingLine(schema, intern.user_id, supervisor.id);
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
    await ensureReportingHierarchy(schema);
    const reportsToUserId = value.reportsToUserId;
    const hierarchy = await getEffectiveRoleHierarchy(schema);
    const internRole = hierarchy.roles.find((entry) => entry.name === 'INTERN');
    const departmentRequired = internRole?.departmentRequired ?? true;
    const teamRequired = internRole?.teamRequired ?? true;
    const reportsToRequired = internRole?.reportsToRequired ?? true;
    if (
      (departmentRequired && !value.departmentId)
      || (teamRequired && !value.teamId)
      || (reportsToRequired && !reportsToUserId)
    ) {
      res.status(400).json({ error: 'Department, team, and reporting line must meet the configured intern hierarchy requirements.' });
      return;
    }

    const department = value.departmentId ? await queryOne<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_active = true`,
      [value.departmentId]
    ) : null;
    const team = value.teamId ? await queryOne<{ department_id: string }>(
      `SELECT department_id FROM ${tenantTable(schema, 'teams')} WHERE id = $1 AND is_active = true`,
      [value.teamId]
    ) : null;
    if (
      (value.departmentId && !department)
      || (value.teamId && (!team || team.department_id !== value.departmentId))
      || (teamRequired && !team)
    ) {
      res.status(400).json({ error: 'Select an active team that belongs to the chosen department.' });
      return;
    }
    const supervisor = reportsToUserId ? await queryOne<{ id: string; role: string }>(
      `SELECT id, role FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND is_active = true`,
      [reportsToUserId]
    ) : null;
    const internLevel = internRole?.level ?? null;
    const supervisorLevel = supervisor
      ? hierarchy.roles.find((entry) => entry.name === supervisor.role.toUpperCase().replace(/[ -]/g, '_'))?.level ?? null
      : null;
    if (reportsToRequired && !supervisor) {
      res.status(400).json({ error: "Select a direct manager for this intern as required by the company's hierarchy." });
      return;
    }
    if (supervisor && (['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(supervisor.role.toUpperCase()) || internLevel === null || supervisorLevel === null || supervisorLevel <= internLevel)) {
      res.status(400).json({ error: "Select an active employee with a more senior role as the intern's direct manager." });
      return;
    }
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
      const userResult = await client.query(
        `INSERT INTO ${tenantTable(schema, 'users')}
         (email, password_hash, first_name, last_name, role, intern_id, department_id, team_id, reports_to_user_id, must_change_password)
         VALUES ($1, $2, $3, $4, 'INTERN', $5, $6, $7, $8, true) RETURNING *`,
        [
          value.email,
          passwordHash,
          value.firstName,
          value.lastName,
          internId,
          value.departmentId,
          value.teamId,
          reportsToUserId,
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

    let emailSent = false;
    try {
      await sendAccountCredentialsEmail({
        companyName: req.company?.name || domain,
        companyDomain: domain,
        recipientName: `${value.firstName} ${value.lastName}`,
        recipientEmail: value.email,
        accountType: 'Intern',
        role: 'INTERN',
        loginId: result.internId,
        password: tempPassword,
        portalUrl,
      });
      emailSent = true;
    } catch (emailError) {
      console.error(`Failed to send intern credentials email to ${value.email}:`, emailError);
    }

    res.status(201).json({
      intern: result.intern,
      credentials: {
        internId: result.internId,
        temporaryPassword: tempPassword,
        portalUrl,
        loginInstructions: `Select company "${domain}" and login with Intern ID: ${result.internId}`,
        emailSent,
      },
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Failed to create intern' });
  }
});

export default router;

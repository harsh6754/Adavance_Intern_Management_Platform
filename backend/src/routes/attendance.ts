import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable, ensureTenantLeaveTables, withTransaction } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireSameTenant } from '../middleware/rbac';
import { getVisibleInternUserIds, resolveLeaveApprover } from '../utils/hierarchy';

const router = Router({ mergeParams: true });

async function ensureAttendanceSchema(schema: string): Promise<void> {
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'attendance')} ADD COLUMN IF NOT EXISTS timeline_events JSONB DEFAULT '[]'::jsonb`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'attendance')} ADD COLUMN IF NOT EXISTS break_duration_minutes INTEGER DEFAULT 0`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'attendance')} ADD COLUMN IF NOT EXISTS total_working_minutes INTEGER DEFAULT 0`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'leave_requests')} ADD COLUMN IF NOT EXISTS leave_type VARCHAR(50)`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'leave_requests')} ADD COLUMN IF NOT EXISTS comments TEXT`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'leave_requests')} ADD COLUMN IF NOT EXISTS attachment_url TEXT`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'leave_requests')} ADD COLUMN IF NOT EXISTS decision_reason TEXT`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'leave_requests')} ADD COLUMN IF NOT EXISTS total_days NUMERIC(6,2) DEFAULT 0`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'leave_requests')} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`);
  await ensureTenantLeaveTables(schema);
}

const DEFAULT_LEAVE_TYPE_CODES = ['SICK', 'CASUAL', 'WFH', 'FLEXI', 'PAID'] as const;

function normalizeLeaveCode(value: string): string {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '_');
}

function calculateRequestedDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const diffMs = Math.max(0, end.getTime() - start.getTime());
  return Math.max(1, Math.round((diffMs / (1000 * 60 * 60 * 24)) + 1));
}

async function getUserLeaveBalances(schema: string, userId: string, seedDefaults = false) {
  if (seedDefaults) {
    await query(
      `INSERT INTO ${tenantTable(schema, 'leave_balances')} (user_id, leave_type_id, allocated_days, approved_days, pending_days)
       SELECT $1, id, COALESCE(default_allocation_days, 0), 0, 0
       FROM ${tenantTable(schema, 'leave_types')} WHERE is_enabled = true
       ON CONFLICT (user_id, leave_type_id) DO NOTHING`,
      [userId]
    );
  }
  const balances = await query<{ code: string; name: string; allocated_days: string; approved_days: string; pending_days: string; available_days: string; allow_half_day: boolean; requires_attachment: boolean }>(
    `SELECT lt.code, lt.name, lt.allow_half_day, lt.requires_attachment,
            COALESCE(lb.allocated_days, 0) AS allocated_days,
            COALESCE(lb.approved_days, 0) AS approved_days,
            COALESCE(lb.pending_days, 0) AS pending_days,
            COALESCE(lb.allocated_days, 0) - COALESCE(lb.approved_days, 0) - COALESCE(lb.pending_days, 0) AS available_days
     FROM ${tenantTable(schema, 'leave_types')} lt
     LEFT JOIN ${tenantTable(schema, 'leave_balances')} lb
       ON lb.leave_type_id = lt.id AND lb.user_id = $1
     WHERE lt.is_enabled = true
     ORDER BY lt.name ASC`,
    [userId]
  );

  return balances.map((item) => ({
    code: item.code,
    name: item.name,
    allocated_days: Number(item.allocated_days || 0),
    approved_days: Number(item.approved_days || 0),
    pending_days: Number(item.pending_days || 0),
    available_days: Number(item.available_days || 0),
    allow_half_day: item.allow_half_day,
    requires_attachment: item.requires_attachment,
  }));
}

function canViewAttendance(req: Request): boolean {
  if (!req.user) return false;
  if (req.user.role === 'INTERN') return true;
  const role = req.user.role?.toUpperCase();
  if (role === 'DIRECTOR' || role === 'PRIMARY_ADMIN' || role === 'SUPER_ADMIN') return true;
  return Array.isArray(req.user.permissions) && req.user.permissions.includes('VIEW_INTERN_ATTENDANCE');
}

function canApplyLeave(req: Request): boolean {
  if (!req.user) return false;
  const role = req.user.role?.toUpperCase();
  if (['INTERN', 'TEAM_LEAD', 'MANAGER', 'DIRECTOR', 'PRIMARY_ADMIN', 'SUPER_ADMIN'].includes(role)) return true;
  return Array.isArray(req.user.permissions)
    && (req.user.permissions.includes('APPLY_LEAVE') || req.user.permissions.includes('VIEW_LEAVE') || req.user.permissions.includes('VIEW_INTERN_LEAVE'));
}

function canApproveLeave(req: Request): boolean {
  if (!req.user) return false;
  const role = req.user.role?.toUpperCase();
  if (role === 'DIRECTOR' || role === 'PRIMARY_ADMIN' || role === 'SUPER_ADMIN') return true;
  return Array.isArray(req.user.permissions)
    && (req.user.permissions.includes('APPROVE_LEAVE') || req.user.permissions.includes('APPROVE_INTERN_LEAVE'));
}

function canManageLeaveSettings(req: Request): boolean {
  if (!req.user) return false;
  const role = req.user.role?.toUpperCase();
  if (role === 'DIRECTOR' || role === 'PRIMARY_ADMIN' || role === 'SUPER_ADMIN') return true;
  return Array.isArray(req.user.permissions) && req.user.permissions.includes('MANAGE_LEAVE_SETTINGS');
}

function parseTimelineEvents(value: unknown): Array<{ type: string; label: string; timestamp: string }> {
  if (Array.isArray(value)) return value as Array<{ type: string; label: string; timestamp: string }>;
  return [];
}

function buildSummary(records: Array<Record<string, unknown>>, totalInterns: number) {
  const presentCount = records.filter((record) => ['PRESENT', 'ON_BREAK', 'CHECKED_OUT'].includes(String(record.status))).length;
  const absentCount = Math.max(0, totalInterns - presentCount);
  return {
    totalInterns,
    present: presentCount,
    absent: absentCount,
    onLeave: records.filter((record) => String(record.status) === 'LEAVE').length,
    notCheckedIn: records.filter((record) => String(record.status) === 'NOT_CHECKED_IN').length,
  };
}

router.use('/:domain/attendance', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/attendance', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);

    const attendanceAccess = canViewAttendance(req);
    const leaveAccess = canApplyLeave(req) || canApproveLeave(req) || canManageLeaveSettings(req);
    if (!attendanceAccess && !leaveAccess) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const isIntern = req.user!.role === 'INTERN';
    const selfOnly = isIntern || !attendanceAccess;
    const userId = selfOnly ? req.user!.userId : req.query.userId;
    const today = new Date().toISOString().slice(0, 10);

    let history;
    const visibleInternIds = selfOnly ? [req.user!.userId] : await getVisibleInternUserIds(schema, req.user!);
    if (selfOnly || userId) {
      history = await query(
        `SELECT * FROM ${tenantTable(schema, 'attendance')}
         WHERE user_id = $1 ORDER BY date DESC LIMIT 30`,
        [selfOnly ? req.user!.userId : userId]
      );
    } else {
      history = await query(
        `SELECT a.*, u.first_name || ' ' || u.last_name AS user_name, u.intern_id
         FROM ${tenantTable(schema, 'attendance')} a
         JOIN ${tenantTable(schema, 'users')} u ON a.user_id = u.id
         WHERE a.user_id = ANY($1::uuid[]) OR $2::boolean
         ORDER BY a.date DESC LIMIT 100`,
        [visibleInternIds, isIntern]
      );
    }

    const todayRecord = history.find((record) => String(record.date) === today) ?? null;
    const onLeaveTodayRows = await query(
      `SELECT id FROM ${tenantTable(schema, 'leave_requests')} WHERE user_id = ANY($1::uuid[]) AND start_date <= $2 AND end_date >= $2 AND status = 'APPROVED'`,
      [visibleInternIds, today]
    );
    const totalInternsRow = await queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${tenantTable(schema, 'users')} WHERE role = 'INTERN' AND is_active = true`
    );
    const totalInterns = parseInt(totalInternsRow?.count || '0', 10);
    const todayRecords = await query(
      `SELECT * FROM ${tenantTable(schema, 'attendance')} WHERE date = $1`,
      [today]
    );
    const leaveUserIds = [...new Set([req.user!.userId, ...visibleInternIds])];
    const leaveRequests = await query(
      `SELECT lr.*, u.first_name || ' ' || u.last_name AS user_name, u.intern_id
       FROM ${tenantTable(schema, 'leave_requests')} lr
       JOIN ${tenantTable(schema, 'users')} u ON lr.user_id = u.id
       WHERE lr.user_id = ANY($1::uuid[])
       ORDER BY lr.created_at DESC LIMIT 50`,
      [leaveUserIds]
    );
    const leaveBalances = canApplyLeave(req) ? await getUserLeaveBalances(schema, req.user!.userId, true) : [];
    const leaveTypes = await query(
      `SELECT code, name, description, default_allocation_days, is_enabled, requires_attachment, allow_half_day
       FROM ${tenantTable(schema, 'leave_types')} ORDER BY name ASC`
    );

    res.json({
      today: todayRecord,
      history,
      summary: {
        ...buildSummary(todayRecords, totalInterns),
        onLeaveToday: onLeaveTodayRows.length,
      },
      leaveRequests: isIntern ? leaveRequests.filter((request) => request.user_id === req.user!.userId) : leaveRequests,
      leaveBalances,
      leaveTypes,
      canApproveLeave: canApproveLeave(req),
      canApplyLeave: canApplyLeave(req),
      canViewAttendance: attendanceAccess,
      canManageLeaveSettings: canManageLeaveSettings(req),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch attendance' });
  }
});

router.post('/:domain/attendance/check-in', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();

    const existing = await queryOne<Record<string, unknown>>(
      `SELECT * FROM ${tenantTable(schema, 'attendance')} WHERE user_id = $1 AND date = $2`,
      [req.user!.userId, today]
    );

    if (existing && existing.check_in) {
      res.status(400).json({ error: 'You have already checked in today' });
      return;
    }

    const timelineEntry = { type: 'CHECK_IN', label: 'Checked In', timestamp: now };
    const record = existing
      ? await queryOne(
          `UPDATE ${tenantTable(schema, 'attendance')}
           SET check_in = NOW(), status = 'PRESENT', check_out = NULL, break_duration_minutes = 0, total_working_minutes = 0,
               timeline_events = COALESCE(timeline_events, '[]'::jsonb) || $1::jsonb
           WHERE id = $2 RETURNING *`,
          [JSON.stringify([timelineEntry]), existing.id]
        )
      : await queryOne(
          `INSERT INTO ${tenantTable(schema, 'attendance')} (user_id, date, check_in, status, timeline_events, break_duration_minutes, total_working_minutes)
           VALUES ($1, $2, NOW(), 'PRESENT', $3::jsonb, 0, 0) RETURNING *`,
          [req.user!.userId, today, JSON.stringify([timelineEntry])]
        );

    res.json(record);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Check-in failed' });
  }
});

router.post('/:domain/attendance/break/start', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();

    const record = await queryOne<Record<string, unknown>>(
      `SELECT * FROM ${tenantTable(schema, 'attendance')} WHERE user_id = $1 AND date = $2`,
      [req.user!.userId, today]
    );

    if (!record?.check_in || record.check_out) {
      res.status(400).json({ error: 'You must check in before starting a break' });
      return;
    }

    const timeline = parseTimelineEvents(record.timeline_events);
    const alreadyOnBreak = timeline.some((entry) => entry.type === 'BREAK_START' && !timeline.some((next) => next.type === 'BREAK_END' && next.timestamp > entry.timestamp));
    if (alreadyOnBreak) {
      res.status(400).json({ error: 'A break is already active' });
      return;
    }

    const updated = await queryOne(
      `UPDATE ${tenantTable(schema, 'attendance')}
       SET status = 'ON_BREAK', timeline_events = COALESCE(timeline_events, '[]'::jsonb) || $1::jsonb
       WHERE id = $2 RETURNING *`,
      [JSON.stringify([{ type: 'BREAK_START', label: 'Break Started', timestamp: now }]), record.id]
    );

    res.json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to start break' });
  }
});

router.post('/:domain/attendance/break/end', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();

    const record = await queryOne<Record<string, unknown>>(
      `SELECT * FROM ${tenantTable(schema, 'attendance')} WHERE user_id = $1 AND date = $2`,
      [req.user!.userId, today]
    );

    if (!record?.check_in || record.check_out) {
      res.status(400).json({ error: 'No active work session found' });
      return;
    }

    const timeline = parseTimelineEvents(record.timeline_events);
    const breakStart = [...timeline].reverse().find((entry) => entry.type === 'BREAK_START');
    const breakEndExists = timeline.some((entry) => entry.type === 'BREAK_END');
    if (!breakStart || breakEndExists) {
      res.status(400).json({ error: 'No active break to end' });
      return;
    }

    const breakStartedAt = new Date(breakStart.timestamp);
    const breakDurationMinutes = Math.max(0, Math.floor((new Date(now).getTime() - breakStartedAt.getTime()) / 60000));
    const updated = await queryOne(
      `UPDATE ${tenantTable(schema, 'attendance')}
       SET status = 'PRESENT', break_duration_minutes = COALESCE(break_duration_minutes, 0) + $1,
           timeline_events = COALESCE(timeline_events, '[]'::jsonb) || $2::jsonb
       WHERE id = $3 RETURNING *`,
      [breakDurationMinutes, JSON.stringify([{ type: 'BREAK_END', label: 'Break Ended', timestamp: now }]), record.id]
    );

    res.json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Unable to end break' });
  }
});

router.post('/:domain/attendance/check-out', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();

    const record = await queryOne<Record<string, unknown>>(
      `SELECT * FROM ${tenantTable(schema, 'attendance')} WHERE user_id = $1 AND date = $2`,
      [req.user!.userId, today]
    );

    if (!record?.check_in || record.check_out) {
      res.status(400).json({ error: 'No active session to check out' });
      return;
    }

    const timeline = parseTimelineEvents(record.timeline_events);
    const breakActive = timeline.some((entry) => entry.type === 'BREAK_START' && !timeline.some((next) => next.type === 'BREAK_END' && next.timestamp > entry.timestamp));
    if (breakActive) {
      res.status(400).json({ error: 'Finish the active break before checking out' });
      return;
    }

    const checkInAt = new Date(record.check_in as string);
    const totalWorkingMinutes = Math.max(0, Math.floor((new Date(now).getTime() - checkInAt.getTime()) / 60000) - Number(record.break_duration_minutes || 0));
    const updated = await queryOne(
      `UPDATE ${tenantTable(schema, 'attendance')}
       SET check_out = NOW(), status = 'CHECKED_OUT', total_working_minutes = $1,
           timeline_events = COALESCE(timeline_events, '[]'::jsonb) || $2::jsonb
       WHERE id = $3 RETURNING *`,
      [totalWorkingMinutes, JSON.stringify([{ type: 'CHECK_OUT', label: 'Checked Out', timestamp: now }]), record.id]
    );

    res.json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Check-out failed' });
  }
});

router.patch('/:domain/attendance/leave-types/:code', async (req: Request, res: Response) => {
  try {
    if (!canManageLeaveSettings(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const validation = Joi.object({
      name: Joi.string().trim().min(2).max(100).required(),
      description: Joi.string().allow('').max(500),
      defaultAllocationDays: Joi.number().min(0).max(365).required(),
      isEnabled: Joi.boolean().required(),
      requiresAttachment: Joi.boolean().required(),
      allowHalfDay: Joi.boolean().required(),
    }).validate(req.body, { abortEarly: true, convert: true });
    if (validation.error) {
      res.status(400).json({ error: validation.error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);
    const policy = await queryOne(
      `UPDATE ${tenantTable(schema, 'leave_types')}
       SET name = $1, description = $2, default_allocation_days = $3, is_enabled = $4,
           requires_attachment = $5, allow_half_day = $6, updated_at = NOW()
       WHERE code = $7
       RETURNING code, name, description, default_allocation_days, is_enabled, requires_attachment, allow_half_day`,
      [validation.value.name, validation.value.description || '', validation.value.defaultAllocationDays,
        validation.value.isEnabled, validation.value.requiresAttachment, validation.value.allowHalfDay,
        normalizeLeaveCode(req.params.code)]
    );
    if (!policy) {
      res.status(404).json({ error: 'Leave type not found' });
      return;
    }
    res.json(policy);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update leave policy' });
  }
});

router.post('/:domain/attendance/leave', async (req: Request, res: Response) => {
  try {
    if (!canApplyLeave(req)) {
      res.status(403).json({ error: 'You do not have permission to apply for leave.' });
      return;
    }
    const validation = Joi.object({
      leaveType: Joi.string().required(),
      startDate: Joi.date().iso().required(),
      endDate: Joi.date().iso().min(Joi.ref('startDate')).required(),
      halfDay: Joi.boolean().default(false),
      reason: Joi.string().trim().min(3).max(1000).required(),
      comments: Joi.string().allow('').max(2000),
      attachmentUrl: Joi.string().allow('').max(2048),
    }).validate(req.body, { abortEarly: true, convert: true });

    if (validation.error) {
      res.status(400).json({ error: validation.error.details[0].message });
      return;
    }

    const tenantSchema = req.tenantSchema!;
    await ensureAttendanceSchema(tenantSchema);
    const value = validation.value;
    const normalizedCode = normalizeLeaveCode(value.leaveType);
    const leaveType = await queryOne<{ id: string; code: string; name: string; is_enabled: boolean; allow_half_day: boolean; requires_attachment: boolean }>(
      `SELECT * FROM ${tenantTable(tenantSchema, 'leave_types')} WHERE code = $1 AND is_enabled = true`,
      [normalizedCode]
    );
    if (!leaveType) {
      res.status(400).json({ error: 'Selected leave type is not available.' });
      return;
    }

    const startDate = value.startDate.toISOString().slice(0, 10);
    const endDate = value.endDate.toISOString().slice(0, 10);
    if (value.halfDay && (startDate !== endDate || !leaveType.allow_half_day)) {
      res.status(400).json({ error: 'Half-day leave is not allowed for this leave type or date range.' });
      return;
    }
    if (leaveType.requires_attachment && !value.attachmentUrl?.trim()) {
      res.status(400).json({ error: 'An attachment is required for this leave type.' });
      return;
    }

    const requestedDays = value.halfDay ? 0.5 : calculateRequestedDays(startDate, endDate);
    const result = await withTransaction(async (client) => {
      const overlap = await client.query(
        `SELECT id FROM ${tenantTable(tenantSchema, 'leave_requests')}
         WHERE user_id = $1 AND status IN ('PENDING', 'APPROVED')
           AND start_date <= $3 AND end_date >= $2 LIMIT 1`,
        [req.user!.userId, startDate, endDate]
      );
      if (overlap.rowCount) return { error: 'You already have a pending or approved leave request that overlaps these dates.' };

      const balanceResult = await client.query(
        `SELECT allocated_days, approved_days, pending_days
         FROM ${tenantTable(tenantSchema, 'leave_balances')}
         WHERE user_id = $1 AND leave_type_id = $2 FOR UPDATE`,
        [req.user!.userId, leaveType.id]
      );
      const balance = balanceResult.rows[0] as { allocated_days: string; approved_days: string; pending_days: string } | undefined;
      const availableDays = Number(balance?.allocated_days || 0) - Number(balance?.approved_days || 0) - Number(balance?.pending_days || 0);
      if (!balance || availableDays < requestedDays) {
        return { error: `Insufficient ${leaveType.name} balance. You have only ${Math.max(0, availableDays)} day(s) available.` };
      }

      const approverId = await resolveLeaveApprover(tenantSchema, req.user!.userId);
      const leaveResult = await client.query(
        `INSERT INTO ${tenantTable(tenantSchema, 'leave_requests')} (user_id, leave_type, start_date, end_date, reason, comments, attachment_url, total_days, status, reviewed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', $9) RETURNING *`,
        [req.user!.userId, leaveType.name, startDate, endDate, value.reason, value.comments || '', value.attachmentUrl || '', requestedDays, approverId]
      );
      await client.query(
        `UPDATE ${tenantTable(tenantSchema, 'leave_balances')}
         SET pending_days = COALESCE(pending_days, 0) + $1, updated_at = NOW()
         WHERE user_id = $2 AND leave_type_id = $3`,
        [requestedDays, req.user!.userId, leaveType.id]
      );
      return { leave: leaveResult.rows[0] };
    });

    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json(result.leave);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to submit leave request' });
  }
});

router.patch('/:domain/attendance/leave/:id/decision', async (req: Request, res: Response) => {
  try {
    if (!canApproveLeave(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const decisionSchema = Joi.object({
      action: Joi.string().valid('approve', 'reject').required(),
      reason: Joi.when('action', {
        is: 'reject',
        then: Joi.string().trim().min(3).max(1000).required(),
        otherwise: Joi.string().allow('').max(1000),
      }),
    }).validate(req.body);

    if (decisionSchema.error) {
      res.status(400).json({ error: decisionSchema.error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);
    const result = await withTransaction(async (client) => {
      const requestResult = await client.query(
        `SELECT id, user_id, leave_type, total_days, status, reviewed_by
         FROM ${tenantTable(schema, 'leave_requests')} WHERE id = $1 FOR UPDATE`,
        [req.params.id]
      );
      const request = requestResult.rows[0] as { id: string; user_id: string; leave_type: string; total_days: string; status: string; reviewed_by: string | null } | undefined;
      if (!request) return { error: 'not-found' as const };
      if (request.user_id === req.user!.userId) return { error: 'self-review' as const };
      if (request.status !== 'PENDING') return { error: 'not-pending' as const };
      const elevatedApprover = ['DIRECTOR', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'VP', 'SVP', 'EVP', 'CTO', 'CXO', 'CEO']
        .includes(req.user!.role.toUpperCase());
      if (request.reviewed_by && request.reviewed_by !== req.user!.userId && !elevatedApprover) {
        return { error: 'not-assigned' as const };
      }

      const status = req.body.action === 'approve' ? 'APPROVED' : 'REJECTED';
      const updatedResult = await client.query(
        `UPDATE ${tenantTable(schema, 'leave_requests')}
         SET status = $1, reviewed_by = $2, decision_reason = $3, updated_at = NOW()
         WHERE id = $4 RETURNING *`,
        [status, req.user!.userId, req.body.reason || '', req.params.id]
      );
      const leaveTypeResult = await client.query(
        `SELECT id FROM ${tenantTable(schema, 'leave_types')} WHERE name = $1 LIMIT 1`,
        [request.leave_type]
      );
      const leaveType = leaveTypeResult.rows[0] as { id: string } | undefined;
      if (leaveType) {
        const requestedDays = Number(request.total_days || 0);
        await client.query(
          `UPDATE ${tenantTable(schema, 'leave_balances')}
           SET approved_days = ${req.body.action === 'approve' ? 'COALESCE(approved_days, 0) + $1' : 'COALESCE(approved_days, 0)'},
               pending_days = GREATEST(COALESCE(pending_days, 0) - $1, 0), updated_at = NOW()
           WHERE user_id = $2 AND leave_type_id = $3`,
          [requestedDays, request.user_id, leaveType.id]
        );
      }
      return { request: updatedResult.rows[0] };
    });

    if (result.error === 'not-found') {
      res.status(404).json({ error: 'Leave request not found' });
      return;
    }
    if (result.error === 'self-review') {
      res.status(403).json({ error: 'You cannot approve or reject your own leave request.' });
      return;
    }
    if (result.error === 'not-pending') {
      res.status(409).json({ error: 'Only pending leave requests can be decided.' });
      return;
    }
    if (result.error === 'not-assigned') {
      res.status(403).json({ error: 'This leave request is assigned to another approver.' });
      return;
    }

    res.json(result.request);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update leave request' });
  }
});

router.patch('/:domain/attendance/leave/:id/cancel', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureAttendanceSchema(schema);
    const result = await withTransaction(async (client) => {
      const requestResult = await client.query(
        `SELECT id, user_id, leave_type, total_days, status
         FROM ${tenantTable(schema, 'leave_requests')} WHERE id = $1 FOR UPDATE`,
        [req.params.id]
      );
      const request = requestResult.rows[0] as { id: string; user_id: string; leave_type: string; total_days: string; status: string } | undefined;
      if (!request) return { error: 'not-found' as const };
      if (request.user_id !== req.user!.userId) return { error: 'forbidden' as const };
      if (request.status !== 'PENDING') return { error: 'not-pending' as const };

      const updatedResult = await client.query(
        `UPDATE ${tenantTable(schema, 'leave_requests')} SET status = 'CANCELLED', updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
      const leaveTypeResult = await client.query(
        `SELECT id FROM ${tenantTable(schema, 'leave_types')} WHERE name = $1 LIMIT 1`,
        [request.leave_type]
      );
      const leaveType = leaveTypeResult.rows[0] as { id: string } | undefined;
      if (leaveType) {
        await client.query(
          `UPDATE ${tenantTable(schema, 'leave_balances')}
           SET pending_days = GREATEST(COALESCE(pending_days, 0) - $1, 0), updated_at = NOW()
           WHERE user_id = $2 AND leave_type_id = $3`,
          [Number(request.total_days || 0), request.user_id, leaveType.id]
        );
      }
      return { request: updatedResult.rows[0] };
    });

    if (result.error === 'not-found') {
      res.status(404).json({ error: 'Leave request not found' });
      return;
    }
    if (result.error === 'forbidden') {
      res.status(403).json({ error: 'You can only cancel your own leave requests.' });
      return;
    }
    if (result.error === 'not-pending') {
      res.status(409).json({ error: 'Only pending leave requests can be cancelled.' });
      return;
    }

    res.json(result.request);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to cancel leave request' });
  }
});

export default router;

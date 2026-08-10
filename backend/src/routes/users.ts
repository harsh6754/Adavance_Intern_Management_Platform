import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { hashPassword, generateTempPassword } from '../utils/password';
import { buildEmployeeId } from '../utils/tenant';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRole, requireSameTenant } from '../middleware/rbac';
import { logAudit } from '../services/audit';
import { saveEmployeeReportingAssignment } from '../utils/hierarchy';

const router = Router({ mergeParams: true });

const permissions = [
  'MANAGE_USERS',
  'MANAGE_DEPARTMENTS',
  'MANAGE_TEAMS',
  'MANAGE_INTERNS',
  'MANAGE_TASKS',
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
  'MANAGE_ACCOUNT_STATUS',
  'VIEW_INTERN_ATTENDANCE',
  'VIEW_INTERN_TIMELINE',
  'VIEW_INTERN_LEAVE',
  'APPROVE_INTERN_LEAVE',
  'REJECT_INTERN_LEAVE',
  'MANAGE_LEAVE_SETTINGS',
] as const;

function canManageUsers(req: Request): boolean {
  if (!req.user) return false;
  if (req.user.role === 'SUPER_ADMIN' || req.user.role === 'DIRECTOR' || req.user.role === 'PRIMARY_ADMIN') {
    return true;
  }
  return Array.isArray(req.user.permissions) && req.user.permissions.includes('MANAGE_USERS');
}

function canManageAccountStatus(req: Request): boolean {
  if (!req.user) return false;
  const role = req.user.role?.toUpperCase();
  if (role === 'SUPER_ADMIN' || role === 'DIRECTOR' || role === 'PRIMARY_ADMIN') {
    return true;
  }
  return Array.isArray(req.user.permissions) && req.user.permissions.includes('MANAGE_ACCOUNT_STATUS');
}

const userSchema = Joi.object({
  email: Joi.string().email().required(),
  firstName: Joi.string().required(),
  lastName: Joi.string().required(),
  role: Joi.string().valid('VP', 'DIRECTOR', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD').required(),
  permissions: Joi.array().items(Joi.string().valid(...permissions)).default([]),
  departmentId: Joi.string().uuid().allow(null),
  teamId: Joi.string().uuid().allow(null),
  vpUserId: Joi.string().uuid().allow(null),
  directorUserId: Joi.string().uuid().allow(null),
  password: Joi.string().min(8),
});

router.use('/:domain/users', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/users', requireMinRole('MANAGER'), async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const users = await query(
      `SELECT id, email, first_name, last_name, role, employee_id, permissions, department_id, team_id, is_active, created_at
       FROM ${tenantTable(schema, 'users')}
       WHERE role != 'INTERN'
       ORDER BY created_at DESC`
    );
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

router.post('/:domain/users', requireMinRole('DIRECTOR'), async (req: Request, res: Response) => {
  try {
    const { error, value } = userSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const companyCode = req.user!.companyCode;
    const tempPassword = value.password || generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const countResult = await queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${tenantTable(schema, 'users')} WHERE role != 'INTERN'`
    );
    const seq = parseInt(countResult?.count || '0', 10) + 1;
    const employeeId = buildEmployeeId(companyCode, seq);

    const user = await queryOne(
      `INSERT INTO ${tenantTable(schema, 'users')}
       (email, password_hash, first_name, last_name, role, employee_id, permissions, department_id, team_id, must_change_password)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, email, first_name, last_name, role, employee_id, permissions`,
      [
        value.email,
        passwordHash,
        value.firstName,
        value.lastName,
        value.role,
        employeeId,
        JSON.stringify(value.permissions),
        value.departmentId,
        value.teamId,
        !value.password,
      ]
    );

    await saveEmployeeReportingAssignment(schema, user!.id as string, {
      vpUserId: value.vpUserId || null,
      directorUserId: value.directorUserId || null,
    });

    await logAudit(null, schema, {
      userId: req.user!.userId,
      action: 'EMPLOYEE_CREATED',
      entityType: 'user',
      entityId: user!.id as string,
    });

    res.status(201).json({
      user,
      credentials: value.password ? undefined : { temporaryPassword: tempPassword, employeeId },
    });
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'Email already exists' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

const roleUpdateSchema = Joi.object({
  role: Joi.string().valid('VP', 'DIRECTOR', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD').required(),
  permissions: Joi.array().items(Joi.string().valid(...permissions)).required(),
});

router.patch('/:domain/users/:id/role', requireMinRole('PRIMARY_ADMIN'), async (req: Request, res: Response) => {
  try {
    if (!canManageUsers(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const { error, value } = roleUpdateSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const userId = req.params.id;

    const existingUser = await queryOne(
      `SELECT id, role FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND role != 'INTERN'`,
      [userId]
    );

    if (!existingUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    await query(
      `UPDATE ${tenantTable(schema, 'users')} SET role = $1, permissions = $2 WHERE id = $3`,
      [value.role, JSON.stringify(value.permissions), userId]
    );

    await logAudit(null, schema, {
      userId: req.user!.userId,
      action: 'USER_ROLE_UPDATED',
      entityType: 'user',
      entityId: userId,
      details: { previousRole: existingUser.role, newRole: value.role },
    });

    res.json({ message: 'User role updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update user role' });
  }
});

const accountStatusSchema = Joi.object({
  isActive: Joi.boolean().required(),
});

router.patch('/:domain/users/:id/status', async (req: Request, res: Response) => {
  try {
    if (!canManageAccountStatus(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const { error, value } = accountStatusSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const userId = req.params.id;
    const existingUser = await queryOne<{ id: string; role: string; is_active: boolean }>(
      `SELECT id, role, is_active FROM ${tenantTable(schema, 'users')} WHERE id = $1`,
      [userId]
    );

    if (!existingUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    await query(
      `UPDATE ${tenantTable(schema, 'users')} SET is_active = $1, updated_at = NOW() WHERE id = $2`,
      [value.isActive, userId]
    );

    await logAudit(null, schema, {
      userId: req.user!.userId,
      action: value.isActive ? 'USER_REACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'user',
      entityId: userId,
    });

    res.json({ message: value.isActive ? 'User reactivated successfully' : 'User deactivated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update account status' });
  }
});

router.delete('/:domain/users/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageAccountStatus(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const schema = req.tenantSchema!;
    const userId = req.params.id;
    const existingUser = await queryOne<{ id: string; email: string }>(
      `SELECT id, email FROM ${tenantTable(schema, 'users')} WHERE id = $1`,
      [userId]
    );

    if (!existingUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const deletedEmail = `deleted-${userId}@deleted.local`;
    await query(
      `UPDATE ${tenantTable(schema, 'users')} SET is_active = false, email = $1, updated_at = NOW() WHERE id = $2`,
      [deletedEmail, userId]
    );

    await logAudit(null, schema, {
      userId: req.user!.userId,
      action: 'USER_DELETED',
      entityType: 'user',
      entityId: userId,
    });

    res.json({ message: 'User deleted successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

export default router;

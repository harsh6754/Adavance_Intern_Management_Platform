import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { hashPassword, generateTempPassword } from '../utils/password';
import { buildEmployeeId } from '../utils/tenant';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireSameTenant } from '../middleware/rbac';
import { logAudit } from '../services/audit';
import { saveEmployeeReportingAssignment } from '../utils/hierarchy';

const router = Router({ mergeParams: true });

const permissions = [
  'VIEW_DASHBOARD',
  'VIEW_EMPLOYEES',
  'CREATE_EMPLOYEE',
  'EDIT_EMPLOYEE',
  'DELETE_EMPLOYEE',
  'VIEW_INTERNS',
  'CREATE_INTERN',
  'EDIT_INTERN',
  'DELETE_INTERN',
  'VIEW_TASKS',
  'CREATE_TASK',
  'ASSIGN_TASK',
  'UPDATE_TASK',
  'DELETE_TASK',
  'VIEW_ATTENDANCE',
  'MANAGE_ATTENDANCE',
  'APPLY_LEAVE',
  'VIEW_LEAVE',
  'APPROVE_LEAVE',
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
  return Array.isArray(req.user.permissions) && (
    req.user.permissions.includes('MANAGE_USERS') ||
    req.user.permissions.includes('EDIT_EMPLOYEE') ||
    req.user.permissions.includes('CREATE_EMPLOYEE') ||
    req.user.permissions.includes('DELETE_EMPLOYEE')
  );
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
  role: Joi.string().trim().pattern(/^[A-Za-z][A-Za-z0-9 _-]{1,48}$/).required(),
  permissions: Joi.array().items(Joi.string().valid(...permissions)).default([]),
  departmentId: Joi.string().uuid().allow(null),
  teamId: Joi.string().uuid().allow(null),
  vpUserId: Joi.string().uuid().allow(null),
  directorUserId: Joi.string().uuid().allow(null),
  password: Joi.string().min(8),
});

router.use('/:domain/users', authenticate, resolveTenant, requireSameTenant);
router.use('/:domain/roles', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/users', authenticate, resolveTenant, requireSameTenant, async (req: Request, res: Response) => {
  try {
    const role = req.user?.role;
    const canViewEmployees = ['MANAGER', 'PRIMARY_ADMIN', 'DIRECTOR', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(role || '') || req.user?.permissions?.some((permission) => ['MANAGE_USERS', 'VIEW_EMPLOYEES'].includes(permission));
    if (!canViewEmployees) {
      res.status(403).json({ error: 'Employee viewing permission required' });
      return;
    }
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

router.get('/:domain/roles', async (req: Request, res: Response) => {
  try {
    const roles = await query(
      `SELECT id, name, description, permissions, is_system, is_global, is_default, created_at
       FROM ${tenantTable(req.tenantSchema!, 'roles')} ORDER BY is_global DESC, is_system DESC, name ASC`
    );
    res.json(roles);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch roles' });
  }
});

router.post('/:domain/roles', async (req: Request, res: Response) => {
  try {
    if (!canManageUsers(req)) {
      res.status(403).json({ error: 'Permission to manage roles is required' });
      return;
    }
    const { error, value } = Joi.object({
      name: Joi.string().trim().pattern(/^[A-Za-z][A-Za-z0-9 _-]{1,48}$/).required(),
      description: Joi.string().trim().max(255).allow('').default(''),
      permissions: Joi.array().items(Joi.string().valid(...permissions)).default([]),
    }).validate(req.body);
    if (error) {
      res.status(400).json({ error: 'Role name must be 2-49 characters and use letters, numbers, spaces, _ or -.' });
      return;
    }
    const role = value.name.toUpperCase();
    const created = await queryOne(
      `INSERT INTO ${tenantTable(req.tenantSchema!, 'roles')} (name, description, permissions)
      VALUES ($1, $2, $3) RETURNING id, name, description, permissions, is_system, is_global, is_default, created_at`,
      [role, value.description, JSON.stringify(value.permissions)]
    );
    res.status(201).json(created);
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'This role already exists' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Failed to create role' });
  }
});

router.patch('/:domain/roles/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageUsers(req)) {
      res.status(403).json({ error: 'Permission to manage roles is required' });
      return;
    }
    const { error, value } = Joi.object({
      name: Joi.string().trim().pattern(/^[A-Za-z][A-Za-z0-9 _-]{1,48}$/).required(),
      description: Joi.string().trim().max(255).allow('').default(''),
      permissions: Joi.array().items(Joi.string().valid(...permissions)).default([]),
    }).validate(req.body);
    if (error) {
      res.status(400).json({ error: 'Invalid role details' });
      return;
    }
    const updated = await queryOne(
      `UPDATE ${tenantTable(req.tenantSchema!, 'roles')} SET name = $1, description = $2, permissions = $3, updated_at = NOW()
       WHERE id = $4 AND is_global = false RETURNING id, name, description, permissions, is_system, is_global, created_at`,
      [value.name.toUpperCase(), value.description, JSON.stringify(value.permissions), req.params.id]
    );
    if (!updated) {
      res.status(404).json({ error: 'Company-owned role not found or cannot be changed' });
      return;
    }
    res.json(updated);
  } catch (err: unknown) {
    if ((err as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'This role already exists' });
      return;
    }
    res.status(500).json({ error: 'Failed to update role' });
  }
});

router.delete('/:domain/roles/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageUsers(req)) {
      res.status(403).json({ error: 'Permission to manage roles is required' });
      return;
    }
    const assigned = await queryOne<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${tenantTable(req.tenantSchema!, 'users')} u
       JOIN ${tenantTable(req.tenantSchema!, 'roles')} r ON r.name = u.role WHERE r.id = $1`,
      [req.params.id]
    );
    if (assigned && Number(assigned.count) > 0) {
      res.status(409).json({ error: 'Reassign employees before deleting this role' });
      return;
    }
    const deleted = await queryOne(
      `DELETE FROM ${tenantTable(req.tenantSchema!, 'roles')} WHERE id = $1 AND is_global = false RETURNING id`,
      [req.params.id]
    );
    if (!deleted) {
      res.status(404).json({ error: 'Company-owned role not found or cannot be deleted' });
      return;
    }
    res.json({ message: 'Role deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete role' });
  }
});

router.post('/:domain/users', async (req: Request, res: Response) => {
  try {
    if (!canManageUsers(req) || (!req.user?.permissions?.includes('CREATE_EMPLOYEE') && !['DIRECTOR', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(req.user?.role || ''))) {
      res.status(403).json({ error: 'Employee creation permission required' });
      return;
    }
    const { error, value } = userSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const companyCode = req.user!.companyCode;
    const roleExists = await queryOne<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} WHERE name = $1`, [value.role.toUpperCase()]);
    if (!roleExists) {
      res.status(400).json({ error: 'Selected role does not exist for this company' });
      return;
    }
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
        value.role.toUpperCase(),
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
  role: Joi.string().trim().pattern(/^[A-Za-z][A-Za-z0-9 _-]{1,48}$/).required(),
  permissions: Joi.array().items(Joi.string().valid(...permissions)).required(),
});

router.patch('/:domain/users/:id/role', async (req: Request, res: Response) => {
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
    const roleExists = await queryOne<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} WHERE name = $1`, [value.role.toUpperCase()]);
    if (!roleExists) {
      res.status(400).json({ error: 'Selected role does not exist for this company' });
      return;
    }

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
      [value.role.toUpperCase(), JSON.stringify(value.permissions), userId]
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
    if (!canManageAccountStatus(req) && !req.user?.permissions?.includes('DELETE_EMPLOYEE')) {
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

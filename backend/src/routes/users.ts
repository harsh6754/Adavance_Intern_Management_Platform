import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { hashPassword, generateTempPassword } from '../utils/password';
import { buildEmployeeId } from '../utils/tenant';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireSameTenant } from '../middleware/rbac';
import { logAudit } from '../services/audit';
import {
  clearCompanyRoleHierarchy,
  ensureCompanyHierarchyAccessRequests,
  ensurePlatformRoleHierarchy,
  ensureReportingHierarchy,
  getCompanyRoleHierarchies,
  getEffectiveRoleHierarchy,
  RoleHierarchyValidationError,
  saveCompanyRoleHierarchy,
  saveCompanyRoleHierarchyNamed,
  setCompanyRoleHierarchyDefault,
  updateCompanyRoleHierarchyNamed,
} from '../utils/hierarchy';
import { sendAccountCredentialsEmail, sendHierarchyPermissionRequestEmail } from '../utils/email';
import { buildPortalUrl } from '../utils/tenant';

const router = Router({ mergeParams: true });
const COMPANY_HIERARCHY_ADMIN_ROLES = ['PRIMARY_ADMIN', 'COMPANY_ADMIN', 'SUPER_ADMIN'];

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
  'MANAGE_CERTIFICATE_TEMPLATES',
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
  'MANAGE_COMPANY_SETTINGS',
  'VIEW_INTERN_ATTENDANCE',
  'VIEW_INTERN_TIMELINE',
  'VIEW_INTERN_LEAVE',
  'APPROVE_INTERN_LEAVE',
  'REJECT_INTERN_LEAVE',
  'MANAGE_LEAVE_SETTINGS',
  'CREATE_FEEDBACK_FORM',
  'VIEW_FEEDBACK_RESPONSES',
] as const;

function canManageUsers(req: Request): boolean {
  if (!req.user) return false;
  if (['SUPER_ADMIN', 'DIRECTOR', 'PRIMARY_ADMIN', 'COMPANY_ADMIN'].includes(req.user.role?.toUpperCase() || '')) {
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
  if (role === 'SUPER_ADMIN' || role === 'DIRECTOR' || role === 'PRIMARY_ADMIN' || role === 'COMPANY_ADMIN') {
    return true;
  }
  return Array.isArray(req.user.permissions) && req.user.permissions.includes('MANAGE_ACCOUNT_STATUS');
}

const userSchema = Joi.object({
  email: Joi.string().trim().email().lowercase().required(),
  firstName: Joi.string().required(),
  lastName: Joi.string().required(),
  role: Joi.string().trim().pattern(/^[A-Za-z][A-Za-z0-9 _-]{1,48}$/).required(),
  permissions: Joi.array().items(Joi.string().valid(...permissions)).default([]),
  departmentId: Joi.string().uuid().allow(null),
  teamId: Joi.string().uuid().allow(null),
  reportsToUserId: Joi.string().uuid().allow(null),
  password: Joi.string().min(8),
});

router.use('/:domain/users', authenticate, resolveTenant, requireSameTenant);
router.use('/:domain/roles', authenticate, resolveTenant, requireSameTenant);
router.use('/:domain/role-hierarchy', authenticate, resolveTenant, requireSameTenant);
router.use('/:domain/role-hierarchies', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/role-hierarchy', async (req: Request, res: Response) => {
  try {
    await ensurePlatformRoleHierarchy();
    await ensureCompanyHierarchyAccessRequests();
    const [settings, company, accessRequest] = await Promise.all([
      getEffectiveRoleHierarchy(req.tenantSchema!),
      queryOne<{ allow_company_role_hierarchy: boolean }>(
        'SELECT allow_company_role_hierarchy FROM public.companies WHERE schema_name = $1',
        [req.tenantSchema]
      ),
      queryOne<{ status: string }>(
        `SELECT status FROM public.company_hierarchy_access_requests
         WHERE company_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [req.user?.companyId]
      ),
    ]);
    const canManage = COMPANY_HIERARCHY_ADMIN_ROLES.includes(req.user?.role?.toUpperCase() || '')
      && company?.allow_company_role_hierarchy === true;
    res.json({
      roles: settings.roles,
      isCompanyDefault: settings.isCompanyDefault,
      canManage,
      accessRequestStatus: accessRequest?.status || null,
    });
  } catch (err) {
    console.error('Failed to load company role hierarchy:', err);
    res.status(500).json({ error: 'Failed to load role hierarchy' });
  }
});

router.post('/:domain/role-hierarchy/permission-request', async (req: Request, res: Response) => {
  try {
    if (!req.user || !COMPANY_HIERARCHY_ADMIN_ROLES.includes(req.user.role?.toUpperCase() || '')) {
      res.status(403).json({ error: 'Only the company admin can request hierarchy editing access.' });
      return;
    }
    await ensureCompanyHierarchyAccessRequests();
    const company = await queryOne<{ id: string; name: string; domain: string; allow_company_role_hierarchy: boolean }>(
      'SELECT id, name, domain, allow_company_role_hierarchy FROM public.companies WHERE schema_name = $1',
      [req.tenantSchema]
    );
    if (!company) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    if (company.allow_company_role_hierarchy) {
      res.json({ status: 'APPROVED', message: 'Hierarchy editing is already enabled.' });
      return;
    }
    const requester = await queryOne<{ first_name: string; last_name: string; email: string }>(
      `SELECT first_name, last_name, email FROM ${tenantTable(req.tenantSchema!, 'users')} WHERE id = $1`,
      [req.user.userId]
    );
    if (!requester) {
      res.status(404).json({ error: 'Company admin account not found.' });
      return;
    }
    const request = await queryOne<{ id: string; status: string }>(
      `INSERT INTO public.company_hierarchy_access_requests
       (company_id, requester_id, requester_name, requester_email)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (company_id) WHERE status = 'PENDING' DO NOTHING
       RETURNING id, status`,
      [company.id, req.user.userId, `${requester.first_name} ${requester.last_name}`.trim(), requester.email]
    );
    const pending = request || await queryOne<{ id: string; status: string }>(
      `SELECT id, status FROM public.company_hierarchy_access_requests
       WHERE company_id = $1 AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1`,
      [company.id]
    );
    if (!pending) {
      res.status(409).json({ error: 'Unable to create the hierarchy permission request.' });
      return;
    }
    let notificationSent = true;
    let notificationError: string | undefined;
    try {
      await sendHierarchyPermissionRequestEmail({
        companyName: company.name,
        companyDomain: company.domain,
        requesterName: `${requester.first_name} ${requester.last_name}`.trim(),
        requesterEmail: requester.email,
      });
    } catch (error) {
      notificationSent = false;
      notificationError = error instanceof Error ? error.message : 'Unable to send email notification.';
      console.error('Hierarchy access request email failed:', error);
    }
    res.status(202).json({
      status: pending.status,
      message: notificationSent
        ? 'Request sent to the Platform Admin.'
        : 'Request saved, but the Platform Admin email could not be sent.',
      notificationSent,
      notificationError,
    });
  } catch (error) {
    console.error('Failed to request company hierarchy access:', error);
    res.status(500).json({ error: 'Failed to request company hierarchy access' });
  }
});

router.get('/:domain/role-hierarchies', async (req: Request, res: Response) => {
  try {
    const hierarchies = await getCompanyRoleHierarchies(req.tenantSchema!);
    res.json({ hierarchies, defaultId: hierarchies.find((hierarchy) => hierarchy.isDefault)?.id || null });
  } catch (error) {
    console.error('Failed to load saved company hierarchies:', error);
    res.status(500).json({ error: 'Failed to load saved company hierarchies' });
  }
});

router.post('/:domain/role-hierarchies', async (req: Request, res: Response) => {
  try {
    if (!req.user || !COMPANY_HIERARCHY_ADMIN_ROLES.includes(req.user.role?.toUpperCase() || '')) {
      res.status(403).json({ error: 'Company admin access required.' });
      return;
    }
    const access = await queryOne<{ allow_company_role_hierarchy: boolean }>(
      'SELECT allow_company_role_hierarchy FROM public.companies WHERE schema_name = $1',
      [req.tenantSchema]
    );
    if (!access?.allow_company_role_hierarchy) {
      res.status(403).json({ error: 'Request and receive Platform Admin approval before saving company hierarchies.' });
      return;
    }
    const hierarchy = await saveCompanyRoleHierarchyNamed(req.tenantSchema!, req.body?.name, req.body?.roles, req.user.userId);
    res.status(201).json({ hierarchy });
  } catch (error) {
    if (error instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    if ((error as { code?: string }).code === '23505') {
      res.status(409).json({ error: 'A hierarchy with this name already exists in this company.' });
      return;
    }
    console.error('Failed to save named company hierarchy:', error);
    res.status(500).json({ error: 'Failed to save named company hierarchy' });
  }
});

router.put('/:domain/role-hierarchies/:hierarchyId', async (req: Request, res: Response) => {
  try {
    if (!req.user || !COMPANY_HIERARCHY_ADMIN_ROLES.includes(req.user.role?.toUpperCase() || '')) {
      res.status(403).json({ error: 'Company admin access required.' });
      return;
    }
    const access = await queryOne<{ allow_company_role_hierarchy: boolean }>(
      'SELECT allow_company_role_hierarchy FROM public.companies WHERE schema_name = $1',
      [req.tenantSchema]
    );
    if (!access?.allow_company_role_hierarchy) {
      res.status(403).json({ error: 'Request and receive Platform Admin approval before editing company hierarchies.' });
      return;
    }
    const hierarchy = await updateCompanyRoleHierarchyNamed(
      req.tenantSchema!,
      req.params.hierarchyId,
      req.body?.roles,
      req.user.userId
    );
    res.json({ hierarchy });
  } catch (error) {
    if (error instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error('Failed to update saved company hierarchy:', error);
    res.status(500).json({ error: 'Failed to update saved company hierarchy' });
  }
});

router.patch('/:domain/role-hierarchies/:hierarchyId/default', async (req: Request, res: Response) => {
  try {
    const access = await queryOne<{ allow_company_role_hierarchy: boolean }>(
      'SELECT allow_company_role_hierarchy FROM public.companies WHERE schema_name = $1',
      [req.tenantSchema]
    );
    if (!req.user || !COMPANY_HIERARCHY_ADMIN_ROLES.includes(req.user.role?.toUpperCase() || '') || !access?.allow_company_role_hierarchy) {
      res.status(403).json({ error: 'Request and receive Platform Admin approval before changing the company default.' });
      return;
    }
    const hierarchy = await setCompanyRoleHierarchyDefault(req.tenantSchema!, req.params.hierarchyId, req.user.userId);
    res.json({ hierarchy });
  } catch (error) {
    if (error instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    console.error('Failed to set company hierarchy default:', error);
    res.status(500).json({ error: 'Failed to set company hierarchy default' });
  }
});

router.put('/:domain/role-hierarchy', async (req: Request, res: Response) => {
  try {
    await ensurePlatformRoleHierarchy();
    const company = await queryOne<{ allow_company_role_hierarchy: boolean }>(
      'SELECT allow_company_role_hierarchy FROM public.companies WHERE schema_name = $1',
      [req.tenantSchema]
    );
    if (
      !req.user || !COMPANY_HIERARCHY_ADMIN_ROLES.includes(req.user.role?.toUpperCase() || '')
      || company?.allow_company_role_hierarchy !== true
    ) {
      res.status(403).json({ error: 'Platform Admin has not enabled hierarchy management for this company.' });
      return;
    }

    const roles = await saveCompanyRoleHierarchy(req.tenantSchema!, req.body?.roles, req.user.userId);
    res.json({ roles, isCompanyDefault: true });
  } catch (err) {
    if (err instanceof RoleHierarchyValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error('Failed to save company role hierarchy:', err);
    res.status(500).json({ error: 'Failed to save company role hierarchy' });
  }
});

router.delete('/:domain/role-hierarchy', async (req: Request, res: Response) => {
  try {
    await ensurePlatformRoleHierarchy();
    const company = await queryOne<{ allow_company_role_hierarchy: boolean }>(
      'SELECT allow_company_role_hierarchy FROM public.companies WHERE schema_name = $1',
      [req.tenantSchema]
    );
    if (
      !req.user || !COMPANY_HIERARCHY_ADMIN_ROLES.includes(req.user.role?.toUpperCase() || '')
      || company?.allow_company_role_hierarchy !== true
    ) {
      res.status(403).json({ error: 'Platform Admin has not enabled hierarchy management for this company.' });
      return;
    }

    await clearCompanyRoleHierarchy(req.tenantSchema!);
    res.json({ message: 'Company now uses the platform default hierarchy.' });
  } catch (err) {
    console.error('Failed to reset company role hierarchy:', err);
    res.status(500).json({ error: 'Failed to reset company role hierarchy' });
  }
});

router.get('/:domain/users/me', (req: Request, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  res.json({ role: req.user.role, permissions: req.user.permissions ?? [] });
});

router.get('/:domain/users/supervisors', async (req: Request, res: Response) => {
  try {
    const canCreateIntern = ['TEAM_LEAD', 'MANAGER', 'PRIMARY_ADMIN', 'DIRECTOR', 'SUPER_ADMIN'].includes(req.user?.role || '')
      || req.user?.permissions?.some((permission) => ['CREATE_INTERN', 'MANAGE_INTERNS'].includes(permission));
    if (!canCreateIntern) {
      res.status(403).json({ error: 'Intern creation permission required' });
      return;
    }

    const hierarchy = await getEffectiveRoleHierarchy(req.tenantSchema!);
    const internLevel = hierarchy.roles.find((entry) => entry.name === 'INTERN')?.level;
    const users = await query<{ id: string; first_name: string; last_name: string; role: string; email: string; is_active: boolean }>(
      `SELECT id, first_name, last_name, role, email, is_active
       FROM ${tenantTable(req.tenantSchema!, 'users')}
       WHERE role != 'INTERN' AND is_active = true
       ORDER BY first_name, last_name`
    );
    res.json(users.filter((candidate) => {
      if (['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(candidate.role.toUpperCase())) return false;
      const level = hierarchy.roles.find((entry) => entry.name === candidate.role.toUpperCase().replace(/[ -]/g, '_'))?.level;
      return internLevel === undefined || (level !== undefined && level > internLevel);
    }));
  } catch (err) {
    console.error('Failed to fetch intern supervisors:', err);
    res.status(500).json({ error: 'Failed to fetch intern supervisors' });
  }
});

router.get('/:domain/users', authenticate, resolveTenant, requireSameTenant, async (req: Request, res: Response) => {
  try {
    const role = req.user?.role;
    const canViewEmployees = ['TEAM_LEAD', 'MANAGER', 'PRIMARY_ADMIN', 'DIRECTOR', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(role || '') || req.user?.permissions?.some((permission) => ['MANAGE_USERS', 'VIEW_EMPLOYEES'].includes(permission));
    if (!canViewEmployees) {
      res.status(403).json({ error: 'Employee viewing permission required' });
      return;
    }
    const schema = req.tenantSchema!;
    await ensureReportingHierarchy(schema);
    const users = await query(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.employee_id, u.permissions,
              u.department_id, u.team_id, u.reports_to_user_id, u.is_active, u.created_at,
              department.name AS department_name, team.name AS team_name,
              manager.first_name || ' ' || manager.last_name AS reports_to_name
       FROM ${tenantTable(schema, 'users')} u
       LEFT JOIN ${tenantTable(schema, 'departments')} department ON department.id = u.department_id
       LEFT JOIN ${tenantTable(schema, 'teams')} team ON team.id = u.team_id
       LEFT JOIN ${tenantTable(schema, 'users')} manager ON manager.id = u.reports_to_user_id
       WHERE u.role != 'INTERN'
       ORDER BY u.created_at DESC`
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
    await ensureReportingHierarchy(schema);
    const companyCode = req.user!.companyCode;
    const roleExists = await queryOne<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} WHERE name = $1`, [value.role.toUpperCase()]);
    if (!roleExists) {
      res.status(400).json({ error: 'Selected role does not exist for this company' });
      return;
    }
    const hierarchy = await getEffectiveRoleHierarchy(schema);
    const roleConfiguration = hierarchy.roles.find((entry) => entry.name === value.role.toUpperCase().replace(/[ -]/g, '_'));
    const requirements = {
      department: roleConfiguration?.departmentRequired ?? false,
      team: roleConfiguration?.teamRequired ?? false,
      reportsTo: roleConfiguration?.reportsToRequired ?? false,
    };
    if (requirements.department && !value.departmentId) {
      res.status(400).json({ error: 'Department is required for this role.' });
      return;
    }
    if (requirements.team && !value.teamId) {
      res.status(400).json({ error: 'Team is required for this role.' });
      return;
    }
    if (requirements.reportsTo && !value.reportsToUserId) {
      res.status(400).json({ error: 'Reports To is required for this role.' });
      return;
    }
    if (value.departmentId) {
      const department = await queryOne<{ id: string }>(
        `SELECT id FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_active = true`,
        [value.departmentId]
      );
      if (!department) {
        res.status(400).json({ error: 'Select an active department in this company.' });
        return;
      }
    }
    if (value.teamId) {
      const team = await queryOne<{ id: string; department_id: string }>(
        `SELECT id, department_id FROM ${tenantTable(schema, 'teams')} WHERE id = $1 AND is_active = true`,
        [value.teamId]
      );
      if (!team || team.department_id !== value.departmentId) {
        res.status(400).json({ error: 'Select a team that belongs to the chosen department.' });
        return;
      }
    }
    if (value.reportsToUserId) {
      const supervisor = await queryOne<{ id: string; role: string }>(
        `SELECT id, role FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND is_active = true`,
        [value.reportsToUserId]
      );
      const employeeLevel = roleConfiguration?.level ?? null;
      const supervisorLevel = supervisor
        ? hierarchy.roles.find((entry) => entry.name === supervisor.role.toUpperCase().replace(/[ -]/g, '_'))?.level ?? null
        : null;
      if (!supervisor || ['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(supervisor.role.toUpperCase()) || (employeeLevel !== null && (supervisorLevel === null || supervisorLevel <= employeeLevel))) {
        res.status(400).json({ error: 'Select an active employee with a more senior role as the direct manager.' });
        return;
      }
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
      (email, password_hash, first_name, last_name, role, employee_id, permissions, department_id, team_id, reports_to_user_id, must_change_password)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id, email, first_name, last_name, role, employee_id, permissions, department_id, team_id, reports_to_user_id`,
      [
        value.email,
        passwordHash,
        value.firstName,
        value.lastName,
        value.role.toUpperCase(),
        employeeId,
        JSON.stringify(value.permissions),
        value.departmentId || null,
        value.teamId || null,
        value.reportsToUserId || null,
        !value.password,
      ]
    );

    await logAudit(null, schema, {
      userId: req.user!.userId,
      action: 'EMPLOYEE_CREATED',
      entityType: 'user',
      entityId: user!.id as string,
    });

    let emailSent = false;
    try {
      await sendAccountCredentialsEmail({
        companyName: req.company?.name || req.params.domain,
        companyDomain: req.params.domain,
        recipientName: `${value.firstName} ${value.lastName}`,
        recipientEmail: value.email,
        accountType: 'Employee',
        role: value.role.toUpperCase(),
        loginId: employeeId,
        password: tempPassword,
        portalUrl: buildPortalUrl(process.env.PORTAL_BASE_URL || 'http://localhost:3000', req.params.domain),
      });
      emailSent = true;
    } catch (emailError) {
      console.error(`Failed to send employee credentials email to ${value.email}:`, emailError);
    }

    res.status(201).json({
      user,
      credentials: { temporaryPassword: tempPassword, employeeId, emailSent },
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

    const existingUser = await queryOne<{
      id: string;
      role: string;
      department_id: string | null;
      team_id: string | null;
      reports_to_user_id: string | null;
    }>(
      `SELECT id, role, department_id, team_id, reports_to_user_id
       FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND role != 'INTERN'`,
      [userId]
    );

    if (!existingUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const hierarchy = await getEffectiveRoleHierarchy(schema);
    const roleName = value.role.toUpperCase().replace(/[ -]/g, '_');
    const newRole = hierarchy.roles.find((entry) => entry.name === roleName);
    if (
      (newRole?.departmentRequired && !existingUser.department_id)
      || (newRole?.teamRequired && !existingUser.team_id)
      || (newRole?.reportsToRequired && !existingUser.reports_to_user_id)
    ) {
      res.status(400).json({ error: 'Update the employee placement and reporting line before assigning this role.' });
      return;
    }

    if (existingUser.reports_to_user_id && newRole?.reportsToRequired) {
      const manager = await queryOne<{ id: string; role: string }>(
        `SELECT id, role FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND is_active = true`,
        [existingUser.reports_to_user_id]
      );
      const managerRole = manager && hierarchy.roles.find(
        (entry) => entry.name === manager.role.toUpperCase().replace(/[ -]/g, '_')
      );
      if (!manager || !newRole || !managerRole || managerRole.level <= newRole.level) {
        res.status(400).json({ error: 'The employee must report to an active employee with a higher hierarchy level.' });
        return;
      }
    }

    const directReports = await query<{ role: string }>(
      `SELECT role FROM ${tenantTable(schema, 'users')} WHERE reports_to_user_id = $1 AND is_active = true`,
      [userId]
    );
    if (directReports.length > 0) {
      const directReportLevels = directReports.map((report) => hierarchy.roles.find(
        (entry) => entry.name === report.role.toUpperCase().replace(/[ -]/g, '_')
      )?.level ?? null);
      const newRoleLevel = newRole?.level ?? (['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(roleName) ? Number.MAX_SAFE_INTEGER : null);
      if (newRoleLevel === null || directReportLevels.some((level) => level === null || level >= newRoleLevel)) {
        res.status(400).json({ error: 'This role would invalidate one or more direct reports. Reassign them before changing the role.' });
        return;
      }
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

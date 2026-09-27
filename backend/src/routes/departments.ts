import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireSameTenant } from '../middleware/rbac';
import { logAudit } from '../services/audit';

const router = Router({ mergeParams: true });

function canManageDepartments(req: Request): boolean {
  if (!req.user) return false;
  const role = req.user.role?.toUpperCase();
  if (role === 'SUPER_ADMIN' || role === 'DIRECTOR' || role === 'PRIMARY_ADMIN') {
    return true;
  }
  return Array.isArray(req.user.permissions) && req.user.permissions.includes('MANAGE_DEPARTMENTS');
}

const deptSchema = Joi.object({
  name: Joi.string().required(),
  description: Joi.string().allow('', null),
  headUserId: Joi.string().uuid().allow(null),
});

router.use('/:domain/departments', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/departments', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const departments = await query(
      `SELECT d.*, u.first_name || ' ' || u.last_name AS head_name
      FROM ${tenantTable(schema, 'departments')} d
       LEFT JOIN ${tenantTable(schema, 'users')} u ON d.head_user_id = u.id
      WHERE d.is_active = true
      ORDER BY d.name`
    );
    res.json(departments);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch departments' });
  }
});

router.post('/:domain/departments', async (req: Request, res: Response) => {
  try {
    if (!canManageDepartments(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const { error, value } = deptSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const dept = await queryOne(
      `INSERT INTO ${tenantTable(schema, 'departments')} (name, description, head_user_id, is_global, is_active)
       VALUES ($1, $2, $3, false, true) RETURNING *`,
      [value.name, value.description, value.headUserId]
    );

    await logAudit(null, schema, {
      userId: req.user!.userId,
      action: 'DEPARTMENT_CREATED',
      entityType: 'department',
      entityId: dept!.id as string,
    });

    res.status(201).json(dept);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create department' });
  }
});

router.put('/:domain/departments/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageDepartments(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const schema = req.tenantSchema!;
    const dept = await queryOne(
      `UPDATE ${tenantTable(schema, 'departments')}
       SET name = COALESCE($1, name), description = COALESCE($2, description), head_user_id = COALESCE($3, head_user_id)
       WHERE id = $4 AND is_global = false AND is_active = true RETURNING *`,
      [req.body.name, req.body.description, req.body.headUserId, req.params.id]
    );
    if (!dept) {
      const globalDepartment = await queryOne(
        `SELECT id FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_global = true`,
        [req.params.id]
      );
      res.status(globalDepartment ? 403 : 404).json({ error: globalDepartment ? 'Platform default departments can only be edited by a Platform Admin.' : 'Department not found' });
      return;
    }
    res.json(dept);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update department' });
  }
});

router.delete('/:domain/departments/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageDepartments(req)) { res.status(403).json({ error: 'Insufficient permissions' }); return; }
    const schema = req.tenantSchema!;
    const department = await queryOne<{ id: string; is_global: boolean }>(
      `SELECT id, is_global FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_active = true`,
      [req.params.id]
    );
    if (!department) { res.status(404).json({ error: 'Department not found' }); return; }
    if (department.is_global) { res.status(403).json({ error: 'Platform default departments can only be deleted by a Platform Admin.' }); return; }

    const references = await queryOne<{ count: string }>(
      `SELECT (
         (SELECT COUNT(*) FROM ${tenantTable(schema, 'teams')} WHERE department_id = $1) +
         (SELECT COUNT(*) FROM ${tenantTable(schema, 'users')} WHERE department_id = $1) +
         (SELECT COUNT(*) FROM ${tenantTable(schema, 'interns')} WHERE department_id = $1)
       )::text AS count`,
      [department.id]
    );
    if (Number(references?.count || 0) > 0) { res.status(409).json({ error: 'Move or remove its teams, users, and interns before deleting this department.' }); return; }
    await query(`DELETE FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_global = false`, [department.id]);
    res.json({ message: 'Department deleted.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete department' });
  }
});

export default router;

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
      `INSERT INTO ${tenantTable(schema, 'departments')} (name, description, head_user_id)
       VALUES ($1, $2, $3) RETURNING *`,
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
       WHERE id = $4 RETURNING *`,
      [req.body.name, req.body.description, req.body.headUserId, req.params.id]
    );
    if (!dept) {
      res.status(404).json({ error: 'Department not found' });
      return;
    }
    res.json(dept);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update department' });
  }
});

export default router;

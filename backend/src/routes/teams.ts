import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireSameTenant } from '../middleware/rbac';

const router = Router({ mergeParams: true });

function canManageTeams(req: Request): boolean {
  if (!req.user) return false;
  const role = req.user.role?.toUpperCase();
  if (role === 'SUPER_ADMIN' || role === 'DIRECTOR' || role === 'PRIMARY_ADMIN') {
    return true;
  }
  return Array.isArray(req.user.permissions) && req.user.permissions.includes('MANAGE_TEAMS');
}

const teamSchema = Joi.object({
  name: Joi.string().required(),
  departmentId: Joi.string().uuid().required(),
  leadUserId: Joi.string().uuid().allow(null),
  description: Joi.string().allow('', null),
});

router.use('/:domain/teams', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/teams', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const teams = await query(
      `SELECT t.*, d.name AS department_name,
              u.first_name || ' ' || u.last_name AS lead_name
       FROM ${tenantTable(schema, 'teams')} t
       JOIN ${tenantTable(schema, 'departments')} d ON t.department_id = d.id
       LEFT JOIN ${tenantTable(schema, 'users')} u ON t.lead_user_id = u.id
       ORDER BY t.name`
    );
    res.json(teams);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch teams' });
  }
});

router.post('/:domain/teams', async (req: Request, res: Response) => {
  try {
    if (!canManageTeams(req)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const { error, value } = teamSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const team = await queryOne(
      `INSERT INTO ${tenantTable(schema, 'teams')} (name, department_id, lead_user_id, description)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [value.name, value.departmentId, value.leadUserId, value.description]
    );
    res.status(201).json(team);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create team' });
  }
});

export default router;

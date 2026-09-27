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
      WHERE t.is_active = true AND d.is_active = true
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
    const department = await queryOne<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_active = true`,
      [value.departmentId]
    );
    if (!department) { res.status(400).json({ error: 'Select an active department in this company.' }); return; }

    const team = await queryOne(
      `INSERT INTO ${tenantTable(schema, 'teams')} (name, department_id, lead_user_id, description, is_global, is_active)
       VALUES ($1, $2, $3, $4, false, true) RETURNING *`,
      [value.name, value.departmentId, value.leadUserId, value.description]
    );
    res.status(201).json(team);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create team' });
  }
});

router.put('/:domain/teams/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageTeams(req)) { res.status(403).json({ error: 'Insufficient permissions' }); return; }
    const { error, value } = teamSchema.validate(req.body);
    if (error) { res.status(400).json({ error: error.details[0].message }); return; }
    const schema = req.tenantSchema!;
    const department = await queryOne<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'departments')} WHERE id = $1 AND is_active = true`,
      [value.departmentId]
    );
    if (!department) { res.status(400).json({ error: 'Select an active department in this company.' }); return; }
    const team = await queryOne(
      `UPDATE ${tenantTable(schema, 'teams')}
       SET name = $1, department_id = $2, lead_user_id = $3, description = $4
       WHERE id = $5 AND is_global = false AND is_active = true RETURNING *`,
      [value.name, value.departmentId, value.leadUserId, value.description, req.params.id]
    );
    if (!team) {
      const globalTeam = await queryOne(`SELECT id FROM ${tenantTable(schema, 'teams')} WHERE id = $1 AND is_global = true`, [req.params.id]);
      res.status(globalTeam ? 403 : 404).json({ error: globalTeam ? 'Platform default teams can only be edited by a Platform Admin.' : 'Team not found' });
      return;
    }
    res.json(team);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update team' });
  }
});

router.delete('/:domain/teams/:id', async (req: Request, res: Response) => {
  try {
    if (!canManageTeams(req)) { res.status(403).json({ error: 'Insufficient permissions' }); return; }
    const schema = req.tenantSchema!;
    const team = await queryOne<{ id: string; is_global: boolean }>(
      `SELECT id, is_global FROM ${tenantTable(schema, 'teams')} WHERE id = $1 AND is_active = true`,
      [req.params.id]
    );
    if (!team) { res.status(404).json({ error: 'Team not found' }); return; }
    if (team.is_global) { res.status(403).json({ error: 'Platform default teams can only be deleted by a Platform Admin.' }); return; }
    const references = await queryOne<{ count: string }>(
      `SELECT (
         (SELECT COUNT(*) FROM ${tenantTable(schema, 'users')} WHERE team_id = $1) +
         (SELECT COUNT(*) FROM ${tenantTable(schema, 'interns')} WHERE team_id = $1) +
         (SELECT COUNT(*) FROM ${tenantTable(schema, 'tasks')} WHERE team_id = $1)
       )::text AS count`,
      [team.id]
    );
    if (Number(references?.count || 0) > 0) { res.status(409).json({ error: 'Reassign users, interns, and tasks before deleting this team.' }); return; }
    await query(`DELETE FROM ${tenantTable(schema, 'teams')} WHERE id = $1 AND is_global = false`, [team.id]);
    res.json({ message: 'Team deleted.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete team' });
  }
});

export default router;

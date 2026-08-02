import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { ensureTenantSessionTables, query, queryOne, tenantTable, withTransaction } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireSameTenant } from '../middleware/rbac';
import { requirePolicy } from '../middleware/abac';
import { logAudit, createNotification } from '../services/audit';

const router = Router({ mergeParams: true });

const createSessionSchema = Joi.object({
  title: Joi.string().required(),
  description: Joi.string().allow('').optional(),
  startTime: Joi.date().iso().required(),
  durationMinutes: Joi.number().integer().min(5).required(),
  internIds: Joi.array().items(Joi.string().uuid()).default([]),
  teamIds: Joi.array().items(Joi.string().uuid()).default([]),
});

const updateSessionSchema = Joi.object({
  title: Joi.string(),
  description: Joi.string().allow(''),
  startTime: Joi.date().iso(),
  durationMinutes: Joi.number().integer().min(5),
  internIds: Joi.array().items(Joi.string().uuid()),
  teamIds: Joi.array().items(Joi.string().uuid()),
});

const statusExpression = `CASE
    WHEN NOW() < s.start_time THEN 'UPCOMING'
    WHEN NOW() <= s.start_time + (s.duration_minutes || ' minutes')::interval THEN 'LIVE'
    ELSE 'COMPLETED'
  END`;

async function insertParticipants(
  client: any,
  schema: string,
  sessionId: string,
  internIds: string[],
  teamIds: string[]
) {
  const selected = new Set<string>(internIds);

  if (teamIds.length) {
    const rows = await client.query(
      `SELECT id FROM ${tenantTable(schema, 'users')} WHERE role = 'INTERN' AND team_id = ANY($1)`,
      [teamIds]
    );
    for (const row of rows.rows) {
      selected.add(row.id);
    }
  }

  if (selected.size === 0) {
    return [];
  }

  const values = Array.from(selected).map((_, index) => `($1, $${index + 2})`).join(', ');
  const params = [sessionId, ...Array.from(selected)];

  await client.query(
    `INSERT INTO ${tenantTable(schema, 'online_session_participants')} (session_id, user_id)
     VALUES ${values}
     ON CONFLICT DO NOTHING`,
    params
  );

  return Array.from(selected);
}

router.use('/:domain/sessions', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/sessions', requirePolicy('conductOnlineSession'), async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTenantSessionTables(schema);
    const sessions = await query(
      `SELECT s.id, s.title, s.description, s.start_time AS "startTime", s.duration_minutes AS "durationMinutes",
              s.meeting_url AS "meetingUrl", u.first_name || ' ' || u.last_name AS "hostName",
              ${statusExpression} AS status
       FROM ${tenantTable(schema, 'online_sessions')} s
       JOIN ${tenantTable(schema, 'users')} u ON u.id = s.host_user_id
       ORDER BY s.start_time DESC`
    );
    res.json(sessions);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch sessions' });
  }
});

router.get('/:domain/sessions/me', async (req: Request, res: Response) => {
  try {
    if (req.user!.role !== 'INTERN') {
      res.status(403).json({ error: 'Intern access only' });
      return;
    }

    const schema = req.tenantSchema!;
    await ensureTenantSessionTables(schema);
    const sessions = await query(
      `SELECT s.id, s.title, s.description, s.start_time AS "startTime", s.duration_minutes AS "durationMinutes",
              s.meeting_url AS "meetingUrl", u.first_name || ' ' || u.last_name AS "hostName",
              ${statusExpression} AS status
       FROM ${tenantTable(schema, 'online_sessions')} s
       JOIN ${tenantTable(schema, 'users')} u ON u.id = s.host_user_id
       JOIN ${tenantTable(schema, 'online_session_participants')} p ON p.session_id = s.id
       WHERE p.user_id = $1
       ORDER BY s.start_time DESC`,
      [req.user!.userId]
    );
    res.json(sessions);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch my sessions' });
  }
});

router.get('/:domain/sessions/:id', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTenantSessionTables(schema);
    const { id } = req.params;
    const session = await queryOne(
      `SELECT s.id, s.title, s.description, s.start_time AS "startTime", s.duration_minutes AS "durationMinutes",
              s.meeting_url AS "meetingUrl", s.host_user_id AS "hostUserId", u.first_name || ' ' || u.last_name AS "hostName",
              ${statusExpression} AS status
       FROM ${tenantTable(schema, 'online_sessions')} s
       JOIN ${tenantTable(schema, 'users')} u ON u.id = s.host_user_id
       WHERE s.id = $1`,
      [id]
    );

    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    if (req.user!.role === 'INTERN') {
      const participant = await queryOne(
        `SELECT 1 FROM ${tenantTable(schema, 'online_session_participants')} WHERE session_id = $1 AND user_id = $2`,
        [id, req.user!.userId]
      );
      if (!participant) {
        res.status(403).json({ error: 'Not invited to this session' });
        return;
      }
    } else if (!req.user!.permissions?.includes('CONDUCT_ONLINE_SESSION')) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    const participants = await query(
      `SELECT u.id, u.intern_id AS "internId", u.first_name AS "firstName", u.last_name AS "lastName"
       FROM ${tenantTable(schema, 'online_session_participants')} p
       JOIN ${tenantTable(schema, 'users')} u ON u.id = p.user_id
       WHERE p.session_id = $1`,
      [id]
    );

    res.json({ ...session, participants });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch session details' });
  }
});

router.post('/:domain/sessions', requirePolicy('conductOnlineSession'), async (req: Request, res: Response) => {
  try {
    const { error, value } = createSessionSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    await ensureTenantSessionTables(schema);
    const sessionId = crypto.randomUUID();
    const meetingUrl = `${process.env.FRONTEND_BASE_URL || 'http://localhost:3000'}/${req.params.domain}/online-sessions/${sessionId}`;

    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO ${tenantTable(schema, 'online_sessions')}
         (id, title, description, start_time, duration_minutes, host_user_id, meeting_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [sessionId, value.title, value.description || '', value.startTime, value.durationMinutes, req.user!.userId, meetingUrl]
      );

      const invitedUserIds = await insertParticipants(client, schema, sessionId, value.internIds, value.teamIds);
      await logAudit(client, schema, {
        userId: req.user!.userId,
        action: 'ONLINE_SESSION_CREATED',
        entityType: 'online_session',
        entityId: sessionId,
        details: {
          title: value.title,
          invitedCount: invitedUserIds.length,
          teamIds: value.teamIds,
        },
      });
    });

    if (value.internIds.length || value.teamIds.length) {
      const notifiedUserIds = await query<{ id: string }>(
        `SELECT DISTINCT u.id FROM ${tenantTable(schema, 'users')} u
         WHERE u.role = 'INTERN' AND u.id = ANY(
           SELECT user_id FROM ${tenantTable(schema, 'online_session_participants')} WHERE session_id = $1
         )`,
        [sessionId]
      );
      await Promise.all(
        notifiedUserIds.map((participant) =>
          createNotification(schema, participant.id, 'New Online Session', `You have been invited to the session "${value.title}".`, 'INFO')
        )
      );
    }

    res.status(201).json({ id: sessionId, meetingUrl });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create online session' });
  }
});

router.patch('/:domain/sessions/:id', requirePolicy('conductOnlineSession'), async (req: Request, res: Response) => {
  try {
    const { error, value } = updateSessionSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    await ensureTenantSessionTables(schema);
    const { id } = req.params;
    const existing = await queryOne(
      `SELECT id FROM ${tenantTable(schema, 'online_sessions')} WHERE id = $1`,
      [id]
    );
    if (!existing) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    await withTransaction(async (client) => {
      const fields: string[] = [];
      const params: unknown[] = [];

      if (value.title !== undefined) {
        params.push(value.title);
        fields.push(`title = $${params.length}`);
      }
      if (value.description !== undefined) {
        params.push(value.description);
        fields.push(`description = $${params.length}`);
      }
      if (value.startTime !== undefined) {
        params.push(value.startTime);
        fields.push(`start_time = $${params.length}`);
      }
      if (value.durationMinutes !== undefined) {
        params.push(value.durationMinutes);
        fields.push(`duration_minutes = $${params.length}`);
      }

      if (fields.length) {
        params.push(id);
        await client.query(
          `UPDATE ${tenantTable(schema, 'online_sessions')} SET ${fields.join(', ')} WHERE id = $${params.length}`,
          params
        );
      }

      if (value.internIds || value.teamIds) {
        await client.query(`DELETE FROM ${tenantTable(schema, 'online_session_participants')} WHERE session_id = $1`, [id]);
        await insertParticipants(client, schema, id, value.internIds || [], value.teamIds || []);
      }

      await logAudit(client, schema, {
        userId: req.user!.userId,
        action: 'ONLINE_SESSION_UPDATED',
        entityType: 'online_session',
        entityId: id,
        details: value,
      });
    });

    res.json({ message: 'Session updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update online session' });
  }
});

export default router;

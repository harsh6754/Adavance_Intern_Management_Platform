import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { Router, Request, Response } from 'express';
import Joi from 'joi';
import {
  ensureTenantSessionTables,
  pool,
  query,
  queryOne,
  tenantTable,
  withTransaction,
} from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireSameTenant } from '../middleware/rbac';
import { requirePolicy } from '../middleware/abac';
import { logAudit, createNotification } from '../services/audit';
import { getVisibleInternUserIds } from '../utils/hierarchy';

const router = Router({ mergeParams: true });

/* ================================================================
   VALIDATION SCHEMAS
================================================================ */
const createSchema = Joi.object({
  title:           Joi.string().min(2).max(255).required(),
  description:     Joi.string().allow('', null).optional(),
  meetingType:     Joi.string().valid('INSTANT', 'SCHEDULED').default('SCHEDULED'),
  startTime:       Joi.date().iso().required(),
  endTime:         Joi.date().iso().required(),
  internIds:       Joi.array().items(Joi.string().uuid()).min(0).default([]),
  teamIds:         Joi.array().items(Joi.string().uuid()).default([]),
});

const updateSchema = Joi.object({
  title:           Joi.string().min(2).max(255),
  description:     Joi.string().allow('', null),
  startTime:       Joi.date().iso(),
  endTime:         Joi.date().iso(),
  internIds:       Joi.array().items(Joi.string().uuid()),
  teamIds:         Joi.array().items(Joi.string().uuid()),
});

/* ================================================================
   HELPERS
================================================================ */

/** Compute duration in minutes from two ISO strings. */
function durationMinutes(start: string | Date, end: string | Date): number {
  return Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
}

/** Compute status from DB row. */
function computeStatus(startTime: string, endTime: string): string {
  const now = Date.now();
  const s = new Date(startTime).getTime();
  const e = new Date(endTime).getTime();
  if (now < s)  return 'UPCOMING';
  if (now <= e) return 'LIVE';
  return 'COMPLETED';
}

/**
 * Resolve intern user IDs from explicit internIds + teamIds,
 * BUT only allow IDs that are in the caller's management scope.
 * Returns { allowed, rejected } so the endpoint can warn about out-of-scope picks.
 */
async function resolveAndValidateParticipants(
  schema: string,
  callerUser: Request['user'],
  internIds: string[],
  teamIds: string[],
): Promise<{ participantIds: Set<string>; outOfScope: string[] }> {
  // 1. Get the caller's scoped intern pool
  const scopedIds = new Set(await getVisibleInternUserIds(schema, callerUser!));

  // 2. Expand team IDs to user IDs (interns only)
  const teamInternIds: string[] = [];
  if (teamIds.length) {
    const rows = await query<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'users')}
       WHERE role = 'INTERN' AND is_active = true AND team_id = ANY($1::uuid[])`,
      [teamIds],
    );
    teamInternIds.push(...rows.map(r => r.id));
  }

  const requested = new Set([...internIds, ...teamInternIds]);

  // 3. Split into in-scope and out-of-scope
  const participantIds = new Set<string>();
  const outOfScope: string[] = [];

  for (const id of requested) {
    if (scopedIds.has(id) || callerUser!.role === 'SUPER_ADMIN' || callerUser!.role === 'PRIMARY_ADMIN') {
      participantIds.add(id);
    } else {
      outOfScope.push(id);
    }
  }

  return { participantIds, outOfScope };
}

/** Insert/replace participant rows inside an open client transaction. */
async function upsertParticipants(
  client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
  schema: string,
  sessionId: string,
  participantIds: Set<string>,
  replace = false,
): Promise<void> {
  if (replace) {
    await client.query(
      `DELETE FROM ${tenantTable(schema, 'online_session_participants')} WHERE session_id = $1`,
      [sessionId],
    );
  }
  if (!participantIds.size) return;
  const placeholders = Array.from(participantIds)
    .map((_, i) => `($1, $${i + 2})`)
    .join(', ');
  await client.query(
    `INSERT INTO ${tenantTable(schema, 'online_session_participants')} (session_id, user_id)
     VALUES ${placeholders}
     ON CONFLICT DO NOTHING`,
    [sessionId, ...Array.from(participantIds)],
  );
}

/** Send in-app notifications to newly added participants. */
async function notifyParticipants(
  schema: string,
  sessionId: string,
  sessionTitle: string,
  participantIds: Set<string>,
  isUpdate = false,
  meetingUrl?: string,
): Promise<void> {
  const msg = isUpdate
    ? `The session "${sessionTitle}" has been updated. Join: ${meetingUrl ?? 'Check your upcoming sessions.'}`
    : `You have been invited to "${sessionTitle}". Join: ${meetingUrl ?? 'Open Online Sessions to join.'}`;
  await Promise.all(
    Array.from(participantIds).map(uid =>
      createNotification(schema, uid, isUpdate ? 'Session Updated' : 'New Online Session', msg, 'INFO'),
    ),
  );
}

/* ================================================================
   MIDDLEWARE: applied to all session routes via prefix catch-all
================================================================ */
router.use('/:domain/sessions', authenticate, resolveTenant, requireSameTenant);
router.use('/:domain/sessions/*', authenticate, resolveTenant, requireSameTenant);

/* ================================================================
   GET /eligible-interns
   Returns only interns in the caller's management scope.
   Managers see their assigned interns; Team Leads see theirs; Admins see all.
================================================================ */
router.get(
  '/:domain/sessions/eligible-interns',
  requirePolicy('createOnlineSession'),
  async (req: Request, res: Response) => {
    try {
      const schema = req.tenantSchema!;
      const scopedIds = await getVisibleInternUserIds(schema, req.user!);
      if (!scopedIds.length) { res.json([]); return; }

      const interns = await query<{
        userId: string; internId: string; firstName: string; lastName: string;
        teamId: string | null; teamName: string | null; departmentName: string | null;
      }>(
        `SELECT u.id AS "userId", u.intern_id AS "internId",
                u.first_name AS "firstName", u.last_name AS "lastName",
                u.team_id AS "teamId",
                t.name AS "teamName", d.name AS "departmentName"
         FROM ${tenantTable(schema, 'users')} u
         LEFT JOIN ${tenantTable(schema, 'teams')} t ON t.id = u.team_id
         LEFT JOIN ${tenantTable(schema, 'departments')} d ON d.id = u.department_id
         WHERE u.id = ANY($1::uuid[]) AND u.is_active = true AND u.role = 'INTERN'
         ORDER BY u.first_name, u.last_name`,
        [scopedIds],
      );
      res.json(interns);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to fetch eligible interns' });
    }
  },
);

/* ================================================================
   GET /sessions
   Managers/Leads: own sessions + participant count.
   Interns: redirected to /me endpoint.
================================================================ */
router.get(
  '/:domain/sessions',
  requirePolicy('viewOnlineSession'),
  async (req: Request, res: Response) => {
    try {
      const schema = req.tenantSchema!;
      await ensureTenantSessionTables(schema);

      const sessions = await query<Record<string, unknown>>(
        `SELECT s.id, s.title, s.description, s.meeting_type AS "meetingType",
                s.start_time AS "startTime", s.end_time AS "endTime",
                s.meeting_url AS "meetingUrl", s.status,
                u.first_name || ' ' || u.last_name AS "hostName",
                s.host_user_id AS "hostUserId",
                (SELECT COUNT(*) FROM ${tenantTable(schema, 'online_session_participants')} p
                 WHERE p.session_id = s.id) AS "participantCount"
         FROM ${tenantTable(schema, 'online_sessions')} s
         JOIN ${tenantTable(schema, 'users')} u ON u.id = s.host_user_id
         WHERE s.host_user_id = $1 AND s.status != 'CANCELLED'
         ORDER BY s.start_time DESC`,
        [req.user!.userId],
      );

      // Compute live status for each session
      const enriched = sessions.map(s => ({
        ...s,
        status: (s.status === 'CANCELLED' || s.status === 'ENDED')
          ? s.status
          : computeStatus(s.startTime as string, s.endTime as string),
      }));

      res.json(enriched);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to fetch sessions' });
    }
  },
);

/* ================================================================
   GET /sessions/me  —  intern's own sessions only
================================================================ */
router.get('/:domain/sessions/me', async (req: Request, res: Response) => {
  try {
    if (req.user!.role !== 'INTERN') {
      res.status(403).json({ error: 'Intern access only' });
      return;
    }
    const schema = req.tenantSchema!;
    await ensureTenantSessionTables(schema);

    const sessions = await query<Record<string, unknown>>(
      `SELECT s.id, s.title, s.description, s.meeting_type AS "meetingType",
              s.start_time AS "startTime", s.end_time AS "endTime",
              s.meeting_url AS "meetingUrl", s.status,
              u.first_name || ' ' || u.last_name AS "hostName"
       FROM ${tenantTable(schema, 'online_sessions')} s
       JOIN ${tenantTable(schema, 'users')} u ON u.id = s.host_user_id
       JOIN ${tenantTable(schema, 'online_session_participants')} p ON p.session_id = s.id
       WHERE p.user_id = $1 AND s.status != 'CANCELLED'
       ORDER BY s.start_time DESC`,
      [req.user!.userId],
    );

    const enriched = sessions.map(s => ({
      ...s,
      status: (s.status === 'CANCELLED' || s.status === 'ENDED')
        ? s.status
        : computeStatus(s.startTime as string, s.endTime as string),
    }));

    res.json(enriched);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch your sessions' });
  }
});

/* ================================================================
   GET /sessions/:id  —  detail + participants
   Interns: only if they are a participant.
   Creators/Admins: always.
================================================================ */
router.get('/:domain/sessions/:id', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTenantSessionTables(schema);

    const session = await queryOne<Record<string, unknown>>(
      `SELECT s.id, s.title, s.description, s.meeting_type AS "meetingType",
              s.start_time AS "startTime", s.end_time AS "endTime",
              s.meeting_url AS "meetingUrl", s.host_user_id AS "hostUserId",
              s.status,
              u.first_name || ' ' || u.last_name AS "hostName"
       FROM ${tenantTable(schema, 'online_sessions')} s
       JOIN ${tenantTable(schema, 'users')} u ON u.id = s.host_user_id
       WHERE s.id = $1`,
      [req.params.id],
    );

    if (!session) { res.status(404).json({ error: 'Session not found' }); return; }

    // Auth gate
    if (req.user!.role === 'INTERN') {
      const isParticipant = await queryOne(
        `SELECT 1 FROM ${tenantTable(schema, 'online_session_participants')}
         WHERE session_id = $1 AND user_id = $2`,
        [req.params.id, req.user!.userId],
      );
      if (!isParticipant) {
        res.status(403).json({ error: 'You are not a participant in this session' });
        return;
      }
    } else if (
      session.hostUserId !== req.user!.userId &&
      !req.user!.permissions?.includes('CONDUCT_ONLINE_SESSION')
    ) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    // Participants
    const participants = await query<{
      id: string; internId: string | null; firstName: string; lastName: string;
      joinedAt: string | null;
    }>(
      `SELECT u.id, u.intern_id AS "internId",
              u.first_name AS "firstName", u.last_name AS "lastName",
              p.joined_at AS "joinedAt"
       FROM ${tenantTable(schema, 'online_session_participants')} p
       JOIN ${tenantTable(schema, 'users')} u ON u.id = p.user_id
       WHERE p.session_id = $1
       ORDER BY u.first_name`,
      [req.params.id],
    );

    const liveStatus = (session.status === 'CANCELLED' || session.status === 'ENDED')
      ? session.status
      : computeStatus(session.startTime as string, session.endTime as string);

    res.json({ ...session, status: liveStatus, participants });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch session details' });
  }
});

/* ================================================================
   POST /sessions  —  create
   Rules:
   • Only interns in the caller's scope may be added.
   • No participants = saved as DRAFT (not visible to interns).
   • Participants get in-app notification.
================================================================ */
router.post(
  '/:domain/sessions',
  requirePolicy('createOnlineSession'),
  async (req: Request, res: Response) => {
    try {
      const { error, value } = createSchema.validate(req.body);
      if (error) { res.status(400).json({ error: error.details[0].message }); return; }

      if (new Date(value.endTime) <= new Date(value.startTime)) {
        res.status(400).json({ error: 'End time must be after start time' });
        return;
      }

      const schema = req.tenantSchema!;
      await ensureTenantSessionTables(schema);

      const { participantIds, outOfScope } = await resolveAndValidateParticipants(
        schema, req.user, value.internIds, value.teamIds,
      );

      // Determine initial status
      const initialStatus = participantIds.size === 0 ? 'DRAFT' : 'SCHEDULED';

      const sessionId = crypto.randomUUID();
      const joinCode  = crypto.randomBytes(4).toString('hex').toUpperCase();
      const meetingUrl = `${process.env.FRONTEND_BASE_URL || 'http://localhost:3000'}/${req.params.domain}/online-sessions/${sessionId}?code=${joinCode}`;

      await withTransaction(async (client) => {
        await client.query(
          `INSERT INTO ${tenantTable(schema, 'online_sessions')}
           (id, title, description, meeting_type, start_time, end_time,
            duration_minutes, host_user_id, meeting_url, join_code, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            sessionId, value.title, value.description ?? '',
            value.meetingType, value.startTime, value.endTime,
            durationMinutes(value.startTime, value.endTime),
            req.user!.userId, meetingUrl, joinCode, initialStatus,
          ],
        );

        await upsertParticipants(client as any, schema, sessionId, participantIds);

        await logAudit(client as any, schema, {
          userId: req.user!.userId,
          action: 'ONLINE_SESSION_CREATED',
          entityType: 'online_session',
          entityId: sessionId,
          details: {
            title: value.title,
            status: initialStatus,
            participantCount: participantIds.size,
            outOfScopeRejected: outOfScope.length,
          },
        });
      });

      if (participantIds.size > 0) {
        await notifyParticipants(schema, sessionId, value.title, participantIds, false, meetingUrl);
      }

      res.status(201).json({
        id: sessionId,
        meetingUrl,
        joinCode,
        status: initialStatus,
        participantCount: participantIds.size,
        outOfScopeRejected: outOfScope.length,
        warning: outOfScope.length
          ? `${outOfScope.length} intern(s) were not added because they are outside your management scope.`
          : undefined,
        draftWarning: initialStatus === 'DRAFT'
          ? 'No interns were selected. Session saved as DRAFT — interns cannot see it yet.'
          : undefined,
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to create online session' });
    }
  },
);

/* ================================================================
   PATCH /sessions/:id  —  update
================================================================ */
router.patch(
  '/:domain/sessions/:id',
  requirePolicy('editOnlineSession'),
  async (req: Request, res: Response) => {
    try {
      const { error, value } = updateSchema.validate(req.body);
      if (error) { res.status(400).json({ error: error.details[0].message }); return; }

      const schema = req.tenantSchema!;
      await ensureTenantSessionTables(schema);

      const existing = await queryOne<{ host_user_id: string; status: string; start_time: string; end_time: string }>(
        `SELECT host_user_id, status, start_time, end_time
         FROM ${tenantTable(schema, 'online_sessions')} WHERE id = $1`,
        [req.params.id],
      );
      if (!existing) { res.status(404).json({ error: 'Session not found' }); return; }
      if (existing.host_user_id !== req.user!.userId) {
        res.status(403).json({ error: 'Only the session creator can edit it' });
        return;
      }
      if (existing.status === 'CANCELLED' || existing.status === 'ENDED') {
        res.status(400).json({ error: 'Cannot edit a cancelled or ended session' });
        return;
      }

      await withTransaction(async (client) => {
        const fields: string[] = [];
        const params: unknown[] = [];

        const push = (expr: string, val: unknown) => { params.push(val); fields.push(`${expr} = $${params.length}`); };

        if (value.title       !== undefined) push('title', value.title);
        if (value.description !== undefined) push('description', value.description ?? '');
        if (value.startTime   !== undefined) push('start_time', value.startTime);
        if (value.endTime     !== undefined) push('end_time', value.endTime);

        // Recompute duration if times changed
        if (value.startTime !== undefined || value.endTime !== undefined) {
          const newStart = value.startTime ?? existing.start_time;
          const newEnd   = value.endTime   ?? existing.end_time;
          push('duration_minutes', durationMinutes(newStart, newEnd));
        }

        if (fields.length) {
          params.push(req.params.id);
          await client.query(
            `UPDATE ${tenantTable(schema, 'online_sessions')}
             SET ${fields.join(', ')}, updated_at = NOW()
             WHERE id = $${params.length}`,
            params,
          );
        }

        // Re-resolve participants if provided
        let newParticipantIds: Set<string> | null = null;
        if (value.internIds !== undefined || value.teamIds !== undefined) {
          const { participantIds } = await resolveAndValidateParticipants(
            schema, req.user, value.internIds ?? [], value.teamIds ?? [],
          );
          newParticipantIds = participantIds;
          await upsertParticipants(client as any, schema, req.params.id, participantIds, true);

          // Re-compute status after participant change
          const newStatus = participantIds.size === 0 ? 'DRAFT' : 'SCHEDULED';
          await client.query(
            `UPDATE ${tenantTable(schema, 'online_sessions')} SET status = $1 WHERE id = $2`,
            [newStatus, req.params.id],
          );
        }

        await logAudit(client as any, schema, {
          userId: req.user!.userId,
          action: 'ONLINE_SESSION_UPDATED',
          entityType: 'online_session',
          entityId: req.params.id,
          details: { ...value, newParticipantCount: newParticipantIds?.size },
        });

        if (newParticipantIds?.size) {
          await notifyParticipants(schema, req.params.id, value.title ?? '', newParticipantIds, true);
        }
      });

      res.json({ message: 'Session updated' });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to update session' });
    }
  },
);

/* ================================================================
   POST /sessions/:id/cancel
================================================================ */
router.post(
  '/:domain/sessions/:id/cancel',
  requirePolicy('cancelOnlineSession'),
  async (req: Request, res: Response) => {
    try {
      const schema = req.tenantSchema!;
      const session = await queryOne<{ host_user_id: string; status: string; title: string }>(
        `SELECT host_user_id, status, title
         FROM ${tenantTable(schema, 'online_sessions')} WHERE id = $1`,
        [req.params.id],
      );
      if (!session) { res.status(404).json({ error: 'Session not found' }); return; }
      if (session.host_user_id !== req.user!.userId) {
        res.status(403).json({ error: 'Only the session creator can cancel it' });
        return;
      }
      if (session.status === 'CANCELLED' || session.status === 'ENDED') {
        res.status(400).json({ error: 'Session is already cancelled or ended' });
        return;
      }

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE ${tenantTable(schema, 'online_sessions')} SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1`,
          [req.params.id],
        );
        await logAudit(client as any, schema, {
          userId: req.user!.userId,
          action: 'ONLINE_SESSION_CANCELLED',
          entityType: 'online_session',
          entityId: req.params.id,
        });
      });

      // Notify participants
      const participants = await query<{ id: string }>(
        `SELECT user_id AS id FROM ${tenantTable(schema, 'online_session_participants')}
         WHERE session_id = $1`,
        [req.params.id],
      );
      await Promise.all(participants.map(p =>
        createNotification(schema, p.id, 'Session Cancelled',
          `The session "${session.title}" has been cancelled.`, 'WARNING'),
      ));

      res.json({ message: 'Session cancelled' });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to cancel session' });
    }
  },
);

/* ================================================================
   GET /sessions/:id/join
   CRITICAL: server-side participant check + short-lived join token.
   Copying the meeting URL does NOT grant access.
================================================================ */
router.get('/:domain/sessions/:id/join', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;

    const session = await queryOne<{
      id: string; title: string; meeting_url: string; join_code: string;
      status: string; start_time: string; end_time: string; host_user_id: string;
    }>(
      `SELECT id, title, meeting_url, join_code, status, start_time, end_time, host_user_id
       FROM ${tenantTable(schema, 'online_sessions')} WHERE id = $1`,
      [req.params.id],
    );

    if (!session) { res.status(404).json({ error: 'Session not found' }); return; }

    // Live status check — allow joining UPCOMING/SCHEDULED sessions too (pre-join)
    const liveStatus = (session.status === 'CANCELLED' || session.status === 'ENDED')
      ? session.status
      : computeStatus(session.start_time, session.end_time);

    if (liveStatus === 'CANCELLED') {
      res.status(410).json({ error: 'This session has been cancelled' });
      return;
    }
    if (liveStatus === 'COMPLETED') {
      res.status(410).json({ error: 'This session has already ended' });
      return;
    }
    if (liveStatus === 'DRAFT') {
      res.status(403).json({ error: 'This session has not been published yet' });
      return;
    }

    const requestedCode = (req.query.code as string | undefined)?.trim();
    if (requestedCode && requestedCode.toUpperCase() !== session.join_code?.toUpperCase()) {
      res.status(403).json({ error: 'Invalid meeting join code' });
      return;
    }

    // liveStatus is UPCOMING, SCHEDULED, or LIVE — all joinable

    // Is the user the host?
    const isHost = session.host_user_id === req.user!.userId;

    // Is the user a participant?
    const isParticipant = !isHost && await queryOne(
      `SELECT 1 FROM ${tenantTable(schema, 'online_session_participants')}
       WHERE session_id = $1 AND user_id = $2`,
      [req.params.id, req.user!.userId],
    );

    if (!isHost && !isParticipant) {
      res.status(403).json({
        error: 'You are not authorised to join this session. Contact the session host to be added as a participant.',
      });
      return;
    }

    // Record join time for interns
    if (!isHost) {
      await query(
        `UPDATE ${tenantTable(schema, 'online_session_participants')}
         SET joined_at = NOW() WHERE session_id = $1 AND user_id = $2`,
        [req.params.id, req.user!.userId],
      );
    }

    // Issue a short-lived join token (15 min)
    const joinToken = jwt.sign(
      {
        userId: req.user!.userId,
        sessionId: session.id,
        schemaName: schema,
        purpose: 'online-session',
      },
      process.env.JWT_SECRET || 'dev-secret',
      { expiresIn: '15m' },
    );
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await logAudit(pool as any, schema, {
      userId: req.user!.userId,
      action: 'ONLINE_SESSION_JOINED',
      entityType: 'online_session',
      entityId: req.params.id,
      details: { isHost, joinedAt: new Date().toISOString() },
    });

    res.json({
      sessionId: session.id,
      title: session.title,
      meetingUrl: session.meeting_url,
      joinToken,
      expiresAt,
      isHost,
      status: liveStatus,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to process join request' });
  }
});

/* ================================================================
   POST /sessions/:id/end
   Only the host can end an active meeting.
================================================================ */
router.post('/:domain/sessions/:id/end', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const session = await queryOne<{ host_user_id: string; status: string; title: string }>(
      `SELECT host_user_id, status, title
       FROM ${tenantTable(schema, 'online_sessions')} WHERE id = $1`,
      [req.params.id],
    );
    if (!session) { res.status(404).json({ error: 'Session not found' }); return; }
    if (session.host_user_id !== req.user!.userId) {
      res.status(403).json({ error: 'Only the session host can end this meeting' });
      return;
    }
    if (session.status === 'CANCELLED' || session.status === 'ENDED') {
      res.status(400).json({ error: 'This meeting is already closed' });
      return;
    }

    await query(
      `UPDATE ${tenantTable(schema, 'online_sessions')}
       SET status = 'ENDED', updated_at = NOW() WHERE id = $1`,
      [req.params.id],
    );
    const participants = await query<{ id: string }>(
      `SELECT user_id AS id FROM ${tenantTable(schema, 'online_session_participants')}
       WHERE session_id = $1`,
      [req.params.id],
    );
    await Promise.all(participants.map(participant =>
      createNotification(schema, participant.id, 'Meeting Ended',
        `The meeting "${session.title}" has ended.`, 'INFO'),
    ));
    res.json({ message: 'Meeting ended' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to end meeting' });
  }
});

/* ================================================================
   DELETE /sessions/:id
   Only host can delete; only DRAFT or CANCELLED sessions.
================================================================ */
router.delete(
  '/:domain/sessions/:id',
  requirePolicy('editOnlineSession'),
  async (req: Request, res: Response) => {
    try {
      const schema = req.tenantSchema!;
      const session = await queryOne<{ host_user_id: string; status: string }>(
        `SELECT host_user_id, status FROM ${tenantTable(schema, 'online_sessions')} WHERE id = $1`,
        [req.params.id],
      );
      if (!session) { res.status(404).json({ error: 'Session not found' }); return; }
      if (session.host_user_id !== req.user!.userId) {
        res.status(403).json({ error: 'Only the session creator can delete it' });
        return;
      }
      if (session.status !== 'DRAFT' && session.status !== 'CANCELLED') {
        res.status(400).json({ error: 'Only DRAFT or CANCELLED sessions can be deleted' });
        return;
      }
      await query(
        `DELETE FROM ${tenantTable(schema, 'online_sessions')} WHERE id = $1`,
        [req.params.id],
      );
      res.json({ message: 'Session deleted' });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Failed to delete session' });
    }
  },
);

export default router;

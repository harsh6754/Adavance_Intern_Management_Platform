import { Router, Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import { PoolClient } from 'pg';
import { authenticate } from '../middleware/auth';
import { pool, query } from '../db';

const router = Router();
const MODULES = ['intern', 'employee', 'company_admin', 'platform_admin'] as const;
type MaintenanceModule = typeof MODULES[number];
type MaintenanceStatus = 'SCHEDULED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

let tableReady: Promise<void> | null = null;

function ensureMaintenanceTables(): Promise<void> {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS public.maintenance_schedules (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(160) NOT NULL,
        description TEXT NOT NULL,
        starts_at TIMESTAMPTZ NOT NULL,
        ends_at TIMESTAMPTZ NOT NULL,
        maintenance_type VARCHAR(20) NOT NULL CHECK (maintenance_type IN ('SCHEDULED', 'EMERGENCY')),
        target_modules JSONB NOT NULL DEFAULT '["intern","employee","company_admin","platform_admin"]'::jsonb,
        status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'CANCELLED')),
        created_by UUID NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS maintenance_schedules_window_idx
        ON public.maintenance_schedules (starts_at, ends_at) WHERE status <> 'CANCELLED';
      CREATE TABLE IF NOT EXISTS public.maintenance_audit_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        maintenance_id UUID,
        actor_id UUID NOT NULL,
        action VARCHAR(30) NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS maintenance_audit_logs_created_idx
        ON public.maintenance_audit_logs (created_at DESC);
    `).then(() => undefined).catch((error: unknown) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

const scheduleSchema = Joi.object({
  title: Joi.string().trim().min(3).max(160).required(),
  description: Joi.string().trim().max(3000).allow('').default(''),
  startsAt: Joi.date().iso().required(),
  endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required(),
  maintenanceType: Joi.string().valid('SCHEDULED', 'EMERGENCY').required(),
  targetModules: Joi.array().items(Joi.string().valid(...MODULES)).min(1).unique().required(),
});

const updateSchema = Joi.object({
  title: Joi.string().trim().min(3).max(160),
  description: Joi.string().trim().max(3000).allow(''),
  startsAt: Joi.date().iso(),
  endsAt: Joi.date().iso(),
  maintenanceType: Joi.string().valid('SCHEDULED', 'EMERGENCY'),
  targetModules: Joi.array().items(Joi.string().valid(...MODULES)).min(1).unique(),
}).min(1);

function requirePlatformAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'PLATFORM_ADMIN') {
    res.status(403).json({ error: 'Platform Admin access required' });
    return;
  }
  next();
}

router.get('/status', async (req: Request, res: Response) => {
  try {
    const moduleName = String(req.query.module || '');
    if (!MODULES.includes(moduleName as MaintenanceModule)) {
      res.status(400).json({ error: 'A valid application module is required' });
      return;
    }
    await ensureMaintenanceTables();
    const rows = await query(
      `SELECT id, title, description, starts_at, ends_at, maintenance_type,
              target_modules, 'ACTIVE'::text AS status
       FROM public.maintenance_schedules
       WHERE status <> 'CANCELLED'
         AND starts_at <= NOW() AND ends_at > NOW()
         AND target_modules ? $1
       ORDER BY starts_at ASC
       LIMIT 1`,
      [moduleName]
    );
    res.setHeader('Cache-Control', 'no-store');
    res.json(rows[0] || null);
  } catch (error) {
    console.error('Maintenance status lookup failed:', error);
    res.status(500).json({ error: 'Failed to read maintenance status' });
  }
});

router.use(authenticate, requirePlatformAdmin);

router.get('/', async (_req: Request, res: Response) => {
  try {
    await ensureMaintenanceTables();
    const schedules = await query(
      `SELECT id, title, description, starts_at, ends_at, maintenance_type,
              target_modules, status, created_by, created_at, updated_at,
              CASE WHEN status = 'CANCELLED' THEN 'CANCELLED'
                   WHEN starts_at <= NOW() AND ends_at > NOW() THEN 'ACTIVE'
                   WHEN starts_at > NOW() THEN 'SCHEDULED'
                   ELSE 'COMPLETED' END AS effective_status
       FROM public.maintenance_schedules
       ORDER BY starts_at DESC`
    );
    res.json(schedules);
  } catch (error) {
    console.error('Maintenance schedules lookup failed:', error);
    res.status(500).json({ error: 'Failed to load maintenance schedules' });
  }
});

router.get('/active', async (_req: Request, res: Response) => {
  try {
    await ensureMaintenanceTables();
    const schedules = await query(
      `SELECT id, title, description, starts_at, ends_at, maintenance_type, target_modules,
              'ACTIVE'::text AS effective_status
       FROM public.maintenance_schedules
       WHERE status <> 'CANCELLED' AND starts_at <= NOW() AND ends_at > NOW()
       ORDER BY starts_at ASC`
    );
    res.json(schedules);
  } catch (error) {
    console.error('Active maintenance lookup failed:', error);
    res.status(500).json({ error: 'Failed to load active maintenance' });
  }
});

router.get('/upcoming', async (_req: Request, res: Response) => {
  try {
    await ensureMaintenanceTables();
    const schedules = await query(
      `SELECT id, title, description, starts_at, ends_at, maintenance_type, target_modules,
              'SCHEDULED'::text AS effective_status
       FROM public.maintenance_schedules
       WHERE status <> 'CANCELLED' AND starts_at > NOW()
       ORDER BY starts_at ASC`
    );
    res.json(schedules);
  } catch (error) {
    console.error('Upcoming maintenance lookup failed:', error);
    res.status(500).json({ error: 'Failed to load upcoming maintenance' });
  }
});

router.get('/history', async (_req: Request, res: Response) => {
  try {
    await ensureMaintenanceTables();
    const schedules = await query(
      `SELECT id, title, description, starts_at, ends_at, maintenance_type, target_modules,
              status, created_at, updated_at,
              CASE WHEN status = 'CANCELLED' THEN 'CANCELLED' ELSE 'COMPLETED' END AS effective_status
       FROM public.maintenance_schedules
       WHERE status = 'CANCELLED' OR ends_at <= NOW()
       ORDER BY ends_at DESC`
    );
    res.json(schedules);
  } catch (error) {
    console.error('Maintenance history lookup failed:', error);
    res.status(500).json({ error: 'Failed to load maintenance history' });
  }
});

async function rejectOverlappingSchedule(
  client: PoolClient,
  startsAt: Date,
  endsAt: Date,
  targetModules: MaintenanceModule[],
  excludeId?: string
): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock($1)', [726381902]);
  const { rows } = await client.query<{ id: string; title: string; target_modules: MaintenanceModule[] }>(
    `SELECT id, title, target_modules
     FROM public.maintenance_schedules
     WHERE status <> 'CANCELLED'
       AND starts_at < $2 AND ends_at > $1
       AND ($3::uuid IS NULL OR id <> $3)`,
    [startsAt, endsAt, excludeId || null]
  );
  const conflict = rows.find((row) => row.target_modules.some((moduleName) => targetModules.includes(moduleName)));
  if (conflict) {
    const error = new Error(`This time overlaps with "${conflict.title}" for at least one selected portal.`) as Error & { statusCode?: number };
    error.statusCode = 409;
    throw error;
  }
}

function respondMutationError(error: unknown, res: Response, fallback: string): void {
  const statusCode = (error as { statusCode?: number })?.statusCode;
  if (statusCode === 409) {
    res.status(409).json({ error: (error as Error).message });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

router.post('/', async (req: Request, res: Response) => {
  const { error, value } = scheduleSchema.validate(req.body, { abortEarly: true, convert: true });
  if (error) {
    res.status(400).json({ error: error.details[0].message });
    return;
  }
  const startsAt = new Date(value.startsAt);
  const endsAt = new Date(value.endsAt);
  const now = Date.now();
  const emergencyGraceMs = value.maintenanceType === 'EMERGENCY' ? 5 * 60 * 1000 : 0;
  if (startsAt.getTime() < now - emergencyGraceMs || endsAt.getTime() <= now) {
    res.status(400).json({ error: value.maintenanceType === 'EMERGENCY'
      ? 'Emergency maintenance must start now and end in the future'
      : 'Maintenance must start in the future and end after its start' });
    return;
  }
  const client = await pool.connect();
  try {
    await ensureMaintenanceTables();
    await client.query('BEGIN');
    await rejectOverlappingSchedule(client, startsAt, endsAt, value.targetModules as MaintenanceModule[]);
    const inserted = await client.query(
      `INSERT INTO public.maintenance_schedules
         (title, description, starts_at, ends_at, maintenance_type, target_modules, created_by)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       RETURNING id`,
      [value.title, value.description, startsAt, endsAt, value.maintenanceType, JSON.stringify(value.targetModules), req.user!.userId]
    );
    await client.query(
      `INSERT INTO public.maintenance_audit_logs (maintenance_id, actor_id, action, details)
       VALUES ($1, $2, 'CREATED', $3::jsonb)`,
      [inserted.rows[0].id, req.user!.userId, JSON.stringify({ title: value.title, startsAt, endsAt, targetModules: value.targetModules })]
    );
    await client.query('COMMIT');
    res.status(201).json({ id: inserted.rows[0].id, message: 'Maintenance schedule created' });
  } catch (error) {
    await client.query('ROLLBACK');
    respondMutationError(error, res, 'Failed to create maintenance schedule');
  } finally {
    client.release();
  }
});

router.put('/:id', async (req: Request, res: Response) => {
  const { error, value } = updateSchema.validate(req.body, { abortEarly: true, convert: true });
  if (error) {
    res.status(400).json({ error: error.details[0].message });
    return;
  }
  const client = await pool.connect();
  try {
    await ensureMaintenanceTables();
    await client.query('BEGIN');
    const currentResult = await client.query(
      `SELECT * FROM public.maintenance_schedules WHERE id = $1 FOR UPDATE`,
      [req.params.id]
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Maintenance schedule not found' });
      return;
    }
    if (current.status === 'CANCELLED' || new Date(current.ends_at) <= new Date()) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Completed or cancelled maintenance cannot be edited' });
      return;
    }

    const startsAt = value.startsAt ? new Date(value.startsAt) : new Date(current.starts_at);
    const endsAt = value.endsAt ? new Date(value.endsAt) : new Date(current.ends_at);
    const title = value.title ?? current.title;
    const description = value.description ?? current.description;
    const maintenanceType = value.maintenanceType ?? current.maintenance_type;
    const targetModules = (value.targetModules ?? current.target_modules) as MaintenanceModule[];
    const currentStartsAt = new Date(current.starts_at);
    const isEditingCurrentActiveWindow = currentStartsAt <= new Date() && new Date(current.ends_at) > new Date()
      && Math.abs(startsAt.getTime() - currentStartsAt.getTime()) < 60 * 1000;
    const allowedEmergencyGrace = maintenanceType === 'EMERGENCY' ? 5 * 60 * 1000 : 0;
    if (endsAt <= startsAt || endsAt.getTime() <= Date.now() ||
      (!isEditingCurrentActiveWindow && startsAt.getTime() < Date.now() - allowedEmergencyGrace)) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Maintenance must end in the future and start in the future, except for an active window or emergency start' });
      return;
    }
    await rejectOverlappingSchedule(client, startsAt, endsAt, targetModules, req.params.id);
    await client.query(
      `UPDATE public.maintenance_schedules
       SET title = $1, description = $2, starts_at = $3, ends_at = $4,
           maintenance_type = $5, target_modules = $6::jsonb, updated_at = NOW()
       WHERE id = $7`,
      [title, description, startsAt, endsAt, maintenanceType, JSON.stringify(targetModules), req.params.id]
    );
    await client.query(
      `INSERT INTO public.maintenance_audit_logs (maintenance_id, actor_id, action, details)
       VALUES ($1, $2, 'UPDATED', $3::jsonb)`,
      [req.params.id, req.user!.userId, JSON.stringify({ title, startsAt, endsAt, maintenanceType, targetModules })]
    );
    await client.query('COMMIT');
    res.json({ message: 'Maintenance schedule updated' });
  } catch (error) {
    await client.query('ROLLBACK');
    respondMutationError(error, res, 'Failed to update maintenance schedule');
  } finally {
    client.release();
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  const client = await pool.connect();
  try {
    await ensureMaintenanceTables();
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE public.maintenance_schedules SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = $1 AND status <> 'CANCELLED' AND ends_at > NOW()
       RETURNING id, title`,
      [req.params.id]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Upcoming or active maintenance schedule not found' });
      return;
    }
    await client.query(
      `INSERT INTO public.maintenance_audit_logs (maintenance_id, actor_id, action, details)
       VALUES ($1, $2, 'CANCELLED', $3::jsonb)`,
      [req.params.id, req.user!.userId, JSON.stringify({ title: result.rows[0].title })]
    );
    await client.query('COMMIT');
    res.json({ message: 'Maintenance cancelled' });
  } catch (error) {
    await client.query('ROLLBACK');
    respondMutationError(error, res, 'Failed to cancel maintenance');
  } finally {
    client.release();
  }
});

export default router;
import { Router, Request, Response, NextFunction } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/auth';
import { pool, query, queryOne, tenantTable, withTransaction } from '../db';

const router = Router();
const COMPANY_ADMIN_ROLES = ['PRIMARY_ADMIN', 'SUPER_ADMIN', 'COMPANY_ADMIN'];
const SUPPORT_ROLES = new Set(['PLATFORM_ADMIN', ...COMPANY_ADMIN_ROLES]);
const TICKET_STATUSES = [
  'OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'WAITING_FOR_CLIENT',
  'CALL_SCHEDULED', 'RESOLVED', 'CLOSED', 'REOPENED',
] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const MEETING_STATUSES = [
  'REQUESTED', 'PROPOSED', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'COMPLETED', 'CANCELLED',
] as const;
const CATEGORIES = [
  'TECHNICAL_ISSUE', 'BUG_REPORT', 'APPLICATION_ERROR', 'LOGIN_AUTHENTICATION',
  'PERFORMANCE_ISSUE', 'DATA_ISSUE', 'FEATURE_REQUEST', 'CONFIGURATION_SUPPORT',
  'INTEGRATION_ISSUE', 'OTHER',
] as const;

let supportTablesReady: Promise<void> | null = null;

function ensureSupportTables(): Promise<void> {
  if (!supportTablesReady) {
    supportTablesReady = pool.query(`
      CREATE SEQUENCE IF NOT EXISTS public.nexora_support_ticket_number_seq;
      CREATE TABLE IF NOT EXISTS public.nexora_support_tickets (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        ticket_number VARCHAR(32) NOT NULL UNIQUE,
        company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
        subject VARCHAR(180) NOT NULL,
        category VARCHAR(40) NOT NULL,
        subcategory VARCHAR(100),
        affected_module VARCHAR(100),
        environment VARCHAR(20) NOT NULL DEFAULT 'PRODUCTION',
        priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
        impact_level VARCHAR(20) NOT NULL DEFAULT 'MODERATE',
        occurrence_date DATE,
        description TEXT NOT NULL,
        expected_behavior TEXT,
        actual_behavior TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'OPEN',
        created_by UUID NOT NULL,
        created_by_name VARCHAR(201) NOT NULL,
        created_by_email VARCHAR(255),
        assigned_admin_id UUID,
        resolution_summary TEXT,
        closure_reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMPTZ,
        closed_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS nexora_support_tickets_company_updated_idx
        ON public.nexora_support_tickets (company_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS nexora_support_tickets_status_priority_idx
        ON public.nexora_support_tickets (status, priority, created_at DESC);
      CREATE TABLE IF NOT EXISTS public.nexora_support_messages (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        ticket_id UUID NOT NULL REFERENCES public.nexora_support_tickets(id) ON DELETE CASCADE,
        company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
        sender_id UUID NOT NULL,
        sender_name VARCHAR(201) NOT NULL,
        sender_email VARCHAR(255),
        sender_role VARCHAR(40) NOT NULL,
        message TEXT NOT NULL,
        is_internal BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS nexora_support_messages_ticket_created_idx
        ON public.nexora_support_messages (ticket_id, created_at);
      CREATE TABLE IF NOT EXISTS public.nexora_support_status_history (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        ticket_id UUID NOT NULL REFERENCES public.nexora_support_tickets(id) ON DELETE CASCADE,
        company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
        from_status VARCHAR(30),
        to_status VARCHAR(30) NOT NULL,
        actor_id UUID NOT NULL,
        actor_name VARCHAR(201) NOT NULL,
        actor_role VARCHAR(40) NOT NULL,
        note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS nexora_support_history_ticket_created_idx
        ON public.nexora_support_status_history (ticket_id, created_at);
      CREATE TABLE IF NOT EXISTS public.nexora_support_meetings (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        ticket_id UUID NOT NULL REFERENCES public.nexora_support_tickets(id) ON DELETE CASCADE,
        company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
        requested_by UUID NOT NULL,
        assigned_admin_id UUID,
        scheduled_at TIMESTAMPTZ NOT NULL,
        duration_minutes INTEGER NOT NULL CHECK (duration_minutes IN (15, 30, 45, 60)),
        agenda TEXT NOT NULL,
        meeting_link TEXT,
        notes TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'REQUESTED',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS nexora_support_meetings_company_scheduled_idx
        ON public.nexora_support_meetings (company_id, scheduled_at);
      CREATE INDEX IF NOT EXISTS nexora_support_meetings_admin_scheduled_idx
        ON public.nexora_support_meetings (assigned_admin_id, scheduled_at)
        WHERE status IN ('PROPOSED', 'CONFIRMED');
    `).then(() => undefined).catch((error: unknown) => {
      supportTablesReady = null;
      throw error;
    });
  }
  return supportTablesReady;
}

function isPlatformAdmin(req: Request): boolean {
  return req.user?.role === 'PLATFORM_ADMIN';
}

async function requireSupportAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const company = await queryOne<{ id: string; domain: string; schema_name: string; status: string }>(
      `SELECT id, domain, schema_name, status FROM public.companies WHERE id = $1`,
      [req.user.companyId]
    );
    if (!company || company.status !== 'ACTIVE' || company.schema_name !== req.user.schemaName) {
      res.status(403).json({ error: 'Support access is unavailable for this account' });
      return;
    }
    const currentUser = await queryOne<{ role: string; is_active: boolean }>(
      `SELECT role, is_active FROM ${tenantTable(company.schema_name, 'users')} WHERE id = $1`,
      [req.user.userId]
    );
    if (!currentUser?.is_active || !SUPPORT_ROLES.has(currentUser.role.toUpperCase())) {
      res.status(403).json({ error: 'Nexora Support is available only to company admins and platform admins' });
      return;
    }
    if ((currentUser.role.toUpperCase() === 'PLATFORM_ADMIN') !== (company.domain === 'platform')) {
      res.status(403).json({ error: 'Support role and account tenant do not match' });
      return;
    }
    req.user = {
      ...req.user,
      companyId: company.id,
      schemaName: company.schema_name,
      domain: company.domain,
      role: currentUser.role as typeof req.user.role,
    };
    await ensureSupportTables();
    next();
  } catch (error) {
    console.error('Nexora Support access check failed:', error);
    res.status(500).json({ error: 'Failed to verify Nexora Support access' });
  }
}

async function getActor(req: Request): Promise<{ id: string; name: string; email: string | null; role: string }> {
  const user = await queryOne<{ first_name: string; last_name: string; email: string | null }>(
    `SELECT first_name, last_name, email
     FROM ${tenantTable(req.user!.schemaName, 'users')}
     WHERE id = $1`,
    [req.user!.userId]
  );
  const name = [user?.first_name, user?.last_name].filter((part) => part?.trim()).join(' ');
  return {
    id: req.user!.userId,
    name: name || user?.email || 'Support user',
    email: user?.email || req.user!.email || null,
    role: req.user!.role,
  };
}

async function insertNotification(
  client: Parameters<Parameters<typeof withTransaction>[0]>[0],
  schema: string,
  userIds: string[],
  title: string,
  message: string
): Promise<void> {
  if (!userIds.length) return;
  await client.query(`CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'notifications')} (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL,
    title VARCHAR(255) NOT NULL,
    message TEXT,
    type VARCHAR(50) DEFAULT 'INFO',
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`);
  await client.query(
    `INSERT INTO ${tenantTable(schema, 'notifications')} (user_id, title, message, type)
     SELECT recipient_id, $2, $3, 'INFO'
     FROM unnest($1::uuid[]) AS recipients(recipient_id)`,
    [userIds, title, message]
  );
}

async function notifyRole(
  client: Parameters<Parameters<typeof withTransaction>[0]>[0],
  companyId: string | null,
  role: 'PLATFORM_ADMIN' | 'COMPANY_ADMIN',
  title: string,
  message: string
): Promise<void> {
  const company = role === 'PLATFORM_ADMIN'
    ? await client.query<{ schema_name: string }>(
      `SELECT schema_name FROM public.companies WHERE domain = 'platform' AND status = 'ACTIVE' LIMIT 1`
    )
    : await client.query<{ schema_name: string }>(
      `SELECT schema_name FROM public.companies WHERE id = $1 AND status = 'ACTIVE'`,
      [companyId]
    );
  const schema = company.rows[0]?.schema_name;
  if (!schema) return;
  const roles = role === 'PLATFORM_ADMIN' ? ['PLATFORM_ADMIN'] : COMPANY_ADMIN_ROLES;
  const users = await client.query<{ id: string }>(
    `SELECT id FROM ${tenantTable(schema, 'users')}
     WHERE is_active = true AND role = ANY($1::text[])`,
    [roles]
  );
  await insertNotification(client, schema, users.rows.map((user) => user.id), title, message);
}

async function getTicketForRequest(req: Request, ticketId: string) {
  const params: unknown[] = [ticketId];
  const companyScope = isPlatformAdmin(req) ? '' : 'AND ticket.company_id = $2';
  if (!isPlatformAdmin(req)) params.push(req.user!.companyId);
  return queryOne<{
    id: string;
    ticket_number: string;
    company_id: string;
    company_name: string;
    subject: string;
    category: string;
    subcategory: string | null;
    affected_module: string | null;
    environment: string;
    priority: string;
    impact_level: string;
    occurrence_date: string | null;
    description: string;
    expected_behavior: string | null;
    actual_behavior: string | null;
    status: string;
    created_by: string;
    created_by_name: string;
    created_by_email: string | null;
    assigned_admin_id: string | null;
    resolution_summary: string | null;
    closure_reason: string | null;
    created_at: string;
    updated_at: string;
    resolved_at: string | null;
    closed_at: string | null;
  }>(
    `SELECT ticket.*, company.name AS company_name
     FROM public.nexora_support_tickets ticket
     JOIN public.companies company ON company.id = ticket.company_id
     WHERE ticket.id = $1 ${companyScope}`,
    params
  );
}

async function findMeetingForRequest(req: Request, meetingId: string) {
  const params: unknown[] = [meetingId];
  const companyScope = isPlatformAdmin(req) ? '' : 'AND meeting.company_id = $2';
  if (!isPlatformAdmin(req)) params.push(req.user!.companyId);
  return queryOne<{
    id: string;
    ticket_id: string;
    ticket_number: string;
    company_id: string;
    requested_by: string;
    assigned_admin_id: string | null;
    scheduled_at: string;
    duration_minutes: number;
    agenda: string;
    meeting_link: string | null;
    notes: string | null;
    status: string;
  }>(
    `SELECT meeting.*, ticket.ticket_number
     FROM public.nexora_support_meetings meeting
     JOIN public.nexora_support_tickets ticket ON ticket.id = meeting.ticket_id
     WHERE meeting.id = $1 ${companyScope}`,
    params
  );
}

router.use(authenticate, requireSupportAccess);

router.get('/agents', async (req: Request, res: Response) => {
  if (!isPlatformAdmin(req)) {
    res.status(403).json({ error: 'Only platform admins can list support agents' });
    return;
  }
  try {
    const platform = await queryOne<{ schema_name: string }>(
      `SELECT schema_name FROM public.companies WHERE domain = 'platform' AND status = 'ACTIVE'`
    );
    if (!platform) {
      res.status(404).json({ error: 'Platform admin directory is unavailable' });
      return;
    }
    const agents = await query<{ id: string; first_name: string; last_name: string; email: string | null }>(
      `SELECT id, first_name, last_name, email
       FROM ${tenantTable(platform.schema_name, 'users')}
       WHERE is_active = true AND role = 'PLATFORM_ADMIN'
       ORDER BY first_name, last_name`
    );
    res.json(agents.map((agent) => ({
      id: agent.id,
      name: [agent.first_name, agent.last_name].filter(Boolean).join(' '),
      email: agent.email,
    })));
  } catch (error) {
    console.error('Nexora Support agent lookup failed:', error);
    res.status(500).json({ error: 'Failed to load support agents' });
  }
});

router.get('/companies', async (req: Request, res: Response) => {
  if (!isPlatformAdmin(req)) {
    res.status(403).json({ error: 'Only platform admins can list support companies' });
    return;
  }
  try {
    const companies = await query<{ id: string; name: string; domain: string }>(
      `SELECT id, name, domain FROM public.companies
       WHERE status = 'ACTIVE' AND domain <> 'platform'
       ORDER BY name`
    );
    res.json(companies);
  } catch (error) {
    console.error('Nexora Support company lookup failed:', error);
    res.status(500).json({ error: 'Failed to load support companies' });
  }
});

router.get('/tickets', async (req: Request, res: Response) => {
  try {
    const filters = Joi.object({
      search: Joi.string().trim().max(120).allow(''),
      status: Joi.string().valid(...TICKET_STATUSES, '').allow(''),
      priority: Joi.string().valid(...PRIORITIES, '').allow(''),
      companyId: Joi.string().guid().allow(''),
    }).validate(req.query, { abortEarly: true });
    if (filters.error) {
      res.status(400).json({ error: filters.error.details[0].message });
      return;
    }

    const params: unknown[] = [];
    const conditions: string[] = [];
    const add = (condition: (index: number) => string, value: unknown) => {
      params.push(value);
      conditions.push(condition(params.length));
    };
    if (!isPlatformAdmin(req)) add((index) => `ticket.company_id = $${index}`, req.user!.companyId);
    else if (filters.value.companyId) add((index) => `ticket.company_id = $${index}`, filters.value.companyId);
    if (filters.value.status) add((index) => `ticket.status = $${index}`, filters.value.status);
    if (filters.value.priority) add((index) => `ticket.priority = $${index}`, filters.value.priority);
    if (filters.value.search) add((index) => `(ticket.ticket_number ILIKE $${index} OR ticket.subject ILIKE $${index})`, `%${filters.value.search}%`);
    const tickets = await query(
      `SELECT ticket.id, ticket.ticket_number, ticket.company_id, company.name AS company_name,
              ticket.subject, ticket.category, ticket.priority, ticket.status,
              ticket.created_by_name, ticket.created_at, ticket.updated_at,
              ticket.assigned_admin_id,
              (SELECT COUNT(*)::int FROM public.nexora_support_messages message
               WHERE message.ticket_id = ticket.id AND message.is_internal = false) AS message_count
       FROM public.nexora_support_tickets ticket
       JOIN public.companies company ON company.id = ticket.company_id
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY ticket.updated_at DESC
       LIMIT 100`,
      params
    );
    res.json(tickets);
  } catch (error) {
    console.error('Nexora Support ticket list failed:', error);
    res.status(500).json({ error: 'Failed to load support tickets' });
  }
});

router.post('/tickets', async (req: Request, res: Response) => {
  if (isPlatformAdmin(req)) {
    res.status(403).json({ error: 'Only company admins can create support tickets' });
    return;
  }
  const schema = Joi.object({
    subject: Joi.string().trim().min(4).max(180).required(),
    category: Joi.string().valid(...CATEGORIES).required(),
    subcategory: Joi.string().trim().max(100).allow('', null),
    affectedModule: Joi.string().trim().max(100).allow('', null),
    environment: Joi.string().valid('PRODUCTION', 'STAGING', 'DEVELOPMENT').default('PRODUCTION'),
    priority: Joi.string().valid(...PRIORITIES).default('MEDIUM'),
    impactLevel: Joi.string().valid('LOW', 'MODERATE', 'HIGH', 'CRITICAL').default('MODERATE'),
    occurrenceDate: Joi.date().iso().allow(null),
    description: Joi.string().trim().min(10).max(10000).required(),
    expectedBehavior: Joi.string().trim().max(5000).allow('', null),
    actualBehavior: Joi.string().trim().max(5000).allow('', null),
  }).validate(req.body, { abortEarly: true, convert: true });
  if (schema.error) {
    res.status(400).json({ error: schema.error.details[0].message });
    return;
  }

  try {
    const companyId = req.user!.companyId;
    const company = await queryOne<{ id: string; status: string }>(
      `SELECT id, status FROM public.companies WHERE id = $1`,
      [companyId]
    );
    if (!company || company.status !== 'ACTIVE') {
      res.status(400).json({ error: 'The selected company is unavailable' });
      return;
    }
    const actor = await getActor(req);
    const ticket = await withTransaction(async (client) => {
      const sequence = await client.query<{ number: string }>(
        `SELECT nextval('public.nexora_support_ticket_number_seq')::text AS number`
      );
      const ticketNumber = `NEX-${new Date().getFullYear()}-${sequence.rows[0].number.padStart(5, '0')}`;
      const result = await client.query(
        `INSERT INTO public.nexora_support_tickets
          (ticket_number, company_id, subject, category, subcategory, affected_module,
           environment, priority, impact_level, occurrence_date, description,
           expected_behavior, actual_behavior, created_by, created_by_name, created_by_email)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING *`,
        [ticketNumber, companyId, schema.value.subject, schema.value.category,
          schema.value.subcategory || null, schema.value.affectedModule || null,
          schema.value.environment, schema.value.priority, schema.value.impactLevel,
          schema.value.occurrenceDate || null, schema.value.description,
          schema.value.expectedBehavior || null, schema.value.actualBehavior || null,
          actor.id, actor.name, actor.email]
      );
      await client.query(
        `INSERT INTO public.nexora_support_status_history
          (ticket_id, company_id, from_status, to_status, actor_id, actor_name, actor_role, note)
         VALUES ($1, $2, NULL, 'OPEN', $3, $4, $5, 'Ticket created')`,
        [result.rows[0].id, companyId, actor.id, actor.name, actor.role]
      );
      await notifyRole(client, null, 'PLATFORM_ADMIN', 'New Nexora support ticket', `${ticketNumber}: ${schema.value.subject}`);
      return result.rows[0];
    });
    res.status(201).json(ticket);
  } catch (error) {
    console.error('Nexora Support ticket creation failed:', error);
    res.status(500).json({ error: 'Failed to create support ticket' });
  }
});

router.get('/tickets/:ticketId', async (req: Request, res: Response) => {
  try {
    const ticket = await getTicketForRequest(req, req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    const messageVisibility = isPlatformAdmin(req) ? '' : 'AND is_internal = false';
    const [messages, history, meetings] = await Promise.all([
      query(
        `SELECT id, sender_id, sender_name, sender_email, sender_role, message, is_internal, created_at
         FROM public.nexora_support_messages
         WHERE ticket_id = $1 ${messageVisibility}
         ORDER BY created_at`,
        [ticket.id]
      ),
      query(
        `SELECT id, from_status, to_status, actor_name, actor_role, note, created_at
         FROM public.nexora_support_status_history
         WHERE ticket_id = $1 ORDER BY created_at`,
        [ticket.id]
      ),
      query(
        `SELECT id, requested_by, assigned_admin_id, scheduled_at, duration_minutes,
                agenda, meeting_link, notes, status, created_at, updated_at
         FROM public.nexora_support_meetings
         WHERE ticket_id = $1 ORDER BY scheduled_at DESC`,
        [ticket.id]
      ),
    ]);
    res.json({ ticket, messages, history, meetings });
  } catch (error) {
    console.error('Nexora Support ticket detail failed:', error);
    res.status(500).json({ error: 'Failed to load support ticket' });
  }
});

router.post('/tickets/:ticketId/messages', async (req: Request, res: Response) => {
  const validation = Joi.object({
    message: Joi.string().trim().min(1).max(8000).required(),
    isInternal: Joi.boolean().default(false),
  }).validate(req.body, { abortEarly: true, convert: true });
  if (validation.error) {
    res.status(400).json({ error: validation.error.details[0].message });
    return;
  }
  if (validation.value.isInternal && !isPlatformAdmin(req)) {
    res.status(403).json({ error: 'Internal notes are available only to platform admins' });
    return;
  }
  try {
    const ticket = await getTicketForRequest(req, req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    const actor = await getActor(req);
    const result = await withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO public.nexora_support_messages
          (ticket_id, company_id, sender_id, sender_name, sender_email, sender_role, message, is_internal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, sender_id, sender_name, sender_email, sender_role, message, is_internal, created_at`,
        [ticket.id, ticket.company_id, actor.id, actor.name, actor.email, actor.role,
          validation.value.message, validation.value.isInternal]
      );
      await client.query(
        `UPDATE public.nexora_support_tickets SET updated_at = NOW() WHERE id = $1`,
        [ticket.id]
      );
      if (!validation.value.isInternal) {
        await notifyRole(
          client,
          ticket.company_id,
          isPlatformAdmin(req) ? 'COMPANY_ADMIN' : 'PLATFORM_ADMIN',
          'New support ticket reply',
          `${ticket.ticket_number}: ${validation.value.message.slice(0, 180)}`
        );
      }
      return inserted.rows[0];
    });
    res.status(201).json(result);
  } catch (error) {
    console.error('Nexora Support message creation failed:', error);
    res.status(500).json({ error: 'Failed to send support message' });
  }
});

router.patch('/tickets/:ticketId', async (req: Request, res: Response) => {
  const validation = Joi.object({
    status: Joi.string().valid(...TICKET_STATUSES),
    priority: Joi.string().valid(...PRIORITIES),
    assignedAdminId: Joi.string().guid().allow(null),
    resolutionSummary: Joi.string().trim().max(5000).allow(''),
    closureReason: Joi.string().trim().max(2000).allow(''),
    note: Joi.string().trim().max(1000).allow(''),
  }).min(1).validate(req.body, { abortEarly: true, convert: true });
  if (validation.error) {
    res.status(400).json({ error: validation.error.details[0].message });
    return;
  }
  try {
    const ticket = await getTicketForRequest(req, req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    const changes = validation.value as {
      status?: typeof TICKET_STATUSES[number];
      priority?: typeof PRIORITIES[number];
      assignedAdminId?: string | null;
      resolutionSummary?: string;
      closureReason?: string;
      note?: string;
    };
    if (!isPlatformAdmin(req)) {
      if (changes.priority !== undefined || changes.assignedAdminId !== undefined
        || changes.resolutionSummary !== undefined || changes.closureReason !== undefined) {
        res.status(403).json({ error: 'Company admins cannot change support assignments or priority' });
        return;
      }
      if (changes.status === 'CLOSED' && ticket.status !== 'RESOLVED') {
        res.status(400).json({ error: 'A ticket can be closed only after it has been resolved' });
        return;
      }
      if (changes.status === 'REOPENED' && !['RESOLVED', 'CLOSED'].includes(ticket.status)) {
        res.status(400).json({ error: 'Only resolved or closed tickets can be reopened' });
        return;
      }
      if (!['CLOSED', 'REOPENED'].includes(changes.status || '')) {
        res.status(403).json({ error: 'Company admins can only confirm a resolution or request reopening' });
        return;
      }
    } else {
      if (changes.assignedAdminId) {
        const platform = await queryOne<{ schema_name: string }>(
          `SELECT schema_name FROM public.companies WHERE domain = 'platform' AND status = 'ACTIVE'`
        );
        if (!platform) {
          res.status(404).json({ error: 'Platform admin directory is unavailable' });
          return;
        }
        const agent = await queryOne<{ id: string }>(
          `SELECT id FROM ${tenantTable(platform.schema_name, 'users')}
           WHERE id = $1 AND role = 'PLATFORM_ADMIN' AND is_active = true`,
          [changes.assignedAdminId]
        );
        if (!agent) {
          res.status(400).json({ error: 'Select an active platform support agent' });
          return;
        }
      }
      if (changes.status === 'RESOLVED' && !(changes.resolutionSummary || ticket.resolution_summary)?.trim()) {
        res.status(400).json({ error: 'Add a resolution summary before resolving the ticket' });
        return;
      }
      if (changes.status === 'CLOSED' && !changes.closureReason?.trim()) {
        res.status(400).json({ error: 'A closure reason is required to close the ticket' });
        return;
      }
    }

    const actor = await getActor(req);
    const nextStatus = changes.status || ticket.status;
    const updated = await withTransaction(async (client) => {
      const result = await client.query(
        `UPDATE public.nexora_support_tickets SET
           status = $1,
           priority = $2,
           assigned_admin_id = $3,
           resolution_summary = $4,
           closure_reason = $5,
           updated_at = NOW(),
           resolved_at = CASE WHEN $1::varchar = 'RESOLVED' THEN COALESCE(resolved_at, NOW()) WHEN $1::varchar = 'REOPENED' THEN NULL ELSE resolved_at END,
           closed_at = CASE WHEN $1::varchar = 'CLOSED' THEN NOW() WHEN $1::varchar = 'REOPENED' THEN NULL ELSE closed_at END
         WHERE id = $6 RETURNING *`,
        [nextStatus, changes.priority || ticket.priority,
          changes.assignedAdminId === undefined ? ticket.assigned_admin_id : changes.assignedAdminId,
          changes.resolutionSummary === undefined ? ticket.resolution_summary : changes.resolutionSummary,
          changes.closureReason === undefined ? ticket.closure_reason : changes.closureReason,
          ticket.id]
      );
      if (changes.status && changes.status !== ticket.status) {
        await client.query(
          `INSERT INTO public.nexora_support_status_history
            (ticket_id, company_id, from_status, to_status, actor_id, actor_name, actor_role, note)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [ticket.id, ticket.company_id, ticket.status, changes.status, actor.id, actor.name, actor.role, changes.note || null]
        );
        await notifyRole(
          client,
          ticket.company_id,
          isPlatformAdmin(req) ? 'COMPANY_ADMIN' : 'PLATFORM_ADMIN',
          'Support ticket status updated',
          `${ticket.ticket_number} is now ${changes.status.replace(/_/g, ' ')}`
        );
      }
      return result.rows[0];
    });
    res.json(updated);
  } catch (error) {
    console.error('Nexora Support ticket update failed:', error);
    res.status(500).json({ error: 'Failed to update support ticket' });
  }
});

router.get('/meetings', async (req: Request, res: Response) => {
  try {
    const companyScope = isPlatformAdmin(req) ? '' : 'WHERE meeting.company_id = $1';
    const meetings = await query(
      `SELECT meeting.id, meeting.ticket_id, meeting.company_id, meeting.scheduled_at,
              meeting.duration_minutes, meeting.agenda, meeting.meeting_link, meeting.notes,
              meeting.status, meeting.assigned_admin_id, meeting.created_at, ticket.ticket_number,
              ticket.subject, company.name AS company_name
       FROM public.nexora_support_meetings meeting
       JOIN public.nexora_support_tickets ticket ON ticket.id = meeting.ticket_id
       JOIN public.companies company ON company.id = meeting.company_id
       ${companyScope}
       ORDER BY meeting.scheduled_at DESC
       LIMIT 100`,
      isPlatformAdmin(req) ? [] : [req.user!.companyId]
    );
    res.json(meetings);
  } catch (error) {
    console.error('Nexora Support meeting list failed:', error);
    res.status(500).json({ error: 'Failed to load support calls' });
  }
});

router.post('/tickets/:ticketId/meetings', async (req: Request, res: Response) => {
  const validation = Joi.object({
    scheduledAt: Joi.date().iso().required(),
    durationMinutes: Joi.number().valid(15, 30, 45, 60).required(),
    agenda: Joi.string().trim().min(3).max(2000).required(),
    meetingLink: Joi.string().uri({ scheme: ['http', 'https'] }).allow('', null),
  }).validate(req.body, { abortEarly: true, convert: true });
  if (validation.error) {
    res.status(400).json({ error: validation.error.details[0].message });
    return;
  }
  if (new Date(validation.value.scheduledAt).getTime() <= Date.now()) {
    res.status(400).json({ error: 'Support calls must be scheduled in the future' });
    return;
  }
  try {
    const ticket = await getTicketForRequest(req, req.params.ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    if (['RESOLVED', 'CLOSED'].includes(ticket.status)) {
      res.status(400).json({ error: 'A call cannot be scheduled for a resolved or closed ticket' });
      return;
    }
    const actor = await getActor(req);
    const status = isPlatformAdmin(req) ? 'PROPOSED' : 'REQUESTED';
    const meeting = await withTransaction(async (client) => {
      if (isPlatformAdmin(req)) {
        await assertMeetingAvailability(client, actor.id, validation.value.scheduledAt, validation.value.durationMinutes);
      }
      const result = await client.query(
        `INSERT INTO public.nexora_support_meetings
          (ticket_id, company_id, requested_by, assigned_admin_id, scheduled_at,
           duration_minutes, agenda, meeting_link, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [ticket.id, ticket.company_id, actor.id, isPlatformAdmin(req) ? actor.id : null,
          validation.value.scheduledAt, validation.value.durationMinutes,
          validation.value.agenda, validation.value.meetingLink || null, status]
      );
      if (ticket.status !== 'CALL_SCHEDULED') {
        await client.query(
          `UPDATE public.nexora_support_tickets
           SET status = 'CALL_SCHEDULED', updated_at = NOW()
           WHERE id = $1 AND status NOT IN ('RESOLVED', 'CLOSED')`,
          [ticket.id]
        );
        await client.query(
          `INSERT INTO public.nexora_support_status_history
            (ticket_id, company_id, from_status, to_status, actor_id, actor_name, actor_role, note)
           VALUES ($1, $2, $3, 'CALL_SCHEDULED', $4, $5, $6, $7)`,
          [ticket.id, ticket.company_id, ticket.status, actor.id, actor.name, actor.role,
            status === 'REQUESTED' ? 'Support call requested' : 'Support call proposed']
        );
      }
      if (isPlatformAdmin(req)) {
        await notifyRole(client, ticket.company_id, 'COMPANY_ADMIN', 'Support call proposed', `${ticket.ticket_number}: ${validation.value.agenda}`);
      } else {
        await notifyRole(client, null, 'PLATFORM_ADMIN', 'Support call requested', `${ticket.ticket_number}: ${validation.value.agenda}`);
      }
      return result.rows[0];
    });
    res.status(201).json(meeting);
  } catch (error) {
    if (error instanceof Error && error.message === 'SUPPORT_MEETING_CONFLICT') {
      res.status(409).json({ error: 'This time overlaps another support call assigned to you' });
      return;
    }
    console.error('Nexora Support meeting creation failed:', error);
    res.status(500).json({ error: 'Failed to schedule support call' });
  }
});

async function assertMeetingAvailability(
  client: Parameters<Parameters<typeof withTransaction>[0]>[0],
  adminId: string,
  scheduledAt: Date,
  durationMinutes: number,
  exceptMeetingId?: string
): Promise<void> {
  const conflict = await client.query(
    `SELECT id
     FROM public.nexora_support_meetings
     WHERE assigned_admin_id = $1
       AND status IN ('PROPOSED', 'CONFIRMED')
       AND scheduled_at < $2::timestamptz + ($3 * INTERVAL '1 minute')
       AND scheduled_at + (duration_minutes * INTERVAL '1 minute') > $2::timestamptz
       AND ($4::uuid IS NULL OR id <> $4)
     LIMIT 1`,
    [adminId, scheduledAt, durationMinutes, exceptMeetingId || null]
  );
  if (conflict.rowCount) throw new Error('SUPPORT_MEETING_CONFLICT');
}

router.patch('/meetings/:meetingId', async (req: Request, res: Response) => {
  const validation = Joi.object({
    status: Joi.string().valid(...MEETING_STATUSES),
    scheduledAt: Joi.date().iso(),
    durationMinutes: Joi.number().valid(15, 30, 45, 60),
    agenda: Joi.string().trim().min(3).max(2000),
    meetingLink: Joi.string().uri({ scheme: ['http', 'https'] }).allow('', null),
    notes: Joi.string().trim().max(3000).allow('', null),
  }).min(1).validate(req.body, { abortEarly: true, convert: true });
  if (validation.error) {
    res.status(400).json({ error: validation.error.details[0].message });
    return;
  }
  try {
    const meeting = await findMeetingForRequest(req, req.params.meetingId);
    if (!meeting) {
      res.status(404).json({ error: 'Support call not found' });
      return;
    }
    const changes = validation.value as {
      status?: typeof MEETING_STATUSES[number];
      scheduledAt?: Date;
      durationMinutes?: number;
      agenda?: string;
      meetingLink?: string | null;
      notes?: string | null;
    };
    const nextStatus = changes.status || meeting.status;
    if (isPlatformAdmin(req)) {
      if (!['PROPOSED', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) {
        res.status(400).json({ error: 'Platform admins may propose, confirm, complete, or cancel a support call' });
        return;
      }
    } else {
      const canConfirm = changes.status === 'CONFIRMED' && meeting.status === 'PROPOSED';
      const canRequestReschedule = changes.status === 'RESCHEDULE_REQUESTED' && ['CONFIRMED', 'PROPOSED'].includes(meeting.status);
      const canCancel = changes.status === 'CANCELLED' && ['REQUESTED', 'PROPOSED'].includes(meeting.status);
      if (!canConfirm && !canRequestReschedule && !canCancel) {
        res.status(403).json({ error: 'Company admins may confirm a proposed call, request a reschedule, or cancel a pending call' });
        return;
      }
      if (changes.scheduledAt || changes.durationMinutes || changes.meetingLink || changes.notes !== undefined) {
        res.status(403).json({ error: 'Only platform admins may change call details' });
        return;
      }
    }
    const scheduledAt = changes.scheduledAt || new Date(meeting.scheduled_at);
    const durationMinutes = changes.durationMinutes || meeting.duration_minutes;
    if (['PROPOSED', 'CONFIRMED'].includes(nextStatus) && scheduledAt.getTime() <= Date.now()) {
      res.status(400).json({ error: 'Support calls must be scheduled in the future' });
      return;
    }
    const assignedAdminId = isPlatformAdmin(req) && ['PROPOSED', 'CONFIRMED'].includes(nextStatus)
      ? req.user!.userId
      : meeting.assigned_admin_id;
    const actor = await getActor(req);
    const result = await withTransaction(async (client) => {
      if (isPlatformAdmin(req) && ['PROPOSED', 'CONFIRMED'].includes(nextStatus)) {
        await assertMeetingAvailability(client, assignedAdminId!, scheduledAt, durationMinutes, meeting.id);
      }
      const updated = await client.query(
        `UPDATE public.nexora_support_meetings SET
           status = $1,
           scheduled_at = $2,
           duration_minutes = $3,
           agenda = $4,
           meeting_link = $5,
           notes = $6,
           assigned_admin_id = $7,
           updated_at = NOW()
         WHERE id = $8
         RETURNING *`,
        [nextStatus, scheduledAt, durationMinutes, changes.agenda || meeting.agenda,
          changes.meetingLink === undefined ? meeting.meeting_link : changes.meetingLink || null,
          changes.notes === undefined ? meeting.notes : changes.notes || null,
          assignedAdminId, meeting.id]
      );

      if (nextStatus === 'CONFIRMED') {
        const ticket = await client.query<{ status: string }>(
          `SELECT status FROM public.nexora_support_tickets WHERE id = $1 FOR UPDATE`,
          [meeting.ticket_id]
        );
        if (ticket.rows[0] && ticket.rows[0].status !== 'CALL_SCHEDULED') {
          await client.query(
            `UPDATE public.nexora_support_tickets SET status = 'CALL_SCHEDULED', updated_at = NOW() WHERE id = $1`,
            [meeting.ticket_id]
          );
          await client.query(
            `INSERT INTO public.nexora_support_status_history
              (ticket_id, company_id, from_status, to_status, actor_id, actor_name, actor_role, note)
             VALUES ($1, $2, $3, 'CALL_SCHEDULED', $4, $5, $6, 'Support call confirmed')`,
            [meeting.ticket_id, meeting.company_id, ticket.rows[0].status, actor.id, actor.name, actor.role]
          );
        }
      }

      const counterpartRole = isPlatformAdmin(req) ? 'COMPANY_ADMIN' : 'PLATFORM_ADMIN';
      await notifyRole(
        client,
        meeting.company_id,
        counterpartRole,
        'Support call updated',
        `${meeting.ticket_number}: ${nextStatus.replace(/_/g, ' ')}`
      );
      return updated.rows[0];
    });
    res.json(result);
  } catch (error) {
    if (error instanceof Error && error.message === 'SUPPORT_MEETING_CONFLICT') {
      res.status(409).json({ error: 'This time overlaps another support call assigned to you' });
      return;
    }
    console.error('Nexora Support meeting update failed:', error);
    res.status(500).json({ error: 'Failed to update support call' });
  }
});

export default router;

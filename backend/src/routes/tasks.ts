import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRoleOrPermission, requireSameTenant } from '../middleware/rbac';
import { createNotification } from '../services/audit';
import { JwtPayload } from '../types';
import { getVisibleInternUserIds } from '../utils/hierarchy';

const router = Router({ mergeParams: true });

const DOCUMENT_EXTENSIONS = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.zip'];
const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.avi', '.webm', '.mkv', '.mpeg', '.mpg'];
const MAX_DOCUMENT_SIZE = 15 * 1024 * 1024;
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;

interface AttachmentPayload {
  name: string;
  type?: string;
  mimeType?: string;
  size?: number;
  content?: string;
}

function getFileExtension(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name || '');
  return match ? `.${match[1].toLowerCase()}` : '';
}

function normalizeAttachmentType(type?: string): 'DOCUMENT' | 'VIDEO' {
  return (type || 'DOCUMENT').toUpperCase() === 'VIDEO' ? 'VIDEO' : 'DOCUMENT';
}

function validateAttachmentPayload(attachment: AttachmentPayload): string | null {
  if (!attachment?.name || typeof attachment.name !== 'string') {
    return 'Each attachment needs a file name.';
  }
  if (!attachment.content || typeof attachment.content !== 'string') {
    return 'Each attachment needs file content.';
  }

  const attachmentType = normalizeAttachmentType(attachment.type);
  const extension = getFileExtension(attachment.name);
  const allowedExtensions = attachmentType === 'VIDEO' ? VIDEO_EXTENSIONS : DOCUMENT_EXTENSIONS;
  const maxSize = attachmentType === 'VIDEO' ? MAX_VIDEO_SIZE : MAX_DOCUMENT_SIZE;

  if (!allowedExtensions.includes(extension)) {
    return `Unsupported ${attachmentType.toLowerCase()} file type.`;
  }

  const size = typeof attachment.size === 'number' ? attachment.size : 0;
  if (size > maxSize) {
    return `Attachment exceeds the ${attachmentType.toLowerCase()} size limit.`;
  }

  return null;
}

async function getVisibleInternIdsForUser(schema: string, user: JwtPayload): Promise<string[]> {
  const role = (user.role || '').toUpperCase();
  if (role === 'INTERN') {
    return [user.userId];
  }

  return getVisibleInternUserIds(schema, user);
}

async function taskMatchesUserScope(schema: string, taskId: string, visibleInternIds: string[]): Promise<boolean> {
  if (!visibleInternIds.length) {
    return false;
  }

  const task = await queryOne<{ assigned_to?: string | null; team_id?: string | null }>(
    `SELECT assigned_to, team_id FROM ${tenantTable(schema, 'tasks')} WHERE id = $1`,
    [taskId]
  );

  if (!task) {
    return false;
  }

  const directAssignees = await query<{ user_id: string }>(
    `SELECT user_id FROM ${tenantTable(schema, 'tasks_assignees')} WHERE task_id = $1`,
    [taskId]
  );

  if (directAssignees.some((entry) => visibleInternIds.includes(entry.user_id))) {
    return true;
  }

  if (task.assigned_to && visibleInternIds.includes(task.assigned_to)) {
    return true;
  }

  if (task.team_id) {
    const matchingIntern = await queryOne(
      `SELECT 1 FROM ${tenantTable(schema, 'interns')} WHERE team_id = $1 AND user_id = ANY($2) LIMIT 1`,
      [task.team_id, visibleInternIds]
    );
    return Boolean(matchingIntern);
  }

  return false;
}

async function ensureTaskAccess(schema: string, taskId: string, user: JwtPayload): Promise<boolean> {
  const task = await queryOne<{ id: string }>(
    `SELECT id FROM ${tenantTable(schema, 'tasks')} WHERE id = $1`,
    [taskId]
  );

  if (!task) {
    return false;
  }

  const visibleInternIds = await getVisibleInternIdsForUser(schema, user);
  return taskMatchesUserScope(schema, taskId, visibleInternIds);
}

async function persistTaskAttachments(schema: string, taskId: string, userId: string, attachments: AttachmentPayload[]): Promise<void> {
  for (const attachment of attachments) {
    const validationError = validateAttachmentPayload(attachment);
    if (validationError) {
      throw new Error(validationError);
    }

    const attachmentType = normalizeAttachmentType(attachment.type);
    const size = typeof attachment.size === 'number' ? attachment.size : Buffer.from(attachment.content || '', 'base64').length;
    const fileBuffer = Buffer.from(attachment.content || '', 'base64');

    await query(
      `INSERT INTO ${tenantTable(schema, 'task_attachments')}
       (task_id, attachment_type, file_name, mime_type, file_size_bytes, uploaded_by, file_data)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        taskId,
        attachmentType,
        attachment.name,
        attachment.mimeType || 'application/octet-stream',
        size || fileBuffer.length,
        userId,
        fileBuffer,
      ]
    );
  }
}

async function ensureTaskAssignmentSchema(schema: string): Promise<void> {
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks')} ADD COLUMN IF NOT EXISTS instructions TEXT`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks')} ADD COLUMN IF NOT EXISTS start_date TIMESTAMPTZ`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks')} ADD COLUMN IF NOT EXISTS due_date TIMESTAMPTZ`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS assigned_by UUID`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ DEFAULT NOW()`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'ASSIGNED'`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS completion_status VARCHAR(30) DEFAULT 'NOT_COMPLETED'`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS review_status VARCHAR(30) DEFAULT 'PENDING'`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS submission_notes TEXT`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS review_feedback TEXT`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS reviewed_by UUID`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`);

  await query(`CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'task_attachments')} (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    task_id UUID NOT NULL,
    attachment_type VARCHAR(20) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(255) NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    uploaded_by UUID NOT NULL,
    file_data BYTEA NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`);

  await query(`CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'task_submissions')} (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    task_id UUID NOT NULL,
    user_id UUID NOT NULL,
    task_assignment_key VARCHAR(100),
    status VARCHAR(30) DEFAULT 'SUBMITTED',
    comments TEXT,
    reviewed_by UUID,
    reviewed_at TIMESTAMPTZ,
    feedback TEXT,
    completion_status VARCHAR(30) DEFAULT 'NOT_COMPLETED',
    submitted_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`);

  await query(`CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'submission_attachments')} (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    submission_id UUID NOT NULL,
    user_id UUID NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(255) NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    file_type VARCHAR(20) DEFAULT 'DOCUMENT',
    file_data BYTEA NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )`);
}

const taskSchema = Joi.object({
  title: Joi.string().required(),
  description: Joi.string().allow('', null),
  instructions: Joi.string().allow('', null),
  assignedTo: Joi.alternatives().try(Joi.string().uuid(), Joi.array().items(Joi.string().uuid())).optional(),
  teamId: Joi.string().uuid().allow(null),
  priority: Joi.string().valid('LOW', 'MEDIUM', 'HIGH', 'CRITICAL').default('MEDIUM'),
  startDate: Joi.date().iso().allow(null),
  dueDate: Joi.date().iso().allow(null),
  attachments: Joi.array().items(
    Joi.object({
      name: Joi.string().required(),
      type: Joi.string().valid('DOCUMENT', 'VIDEO').optional(),
      mimeType: Joi.string().required(),
      size: Joi.number().integer().min(1).optional(),
      content: Joi.string().required(),
    })
  ).optional(),
}).custom((value, helpers) => {
  const assignedInput = value.assignedTo;
  const hasDirectAssignees = Array.isArray(assignedInput)
    ? assignedInput.length > 0
    : Boolean(assignedInput);
  if (!hasDirectAssignees && !value.teamId) {
    return helpers.error('any.invalid');
  }
  return value;
});

router.use('/:domain/tasks', authenticate, resolveTenant, requireSameTenant);

router.get('/:domain/tasks', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTaskAssignmentSchema(schema);
    const isIntern = req.user!.role === 'INTERN';
    const visibleInternIds = await getVisibleInternIdsForUser(schema, req.user! as JwtPayload);

    let tasks: Array<Record<string, unknown>>;
    try {
      if (isIntern) {
        tasks = await query(
          `SELECT t.*, array_agg(json_build_object('id', u.id, 'firstName', u.first_name, 'lastName', u.last_name)) FILTER (WHERE u.id IS NOT NULL) AS assignees
           FROM ${tenantTable(schema, 'tasks')} t
           LEFT JOIN ${tenantTable(schema, 'tasks_assignees')} ta ON ta.task_id = t.id
           LEFT JOIN ${tenantTable(schema, 'users')} u ON ta.user_id = u.id
           WHERE t.id IN (
             SELECT task_id FROM ${tenantTable(schema, 'tasks_assignees')} WHERE user_id = $1
           )
           OR t.assigned_to = $1
           OR EXISTS (
             SELECT 1 FROM ${tenantTable(schema, 'interns')} i
             WHERE i.team_id = t.team_id AND i.user_id = $1
           )
           GROUP BY t.id
           ORDER BY t.due_date ASC NULLS LAST`,
          [req.user!.userId]
        );
      } else {
        if (!visibleInternIds.length) {
          tasks = [];
        } else {
          tasks = await query(
            `SELECT t.*, array_agg(json_build_object('id', u.id, 'firstName', u.first_name, 'lastName', u.last_name)) FILTER (WHERE u.id IS NOT NULL) AS assignees
             FROM ${tenantTable(schema, 'tasks')} t
             LEFT JOIN ${tenantTable(schema, 'tasks_assignees')} ta ON ta.task_id = t.id
             LEFT JOIN ${tenantTable(schema, 'users')} u ON ta.user_id = u.id
             WHERE EXISTS (
               SELECT 1 FROM ${tenantTable(schema, 'tasks_assignees')} ta2
               WHERE ta2.task_id = t.id AND ta2.user_id = ANY($1)
             )
             OR EXISTS (
               SELECT 1 FROM ${tenantTable(schema, 'interns')} i
               WHERE i.team_id = t.team_id AND i.user_id = ANY($1)
             )
             OR t.assigned_to = ANY($1)
             GROUP BY t.id
             ORDER BY t.created_at DESC`,
            [visibleInternIds]
          );
        }
      }
    } catch (err) {
      const msg = (err as Error).message || '';
      if (msg.includes('tasks_assignees') || msg.includes('relation') || msg.includes('does not exist')) {
        console.warn('tasks_assignees missing, falling back to assigned_to queries for schema', schema);
        if (isIntern) {
          tasks = await query(
            `SELECT t.*, u.first_name || ' ' || u.last_name AS assignee_name
             FROM ${tenantTable(schema, 'tasks')} t
             LEFT JOIN ${tenantTable(schema, 'users')} u ON t.assigned_to = u.id
             WHERE t.assigned_to = $1 OR EXISTS (
               SELECT 1 FROM ${tenantTable(schema, 'interns')} i
               WHERE i.team_id = t.team_id AND i.user_id = $1
             ) ORDER BY t.due_date ASC NULLS LAST`,
            [req.user!.userId]
          );
        } else {
          tasks = visibleInternIds.length
            ? await query(
                `SELECT t.*, u.first_name || ' ' || u.last_name AS assignee_name
                 FROM ${tenantTable(schema, 'tasks')} t
                 LEFT JOIN ${tenantTable(schema, 'users')} u ON t.assigned_to = u.id
                 WHERE t.assigned_to = ANY($1) OR EXISTS (
                   SELECT 1 FROM ${tenantTable(schema, 'interns')} i
                   WHERE i.team_id = t.team_id AND i.user_id = ANY($1)
                 ) ORDER BY t.created_at DESC`,
                [visibleInternIds]
              )
            : [];
        }
      } else {
        throw err;
      }
    }

    const taskIds = tasks.map((task) => String(task.id));
    const assignmentRows = taskIds.length
      ? await query<{
          task_id: string;
          user_id: string;
          status: string | null;
          completion_status: string | null;
          review_status: string | null;
          assigned_at: string | null;
          completed_at: string | null;
          submitted_at: string | null;
        }>(
          `SELECT task_id, user_id, status, completion_status, review_status, assigned_at, completed_at, submitted_at
           FROM ${tenantTable(schema, 'tasks_assignees')}
           WHERE task_id = ANY($1::uuid[])`,
          [taskIds]
        )
      : [];

    const tasksWithCount = await Promise.all(
      tasks.map(async (task: Record<string, unknown>) => {
        const countResult = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(schema, 'task_attachments')} WHERE task_id = $1`,
          [task.id]
        );

        const assigneeRows = assignmentRows.filter((entry) => entry.task_id === task.id);
        const totalAssignees = assigneeRows.length;
        const completedCount = assigneeRows.filter((entry) => entry.status === 'COMPLETED').length;
        const inProgressCount = assigneeRows.filter((entry) => ['IN_PROGRESS', 'UNDER_REVIEW', 'SUBMITTED', 'RESUBMITTED'].includes(String(entry.status))).length;
        const pendingCount = assigneeRows.filter((entry) => ['ASSIGNED', 'NOT_STARTED', 'CHANGES_REQUIRED'].includes(String(entry.status))).length;
        const progress = totalAssignees > 0 ? Math.round((completedCount / totalAssignees) * 100) : 0;
        const myAssignment = isIntern
          ? assigneeRows.find((entry) => entry.user_id === req.user!.userId) ?? null
          : null;

        return {
          ...task,
          attachment_count: countResult?.count ? parseInt(countResult.count, 10) : 0,
          assignment_count: totalAssignees,
          completed_count: completedCount,
          in_progress_count: inProgressCount,
          pending_count: pendingCount,
          progress,
          my_assignment: myAssignment,
        };
      })
    );

    res.json(tasksWithCount);
  } catch (err) {
    console.error(`Failed to fetch tasks for tenant ${req.tenantSchema}:`, err);
    res.status(500).json({ error: 'Failed to fetch tasks' });
  }
});

router.post(
  '/:domain/tasks',
  requireMinRoleOrPermission('TEAM_LEAD', 'CREATE_TASK', 'ASSIGN_TASK', 'MANAGE_TASKS'),
  async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTaskAssignmentSchema(schema);
    const { error, value } = taskSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const assignees: string[] = Array.isArray(value.assignedTo)
      ? value.assignedTo
      : value.assignedTo ? [value.assignedTo] : [];

    const resolvedAssignees: string[] = [];
    for (const identifier of assignees) {
      const maybeUuid = typeof identifier === 'string' && identifier.length === 36 && identifier.includes('-');
      if (maybeUuid) {
        resolvedAssignees.push(identifier);
        continue;
      }

      const found = await queryOne<{ id: string }>(
        `SELECT id FROM ${tenantTable(schema, 'users')} WHERE intern_id = $1 OR employee_id = $1 OR email = $1 LIMIT 1`,
        [identifier]
      );
      if (found?.id) {
        resolvedAssignees.push(found.id);
        continue;
      }
      res.status(400).json({ error: `Assignee not found: ${identifier}` });
      return;
    }

    if (value.teamId) {
      const teamInterns = await query<{ user_id: string }>(
        `SELECT user_id FROM ${tenantTable(schema, 'interns')} WHERE team_id = $1`,
        [value.teamId]
      );
      for (const intern of teamInterns) {
        if (intern.user_id && !resolvedAssignees.includes(intern.user_id)) {
          resolvedAssignees.push(intern.user_id);
        }
      }
    }

    let task;
    try {
      task = await queryOne(
        `INSERT INTO ${tenantTable(schema, 'tasks')}
         (title, description, instructions, assigned_to, assigned_by, team_id, priority, start_date, due_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [
          value.title,
          value.description,
          value.instructions || null,
          resolvedAssignees[0] || null,
          req.user!.userId,
          value.teamId,
          value.priority,
          value.startDate || null,
          value.dueDate || null,
        ]
      );
    } catch (err) {
      const msg = (err as Error).message || '';
      const missingInstructions = msg.includes('instructions') && msg.includes('column');
      const missingStartDate = msg.includes('start_date') && msg.includes('column');
      const missingDueDate = msg.includes('due_date') && msg.includes('column');

      if (missingInstructions || missingStartDate || missingDueDate) {
        const columns = ['title', 'description'];
        const values: any[] = [value.title, value.description];

        if (!missingInstructions) {
          columns.push('instructions');
          values.push(value.instructions || null);
        }

        columns.push('assigned_to', 'assigned_by', 'team_id', 'priority');
        values.push(resolvedAssignees[0] || null, req.user!.userId, value.teamId, value.priority);

        if (!missingStartDate) {
          columns.push('start_date');
          values.push(value.startDate || null);
        }

        if (!missingDueDate) {
          columns.push('due_date');
          values.push(value.dueDate || null);
        }

        const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
        task = await queryOne(
          `INSERT INTO ${tenantTable(schema, 'tasks')} (${columns.join(', ')}) VALUES (${placeholders}) RETURNING *`,
          values
        );
      } else {
        throw err;
      }
    }

    if (!task) {
      res.status(500).json({ error: 'Failed to create task record' });
      return;
    }

    for (const userId of resolvedAssignees) {
      try {
        await query(
          `INSERT INTO ${tenantTable(schema, 'tasks_assignees')} (task_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [task.id, userId]
        );
      } catch (e) {
        const msg = (e as Error).message || '';
        if (msg.includes('tasks_assignees') || msg.includes('relation') || msg.includes('does not exist')) {
          console.warn('tasks_assignees missing for schema', schema, '— created task but skipped assignees inserts');
          continue;
        }
        if (msg.includes('foreign key') || msg.includes('violat')) {
          res.status(400).json({ error: `Invalid assignee for tenant: ${userId}` });
          return;
        }
        throw e;
      }

      await query(
        `INSERT INTO ${tenantTable(schema, 'tasks_assignees')}
         (task_id, user_id, assigned_by, assigned_at, status, completion_status, review_status, updated_at)
         VALUES ($1, $2, $3, NOW(), 'ASSIGNED', 'NOT_COMPLETED', 'PENDING', NOW())
         ON CONFLICT (task_id, user_id) DO UPDATE SET
           assigned_by = EXCLUDED.assigned_by,
           assigned_at = COALESCE(${tenantTable(schema, 'tasks_assignees')}.assigned_at, NOW()),
           status = CASE WHEN ${tenantTable(schema, 'tasks_assignees')}.status IN ('COMPLETED', 'UNDER_REVIEW', 'CHANGES_REQUIRED') THEN ${tenantTable(schema, 'tasks_assignees')}.status ELSE 'ASSIGNED' END,
           updated_at = NOW()`,
        [task.id, userId, req.user!.userId]
      );

      await createNotification(schema, userId, 'New Task Assigned', `You have been assigned: ${value.title}`, 'TASK');
    }

    if (Array.isArray(value.attachments) && value.attachments.length > 0) {
      const taskId = (task as { id: string }).id;
      await persistTaskAttachments(schema, taskId, req.user!.userId, value.attachments);
    }

    res.status(201).json(task);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Failed to create task' });
  }
});

router.get('/:domain/tasks/:id/assignees', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTaskAssignmentSchema(schema);
    const hasAccess = await ensureTaskAccess(schema, req.params.id, req.user! as JwtPayload);
    if (!hasAccess) {
      res.status(404).json({ error: 'Task not found or not accessible' });
      return;
    }

    const rows = await query(
      `SELECT ta.task_id, ta.user_id, ta.status, ta.completion_status, ta.review_status, ta.submission_notes, ta.review_feedback,
              ta.assigned_at, ta.submitted_at, ta.completed_at, ta.reviewed_at,
              u.first_name, u.last_name, u.intern_id, u.email
       FROM ${tenantTable(schema, 'tasks_assignees')} ta
       JOIN ${tenantTable(schema, 'users')} u ON ta.user_id = u.id
       WHERE ta.task_id = $1
       ORDER BY ta.assigned_at ASC`,
      [req.params.id]
    );

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch task assignment status' });
  }
});

router.get('/:domain/tasks/:id/attachments', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTaskAssignmentSchema(schema);
    const hasAccess = await ensureTaskAccess(schema, req.params.id, req.user! as JwtPayload);
    if (!hasAccess) {
      res.status(404).json({ error: 'Task not found or not accessible' });
      return;
    }

    const attachments = await query(
      `SELECT id, task_id, attachment_type, file_name, mime_type, file_size_bytes, uploaded_by, created_at
       FROM ${tenantTable(schema, 'task_attachments')}
       WHERE task_id = $1 ORDER BY created_at ASC`,
      [req.params.id]
    );
    res.json(attachments);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch task attachments' });
  }
});

router.post(
  '/:domain/tasks/:id/attachments',
  requireMinRoleOrPermission('TEAM_LEAD', 'UPDATE_TASK', 'CREATE_TASK', 'MANAGE_TASKS'),
  async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const hasAccess = await ensureTaskAccess(schema, req.params.id, req.user! as JwtPayload);
    if (!hasAccess) {
      res.status(404).json({ error: 'Task not found or not accessible' });
      return;
    }

    const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    if (attachments.length === 0) {
      res.status(400).json({ error: 'No attachments provided.' });
      return;
    }

    const taskExists = await queryOne<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'tasks')} WHERE id = $1`,
      [req.params.id]
    );
    if (!taskExists) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    await persistTaskAttachments(schema, req.params.id, req.user!.userId, attachments);
    res.status(201).json({ success: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || 'Failed to add attachments' });
  }
});

router.delete(
  '/:domain/tasks/:id/attachments/:attachmentId',
  requireMinRoleOrPermission('TEAM_LEAD', 'UPDATE_TASK', 'DELETE_TASK', 'MANAGE_TASKS'),
  async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const attachment = await queryOne<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'task_attachments')} WHERE id = $1 AND task_id = $2`,
      [req.params.attachmentId, req.params.id]
    );
    if (!attachment) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }

    await query(`DELETE FROM ${tenantTable(schema, 'task_attachments')} WHERE id = $1`, [req.params.attachmentId]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove attachment' });
  }
});

router.get('/:domain/tasks/:id/attachments/:attachmentId/file', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const hasAccess = await ensureTaskAccess(schema, req.params.id, req.user! as JwtPayload);
    if (!hasAccess) {
      res.status(404).json({ error: 'Task not found or not accessible' });
      return;
    }

    const attachment = await queryOne<{ file_name: string; mime_type: string; file_data: Buffer }>(
      `SELECT file_name, mime_type, file_data FROM ${tenantTable(schema, 'task_attachments')} WHERE id = $1 AND task_id = $2`,
      [req.params.attachmentId, req.params.id]
    );
    if (!attachment) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }

    res.setHeader('Content-Type', attachment.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${attachment.file_name}"`);
    res.send(attachment.file_data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to download attachment' });
  }
});

router.patch('/:domain/tasks/:id/submit', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTaskAssignmentSchema(schema);
    const task = await queryOne<{ id: string }>(`SELECT id FROM ${tenantTable(schema, 'tasks')} WHERE id = $1`, [req.params.id]);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    const assignment = await queryOne(
      `SELECT * FROM ${tenantTable(schema, 'tasks_assignees')} WHERE task_id = $1 AND user_id = $2`,
      [req.params.id, req.user!.userId]
    );
    if (!assignment) {
      res.status(404).json({ error: 'Task not assigned to you' });
      return;
    }

    const dueDate = await queryOne<{ due_date: string | null }>(
      `SELECT due_date FROM ${tenantTable(schema, 'tasks')} WHERE id = $1`,
      [req.params.id]
    );

    const completedAt = new Date();
    const isOnTime = dueDate?.due_date ? completedAt <= new Date(dueDate.due_date) : true;

    const submission = await queryOne(
      `INSERT INTO ${tenantTable(schema, 'task_submissions')}
       (task_id, user_id, task_assignment_key, status, comments, completion_status, submitted_at)
       VALUES ($1, $2, $3, 'SUBMITTED', $4, $5, NOW()) RETURNING *`,
      [req.params.id, req.user!.userId, `${req.params.id}:${req.user!.userId}`, req.body.notes || '', isOnTime ? 'ON_TIME' : 'LATE']
    );
    if (!submission) {
      throw new Error('Failed to create task submission');
    }

    if (Array.isArray(req.body.attachments) && req.body.attachments.length > 0) {
      for (const attachment of req.body.attachments as AttachmentPayload[]) {
        const validationError = validateAttachmentPayload(attachment);
        if (validationError) {
          throw new Error(validationError);
        }

        const fileBuffer = Buffer.from(attachment.content || '', 'base64');
        await query(
          `INSERT INTO ${tenantTable(schema, 'submission_attachments')}
           (submission_id, user_id, file_name, mime_type, file_size_bytes, file_type, file_data)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [submission.id, req.user!.userId, attachment.name, attachment.mimeType || 'application/octet-stream', typeof attachment.size === 'number' ? attachment.size : fileBuffer.length, normalizeAttachmentType(attachment.type), fileBuffer]
        );
      }
    }

    const updatedAssignment = await queryOne(
      `UPDATE ${tenantTable(schema, 'tasks_assignees')}
       SET status = 'SUBMITTED', review_status = 'PENDING', submission_notes = $1, submitted_at = NOW(), updated_at = NOW()
       WHERE task_id = $2 AND user_id = $3 RETURNING *`,
      [req.body.notes || '', req.params.id, req.user!.userId]
    );

    await createNotification(schema, req.user!.userId, 'Task Submitted', `Your task submission has been recorded for ${task.id}.`, 'TASK');
    res.json({ submission, assignment: updatedAssignment });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Failed to submit task' });
  }
});

router.patch(
  '/:domain/tasks/:id/assignees/:userId/review',
  requireMinRoleOrPermission('TEAM_LEAD', 'UPDATE_TASK', 'MANAGE_TASKS'),
  async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTaskAssignmentSchema(schema);
    const decision = String(req.body.decision || 'APPROVED').toUpperCase();
    const feedback = String(req.body.feedback || '');

    const assignment = await queryOne(
      `SELECT * FROM ${tenantTable(schema, 'tasks_assignees')} WHERE task_id = $1 AND user_id = $2`,
      [req.params.id, req.params.userId]
    );
    if (!assignment) {
      res.status(404).json({ error: 'Assignment not found' });
      return;
    }

    const dueDate = await queryOne<{ due_date: string | null }>(
      `SELECT due_date FROM ${tenantTable(schema, 'tasks')} WHERE id = $1`,
      [req.params.id]
    );
    const completedAt = new Date();
    const isLate = dueDate?.due_date ? completedAt > new Date(dueDate.due_date) : false;

    const finalStatus = decision === 'APPROVED' ? 'COMPLETED' : decision === 'CHANGES_REQUIRED' ? 'CHANGES_REQUIRED' : 'REJECTED';
    const finalReviewStatus = decision === 'APPROVED' ? 'APPROVED' : decision === 'CHANGES_REQUIRED' ? 'CHANGES_REQUIRED' : 'REJECTED';

    const updatedAssignment = await queryOne(
      `UPDATE ${tenantTable(schema, 'tasks_assignees')}
       SET status = $1,
           review_status = $2,
           review_feedback = $3,
           reviewed_by = $4,
           reviewed_at = NOW(),
           completion_status = $5,
           completed_at = CASE WHEN $1 = 'COMPLETED' THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
           updated_at = NOW()
       WHERE task_id = $6 AND user_id = $7 RETURNING *`,
      [finalStatus, finalReviewStatus, feedback, req.user!.userId, isLate ? 'LATE' : 'ON_TIME', req.params.id, req.params.userId]
    );

    await query(
      `UPDATE ${tenantTable(schema, 'task_submissions')}
       SET status = $1, reviewed_by = $2, reviewed_at = NOW(), feedback = $3, completion_status = $4
       WHERE task_id = $5 AND user_id = $6`,
      [finalReviewStatus, req.user!.userId, feedback, isLate ? 'LATE' : 'ON_TIME', req.params.id, req.params.userId]
    );

    await createNotification(schema, req.params.userId, 'Task Review Updated', `Your task has been ${finalReviewStatus.toLowerCase()}.`, 'TASK');
    res.json(updatedAssignment);
  } catch (err) {
    console.error('Failed to review task submission', err);
    res.status(500).json({ error: (err as Error).message || 'Failed to review task submission' });
  }
});

router.patch(
  '/:domain/tasks/:id/status',
  requireMinRoleOrPermission('TEAM_LEAD', 'UPDATE_TASK', 'MANAGE_TASKS'),
  async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    const hasAccess = await ensureTaskAccess(schema, req.params.id, req.user! as JwtPayload);
    if (!hasAccess) {
      res.status(404).json({ error: 'Task not found or not accessible' });
      return;
    }

    const task = await queryOne(
      `UPDATE ${tenantTable(schema, 'tasks')}
       SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [req.body.status, req.params.id]
    );
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update task' });
  }
});

export default router;

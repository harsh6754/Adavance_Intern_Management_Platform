import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { query, queryOne, tenantTable } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRole, requireSameTenant } from '../middleware/rbac';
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

    const tasksWithCount = await Promise.all(
      tasks.map(async (task: Record<string, unknown>) => {
        const countResult = await queryOne<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM ${tenantTable(schema, 'task_attachments')} WHERE task_id = $1`,
          [task.id]
        );
        return {
          ...task,
          attachment_count: countResult?.count ? parseInt(countResult.count, 10) : 0,
        };
      })
    );

    res.json(tasksWithCount);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch tasks' });
  }
});

router.post('/:domain/tasks', requireMinRole('TEAM_LEAD'), async (req: Request, res: Response) => {
  try {
    const { error, value } = taskSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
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
      if (msg.includes('instructions') && msg.includes('column')) {
        task = await queryOne(
          `INSERT INTO ${tenantTable(schema, 'tasks')}
           (title, description, assigned_to, assigned_by, team_id, priority, start_date, due_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [
            value.title,
            value.description,
            resolvedAssignees[0] || null,
            req.user!.userId,
            value.teamId,
            value.priority,
            value.startDate || null,
            value.dueDate || null,
          ]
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

router.get('/:domain/tasks/:id/attachments', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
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

router.post('/:domain/tasks/:id/attachments', requireMinRole('TEAM_LEAD'), async (req: Request, res: Response) => {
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

router.delete('/:domain/tasks/:id/attachments/:attachmentId', requireMinRole('TEAM_LEAD'), async (req: Request, res: Response) => {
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
    const hasAccess = await ensureTaskAccess(schema, req.params.id, req.user! as JwtPayload);
    if (!hasAccess) {
      res.status(404).json({ error: 'Task not found or not assigned to you' });
      return;
    }

    const task = await queryOne(
      `UPDATE ${tenantTable(schema, 'tasks')}
       SET status = 'SUBMITTED', submission_url = $1, submission_notes = $2, submitted_at = NOW(), updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [req.body.submissionUrl, req.body.notes, req.params.id]
    );
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json(task);
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit task' });
  }
});

router.patch('/:domain/tasks/:id/status', requireMinRole('TEAM_LEAD'), async (req: Request, res: Response) => {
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

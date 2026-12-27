import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/auth';
import { pool, query, queryOne, tenantTable } from '../db';

const router = Router();
const COMPANY_ADMIN_ROLES = new Set(['SUPER_ADMIN', 'PRIMARY_ADMIN']);
const RECIPIENT_ROLES = ['INTERN', 'EMPLOYEE', 'ENGINEER', 'SENIOR_EMPLOYEE', 'SENIOR_ENGINEER', 'TEAM_LEAD', 'MANAGER', 'SENIOR_MANAGER', 'DIRECTOR', 'SENIOR_DIRECTOR', 'VP', 'SVP', 'EVP', 'CTO', 'CXO', 'CEO', 'PRIMARY_ADMIN', 'SUPER_ADMIN'];
const questionSchema = Joi.object({
  id: Joi.string().guid().required(),
  label: Joi.string().trim().min(1).max(500).required(),
  type: Joi.string().valid('TEXT', 'RATING', 'SINGLE_CHOICE').required(),
  required: Joi.boolean().default(true),
  options: Joi.when('type', {
    is: 'SINGLE_CHOICE',
    then: Joi.array().items(Joi.string().trim().min(1).max(120)).min(2).max(12).required(),
    otherwise: Joi.array().items(Joi.string()).max(0).optional(),
  }),
});

const createSchema = Joi.object({
  title: Joi.string().trim().min(3).max(180).required(),
  description: Joi.string().trim().max(3000).allow('').default(''),
  questions: Joi.array().items(questionSchema).min(1).max(30).required(),
  targetMode: Joi.string().valid('ALL', 'INDIVIDUAL').required(),
  companyIds: Joi.array().items(Joi.string().guid()).min(1).unique().required(),
  targetUserIds: Joi.array().items(Joi.string().guid()).unique().default([]),
  targetRoles: Joi.array().items(Joi.string().valid(...RECIPIENT_ROLES)).min(1).unique().default(RECIPIENT_ROLES),
}).custom((value, helpers) => {
  if (value.targetMode === 'INDIVIDUAL' && !value.targetUserIds.length) {
    return helpers.error('any.invalid', { message: 'Select at least one recipient' });
  }
  return value;
});

const responseSchema = Joi.object({
  answers: Joi.array().items(Joi.object({
    questionId: Joi.string().guid().required(),
    value: Joi.alternatives().try(Joi.string().allow(''), Joi.number()).required(),
  })).required(),
});

let tablesReady: Promise<void> | null = null;

function ensureFeedbackTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = pool.query(`
      CREATE TABLE IF NOT EXISTS public.feedback_forms (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
        title VARCHAR(180) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        questions JSONB NOT NULL,
        created_by UUID NOT NULL,
        created_by_role VARCHAR(40) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        is_active BOOLEAN NOT NULL DEFAULT true
      );
      CREATE INDEX IF NOT EXISTS feedback_forms_company_created_idx
        ON public.feedback_forms (company_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS public.feedback_assignments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        form_id UUID NOT NULL REFERENCES public.feedback_forms(id) ON DELETE CASCADE,
        company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
        user_id UUID NOT NULL,
        assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        response JSONB,
        submitted_at TIMESTAMPTZ,
        UNIQUE(form_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS feedback_assignments_user_pending_idx
        ON public.feedback_assignments (user_id, company_id, submitted_at);
      CREATE INDEX IF NOT EXISTS feedback_assignments_form_idx
        ON public.feedback_assignments (form_id, submitted_at);
      CREATE TABLE IF NOT EXISTS public.feedback_audit_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        form_id UUID,
        company_id UUID,
        actor_id UUID NOT NULL,
        action VARCHAR(30) NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS feedback_audit_logs_company_created_idx
        ON public.feedback_audit_logs (company_id, created_at DESC);
    `).then(() => undefined).catch((error: unknown) => {
      tablesReady = null;
      throw error;
    });
  }
  return tablesReady;
}

function isPlatformAdmin(req: Request): boolean {
  return req.user?.role === 'PLATFORM_ADMIN';
}

function canCreateFeedback(req: Request): boolean {
  return isPlatformAdmin(req)
    || COMPANY_ADMIN_ROLES.has(req.user?.role || '')
    || Boolean(req.user?.permissions?.includes('CREATE_FEEDBACK_FORM'));
}

function canViewFeedback(req: Request): boolean {
  return canCreateFeedback(req) || Boolean(req.user?.permissions?.includes('VIEW_FEEDBACK_RESPONSES'));
}

router.get('/public', async (_req: Request, res: Response) => {
  try {
    await ensureFeedbackTables();
    const companies = await query<{ id: string; schema_name: string }>(
      `SELECT id, schema_name
       FROM public.companies
       WHERE domain <> 'platform' AND status = 'ACTIVE'`
    );

    const companyData = await Promise.all(companies.map(async (company) => {
      const [employees, interns, testimonials] = await Promise.all([
        queryOne<{ count: number }>(
          `SELECT COUNT(*)::int AS count
           FROM ${tenantTable(company.schema_name, 'users')}
           WHERE is_active = true
             AND role NOT IN ('INTERN', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN')`
        ),
        queryOne<{ count: number }>(
          `SELECT COUNT(*)::int AS count
           FROM ${tenantTable(company.schema_name, 'interns')} intern
           JOIN ${tenantTable(company.schema_name, 'users')} person
             ON person.id = intern.user_id
           WHERE intern.status = 'ACTIVE' AND person.is_active = true`
        ),
        query<{ id: string; quote: string; role: string; submitted_at: string }>(
          `SELECT assignment.id,
                  quote.quote,
                  CASE
                    WHEN person.role = 'INTERN' THEN 'Intern'
                    WHEN person.role IN ('PRIMARY_ADMIN', 'SUPER_ADMIN') THEN 'Company admin'
                    ELSE 'Employee'
                  END AS role,
                  assignment.submitted_at
           FROM public.feedback_assignments assignment
           JOIN public.feedback_forms form ON form.id = assignment.form_id
           JOIN ${tenantTable(company.schema_name, 'users')} person
             ON person.id = assignment.user_id
           CROSS JOIN LATERAL (
             SELECT BTRIM(answer.answer_data->>'value') AS quote
             FROM jsonb_array_elements(form.questions)
               WITH ORDINALITY AS question(question_data, question_order)
             JOIN jsonb_array_elements(assignment.response)
               AS answer(answer_data)
               ON question.question_data->>'id' = answer.answer_data->>'questionId'
             WHERE question.question_data->>'type' = 'TEXT'
               AND NULLIF(BTRIM(answer.answer_data->>'value'), '') IS NOT NULL
             ORDER BY question.question_order
             LIMIT 1
           ) quote
           WHERE assignment.company_id = $1
             AND assignment.submitted_at IS NOT NULL
             AND form.is_active = true
             AND form.created_by_role = 'PLATFORM_ADMIN'
           ORDER BY assignment.submitted_at DESC
           LIMIT 5`,
          [company.id]
        ),
      ]);

      return {
        employeeCount: employees?.count ?? 0,
        internCount: interns?.count ?? 0,
        testimonials,
      };
    }));

    const testimonials = companyData
      .flatMap((company) => company.testimonials)
      .sort((left, right) => new Date(right.submitted_at).getTime() - new Date(left.submitted_at).getTime())
      .slice(0, 5)
      .map((item) => ({
        id: item.id,
        quote: item.quote,
        role: item.role,
        submittedAt: item.submitted_at,
      }));

    res.json({
      stats: {
        companyCount: companies.length,
        employeeCount: companyData.reduce((sum, company) => sum + company.employeeCount, 0),
        internCount: companyData.reduce((sum, company) => sum + company.internCount, 0),
      },
      testimonials,
    });
  } catch (error) {
    console.error('Public platform feedback lookup failed:', error);
    res.status(500).json({ error: 'Failed to load public platform data' });
  }
});

async function resolveCompanies(req: Request, companyIds: string[]): Promise<Array<{ id: string; domain: string; schema_name: string }>> {
  if (!isPlatformAdmin(req) && companyIds.some((companyId) => companyId !== req.user?.companyId)) {
    throw Object.assign(new Error('Company administrators can only create feedback for their own company'), { statusCode: 403 });
  }
  return query<{ id: string; domain: string; schema_name: string }>(
    `SELECT id, domain, schema_name FROM public.companies
     WHERE id = ANY($1::uuid[]) AND status = 'ACTIVE'`,
    [companyIds]
  );
}

router.use(authenticate);

router.get('/assigned', async (req: Request, res: Response) => {
  try {
    await ensureFeedbackTables();
    const rows = await query(
      `SELECT assignment.id AS assignment_id, assignment.company_id,
              form.id, form.title, form.description, form.questions,
              assignment.assigned_at
       FROM public.feedback_assignments assignment
       JOIN public.feedback_forms form ON form.id = assignment.form_id
       WHERE assignment.user_id = $1 AND assignment.company_id = $2
         AND assignment.submitted_at IS NULL AND form.is_active = true
       ORDER BY assignment.assigned_at ASC`,
      [req.user!.userId, req.user!.companyId]
    );
    res.json(rows);
  } catch (error) {
    console.error('Assigned feedback lookup failed:', error);
    res.status(500).json({ error: 'Failed to load feedback forms' });
  }
});

router.post('/:assignmentId/submit', async (req: Request, res: Response) => {
  const { error, value } = responseSchema.validate(req.body, { abortEarly: true });
  if (error) {
    res.status(400).json({ error: error.details[0].message });
    return;
  }
  try {
    await ensureFeedbackTables();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const assignmentResult = await client.query(
        `SELECT assignment.id, assignment.form_id, form.questions
         FROM public.feedback_assignments assignment
         JOIN public.feedback_forms form ON form.id = assignment.form_id
         WHERE assignment.id = $1 AND assignment.user_id = $2
           AND assignment.company_id = $3 AND assignment.submitted_at IS NULL
           AND form.is_active = true
         FOR UPDATE OF assignment`,
        [req.params.assignmentId, req.user!.userId, req.user!.companyId]
      );
      const assignment = assignmentResult.rows[0];
      if (!assignment) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Feedback form not found or already submitted' });
        return;
      }

      const questions = assignment.questions as Array<{ id: string; type: string; required: boolean; options?: string[] }>;
      const supplied = new Map<string, string | number>(value.answers.map((answer: { questionId: string; value: string | number }) => [answer.questionId, answer.value]));
      const expectedIds = new Set(questions.map((question) => question.id));
      if (supplied.size !== questions.length || [...supplied.keys()].some((id) => !expectedIds.has(id))) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'Please answer each feedback question exactly once' });
        return;
      }
      for (const question of questions) {
        const answer = supplied.get(question.id);
        if (question.required && (answer === undefined || answer === '')) {
          await client.query('ROLLBACK');
          res.status(400).json({ error: 'Please complete all required questions' });
          return;
        }
        if (question.type === 'RATING' && (typeof answer !== 'number' || answer < 1 || answer > 5)) {
          await client.query('ROLLBACK');
          res.status(400).json({ error: 'Ratings must be between 1 and 5' });
          return;
        }
        if (question.type === 'TEXT' && typeof answer !== 'string') {
          await client.query('ROLLBACK');
          res.status(400).json({ error: 'Text questions require a written response' });
          return;
        }
        if (question.type === 'SINGLE_CHOICE' && typeof answer === 'string' && !question.options?.includes(answer)) {
          await client.query('ROLLBACK');
          res.status(400).json({ error: 'Select a valid option for each choice question' });
          return;
        }
      }

      await client.query(
        `UPDATE public.feedback_assignments
         SET response = $1::jsonb, submitted_at = NOW()
         WHERE id = $2`,
        [JSON.stringify(value.answers), assignment.id]
      );
      await client.query(
        `INSERT INTO public.feedback_audit_logs (form_id, company_id, actor_id, action, details)
         VALUES ($1, $2, $3, 'SUBMITTED', $4::jsonb)`,
        [assignment.form_id, req.user!.companyId, req.user!.userId, JSON.stringify({ assignmentId: assignment.id })]
      );
      await client.query('COMMIT');
      res.json({ message: 'Feedback submitted' });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (submitError) {
    console.error('Feedback submission failed:', submitError);
    res.status(500).json({ error: 'Failed to submit feedback' });
  }
});

router.get('/targets', async (req: Request, res: Response) => {
  if (!canCreateFeedback(req)) {
    res.status(403).json({ error: 'Feedback form management permission required' });
    return;
  }
  try {
    await ensureFeedbackTables();
    const companies = isPlatformAdmin(req)
      ? await query<{ id: string; name: string; domain: string; schema_name: string }>(
        `SELECT id, name, domain, schema_name FROM public.companies WHERE status = 'ACTIVE' ORDER BY name`
      )
      : await query<{ id: string; name: string; domain: string; schema_name: string }>(
        `SELECT id, name, domain, schema_name FROM public.companies WHERE id = $1 AND status = 'ACTIVE'`,
        [req.user!.companyId]
      );
    const targetUsers = [] as Array<{ id: string; companyId: string; companyName: string; firstName: string; lastName: string; email: string; role: string }>;
    for (const company of companies) {
      const users = await query<{ id: string; first_name: string; last_name: string; email: string; role: string }>(
        `SELECT id, first_name, last_name, email, role
         FROM ${tenantTable(company.schema_name, 'users')}
         WHERE is_active = true AND role = ANY($1::text[])
         ORDER BY role, last_name, first_name`,
        [RECIPIENT_ROLES]
      );
      targetUsers.push(...users.map((target) => ({
        id: target.id, companyId: company.id, companyName: company.name,
        firstName: target.first_name, lastName: target.last_name, email: target.email, role: target.role,
      })));
    }
    res.json({ companies: companies.map(({ id, name, domain }) => ({ id, name, domain })), users: targetUsers, roles: RECIPIENT_ROLES });
  } catch (error) {
    console.error('Feedback target lookup failed:', error);
    res.status(500).json({ error: 'Failed to load feedback recipients' });
  }
});

router.get('/admin/forms', async (req: Request, res: Response) => {
  if (!canViewFeedback(req)) {
    res.status(403).json({ error: 'Feedback response access required' });
    return;
  }
  try {
    await ensureFeedbackTables();
    const params: unknown[] = [];
    const companyClause = isPlatformAdmin(req)
      ? ''
      : `WHERE form.company_id = $1 AND form.created_by_role <> 'PLATFORM_ADMIN'`;
    if (!isPlatformAdmin(req)) params.push(req.user!.companyId);
    const forms = await query(
      `SELECT form.id, form.company_id, company.name AS company_name, company.domain,
              form.title, form.description, form.questions, form.created_by,
              form.created_by_role, form.created_at, form.is_active,
              COUNT(assignment.id)::int AS recipient_count,
              COUNT(assignment.id) FILTER (WHERE assignment.submitted_at IS NOT NULL)::int AS response_count
       FROM public.feedback_forms form
       JOIN public.companies company ON company.id = form.company_id
       LEFT JOIN public.feedback_assignments assignment ON assignment.form_id = form.id
       ${companyClause}
       GROUP BY form.id, company.name, company.domain
       ORDER BY form.created_at DESC`,
      params
    );
    res.json(forms);
  } catch (error) {
    console.error('Feedback form list failed:', error);
    res.status(500).json({ error: 'Failed to load feedback forms' });
  }
});

router.get('/admin/forms/:formId', async (req: Request, res: Response) => {
  if (!canViewFeedback(req)) {
    res.status(403).json({ error: 'Feedback response access required' });
    return;
  }
  try {
    await ensureFeedbackTables();
    const params: unknown[] = [req.params.formId];
    const scope = isPlatformAdmin(req)
      ? ''
      : `AND form.company_id = $2 AND form.created_by_role <> 'PLATFORM_ADMIN'`;
    if (!isPlatformAdmin(req)) params.push(req.user!.companyId);
    const form = await queryOne<{ id: string; company_id: string; company_name: string; schema_name: string; title: string; description: string; questions: unknown; created_at: string }>(
      `SELECT form.id, form.company_id, company.name AS company_name, company.schema_name,
              form.title, form.description, form.questions, form.created_at
       FROM public.feedback_forms form
       JOIN public.companies company ON company.id = form.company_id
       WHERE form.id = $1 ${scope}`,
      params
    );
    if (!form) {
      res.status(404).json({ error: 'Feedback form not found' });
      return;
    }
    const responses = await query(
      `SELECT assignment.id AS assignment_id, assignment.user_id, assignment.response,
              assignment.assigned_at, assignment.submitted_at,
              person.first_name, person.last_name, person.email, person.role
       FROM public.feedback_assignments assignment
      JOIN ${tenantTable(form.schema_name, 'users')} person
         ON assignment.company_id = $2 AND person.id = assignment.user_id
       WHERE assignment.form_id = $1
       ORDER BY assignment.submitted_at DESC NULLS LAST, person.last_name, person.first_name`,
      [req.params.formId, form.company_id]
    );
    res.json({ form, responses });
  } catch (error) {
    console.error('Feedback response detail failed:', error);
    res.status(500).json({ error: 'Failed to load feedback responses' });
  }
});

router.post('/admin/forms', async (req: Request, res: Response) => {
  if (!canCreateFeedback(req)) {
    res.status(403).json({ error: 'Feedback form creation permission required' });
    return;
  }
  const { error, value } = createSchema.validate(req.body, { abortEarly: true, convert: true });
  if (error) {
    res.status(400).json({ error: error.details[0].message });
    return;
  }
  try {
    await ensureFeedbackTables();
    const companies = await resolveCompanies(req, value.companyIds as string[]);
    if (companies.length !== value.companyIds.length) {
      res.status(400).json({ error: 'One or more selected companies are unavailable' });
      return;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const createdForms: Array<{ id: string; companyId: string; recipientCount: number }> = [];
      for (const company of companies) {
        let recipients: Array<{ id: string }>;
        if (value.targetMode === 'INDIVIDUAL') {
          recipients = await query<{ id: string }>(
            `SELECT id FROM ${tenantTable(company.schema_name, 'users')}
             WHERE id = ANY($1::uuid[]) AND is_active = true AND role = ANY($2::text[])`,
            [value.targetUserIds, value.targetRoles]
          );
          if (recipients.length !== value.targetUserIds.length && !isPlatformAdmin(req)) {
            throw Object.assign(new Error('One or more selected recipients are not available in your company'), { statusCode: 400 });
          }
        } else {
          recipients = await query<{ id: string }>(
            `SELECT id FROM ${tenantTable(company.schema_name, 'users')}
             WHERE is_active = true AND role = ANY($1::text[])`,
            [value.targetRoles]
          );
        }
        if (!recipients.length) continue;
        const formResult = await client.query(
          `INSERT INTO public.feedback_forms (company_id, title, description, questions, created_by, created_by_role)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING id`,
          [company.id, value.title, value.description, JSON.stringify(value.questions), req.user!.userId, req.user!.role]
        );
        const formId = formResult.rows[0].id as string;
        for (const recipient of recipients) {
          await client.query(
            `INSERT INTO public.feedback_assignments (form_id, company_id, user_id)
             VALUES ($1, $2, $3) ON CONFLICT (form_id, user_id) DO NOTHING`,
            [formId, company.id, recipient.id]
          );
        }
        await client.query(
          `INSERT INTO public.feedback_audit_logs (form_id, company_id, actor_id, action, details)
           VALUES ($1, $2, $3, 'CREATED', $4::jsonb)`,
          [formId, company.id, req.user!.userId, JSON.stringify({ targetMode: value.targetMode, recipientCount: recipients.length })]
        );
        createdForms.push({ id: formId, companyId: company.id, recipientCount: recipients.length });
      }
      if (!createdForms.length) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'No active recipients matched the selected audience' });
        return;
      }
      await client.query('COMMIT');
      res.status(201).json({ forms: createdForms, message: 'Feedback form created and assigned' });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    const statusCode = (error as { statusCode?: number })?.statusCode || 500;
    if (statusCode >= 500) console.error('Feedback form creation failed:', error);
    res.status(statusCode).json({ error: error instanceof Error ? error.message : 'Failed to create feedback form' });
  }
});

export default router;
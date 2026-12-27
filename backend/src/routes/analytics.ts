import { Router, Request, Response } from 'express';
import { ensureTenantLeaveTables, ensureTenantTaskAssignmentDashboardColumns, query, tenantTable } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRoleOrPermission, requireSameTenant } from '../middleware/rbac';

const router = Router({ mergeParams: true });

router.use(
  '/:domain/analytics',
  authenticate,
  resolveTenant,
  requireSameTenant,
  requireMinRoleOrPermission('MANAGER', 'VIEW_REPORTS')
);

router.get('/:domain/analytics/dashboard', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;
    await ensureTenantLeaveTables(schema);
    await ensureTenantTaskAssignmentDashboardColumns(schema);

    const [internStats, employeeStats, taskStats, attendanceStats, deptStats, organizationStats, leaveStats, certificateStats, upcomingSessionStats, activity, taskList, leaveQueue, upcomingSessionList] = await Promise.all([
      query<{ total: string; active: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE status = 'ACTIVE')::text AS active
         FROM ${tenantTable(schema, 'interns')}`
      ),
      query<{ total: string; active: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE is_active = true)::text AS active
         FROM ${tenantTable(schema, 'users')}
         WHERE role <> 'INTERN'`
      ),
      query<{ pending: string; in_progress: string; submitted: string; completed: string; overdue: string }>(
        `SELECT COUNT(*) FILTER (WHERE status = 'PENDING')::text AS pending,
                COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::text AS in_progress,
                COUNT(*) FILTER (WHERE status = 'SUBMITTED')::text AS submitted,
                COUNT(*) FILTER (WHERE status = 'COMPLETED')::text AS completed,
                COUNT(*) FILTER (WHERE status = 'OVERDUE')::text AS overdue
         FROM ${tenantTable(schema, 'tasks')}`
      ),
      query<{ present_today: string }>(
        `SELECT COUNT(*)::text AS present_today
         FROM ${tenantTable(schema, 'attendance')}
         WHERE date = CURRENT_DATE AND check_in IS NOT NULL`
      ),
      query(
        `SELECT d.id, d.name,
                COUNT(DISTINCT i.id) FILTER (WHERE i.status = 'ACTIVE')::int AS intern_count,
                COUNT(DISTINCT u.id) FILTER (WHERE u.role <> 'INTERN' AND u.is_active = true)::int AS employee_count
         FROM ${tenantTable(schema, 'departments')} d
         LEFT JOIN ${tenantTable(schema, 'interns')} i ON i.department_id = d.id
         LEFT JOIN ${tenantTable(schema, 'users')} u ON u.department_id = d.id
         GROUP BY d.id, d.name ORDER BY (COUNT(DISTINCT i.id) + COUNT(DISTINCT u.id)) DESC`
      ),
      query<{ departments: string; teams: string }>(
        `SELECT (SELECT COUNT(*) FROM ${tenantTable(schema, 'departments')})::text AS departments,
                (SELECT COUNT(*) FROM ${tenantTable(schema, 'teams')})::text AS teams`
      ),
      query<{ pending: string; approved: string; rejected: string }>(
        `SELECT COUNT(*) FILTER (WHERE status = 'PENDING')::text AS pending,
                COUNT(*) FILTER (WHERE status = 'APPROVED')::text AS approved,
                COUNT(*) FILTER (WHERE status = 'REJECTED')::text AS rejected
         FROM ${tenantTable(schema, 'leave_requests')}`
      ),
      query<{ pending: string; issued: string }>(
        `SELECT COUNT(*) FILTER (WHERE status = 'PENDING')::text AS pending,
                COUNT(*) FILTER (WHERE status = 'ISSUED')::text AS issued
         FROM ${tenantTable(schema, 'certificates')}`
      ),
      query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM ${tenantTable(schema, 'online_sessions')}
         WHERE start_time >= NOW() AND status IN ('SCHEDULED', 'UPCOMING', 'LIVE')`
      ),
      query(
        `SELECT t.id, t.title, t.status, t.priority, t.due_date
        FROM ${tenantTable(schema, 'tasks')} t
        ORDER BY CASE WHEN t.status = 'COMPLETED' THEN 1 ELSE 0 END,
                 t.due_date ASC NULLS LAST, t.updated_at DESC`
      ),
      query(
        `SELECT lr.id, u.first_name, u.last_name, lr.leave_type, lr.total_days,
             lr.start_date, lr.end_date, lr.created_at
        FROM ${tenantTable(schema, 'leave_requests')} lr
        JOIN ${tenantTable(schema, 'users')} u ON u.id = lr.user_id
        WHERE lr.status = 'PENDING'
        ORDER BY lr.created_at DESC`
      ),
      query(
        `SELECT s.id, s.title, s.start_time, s.duration_minutes, s.status,
             CONCAT_WS(' ', u.first_name, u.last_name) AS host_name
        FROM ${tenantTable(schema, 'online_sessions')} s
        LEFT JOIN ${tenantTable(schema, 'users')} u ON u.id = s.host_user_id
        WHERE s.start_time >= NOW() AND s.status IN ('SCHEDULED', 'UPCOMING', 'LIVE')
        ORDER BY s.start_time ASC`
      ),
      query(
        `SELECT id, actor, action, occurred_at, entity_type
         FROM (
           SELECT a.id::text AS id,
                  CONCAT_WS(' ', u.first_name, u.last_name) AS actor,
                  'checked in for the day'::text AS action,
                  COALESCE(a.check_in, a.created_at) AS occurred_at,
                  'attendance'::text AS entity_type
           FROM ${tenantTable(schema, 'attendance')} a
           JOIN ${tenantTable(schema, 'users')} u ON u.id = a.user_id
           WHERE a.date = CURRENT_DATE AND a.check_in IS NOT NULL

           UNION ALL

           SELECT ta.task_id::text || ':' || ta.user_id::text AS id,
                  CONCAT_WS(' ', u.first_name, u.last_name) AS actor,
                  CASE WHEN ta.status = 'COMPLETED' THEN 'completed task: ' ELSE 'updated task: ' END || t.title AS action,
                  ta.updated_at AS occurred_at,
                  'tasks'::text AS entity_type
           FROM ${tenantTable(schema, 'tasks_assignees')} ta
           JOIN ${tenantTable(schema, 'tasks')} t ON t.id = ta.task_id
           JOIN ${tenantTable(schema, 'users')} u ON u.id = ta.user_id
           WHERE ta.updated_at >= CURRENT_DATE AND ta.updated_at < CURRENT_DATE + INTERVAL '1 day'

           UNION ALL

           SELECT al.id::text AS id,
                  COALESCE(NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), 'Company admin') AS actor,
                  CASE
                    WHEN al.action = 'INTERN_CREATED' THEN 'added an intern'
                    WHEN al.action LIKE 'ONLINE_SESSION_%' THEN REPLACE(LOWER(al.action), '_', ' ')
                    ELSE REPLACE(LOWER(al.action), '_', ' ')
                  END || COALESCE(': ' || NULLIF(al.details->>'title', ''), '') AS action,
                  al.created_at AS occurred_at,
                  COALESCE(al.entity_type, 'dashboard') AS entity_type
           FROM ${tenantTable(schema, 'audit_logs')} al
           LEFT JOIN ${tenantTable(schema, 'users')} u ON u.id = al.user_id
           WHERE al.created_at >= CURRENT_DATE AND al.created_at < CURRENT_DATE + INTERVAL '1 day'
         ) today_activity
         ORDER BY occurred_at DESC`
      ),
    ]);

    res.json({
      interns: {
        total: parseInt(internStats[0]?.total || '0', 10),
        active: parseInt(internStats[0]?.active || '0', 10),
      },
      employees: {
        total: parseInt(employeeStats[0]?.total || '0', 10),
        active: parseInt(employeeStats[0]?.active || '0', 10),
      },
      tasks: {
        pending: parseInt(taskStats[0]?.pending || '0', 10),
        inProgress: parseInt(taskStats[0]?.in_progress || '0', 10),
        submitted: parseInt(taskStats[0]?.submitted || '0', 10),
        completed: parseInt(taskStats[0]?.completed || '0', 10),
        overdue: parseInt(taskStats[0]?.overdue || '0', 10),
      },
      attendance: {
        presentToday: parseInt(attendanceStats[0]?.present_today || '0', 10),
      },
      organization: {
        departments: parseInt(organizationStats[0]?.departments || '0', 10),
        teams: parseInt(organizationStats[0]?.teams || '0', 10),
      },
      leaves: {
        pending: parseInt(leaveStats[0]?.pending || '0', 10),
        approved: parseInt(leaveStats[0]?.approved || '0', 10),
        rejected: parseInt(leaveStats[0]?.rejected || '0', 10),
      },
      certificates: {
        pending: parseInt(certificateStats[0]?.pending || '0', 10),
        issued: parseInt(certificateStats[0]?.issued || '0', 10),
      },
      upcomingSessions: parseInt(upcomingSessionStats[0]?.count || '0', 10),
      activity,
      taskList,
      leaveQueue,
      upcomingSessionList,
      departmentBreakdown: deptStats,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

router.get('/:domain/analytics/intern/:internId', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;

    const intern = await query(
      `SELECT i.* FROM ${tenantTable(schema, 'interns')} i WHERE i.id = $1 OR i.intern_id = $2`,
      [req.params.internId, req.params.internId]
    );

    if (!intern.length) {
      res.status(404).json({ error: 'Intern not found' });
      return;
    }

    const userId = intern[0].user_id;

    const [tasks, attendance, feedback] = await Promise.all([
      query(
        `SELECT t.status, COUNT(*)::int AS count FROM ${tenantTable(schema, 'tasks')} t
         JOIN ${tenantTable(schema, 'tasks_assignees')} ta ON ta.task_id = t.id
         WHERE ta.user_id = $1 GROUP BY t.status`,
        [userId]
      ),
      query(
        `SELECT COUNT(*)::int AS total_days,
                COUNT(*) FILTER (WHERE check_in IS NOT NULL)::int AS present_days
         FROM ${tenantTable(schema, 'attendance')} WHERE user_id = $1`,
        [userId]
      ),
      query(
        `SELECT AVG(rating)::float AS avg_rating, COUNT(*)::int AS count
         FROM ${tenantTable(schema, 'feedback')} WHERE intern_id = $1`,
        [intern[0].id]
      ),
    ]);

    res.json({ intern: intern[0], tasks, attendance: attendance[0], feedback: feedback[0] });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch intern analytics' });
  }
});

export default router;

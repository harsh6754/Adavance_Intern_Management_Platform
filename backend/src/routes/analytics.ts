import { Router, Request, Response } from 'express';
import { query, tenantTable } from '../db';
import { authenticate, resolveTenant } from '../middleware/auth';
import { requireMinRole, requireSameTenant } from '../middleware/rbac';

const router = Router({ mergeParams: true });

router.use('/:domain/analytics', authenticate, resolveTenant, requireSameTenant, requireMinRole('MANAGER'));

router.get('/:domain/analytics/dashboard', async (req: Request, res: Response) => {
  try {
    const schema = req.tenantSchema!;

    const [internStats, taskStats, attendanceStats, deptStats] = await Promise.all([
      query<{ total: string; active: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE status = 'ACTIVE')::text AS active
         FROM ${tenantTable(schema, 'interns')}`
      ),
      query<{ pending: string; completed: string; overdue: string }>(
        `SELECT COUNT(*) FILTER (WHERE status = 'PENDING')::text AS pending,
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
        `SELECT d.name, COUNT(i.id)::int AS intern_count
         FROM ${tenantTable(schema, 'departments')} d
         LEFT JOIN ${tenantTable(schema, 'interns')} i ON i.department_id = d.id
         GROUP BY d.id, d.name ORDER BY intern_count DESC`
      ),
    ]);

    res.json({
      interns: {
        total: parseInt(internStats[0]?.total || '0', 10),
        active: parseInt(internStats[0]?.active || '0', 10),
      },
      tasks: {
        pending: parseInt(taskStats[0]?.pending || '0', 10),
        completed: parseInt(taskStats[0]?.completed || '0', 10),
        overdue: parseInt(taskStats[0]?.overdue || '0', 10),
      },
      attendance: {
        presentToday: parseInt(attendanceStats[0]?.present_today || '0', 10),
      },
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

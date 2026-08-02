import { query, queryOne, tenantTable } from '../db';
import { JwtPayload } from '../types';

export interface ReportingAssignment {
  vpUserId?: string | null;
  directorUserId?: string | null;
  managerUserId?: string | null;
  teamLeadUserId?: string | null;
}

async function ensureReportingTable(schema: string): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'intern_reporting_assignments')} (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      intern_user_id UUID NOT NULL UNIQUE,
      vp_user_id UUID,
      director_user_id UUID,
      manager_user_id UUID,
      team_lead_user_id UUID,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

export async function getInternReportingAssignment(schema: string, internUserId: string): Promise<ReportingAssignment> {
  await ensureReportingTable(schema);
  const row = await queryOne<ReportingAssignment & { id: string }>(
    `SELECT vp_user_id AS "vpUserId", director_user_id AS "directorUserId", manager_user_id AS "managerUserId", team_lead_user_id AS "teamLeadUserId"
     FROM ${tenantTable(schema, 'intern_reporting_assignments')}
     WHERE intern_user_id = $1`,
    [internUserId]
  );
  return row || {};
}

export async function saveInternReportingAssignment(schema: string, internUserId: string, assignment: ReportingAssignment): Promise<void> {
  await ensureReportingTable(schema);
  await query(
    `INSERT INTO ${tenantTable(schema, 'intern_reporting_assignments')}
     (intern_user_id, vp_user_id, director_user_id, manager_user_id, team_lead_user_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (intern_user_id) DO UPDATE SET
       vp_user_id = EXCLUDED.vp_user_id,
       director_user_id = EXCLUDED.director_user_id,
       manager_user_id = EXCLUDED.manager_user_id,
       team_lead_user_id = EXCLUDED.team_lead_user_id,
       updated_at = NOW()`,
    [internUserId, assignment.vpUserId || null, assignment.directorUserId || null, assignment.managerUserId || null, assignment.teamLeadUserId || null]
  );
}

async function ensureEmployeeReportingTable(schema: string): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'employee_reporting_assignments')} (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      employee_user_id UUID NOT NULL UNIQUE,
      vp_user_id UUID,
      director_user_id UUID,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

export async function saveEmployeeReportingAssignment(schema: string, employeeUserId: string, assignment: Pick<ReportingAssignment, 'vpUserId' | 'directorUserId'>): Promise<void> {
  await ensureEmployeeReportingTable(schema);
  await query(
    `INSERT INTO ${tenantTable(schema, 'employee_reporting_assignments')}
     (employee_user_id, vp_user_id, director_user_id, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (employee_user_id) DO UPDATE SET
       vp_user_id = EXCLUDED.vp_user_id,
       director_user_id = EXCLUDED.director_user_id,
       updated_at = NOW()`,
    [employeeUserId, assignment.vpUserId || null, assignment.directorUserId || null]
  );
}

function canApproveLeaveUser(role: string, permissions?: string[] | null): boolean {
  const normalizedRole = (role || '').toUpperCase();
  if (normalizedRole === 'DIRECTOR' || normalizedRole === 'PRIMARY_ADMIN' || normalizedRole === 'SUPER_ADMIN' || normalizedRole === 'VP') {
    return true;
  }
  return Array.isArray(permissions) && permissions.includes('APPROVE_INTERN_LEAVE');
}

export async function getVisibleInternUserIds(schema: string, user: JwtPayload): Promise<string[]> {
  await ensureReportingTable(schema);
  const role = (user.role || '').toUpperCase();

  if (role === 'INTERN') {
    return [user.userId];
  }

  if (role === 'PRIMARY_ADMIN' || role === 'SUPER_ADMIN' || role === 'PLATFORM_ADMIN') {
    const rows = await query<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'users')} WHERE role = 'INTERN' AND is_active = true`
    );
    return rows.map((row) => row.id);
  }

  if (role === 'VP') {
    const rows = await query<{ intern_user_id: string }>(
      `SELECT intern_user_id FROM ${tenantTable(schema, 'intern_reporting_assignments')} WHERE vp_user_id = $1`,
      [user.userId]
    );
    return rows.map((row) => row.intern_user_id);
  }

  if (role === 'DIRECTOR') {
    const rows = await query<{ intern_user_id: string }>(
      `SELECT intern_user_id FROM ${tenantTable(schema, 'intern_reporting_assignments')} WHERE director_user_id = $1`,
      [user.userId]
    );
    return rows.map((row) => row.intern_user_id);
  }

  if (role === 'MANAGER') {
    const rows = await query<{ intern_user_id: string }>(
      `SELECT intern_user_id FROM ${tenantTable(schema, 'intern_reporting_assignments')} WHERE manager_user_id = $1`,
      [user.userId]
    );
    return rows.map((row) => row.intern_user_id);
  }

  if (role === 'TEAM_LEAD') {
    const rows = await query<{ intern_user_id: string }>(
      `SELECT intern_user_id FROM ${tenantTable(schema, 'intern_reporting_assignments')} WHERE team_lead_user_id = $1`,
      [user.userId]
    );
    return rows.map((row) => row.intern_user_id);
  }

  if (Array.isArray(user.permissions) && user.permissions.includes('VIEW_INTERN_ATTENDANCE')) {
    const rows = await query<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'users')} WHERE role = 'INTERN' AND is_active = true`
    );
    return rows.map((row) => row.id);
  }

  return [];
}

export async function resolveLeaveApprover(schema: string, internUserId: string): Promise<string | null> {
  await ensureReportingTable(schema);
  const assignment = await getInternReportingAssignment(schema, internUserId);
  const orderedApprovers = [assignment.teamLeadUserId, assignment.managerUserId, assignment.directorUserId, assignment.vpUserId].filter((value): value is string => Boolean(value));

  for (const candidateId of orderedApprovers) {
    const user = await queryOne<{ id: string; role: string; permissions: string[] | null }>(
      `SELECT id, role, permissions FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND is_active = true`,
      [candidateId]
    );
    if (user && canApproveLeaveUser(user.role, user.permissions)) {
      return user.id;
    }
  }

  const fallbackUsers = await query<{ id: string; role: string; permissions: string[] | null }>(
    `SELECT id, role, permissions FROM ${tenantTable(schema, 'users')}
     WHERE is_active = true AND (role = 'PRIMARY_ADMIN' OR role = 'DIRECTOR' OR role = 'VP' OR permissions ? 'APPROVE_INTERN_LEAVE')
     ORDER BY CASE WHEN role = 'PRIMARY_ADMIN' THEN 1 WHEN role = 'DIRECTOR' THEN 2 WHEN role = 'VP' THEN 3 ELSE 4 END`
  );

  return fallbackUsers[0]?.id || null;
}

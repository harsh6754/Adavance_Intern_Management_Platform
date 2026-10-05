import { query, queryOne, tenantTable } from '../db';
import { JwtPayload } from '../types';

export interface ReportingAssignment {
  reportsToUserId?: string | null;
  vpUserId?: string | null;
  directorUserId?: string | null;
  managerUserId?: string | null;
  teamLeadUserId?: string | null;
}

export function roleLevel(role: string): number | null {
  const normalizedRole = role.toUpperCase().replace(/[ -]/g, '_');
  if (normalizedRole === 'INTERN') return 1;
  if (['EMPLOYEE', 'ENGINEER', 'SOFTWARE_ENGINEER'].includes(normalizedRole)) return 2;
  if (['SENIOR_EMPLOYEE', 'SENIOR_ENGINEER', 'SENIOR_SOFTWARE_ENGINEER'].includes(normalizedRole)) return 3;
  if (normalizedRole === 'TEAM_LEAD') return 4;
  if (normalizedRole === 'MANAGER') return 5;
  if (normalizedRole === 'SENIOR_MANAGER') return 6;
  if (normalizedRole === 'DIRECTOR') return 7;
  if (normalizedRole === 'SENIOR_DIRECTOR') return 8;
  if (normalizedRole === 'VP') return 9;
  if (['SVP', 'EVP'].includes(normalizedRole)) return 10;
  if (['CTO', 'CXO'].includes(normalizedRole)) return 11;
  if (normalizedRole === 'CEO') return 12;
  return null;
}

export function roleRequirements(role: string): { department: boolean; team: boolean; reportsTo: boolean } {
  const normalizedRole = role.toUpperCase().replace(/[ -]/g, '_');
  const level = roleLevel(normalizedRole);
  return {
    department: level !== null && level <= 9,
    team: level !== null && level <= 3,
    reportsTo: normalizedRole !== 'CEO' && !['SVP', 'EVP'].includes(normalizedRole) && level !== null && level < 12,
  };
}

const reportingHierarchyMigrations = new Map<string, Promise<void>>();

export function ensureReportingHierarchy(schema: string): Promise<void> {
  const existingMigration = reportingHierarchyMigrations.get(schema);
  if (existingMigration) return existingMigration;
  const migration = migrateReportingHierarchy(schema).catch((error: unknown) => {
    reportingHierarchyMigrations.delete(schema);
    throw error;
  });
  reportingHierarchyMigrations.set(schema, migration);
  return migration;
}

async function migrateReportingHierarchy(schema: string): Promise<void> {
  const users = tenantTable(schema, 'users');
  await query(`ALTER TABLE ${users} ADD COLUMN IF NOT EXISTS reports_to_user_id UUID`);
  await query(`CREATE INDEX IF NOT EXISTS users_reports_to_idx ON ${users} (reports_to_user_id)`);
  const constraint = await queryOne<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_reports_to_fk' AND conrelid = $1::regclass) AS exists`,
    [users]
  );
  if (!constraint?.exists) {
    await query(`ALTER TABLE ${users} ADD CONSTRAINT users_reports_to_fk FOREIGN KEY (reports_to_user_id) REFERENCES ${users}(id) ON DELETE SET NULL`);
  }

  await ensureReportingTable(schema);
  await ensureEmployeeReportingTable(schema);
  await query(
    `UPDATE ${users} u SET reports_to_user_id = COALESCE(r.team_lead_user_id, r.manager_user_id, r.director_user_id, r.vp_user_id)
     FROM ${tenantTable(schema, 'intern_reporting_assignments')} r
     WHERE r.intern_user_id = u.id AND u.reports_to_user_id IS NULL
       AND COALESCE(r.team_lead_user_id, r.manager_user_id, r.director_user_id, r.vp_user_id) IS NOT NULL`
  );
  await query(
    `UPDATE ${users} u SET reports_to_user_id = COALESCE(r.director_user_id, r.vp_user_id)
     FROM ${tenantTable(schema, 'employee_reporting_assignments')} r
     WHERE r.employee_user_id = u.id AND u.reports_to_user_id IS NULL
       AND COALESCE(r.director_user_id, r.vp_user_id) IS NOT NULL`
  );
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
  await ensureReportingHierarchy(schema);
  await ensureReportingTable(schema);
  const row = await queryOne<ReportingAssignment & { id: string }>(
    `SELECT u.reports_to_user_id AS "reportsToUserId",
            assignment.vp_user_id AS "vpUserId", assignment.director_user_id AS "directorUserId",
            assignment.manager_user_id AS "managerUserId", assignment.team_lead_user_id AS "teamLeadUserId"
     FROM ${tenantTable(schema, 'users')} u
     LEFT JOIN ${tenantTable(schema, 'intern_reporting_assignments')} assignment ON assignment.intern_user_id = u.id
     WHERE u.id = $1`,
    [internUserId]
  );
  return row || {};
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

export async function saveReportingLine(schema: string, userId: string, reportsToUserId: string | null): Promise<void> {
  await ensureReportingHierarchy(schema);
  await query(`UPDATE ${tenantTable(schema, 'users')} SET reports_to_user_id = $1, updated_at = NOW() WHERE id = $2`, [reportsToUserId, userId]);
}

function canApproveLeaveUser(role: string, permissions?: string[] | null): boolean {
  const normalizedRole = (role || '').toUpperCase();
  if (['DIRECTOR', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'VP', 'SVP', 'EVP', 'CTO', 'CXO', 'CEO'].includes(normalizedRole)) {
    return true;
  }
  return Array.isArray(permissions)
    && (permissions.includes('APPROVE_INTERN_LEAVE') || permissions.includes('APPROVE_LEAVE'));
}

export async function getVisibleInternUserIds(schema: string, user: JwtPayload): Promise<string[]> {
  await ensureReportingHierarchy(schema);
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

  if (roleLevel(role) !== null) {
    const rows = await query<{ id: string }>(
      `WITH RECURSIVE reports AS (
         SELECT id FROM ${tenantTable(schema, 'users')} WHERE reports_to_user_id = $1
         UNION
         SELECT u.id FROM ${tenantTable(schema, 'users')} u JOIN reports r ON u.reports_to_user_id = r.id
       )
       SELECT id FROM reports WHERE id IN (SELECT user_id FROM ${tenantTable(schema, 'interns')})`,
      [user.userId]
    );
    return rows.map((row) => row.id);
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
  await ensureReportingHierarchy(schema);
  await ensureReportingTable(schema);
  const approvers = await query<{ id: string; role: string; permissions: string[] | null }>(
    `WITH RECURSIVE managers AS (
       SELECT u.id, u.reports_to_user_id, 1 AS depth, ARRAY[u.id] AS visited
       FROM ${tenantTable(schema, 'users')} u WHERE u.id = $1
       UNION ALL
       SELECT manager.id, manager.reports_to_user_id, reports.depth + 1, reports.visited || manager.id
       FROM managers reports JOIN ${tenantTable(schema, 'users')} manager ON manager.id = reports.reports_to_user_id
       WHERE NOT manager.id = ANY(reports.visited)
     )
     SELECT u.id, u.role, u.permissions FROM managers m
     JOIN ${tenantTable(schema, 'users')} u ON u.id = m.id
     WHERE m.depth > 1 AND u.is_active = true ORDER BY m.depth`
    , [internUserId]
  );
  for (const approver of approvers) {
    if (canApproveLeaveUser(approver.role, approver.permissions)) return approver.id;
  }

  const fallbackUsers = await query<{ id: string; role: string; permissions: string[] | null }>(
    `SELECT id, role, permissions FROM ${tenantTable(schema, 'users')}
    WHERE is_active = true AND (
      role IN ('PRIMARY_ADMIN', 'DIRECTOR', 'VP', 'SVP', 'EVP', 'CTO', 'CXO', 'CEO')
      OR permissions ? 'APPROVE_INTERN_LEAVE'
      OR permissions ? 'APPROVE_LEAVE'
    )
     ORDER BY CASE WHEN role = 'PRIMARY_ADMIN' THEN 1 WHEN role = 'DIRECTOR' THEN 2 WHEN role = 'VP' THEN 3 ELSE 4 END`
  );

  return fallbackUsers[0]?.id || null;
}

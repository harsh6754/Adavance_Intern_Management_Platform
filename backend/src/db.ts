import { Pool, PoolClient } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export async function query<T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  const result = await pool.query(text, params);
  return result.rows as T[];
}

export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Derive a stable integer lock key from a schema name so concurrent calls for
 * the same tenant schema are serialised by PostgreSQL advisory locks rather than
 * racing to CREATE the same type/table.
 */
function schemaLockKey(schema: string): number {
  let h = 0;
  for (let i = 0; i < schema.length; i++) {
    h = Math.imul(31, h) + schema.charCodeAt(i) | 0;
  }
  // pg_advisory_lock takes a signed int8 — keep it positive and within 32-bit range
  return Math.abs(h) % 2147483647;
}

/**
 * Run a DDL migration for a specific tenant schema with a PostgreSQL advisory
 * transaction lock so that concurrent login requests for the same tenant never
 * race to create the same type or table.
 */
async function withSchemaLock<T>(schema: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  const lockKey = schemaLockKey(schema);
  try {
    await client.query('BEGIN');
    // Acquires a session-level advisory lock scoped to this transaction.
    // Any other connection trying to acquire the same key will wait.
    await client.query('SELECT pg_advisory_xact_lock($1)', [lockKey]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function ensureTenantUserPermissions(
  schema: string,
  client: PoolClient | typeof pool = pool
): Promise<void> {
  if (client === pool) {
    await withSchemaLock(schema, (lockedClient) => ensureTenantUserPermissionsLocked(schema, lockedClient));
    return;
  }

  await client.query('SELECT pg_advisory_xact_lock($1)', [schemaLockKey(schema)]);
  await ensureTenantUserPermissionsLocked(schema, client as PoolClient);
}

async function ensureTenantUserPermissionsLocked(
  schema: string,
  client: PoolClient
): Promise<void> {
  await client.query(`CREATE TABLE IF NOT EXISTS public.platform_roles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), name VARCHAR(50) NOT NULL UNIQUE,
    description TEXT, permissions JSONB NOT NULL DEFAULT '[]',
    is_default BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
  )`);
  await client.query(
    `ALTER TABLE IF EXISTS "${schema}".users ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT '[]'`
  );
  await client.query(`
    CREATE TABLE IF NOT EXISTS "${schema}".roles (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(50) NOT NULL UNIQUE,
      description TEXT,
      permissions JSONB NOT NULL DEFAULT '[]',
      is_system BOOLEAN NOT NULL DEFAULT false,
      is_global BOOLEAN NOT NULL DEFAULT false,
      is_default BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".roles ADD COLUMN IF NOT EXISTS is_global BOOLEAN NOT NULL DEFAULT false`);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".roles ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT false`);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".users DROP CONSTRAINT IF EXISTS users_role_check`);
  await client.query(`
    INSERT INTO "${schema}".roles (name, description, is_system, is_global) VALUES
      ('CEO', 'Chief Executive Officer', true, true),
      ('CTO', 'Chief Technology Officer', true, true),
      ('CXO', 'Chief Experience Officer', true, true),
      ('EVP', 'Executive Vice President', true, true),
      ('SVP', 'Senior Vice President', true, true),
      ('VP', 'Vice President', true, true),
      ('SENIOR_DIRECTOR', 'Senior Director', true, true),
      ('DIRECTOR', 'Director', true, true),
      ('SENIOR_MANAGER', 'Senior Manager', true, true),
      ('PRIMARY_ADMIN', 'Company administrator', true, true),
      ('MANAGER', 'Manager', true, true),
      ('TEAM_LEAD', 'Team lead', true, true),
      ('SENIOR_ENGINEER', 'Senior Engineer', true, true),
      ('SENIOR_EMPLOYEE', 'Senior Employee', true, true),
      ('ENGINEER', 'Engineer', true, true),
      ('EMPLOYEE', 'Employee', true, true),
      ('INTERN', 'Intern', true, true)
    ON CONFLICT (name) DO NOTHING
  `);
  await client.query(`UPDATE "${schema}".roles SET is_system = true, is_global = true WHERE name IN ('CEO', 'CTO', 'CXO', 'EVP', 'SVP', 'VP', 'SENIOR_DIRECTOR', 'DIRECTOR', 'SENIOR_MANAGER', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD', 'SENIOR_ENGINEER', 'SENIOR_EMPLOYEE', 'ENGINEER', 'EMPLOYEE', 'INTERN')`);
  await client.query(`
    INSERT INTO "${schema}".roles (name, description, permissions, is_system, is_global, is_default)
    SELECT name, description, permissions, true, true, is_default FROM public.platform_roles
    ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, permissions = EXCLUDED.permissions, is_global = true, is_default = EXCLUDED.is_default
  `);
  await ensureTenantOrganizationCatalog(schema, client);
}

export async function ensureTenantOrganizationCatalog(
  schema: string,
  client: PoolClient | typeof pool = pool
): Promise<void> {
  await ensurePlatformOrganizationCatalog(client);

  await client.query(`ALTER TABLE IF EXISTS "${schema}".departments ADD COLUMN IF NOT EXISTS global_id UUID`);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".departments ADD COLUMN IF NOT EXISTS is_global BOOLEAN NOT NULL DEFAULT false`);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".departments ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true`);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".teams ADD COLUMN IF NOT EXISTS global_id UUID`);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".teams ADD COLUMN IF NOT EXISTS is_global BOOLEAN NOT NULL DEFAULT false`);
  await client.query(`ALTER TABLE IF EXISTS "${schema}".teams ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true`);
  await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS departments_global_id_uidx ON "${schema}".departments (global_id) WHERE global_id IS NOT NULL`);
  await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS teams_global_id_uidx ON "${schema}".teams (global_id) WHERE global_id IS NOT NULL`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS "${schema}".organization_catalog_sync (
      id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
      version BIGINT NOT NULL DEFAULT 0,
      synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const currentVersion = await client.query<{ version: string }>(
    'SELECT version::text AS version FROM public.platform_organization_catalog_state WHERE id = TRUE'
  );
  const tenantVersion = await client.query<{ version: string }>(
    `SELECT version::text AS version FROM "${schema}".organization_catalog_sync WHERE id = TRUE`
  );
  if (currentVersion.rows[0]?.version === tenantVersion.rows[0]?.version) return;

  await client.query(`
    INSERT INTO "${schema}".departments (global_id, name, description, is_global, is_active)
    SELECT id, name, description, true, is_active FROM public.platform_departments
    ON CONFLICT (global_id) WHERE global_id IS NOT NULL DO UPDATE
    SET name = EXCLUDED.name, description = EXCLUDED.description,
        is_global = true, is_active = EXCLUDED.is_active
  `);
  await client.query(`
    INSERT INTO "${schema}".teams (global_id, department_id, name, description, is_global, is_active)
    SELECT platform_team.id, tenant_department.id, platform_team.name, platform_team.description,
           true, platform_team.is_active AND tenant_department.is_active
    FROM public.platform_teams platform_team
    JOIN public.platform_departments platform_department ON platform_department.id = platform_team.department_id
    JOIN "${schema}".departments tenant_department ON tenant_department.global_id = platform_department.id
    ON CONFLICT (global_id) WHERE global_id IS NOT NULL DO UPDATE
    SET department_id = EXCLUDED.department_id, name = EXCLUDED.name,
        description = EXCLUDED.description, is_global = true, is_active = EXCLUDED.is_active
  `);
  await client.query(
    `INSERT INTO "${schema}".organization_catalog_sync (id, version, synced_at)
     VALUES (TRUE, $1, NOW())
     ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, synced_at = NOW()`,
    [currentVersion.rows[0]?.version || '1']
  );
}

export async function ensurePlatformOrganizationCatalog(client: PoolClient | typeof pool = pool): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.platform_departments (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(255) NOT NULL UNIQUE,
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.platform_teams (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      department_id UUID NOT NULL REFERENCES public.platform_departments(id),
      name VARCHAR(255) NOT NULL,
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (department_id, name)
    )
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.platform_organization_catalog_state (
      id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
      version BIGINT NOT NULL DEFAULT 1
    )
  `);
  await client.query(`INSERT INTO public.platform_organization_catalog_state (id, version) VALUES (TRUE, 1) ON CONFLICT (id) DO NOTHING`);

}

export async function ensureTenantSessionTables(schema: string): Promise<void> {
  await withSchemaLock(schema, async (client) => {
    // Extension must exist before uuid_generate_v4() can be used
    await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    await client.query(
      `CREATE TABLE IF NOT EXISTS "${schema}".online_sessions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(255) NOT NULL,
        description TEXT DEFAULT '',
        meeting_type VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
        start_time TIMESTAMPTZ NOT NULL,
        end_time TIMESTAMPTZ NOT NULL,
        duration_minutes INTEGER NOT NULL DEFAULT 0,
        host_user_id UUID NOT NULL,
        meeting_url TEXT NOT NULL,
        join_code VARCHAR(16),
        status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`
    );

    // Migrate: add columns that may not exist on older tables
    await client.query(`ALTER TABLE IF EXISTS "${schema}".online_sessions ADD COLUMN IF NOT EXISTS meeting_type VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'`);
    await client.query(`ALTER TABLE IF EXISTS "${schema}".online_sessions ADD COLUMN IF NOT EXISTS end_time TIMESTAMPTZ`);
    await client.query(`ALTER TABLE IF EXISTS "${schema}".online_sessions ADD COLUMN IF NOT EXISTS join_code VARCHAR(16)`);
    await client.query(`ALTER TABLE IF EXISTS "${schema}".online_sessions ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'`);

    // Back-fill end_time for rows created before this column existed
    await client.query(
      `UPDATE "${schema}".online_sessions
       SET end_time = start_time + (duration_minutes || ' minutes')::interval
       WHERE end_time IS NULL`
    );

    await client.query(
      `CREATE TABLE IF NOT EXISTS "${schema}".online_session_participants (
        session_id UUID NOT NULL,
        user_id UUID NOT NULL,
        invited_at TIMESTAMPTZ DEFAULT NOW(),
        joined_at TIMESTAMPTZ,
        PRIMARY KEY (session_id, user_id)
      )`
    );

    // Migrate: joined_at column
    await client.query(`ALTER TABLE IF EXISTS "${schema}".online_session_participants ADD COLUMN IF NOT EXISTS joined_at TIMESTAMPTZ`);
  });
}

export async function ensureTenantLeaveTables(
  schema: string,
  client: PoolClient | typeof pool = pool
): Promise<void> {
  if (client === pool) {
    await withSchemaLock(schema, (lockedClient) => ensureTenantLeaveTablesLocked(schema, lockedClient));
    return;
  }

  await client.query('SELECT pg_advisory_xact_lock($1)', [schemaLockKey(schema)]);
  await ensureTenantLeaveTablesLocked(schema, client as PoolClient);
}

async function ensureTenantLeaveTablesLocked(schema: string, client: PoolClient): Promise<void> {
  await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

  await client.query(
    `CREATE TABLE IF NOT EXISTS "${schema}".leave_requests (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL,
      leave_type VARCHAR(50),
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      reason TEXT,
      comments TEXT,
      attachment_url TEXT,
      total_days NUMERIC(6,2) DEFAULT 0,
      status VARCHAR(50) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
      reviewed_by UUID,
      decision_reason TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`
  );

  await client.query(
    `CREATE TABLE IF NOT EXISTS "${schema}".leave_types (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      code VARCHAR(50) NOT NULL UNIQUE,
      name VARCHAR(100) NOT NULL,
      description TEXT,
      default_allocation_days NUMERIC(6,2) DEFAULT 0,
      is_enabled BOOLEAN DEFAULT true,
      requires_attachment BOOLEAN DEFAULT false,
      allow_half_day BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`
  );

  await client.query(
    `CREATE TABLE IF NOT EXISTS "${schema}".leave_balances (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL,
      leave_type_id UUID NOT NULL,
      allocated_days NUMERIC(6,2) DEFAULT 0,
      approved_days NUMERIC(6,2) DEFAULT 0,
      pending_days NUMERIC(6,2) DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(user_id, leave_type_id)
    )`
  );

  await client.query(
    `ALTER TABLE IF EXISTS "${schema}".leave_requests
       ADD COLUMN IF NOT EXISTS leave_type VARCHAR(50),
       ADD COLUMN IF NOT EXISTS total_days NUMERIC(6,2) DEFAULT 0`
  );

  await client.query(
    `INSERT INTO "${schema}".leave_types (code, name, description, default_allocation_days, is_enabled)
     VALUES
       ('SICK',   'Sick Leave',      'Medical or illness-related leave', 10, true),
       ('CASUAL', 'Casual Leave',    'Personal or casual leave',          5, true),
       ('WFH',    'Work From Home',  'Remote work day allowance',        10, true),
       ('FLEXI',  'Flexi Leave',     'Flexible company-defined leave',    5, true),
       ('PAID',   'Paid Leave',      'Approved paid leave',              12, true)
     ON CONFLICT (code) DO NOTHING`
  );
}

export async function ensureCompanyVerificationTables(): Promise<void> {
  await pool.query(`
    ALTER TABLE public.companies
    ADD COLUMN IF NOT EXISTS registration_details JSONB NOT NULL DEFAULT '{}'::jsonb
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS company_documents (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      document_type VARCHAR(100) NOT NULL,
      document_name VARCHAR(255) NOT NULL,
      is_required BOOLEAN DEFAULT true,
      status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'REUPLOAD_REQUESTED')),
      current_version INTEGER NOT NULL DEFAULT 0,
      latest_file_name VARCHAR(255),
      latest_file_url TEXT,
      latest_mime_type VARCHAR(255),
      submitted_by VARCHAR(255),
      submitted_at TIMESTAMPTZ,
      reviewed_by UUID,
      reviewed_at TIMESTAMPTZ,
      review_notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(company_id, document_type)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS company_document_versions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      company_document_id UUID NOT NULL REFERENCES company_documents(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      file_name VARCHAR(255),
      file_url TEXT NOT NULL,
      mime_type VARCHAR(255),
      submitted_by VARCHAR(255),
      submitted_at TIMESTAMPTZ DEFAULT NOW(),
      reviewed_by UUID,
      reviewed_at TIMESTAMPTZ,
      review_status VARCHAR(30) DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'VERIFIED', 'REJECTED', 'REUPLOAD_REQUESTED')),
      review_notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(company_document_id, version_number)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_company_documents_company_id
    ON company_documents(company_id)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_company_document_versions_document_id
    ON company_document_versions(company_document_id)
  `);
}

export async function ensurePlatformCmsTables(): Promise<void> {
  await pool.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS landing_page_content (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      section_key VARCHAR(100) NOT NULL UNIQUE,
      section_name VARCHAR(255),
      content_value JSONB NOT NULL DEFAULT '{}',
      status VARCHAR(30) DEFAULT 'DRAFT',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS landing_page_features (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      title VARCHAR(255) NOT NULL,
      description TEXT,
      image_url TEXT,
      icon_name VARCHAR(100),
      order_index INTEGER DEFAULT 0,
      status VARCHAR(30) DEFAULT 'DRAFT',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS landing_page_media (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(255) NOT NULL,
      alt_text VARCHAR(255),
      file_url TEXT NOT NULL,
      mime_type VARCHAR(100),
      section_key VARCHAR(100),
      status VARCHAR(30) DEFAULT 'PUBLISHED',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

export function tenantTable(schema: string, table: string): string {
  return `"${schema}"."${table}"`;
}

export async function ensureTenantTaskAssignmentDashboardColumns(schema: string): Promise<void> {
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'ASSIGNED'`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`);
  await query(`UPDATE ${tenantTable(schema, 'tasks_assignees')} SET updated_at = assigned_at WHERE updated_at IS NULL`);
  await query(`ALTER TABLE IF EXISTS ${tenantTable(schema, 'tasks_assignees')} ALTER COLUMN updated_at SET DEFAULT NOW()`);
}

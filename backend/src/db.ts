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
      ('VP', 'Vice President', true, true),
      ('DIRECTOR', 'Director', true, true),
      ('PRIMARY_ADMIN', 'Company administrator', true, true),
      ('MANAGER', 'Manager', true, true),
      ('TEAM_LEAD', 'Team lead', true, true),
      ('INTERN', 'Intern', true, true)
    ON CONFLICT (name) DO NOTHING
  `);
  await client.query(`UPDATE "${schema}".roles SET is_system = true, is_global = true WHERE name IN ('VP', 'DIRECTOR', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD', 'INTERN')`);
  await client.query(`
    INSERT INTO "${schema}".roles (name, description, permissions, is_system, is_global, is_default)
    SELECT name, description, permissions, true, true, is_default FROM public.platform_roles
    ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, permissions = EXCLUDED.permissions, is_global = true, is_default = EXCLUDED.is_default
  `);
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

export async function ensureTenantLeaveTables(schema: string): Promise<void> {
  await withSchemaLock(schema, async (client) => {
    await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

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
      `ALTER TABLE IF EXISTS "${schema}".leave_requests ADD COLUMN IF NOT EXISTS total_days NUMERIC(6,2) DEFAULT 0`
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
  });
}

export async function ensureCompanyVerificationTables(): Promise<void> {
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

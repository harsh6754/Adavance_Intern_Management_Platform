import dotenv from 'dotenv';
import path from 'path';
import { pool } from '../src/db';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

async function run() {
  try {
    const companies = await pool.query('SELECT id, schema_name, company_code FROM companies');
    for (const row of companies.rows) {
      const schema = row.schema_name;
      const code = row.company_code;
      console.log(`Ensuring schema objects for ${schema}`);
      await pool.query('SELECT create_tenant_schema($1, $2)', [schema, code]);
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".users ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT '[]'`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT false`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks ADD COLUMN IF NOT EXISTS instructions TEXT`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks ADD COLUMN IF NOT EXISTS start_date TIMESTAMPTZ`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS assigned_by UUID`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ DEFAULT NOW()`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'ASSIGNED'`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS completion_status VARCHAR(30) DEFAULT 'NOT_COMPLETED'`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS review_status VARCHAR(30) DEFAULT 'PENDING'`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS submission_notes TEXT`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS review_feedback TEXT`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS reviewed_by UUID`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`
      );
      await pool.query(
        `ALTER TABLE IF EXISTS "${schema}".tasks_assignees ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()`
      );
      await pool.query(
        `CREATE TABLE IF NOT EXISTS "${schema}".task_submissions (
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
        )`
      );
      await pool.query(
        `CREATE TABLE IF NOT EXISTS "${schema}".submission_attachments (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          submission_id UUID NOT NULL,
          user_id UUID NOT NULL,
          file_name VARCHAR(255) NOT NULL,
          mime_type VARCHAR(255) NOT NULL,
          file_size_bytes INTEGER NOT NULL,
          file_type VARCHAR(20) DEFAULT 'DOCUMENT',
          file_data BYTEA NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )`
      );
      await pool.query(
        `CREATE TABLE IF NOT EXISTS "${schema}".task_attachments (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          task_id UUID NOT NULL,
          attachment_type VARCHAR(20) NOT NULL CHECK (attachment_type IN ('DOCUMENT', 'VIDEO')),
          file_name VARCHAR(255) NOT NULL,
          mime_type VARCHAR(255) NOT NULL,
          file_size_bytes INTEGER NOT NULL,
          uploaded_by UUID NOT NULL,
          file_data BYTEA NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )`
      );
      await pool.query(
        `CREATE TABLE IF NOT EXISTS "${schema}".online_sessions (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          title VARCHAR(255) NOT NULL,
          description TEXT,
          start_time TIMESTAMPTZ NOT NULL,
          duration_minutes INTEGER NOT NULL,
          host_user_id UUID NOT NULL,
          meeting_url TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )`
      );
      await pool.query(
        `CREATE TABLE IF NOT EXISTS "${schema}".online_session_participants (
          session_id UUID NOT NULL,
          user_id UUID NOT NULL,
          invited_at TIMESTAMPTZ DEFAULT NOW(),
          PRIMARY KEY (session_id, user_id)
        )`
      );
    }
    console.log('Tenant migration complete');
    process.exit(0);
  } catch (err) {
    console.error('Tenant migration failed', err);
    process.exit(1);
  }
}

run();

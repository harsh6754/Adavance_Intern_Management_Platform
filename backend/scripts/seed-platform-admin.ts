import dotenv from 'dotenv';
import path from 'path';
import { queryOne, pool, withTransaction } from '../src/db';
import { hashPassword } from '../src/utils/password';

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

async function run() {
  const domain = 'platform';
  const companyName = 'Platform Admin';
  const companyCode = 'PLATFORM';
  const schemaName = 'tenant_platform';
  const email = 'platform@admin.local';
  const password = process.env.PLATFORM_ADMIN_PASSWORD || 'Admin@12345';
  const employeeId = 'PLATFORM-EMP-00001';

  const existingCompany = await queryOne<{ id: string; schema_name: string; status: string }>(
    'SELECT id, schema_name, status FROM companies WHERE domain = $1 OR company_code = $2',
    [domain, companyCode]
  );

  const companyId = await withTransaction(async (client) => {
    let companyRow;
    if (existingCompany) {
      await client.query('UPDATE companies SET name = $1, company_code = $2, schema_name = $3, status = $4, updated_at = NOW() WHERE id = $5', [companyName, companyCode, schemaName, 'ACTIVE', existingCompany.id]);
      companyRow = { id: existingCompany.id, schema_name: schemaName };
    } else {
      const insertResult = await client.query(
        `INSERT INTO companies (name, domain, company_code, schema_name, email, status)
         VALUES ($1, $2, $3, $4, $5, 'ACTIVE') RETURNING id, schema_name`,
        [companyName, domain, companyCode, schemaName, email]
      );
      companyRow = insertResult.rows[0];
    }

    await client.query('SELECT create_tenant_schema($1, $2)', [schemaName, companyCode]);
    await client.query(
      `ALTER TABLE IF EXISTS "${schemaName}".users ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT '[]'`
    );

    const existingUser = await client.query(
      `SELECT id FROM "${schemaName}".users WHERE email = $1 OR employee_id = $2`,
      [email, employeeId]
    );

    await client.query(`ALTER TABLE "${schemaName}".users DROP CONSTRAINT IF EXISTS users_role_check`);
    await client.query(`ALTER TABLE "${schemaName}".users ADD CONSTRAINT users_role_check CHECK (role IN ('PLATFORM_ADMIN','SUPER_ADMIN','DIRECTOR','PRIMARY_ADMIN','MANAGER','TEAM_LEAD','INTERN'))`);

    if (existingUser.rowCount === 0) {
      const passwordHash = await hashPassword(password);
      await client.query(
        `INSERT INTO "${schemaName}".users (email, password_hash, first_name, last_name, role, employee_id, is_active, must_change_password)
         VALUES ($1, $2, $3, $4, 'PLATFORM_ADMIN', $5, true, false)`,
        [email, passwordHash, 'Platform', 'Admin', employeeId]
      );
    }

    return companyRow.id as string;
  });

  console.log(`Platform admin ready. Login at /${domain}/login`);
  console.log(`Email: ${email}`);
  console.log(`Password: ${password}`);
  console.log(`Company ID: ${companyId}`);
}

run().catch((err) => {
  console.error('Failed to seed platform admin:', err);
  process.exit(1);
});

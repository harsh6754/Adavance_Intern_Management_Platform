const dotenv = require('dotenv');
const { Pool } = require('pg');

dotenv.config();

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

(async () => {
  try {
    const companies = await pool.query('SELECT domain, schema_name FROM companies ORDER BY domain');
    console.log('companies:', companies.rows);
    for (const r of companies.rows) {
      const col = await pool.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 AND column_name=$3",
        [r.schema_name, 'users', 'permissions']
      );
      console.log(r.domain, r.schema_name, 'has permissions?', col.rows.length > 0);
    }
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();

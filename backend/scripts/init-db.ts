import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

function convertSemicolonToPostgresUri(conn: string): string | null {
  // Detect semicolon-based connection strings like
  // Server=localhost;Port=5432;Database=postgres;User Id=postgres;Password=pass
  if (!conn || conn.includes('://')) return null;
  const parts = conn.split(';').map((p) => p.trim()).filter(Boolean);
  const map: Record<string, string> = {};
  for (const p of parts) {
    const [k, ...rest] = p.split('=');
    if (!k || rest.length === 0) continue;
    const key = k.trim().toLowerCase();
    const value = rest.join('=').trim();
    map[key] = value;
  }

  const host = map['server'] || map['host'] || 'localhost';
  const port = map['port'] || '5432';
  const database = map['database'] || map['initial catalog'] || 'postgres';
  const user = map['user id'] || map['userid'] || map['user'] || map['username'] || '';
  const password = map['password'] || map['pwd'] || '';

  if (!user) return null;
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

async function run() {
  try {
    const raw = process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING || '';
    if (!raw) {
      console.error('DATABASE_URL is not set in environment (.env). Set it to your Postgres connection string.');
      process.exit(1);
    }

    const converted = convertSemicolonToPostgresUri(raw);
    if (converted) {
      process.env.DATABASE_URL = converted;
      console.log('Converted semicolon-style connection string to Postgres URI');
    }

    const { pool } = await import('../src/db');

    const sqlPath = path.resolve(__dirname, '..', 'init.sql');
    if (!fs.existsSync(sqlPath)) {
      console.error('init.sql not found at', sqlPath);
      process.exit(1);
    }

    const sql = fs.readFileSync(sqlPath, 'utf-8');
    console.log('Applying init.sql...');
    await pool.query(sql);
    console.log('Database initialized');
    process.exit(0);
  } catch (err) {
    console.error('Failed to initialize DB:', err);
    process.exit(1);
  }
}

run();

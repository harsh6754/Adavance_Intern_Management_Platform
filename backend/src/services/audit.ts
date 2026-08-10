import { PoolClient } from 'pg';
import { tenantTable } from '../db';

export async function logAudit(
  client: PoolClient | null,
  schema: string,
  data: {
    userId?: string;
    action: string;
    entityType?: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
    ipAddress?: string;
  }
): Promise<void> {
  const sql = `
    INSERT INTO ${tenantTable(schema, 'audit_logs')}
    (user_id, action, entity_type, entity_id, details, ip_address)
    VALUES ($1, $2, $3, $4, $5, $6)
  `;
  const params = [
    data.userId ?? null,
    data.action,
    data.entityType ?? null,
    data.entityId ?? null,
    data.details ? JSON.stringify(data.details) : null,
    data.ipAddress ?? null,
  ];

  if (client) {
    await client.query(sql, params);
  } else {
    const { pool } = await import('../db');
    await pool.query(sql, params);
  }
}

export async function createNotification(
  schema: string,
  userId: string | { id?: string } | null | undefined,
  title: string,
  message: string,
  type = 'INFO'
): Promise<void> {
  const resolvedUserId = typeof userId === 'object' && userId !== null && 'id' in userId
    ? userId.id
    : userId;

  if (!resolvedUserId) {
    return;
  }

  const { pool } = await import('../db');
  await pool.query(`CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'notifications')} (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT,
      type VARCHAR(50) DEFAULT 'INFO',
      is_read BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);

  await pool.query(
    `INSERT INTO ${tenantTable(schema, 'notifications')} (user_id, title, message, type)
     VALUES ($1, $2, $3, $4)`,
    [resolvedUserId, title, message, type]
  );
}

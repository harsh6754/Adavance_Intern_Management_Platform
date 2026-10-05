import dotenv from 'dotenv';
import { createServer } from 'http';
import app from './app';
import { pool, ensurePlatformCmsTables } from './db';
import { initSocketServer } from './socket';
import { closeRedis, connectRedis } from './redis';
import { ensureLoginAnalyticsTables } from './services/loginAnalytics';

dotenv.config();

const PORT = parseInt(process.env.PORT || '4000', 10);

async function waitForDb(retries = 10, delay = 2000) {
  for (let i = 0; i < retries; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.warn(`DB not ready, retrying in ${delay}ms (${i + 1}/${retries})`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw new Error('Unable to connect to database after retries');
}

async function start() {
  try {
    await waitForDb();
    console.log('PostgreSQL connected');

    await ensurePlatformCmsTables();
    console.log('Platform CMS tables are ready');
    await ensureLoginAnalyticsTables();
    console.log('Login analytics tables are ready');
    await connectRedis();

    const server = createServer(app);
    initSocketServer(server);

    server.listen(PORT, () => {
      console.log(`API server and socket server running on http://localhost:${PORT}`);
    });

    const shutdown = async () => {
      await closeRedis();
      await pool.end();
      server.close(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();

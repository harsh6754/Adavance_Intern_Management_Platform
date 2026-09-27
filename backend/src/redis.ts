import { createClient, RedisClientType } from 'redis';
import dotenv from 'dotenv';

dotenv.config();

const redisEnabled = process.env.REDIS_ENABLED !== 'false';
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379/0';

export const redisClient: RedisClientType = createClient({
  url: redisUrl,
  socket: {
    reconnectStrategy: (retries) => retries < 3 ? Math.min((retries + 1) * 200, 1000) : false,
  },
});

let redisAvailable = false;
let redisConnectionAttempted = false;
let redisErrorReported = false;

redisClient.on('error', (error) => {
  redisAvailable = false;
  if (!redisErrorReported) {
    redisErrorReported = true;
    console.warn('Redis unavailable; continuing without cache:', error.message);
  }
});

redisClient.on('ready', () => {
  redisAvailable = true;
  console.log('Redis connected');
});

redisClient.on('end', () => {
  redisAvailable = false;
});

export async function connectRedis(): Promise<void> {
  if (!redisEnabled || redisClient.isOpen || redisConnectionAttempted) return;
  redisConnectionAttempted = true;

  try {
    await redisClient.connect();
    await redisClient.ping();
    redisAvailable = true;
  } catch (error) {
    redisAvailable = false;
    console.warn('Redis is unavailable; continuing without cache:', error instanceof Error ? error.message : error);
  }
}

export function isRedisReady(): boolean {
  return redisEnabled && redisAvailable && redisClient.isReady;
}

export async function getRedisJson<T>(key: string): Promise<T | null> {
  if (!isRedisReady()) return null;
  try {
    const value = await redisClient.get(key);
    return value ? JSON.parse(value) as T : null;
  } catch (error) {
    console.warn(`Redis read failed for ${key}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

export async function setRedisJson(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  if (!isRedisReady()) return;
  try {
    await redisClient.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch (error) {
    console.warn(`Redis write failed for ${key}:`, error instanceof Error ? error.message : error);
  }
}

export async function getOrSetRedisJson<T>(
  key: string,
  loader: () => Promise<T>,
  ttlSeconds = 60
): Promise<T> {
  const cachedValue = await getRedisJson<T>(key);
  if (cachedValue !== null) return cachedValue;

  const value = await loader();
  await setRedisJson(key, value, ttlSeconds);
  return value;
}

export async function deleteRedisKey(key: string): Promise<void> {
  if (!isRedisReady()) return;
  try {
    await redisClient.del(key);
  } catch (error) {
    console.warn(`Redis delete failed for ${key}:`, error instanceof Error ? error.message : error);
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient.isOpen) {
    await redisClient.quit();
  }
  redisAvailable = false;
}

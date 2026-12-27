import { randomUUID } from 'crypto';
import { Request } from 'express';
import path from 'path';
import maxmind from 'maxmind';
import type { CityResponse, Reader } from 'maxmind';
import { pool, query, withTransaction } from '../db';
import { JwtPayload } from '../types';
import { emitLoginAnalyticsUpdate } from '../socket';

interface GeoInfo {
  country: string;
  state: string;
  district: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
}

const UNKNOWN_GEO: GeoInfo = {
  country: 'Unknown', state: 'Unknown', district: 'Unknown', city: 'Unknown', latitude: null, longitude: null,
};
let analyticsTablesReady: Promise<void> | null = null;
let geoDatabasePath: string | null = null;
let geoDatabaseReader: Promise<Reader<CityResponse> | null> | null = null;
let geoConfigurationWarningLogged = false;

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export interface LoginRecordInput {
  userId: string;
  userName: string;
  userEmail: string | null;
  companyId: string;
  role: string;
  module: string;
  sessionId: string;
  ipAddress: string | null;
  userAgent: string;
}

function isPublicIp(ipAddress: string | null): boolean {
  if (!ipAddress) return false;
  const ip = ipAddress.replace(/^::ffff:/, '');
  if (ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) return false;
  const parts = ip.split('.').map(Number);
  if (parts.length === 4 && parts.every(Number.isFinite)) {
    return !(parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
      && !(parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
      && !(parts[0] >= 224);
  }
  return ip.includes(':') && !ip.toLowerCase().startsWith('fc') && !ip.toLowerCase().startsWith('fd') && !ip.toLowerCase().startsWith('fe80');
}

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

async function lookupGeoFromApi(ipAddress: string): Promise<GeoInfo> {
  const endpointTemplate = process.env.GEOIP_API_URL;
  if (!endpointTemplate) return { ...UNKNOWN_GEO };
  const endpoint = endpointTemplate.replace('{ip}', encodeURIComponent(ipAddress!));
  if (!endpoint.startsWith('https://')) {
    console.warn('GEOIP_API_URL must use HTTPS; location lookup skipped');
    return { ...UNKNOWN_GEO };
  }
  try {
    const response = await fetch(endpoint, {
      headers: process.env.GEOIP_API_TOKEN ? { Authorization: `Bearer ${process.env.GEOIP_API_TOKEN}` } : undefined,
      signal: AbortSignal.timeout(1800),
    });
    if (!response.ok) return { ...UNKNOWN_GEO };
    const data = await response.json() as Record<string, unknown>;
    const latitude = Number(data.latitude ?? data.lat);
    const longitude = Number(data.longitude ?? data.lon ?? data.lng);
    return {
      country: firstString(data, ['country_name', 'country', 'countryName']) || 'Unknown',
      state: firstString(data, ['region', 'region_name', 'state', 'state_name', 'regionName']) || 'Unknown',
      district: firstString(data, ['district', 'county', 'subdivision']) || 'Unknown',
      city: firstString(data, ['city', 'city_name']) || 'Unknown',
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
    };
  } catch (error) {
    console.warn('GeoIP API lookup failed:', error instanceof Error ? error.message : 'Unknown error');
    return { ...UNKNOWN_GEO };
  }
}

async function getGeoDatabaseReader(databasePath: string): Promise<Reader<CityResponse> | null> {
  const resolvedPath = path.resolve(databasePath);
  if (geoDatabaseReader && geoDatabasePath === resolvedPath) return geoDatabaseReader;

  geoDatabasePath = resolvedPath;
  geoDatabaseReader = maxmind.open<CityResponse>(resolvedPath, {
    watchForUpdates: true,
    watchForUpdatesErrorHook: (error) => {
      console.error('MaxMind GeoIP database update could not be loaded:', error.message);
    },
  }).catch((error: unknown) => {
    console.error(
      `MaxMind GeoIP database could not be opened at ${resolvedPath}:`,
      error instanceof Error ? error.message : 'Unknown error'
    );
    return null;
  });
  return geoDatabaseReader;
}

async function lookupGeo(ipAddress: string | null): Promise<GeoInfo> {
  if (!isPublicIp(ipAddress)) return { ...UNKNOWN_GEO };

  const databasePath = process.env.GEOIP_DB_PATH?.trim();
  if (databasePath) {
    const reader = await getGeoDatabaseReader(databasePath);
    const location = reader?.get(ipAddress!);
    if (!location) return { ...UNKNOWN_GEO };

    const subdivisions = location.subdivisions || [];
    return {
      country: location.country?.names.en || location.registered_country?.names.en || 'Unknown',
      state: subdivisions[0]?.names.en || 'Unknown',
      district: subdivisions[1]?.names.en || 'Unknown',
      city: location.city?.names.en || 'Unknown',
      latitude: location.location?.latitude ?? null,
      longitude: location.location?.longitude ?? null,
    };
  }

  if (process.env.GEOIP_API_URL) return lookupGeoFromApi(ipAddress!);
  if (!geoConfigurationWarningLogged) {
    console.warn('GeoIP is not configured; set GEOIP_DB_PATH to a MaxMind GeoLite2 City database.');
    geoConfigurationWarningLogged = true;
  }
  return { ...UNKNOWN_GEO };
}

function userAgentDetails(userAgent: string) {
  const deviceType = /tablet|ipad/i.test(userAgent) ? 'Tablet' : /mobile|android|iphone/i.test(userAgent) ? 'Mobile' : 'Desktop';
  const browser = /Edg\//.test(userAgent) ? 'Edge'
    : /OPR\//.test(userAgent) ? 'Opera'
      : /Chrome\//.test(userAgent) ? 'Chrome'
        : /Firefox\//.test(userAgent) ? 'Firefox'
          : /Safari\//.test(userAgent) && !/Chrome\//.test(userAgent) ? 'Safari' : 'Unknown';
  const operatingSystem = /Windows/i.test(userAgent) ? 'Windows'
    : /Android/i.test(userAgent) ? 'Android'
      : /iPhone|iPad|iOS/i.test(userAgent) ? 'iOS'
        : /Mac OS X|Macintosh/i.test(userAgent) ? 'macOS'
          : /Linux/i.test(userAgent) ? 'Linux' : 'Unknown';
  return { deviceType, browser, operatingSystem };
}

export function requestIp(req: Request): string | null {
  const address = req.ip || req.socket.remoteAddress || '';
  return address && address !== '::' ? address.replace(/^::ffff:/, '') : null;
}

export async function recordSuccessfulLogin(input: LoginRecordInput): Promise<void> {
  await ensureLoginAnalyticsTables();
  const geo = await lookupGeo(input.ipAddress);
  const device = userAgentDetails(input.userAgent);
  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO public.user_sessions
         (session_id, user_id, company_id, user_role, application_module, login_time,
          last_activity_time, session_status, ip_address, country, state, district, city,
          latitude, longitude, device_type, browser, operating_system)
       VALUES ($1, $2, $3, $4, $5, NOW(), NOW(), 'ONLINE', $6, $7, $8, $9, $10,
               $11, $12, $13, $14, $15)`,
      [input.sessionId, input.userId, input.companyId, input.role, input.module, input.ipAddress,
        geo.country, geo.state, geo.district, geo.city, geo.latitude, geo.longitude,
        device.deviceType, device.browser, device.operatingSystem]
    );
    await client.query(
      `INSERT INTO public.login_activity
         (user_id, user_name, user_email, company_id, user_role, application_module, login_datetime, ip_address,
          country, state, district, city, latitude, longitude, device_type, browser,
          operating_system, session_id, login_status)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 'SUCCESS')`,
      [input.userId, input.userName, input.userEmail, input.companyId, input.role, input.module, input.ipAddress,
        geo.country, geo.state, geo.district, geo.city, geo.latitude, geo.longitude,
        device.deviceType, device.browser, device.operatingSystem, input.sessionId]
    );
  });
  emitLoginAnalyticsUpdate({ companyId: input.companyId, role: input.role, module: input.module, state: geo.state, city: geo.city });
}

export async function trackLogin(req: Request, user: { id: string; role: string; firstName: string; lastName: string; email?: string | null }, companyId: string): Promise<string | null> {
  const sessionId = randomUUID();
  const role = user.role.toUpperCase();
  const module = role === 'PLATFORM_ADMIN' ? 'PLATFORM_ADMIN'
    : ['SUPER_ADMIN', 'PRIMARY_ADMIN'].includes(role) ? 'COMPANY_ADMIN'
      : role === 'INTERN' ? 'INTERN' : 'EMPLOYEE';
  try {
    await recordSuccessfulLogin({
      userId: user.id,
      userName: `${user.firstName} ${user.lastName}`.trim(),
      userEmail: user.email || null,
      companyId,
      role,
      module,
      sessionId,
      ipAddress: requestIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
    });
    return sessionId;
  } catch (error) {
    console.error('Successful login could not be added to analytics:', error);
    return null;
  }
}

export async function ensureLoginAnalyticsTables(): Promise<void> {
  if (!analyticsTablesReady) {
    analyticsTablesReady = pool.query(`
    CREATE TABLE IF NOT EXISTS public.login_activity (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL,
      user_name VARCHAR(201) NOT NULL DEFAULT 'Unknown user',
      user_email VARCHAR(255),
      company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      user_role VARCHAR(50) NOT NULL,
      application_module VARCHAR(30) NOT NULL,
      login_datetime TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ip_address INET,
      country VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      state VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      district VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      city VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      device_type VARCHAR(30) NOT NULL DEFAULT 'Unknown',
      browser VARCHAR(60) NOT NULL DEFAULT 'Unknown',
      operating_system VARCHAR(60) NOT NULL DEFAULT 'Unknown',
      session_id UUID NOT NULL,
      login_status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(session_id)
    );
    ALTER TABLE public.login_activity ADD COLUMN IF NOT EXISTS user_name VARCHAR(201) NOT NULL DEFAULT 'Unknown user';
    ALTER TABLE public.login_activity ADD COLUMN IF NOT EXISTS user_email VARCHAR(255);
    CREATE INDEX IF NOT EXISTS login_activity_user_time_idx ON public.login_activity (user_id, login_datetime DESC);
    CREATE INDEX IF NOT EXISTS login_activity_company_time_idx ON public.login_activity (company_id, login_datetime DESC);
    CREATE INDEX IF NOT EXISTS login_activity_geo_idx ON public.login_activity (state, district, city);
    CREATE INDEX IF NOT EXISTS login_activity_module_role_idx ON public.login_activity (application_module, user_role, login_datetime DESC);
    CREATE TABLE IF NOT EXISTS public.user_sessions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      session_id UUID NOT NULL UNIQUE,
      user_id UUID NOT NULL,
      company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      user_role VARCHAR(50) NOT NULL,
      application_module VARCHAR(30) NOT NULL,
      login_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_activity_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      logout_time TIMESTAMPTZ,
      session_status VARCHAR(20) NOT NULL DEFAULT 'ONLINE',
      ip_address INET,
      country VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      state VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      district VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      city VARCHAR(120) NOT NULL DEFAULT 'Unknown',
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      device_type VARCHAR(30) NOT NULL DEFAULT 'Unknown',
      browser VARCHAR(60) NOT NULL DEFAULT 'Unknown',
      operating_system VARCHAR(60) NOT NULL DEFAULT 'Unknown'
    );
    CREATE INDEX IF NOT EXISTS user_sessions_online_idx ON public.user_sessions (last_activity_time DESC) WHERE session_status = 'ONLINE';
    CREATE INDEX IF NOT EXISTS user_sessions_company_idx ON public.user_sessions (company_id, login_time DESC);
    `).then(() => undefined).catch((error: unknown) => {
      analyticsTablesReady = null;
      throw error;
    });
  }
  await analyticsTablesReady;
}

export function schemaUsersTable(schema: string): string {
  return `${quoteIdentifier(schema)}."users"`;
}

export interface GeoFilter {
  from?: string;
  to?: string;
  role?: string;
  companyId?: string;
  module?: string;
  state?: string;
  district?: string;
  city?: string;
}

export function loginWhere(filter: GeoFilter, startIndex = 1): { sql: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const add = (column: string, value: string | undefined, operator = '=') => {
    if (!value) return;
    params.push(value);
    conditions.push(`${column} ${operator} $${startIndex + params.length - 1}`);
  };
  add('login_datetime', filter.from, '>=');
  add('login_datetime', filter.to, '<');
  add('user_role', filter.role);
  add('company_id', filter.companyId);
  add('application_module', filter.module);
  add('state', filter.state);
  add('district', filter.district);
  add('city', filter.city);
  return { sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}
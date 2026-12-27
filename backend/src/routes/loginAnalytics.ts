import { Router, Request, Response } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/auth';
import { requirePlatformAdmin } from '../middleware/rbac';
import { query, queryOne } from '../db';
import { ensureLoginAnalyticsTables, GeoFilter, loginWhere, schemaUsersTable } from '../services/loginAnalytics';

const router = Router();
const admin = Router();
const ONLINE_WINDOW = "NOW() - INTERVAL '2 minutes'";

interface RecentLoginRecord {
  id: string;
  user_id: string;
  user_name: string;
  user_email: string | null;
  company_id: string;
  company_name: string;
  schema_name: string;
  user_role: string;
  application_module: string;
  login_datetime: string;
  country: string;
  state: string;
  district: string;
  city: string;
  device_type: string;
  browser: string;
  operating_system: string;
}

const filterSchema = Joi.object({
  from: Joi.date().iso(),
  to: Joi.date().iso(),
  range: Joi.string().valid('today', 'yesterday', '7d', '30d', 'month', 'custom').default('7d'),
  role: Joi.string().max(50),
  companyId: Joi.string().guid(),
  module: Joi.string().valid('INTERN', 'EMPLOYEE', 'COMPANY_ADMIN', 'PLATFORM_ADMIN'),
  state: Joi.string().max(120),
  district: Joi.string().max(120),
  city: Joi.string().max(120),
});

function dateWindow(queryParams: Record<string, unknown>): { from: string; to: string } {
  const now = new Date();
  const start = new Date(now);
  const end = new Date(now);
  const range = String(queryParams.range || '7d');
  if (range === 'today') {
    start.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + 1);
    end.setHours(0, 0, 0, 0);
  } else if (range === 'yesterday') {
    start.setDate(start.getDate() - 1);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);
  } else if (range === '30d') {
    start.setDate(start.getDate() - 30);
  } else if (range === 'month') {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  } else if (range === 'custom') {
    if (queryParams.from instanceof Date) start.setTime(queryParams.from.getTime());
    else if (typeof queryParams.from === 'string') start.setTime(new Date(queryParams.from).getTime());
    if (queryParams.to instanceof Date) end.setTime(queryParams.to.getTime());
    else if (typeof queryParams.to === 'string') end.setTime(new Date(queryParams.to).getTime());
  } else {
    start.setDate(start.getDate() - 7);
  }
  return { from: start.toISOString(), to: end.toISOString() };
}

function getFilters(rawQuery: Record<string, unknown>): GeoFilter {
  const validated = filterSchema.validate(rawQuery, { abortEarly: true, convert: true });
  if (validated.error) throw Object.assign(new Error(validated.error.details[0].message), { statusCode: 400 });
  if (validated.value.range === 'custom' && (!validated.value.from || !validated.value.to)) {
    throw Object.assign(new Error('Custom ranges require both from and to dates'), { statusCode: 400 });
  }
  if (validated.value.from && validated.value.to && new Date(validated.value.from) >= new Date(validated.value.to)) {
    throw Object.assign(new Error('The end date must be after the start date'), { statusCode: 400 });
  }
  const window = dateWindow(validated.value);
  return {
    from: window.from,
    to: window.to,
    role: validated.value.role,
    companyId: validated.value.companyId,
    module: validated.value.module,
    state: validated.value.state,
    district: validated.value.district,
    city: validated.value.city,
  };
}

function whereFor(filters: GeoFilter, index = 1) {
  return loginWhere(filters, index);
}

function onlineScope(filters: GeoFilter, startIndex: number): { sql: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const add = (column: string, value: string | undefined) => {
    if (!value) return;
    params.push(value);
    conditions.push(`online.${column} = $${startIndex + params.length - 1}`);
  };
  add('company_id', filters.companyId);
  add('user_role', filters.role);
  add('application_module', filters.module);
  add('state', filters.state);
  add('district', filters.district);
  add('city', filters.city);
  return { sql: conditions.length ? ` AND ${conditions.join(' AND ')}` : '', params };
}

async function sendQuery(res: Response, operation: string, callback: () => Promise<void>) {
  try {
    await ensureLoginAnalyticsTables();
    await callback();
  } catch (error) {
    const statusCode = (error as { statusCode?: number })?.statusCode;
    if (statusCode === 400) {
      res.status(400).json({ error: (error as Error).message });
      return;
    }
    console.error(`${operation} failed:`, error);
    res.status(500).json({ error: `Failed to load ${operation}` });
  }
}

router.post('/heartbeat', authenticate, async (req: Request, res: Response) => {
  try {
    await ensureLoginAnalyticsTables();
    const sessionId = req.user?.sessionId;
    if (!sessionId) {
      res.status(204).end();
      return;
    }
    await query(
      `UPDATE public.user_sessions SET last_activity_time = NOW()
       WHERE session_id = $1 AND user_id = $2 AND company_id = $3
         AND session_status = 'ONLINE' AND logout_time IS NULL`,
      [sessionId, req.user!.userId, req.user!.companyId]
    );
    res.status(204).end();
  } catch (error) {
    console.error('Session heartbeat failed:', error);
    res.status(204).end();
  }
});

router.post('/logout', authenticate, async (req: Request, res: Response) => {
  try {
    await ensureLoginAnalyticsTables();
    const sessionId = req.user?.sessionId;
    if (sessionId) {
      await query(
        `UPDATE public.user_sessions SET session_status = 'OFFLINE', logout_time = NOW(), last_activity_time = NOW()
         WHERE session_id = $1 AND user_id = $2 AND company_id = $3 AND session_status = 'ONLINE'`,
        [sessionId, req.user!.userId, req.user!.companyId]
      );
    }
    res.status(204).end();
  } catch (error) {
    console.error('Session logout analytics update failed:', error);
    res.status(204).end();
  }
});

admin.use(authenticate, requirePlatformAdmin);

admin.get('/overview', async (req: Request, res: Response) => sendQuery(res, 'login overview', async () => {
  const filters = getFilters(req.query as Record<string, unknown>);
  const where = whereFor(filters);
  const companyQuery = filters.companyId
    ? await query<{ id: string; name: string; schema_name: string }>(
      `SELECT id, name, schema_name FROM public.companies WHERE status = 'ACTIVE' AND id = $1`, [filters.companyId]
    )
    : await query<{ id: string; name: string; schema_name: string }>(
      `SELECT id, name, schema_name FROM public.companies WHERE status = 'ACTIVE' ORDER BY name`
    );
  const companyTotals = await Promise.all(companyQuery.map(async (company) => {
    const userConditions: string[] = [];
    const userParams: unknown[] = [];
    if (filters.role) { userParams.push(filters.role); userConditions.push(`role = $${userParams.length}`); }
    if (filters.module === 'INTERN') userConditions.push(`role = 'INTERN'`);
    if (filters.module === 'COMPANY_ADMIN') userConditions.push(`role IN ('SUPER_ADMIN', 'PRIMARY_ADMIN')`);
    if (filters.module === 'PLATFORM_ADMIN') userConditions.push(`role = 'PLATFORM_ADMIN'`);
    if (filters.module === 'EMPLOYEE') userConditions.push(`role NOT IN ('INTERN', 'SUPER_ADMIN', 'PRIMARY_ADMIN', 'PLATFORM_ADMIN')`);
    const userWhere = userConditions.length ? `WHERE ${userConditions.join(' AND ')}` : '';
    const counts = await queryOne<{ total: string; active: string }>(
      `SELECT COUNT(*)::text AS total, COUNT(*) FILTER (WHERE is_active)::text AS active
       FROM ${schemaUsersTable(company.schema_name)} ${userWhere}`,
      userParams
    );
    const companyFilters = { ...filters, companyId: company.id };
    const companyWhere = whereFor(companyFilters);
    const loginCounts = await queryOne<{ sessions: string; unique_users: string }>(
      `SELECT COUNT(*)::text AS sessions, COUNT(DISTINCT user_id)::text AS unique_users
       FROM public.login_activity ${companyWhere.sql}`,
      companyWhere.params
    );
    const onlineParams: unknown[] = [company.id];
    const onlineConditions = [`company_id = $1`, `session_status = 'ONLINE'`, `logout_time IS NULL`, `last_activity_time >= ${ONLINE_WINDOW}`];
    if (filters.role) { onlineParams.push(filters.role); onlineConditions.push(`user_role = $${onlineParams.length}`); }
    if (filters.module) { onlineParams.push(filters.module); onlineConditions.push(`application_module = $${onlineParams.length}`); }
    const onlineCount = await queryOne<{ count: string }>(
      `SELECT COUNT(DISTINCT user_id)::text AS count FROM public.user_sessions WHERE ${onlineConditions.join(' AND ')}`,
      onlineParams
    );
    return {
      companyId: company.id,
      companyName: company.name,
      registeredUsers: Number(counts?.total || 0),
      activeUsers: Number(counts?.active || 0),
      loginSessions: Number(loginCounts?.sessions || 0),
      loginUsers: Number(loginCounts?.unique_users || 0),
      onlineUsers: Number(onlineCount?.count || 0),
    };
  }));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const todayWhere = whereFor({ ...filters, from: today.toISOString(), to: tomorrow.toISOString() });
  const onlineWhere = whereFor({
    role: filters.role, companyId: filters.companyId, module: filters.module,
    state: filters.state, district: filters.district, city: filters.city,
  });
  const online = await query<{ sessions: string; users: string }>(
    `SELECT COUNT(*)::text AS sessions, COUNT(DISTINCT user_id)::text AS users
     FROM public.user_sessions ${onlineWhere.sql ? `${onlineWhere.sql.replace(/login_datetime/g, 'login_time')} AND` : 'WHERE'}
     session_status = 'ONLINE' AND logout_time IS NULL AND last_activity_time >= ${ONLINE_WINDOW}`,
    onlineWhere.params
  );
  const [activity, todayActivity, newLogins, regions] = await Promise.all([
    query<{ sessions: string; unique_users: string }>(
      `SELECT COUNT(*)::text AS sessions, COUNT(DISTINCT user_id)::text AS unique_users
       FROM public.login_activity ${where.sql}`, where.params
    ),
    query<{ sessions: string; unique_users: string }>(
      `SELECT COUNT(*)::text AS sessions, COUNT(DISTINCT user_id)::text AS unique_users
       FROM public.login_activity ${todayWhere.sql}`, todayWhere.params
    ),
    queryOne<{ count: string }>(
      `SELECT COUNT(DISTINCT activity.user_id)::text AS count
       FROM public.login_activity activity
       ${where.sql ? `${where.sql} AND` : 'WHERE'} activity.login_datetime >= CURRENT_DATE
         AND NOT EXISTS (SELECT 1 FROM public.login_activity earlier
                         WHERE earlier.user_id = activity.user_id AND earlier.login_datetime < activity.login_datetime)`,
      where.params
    ),
    queryOne<{ cities: string; states: string }>(
      `SELECT COUNT(DISTINCT NULLIF(city, 'Unknown'))::text AS cities,
              COUNT(DISTINCT NULLIF(state, 'Unknown'))::text AS states
       FROM public.login_activity ${where.sql}`, where.params
    ),
  ]);

  const [roles, modules, recentRows, topCities] = await Promise.all([
    query(`SELECT user_role AS role, COUNT(DISTINCT user_id)::int AS unique_users, COUNT(*)::int AS sessions
           FROM public.login_activity ${where.sql} GROUP BY user_role ORDER BY sessions DESC`, where.params),
    query(`SELECT application_module AS module, COUNT(DISTINCT user_id)::int AS unique_users, COUNT(*)::int AS sessions
           FROM public.login_activity ${where.sql} GROUP BY application_module ORDER BY sessions DESC`, where.params),
    query<RecentLoginRecord>(`SELECT activity.id, activity.user_id, activity.user_name, activity.user_email, activity.company_id,
                  company.name AS company_name, company.schema_name,
                  activity.user_role, activity.application_module, activity.login_datetime,
                  activity.country, activity.state, activity.district, activity.city,
                  activity.device_type, activity.browser, activity.operating_system
           FROM public.login_activity activity JOIN public.companies company ON company.id = activity.company_id
           ${where.sql} ORDER BY activity.login_datetime DESC LIMIT 25`, where.params),
            query(`SELECT city, state, COUNT(*)::int AS sessions, COUNT(DISTINCT user_id)::int AS unique_users
              FROM public.login_activity ${where.sql} AND city <> 'Unknown'
              GROUP BY city, state ORDER BY sessions DESC LIMIT 10`, where.params),
  ]);
  const unresolvedUsers = new Map<string, { schemaName: string; companyId: string; userIds: Set<string> }>();
  for (const login of recentRows) {
    const hasName = login.user_name.trim() && login.user_name.toLowerCase() !== 'unknown user';
    const hasEmail = login.user_email?.trim();
    if (hasName && hasEmail) continue;
    const group = unresolvedUsers.get(login.company_id) || {
      schemaName: login.schema_name,
      companyId: login.company_id,
      userIds: new Set<string>(),
    };
    group.userIds.add(login.user_id);
    unresolvedUsers.set(login.company_id, group);
  }

  const userDirectoryEntries = await Promise.all([...unresolvedUsers.values()].map(async (group) => {
    const users = await query<{ id: string; first_name: string; last_name: string; email: string | null }>(
      `SELECT id, first_name, last_name, email
       FROM ${schemaUsersTable(group.schemaName)}
       WHERE id = ANY($1::uuid[])`,
      [[...group.userIds]]
    );
    return users.map((user) => ({ ...user, companyId: group.companyId }));
  }));
  const userDirectory = new Map(
    userDirectoryEntries.flat().map((user) => [`${user.companyId}:${user.id}`, user])
  );
  const recent = recentRows.map((login) => {
    const { schema_name: _schemaName, ...visibleLogin } = login;
    const user = userDirectory.get(`${login.company_id}:${login.user_id}`);
    const resolvedName = [user?.first_name, user?.last_name].filter((part) => part?.trim()).join(' ');
    return {
      ...visibleLogin,
      user_name: login.user_name.trim() && login.user_name.toLowerCase() !== 'unknown user'
        ? login.user_name
        : resolvedName || login.user_email || 'Unknown user',
      user_email: login.user_email || user?.email || null,
    };
  });
  res.json({
    filters: { from: filters.from, to: filters.to },
    totals: {
      registeredUsers: companyTotals.reduce((total, company) => total + company.registeredUsers, 0),
      activeUsers: companyTotals.reduce((total, company) => total + company.activeUsers, 0),
      uniqueLoggedInToday: Number(todayActivity[0]?.unique_users || 0),
      totalSessionsToday: Number(todayActivity[0]?.sessions || 0),
      uniqueLoggedInRange: Number(activity[0]?.unique_users || 0),
      totalSessions: Number(activity[0]?.sessions || 0),
      onlineUsers: Number(online[0]?.users || 0), onlineSessions: Number(online[0]?.sessions || 0),
      newUsersLoggedIn: Number(newLogins?.count || 0), uniqueCities: Number(regions?.cities || 0), uniqueStates: Number(regions?.states || 0),
    },
    companies: companyTotals.sort((a, b) => b.registeredUsers - a.registeredUsers),
    roles,
    modules,
    recent,
    topCities,
  });
}));

admin.get('/geo/country', async (req: Request, res: Response) => sendQuery(res, 'country login statistics', async () => {
  const filters = getFilters(req.query as Record<string, unknown>);
  const where = whereFor(filters);
  const countries = await query(
    `SELECT country, COUNT(*)::int AS sessions, COUNT(DISTINCT user_id)::int AS unique_users,
            COUNT(DISTINCT state) FILTER (WHERE state <> 'Unknown')::int AS states,
            COUNT(DISTINCT city) FILTER (WHERE city <> 'Unknown')::int AS cities
    FROM public.login_activity ${where.sql} GROUP BY country ORDER BY sessions DESC`, where.params
  );
  res.json(countries);
}));

admin.get('/geo/states', async (req: Request, res: Response) => sendQuery(res, 'state login statistics', async () => {
  const filters = getFilters(req.query as Record<string, unknown>);
  const where = whereFor(filters);
  const onlineFilters = onlineScope(filters, where.params.length + 1);
  const states = await query(
    `SELECT activity.state, COUNT(*)::int AS sessions,
            COUNT(DISTINCT activity.user_id)::int AS unique_users,
            COUNT(DISTINCT activity.city) FILTER (WHERE activity.city <> 'Unknown')::int AS cities,
            COUNT(DISTINCT activity.district) FILTER (WHERE activity.district <> 'Unknown')::int AS districts,
            (SELECT COUNT(DISTINCT online.user_id)::int FROM public.user_sessions online
             WHERE online.state = activity.state AND online.session_status = 'ONLINE'
               AND online.logout_time IS NULL AND online.last_activity_time >= ${ONLINE_WINDOW}${onlineFilters.sql}) AS online_users
     FROM public.login_activity activity ${where.sql}
    GROUP BY activity.state ORDER BY sessions DESC`, [...where.params, ...onlineFilters.params]
  );
  res.json(states);
}));

admin.get('/geo/states/:state/districts', async (req: Request, res: Response) => sendQuery(res, 'district login statistics', async () => {
  const filters = getFilters({ ...req.query, state: req.params.state } as Record<string, unknown>);
  const where = whereFor(filters);
  const onlineParams: unknown[] = [];
  const onlineConditions = ['online.state = activity.state', 'online.district = activity.district', `online.session_status = 'ONLINE'`, 'online.logout_time IS NULL', `online.last_activity_time >= ${ONLINE_WINDOW}`];
  if (filters.companyId) { onlineParams.push(filters.companyId); onlineConditions.push(`online.company_id = $${where.params.length + onlineParams.length}`); }
  if (filters.role) { onlineParams.push(filters.role); onlineConditions.push(`online.user_role = $${where.params.length + onlineParams.length}`); }
  if (filters.module) { onlineParams.push(filters.module); onlineConditions.push(`online.application_module = $${where.params.length + onlineParams.length}`); }
  const districts = await query(
    `SELECT district, COUNT(*)::int AS sessions, COUNT(DISTINCT user_id)::int AS unique_users,
            COUNT(DISTINCT city) FILTER (WHERE city <> 'Unknown')::int AS cities,
            (SELECT COUNT(DISTINCT online.user_id)::int FROM public.user_sessions online
             WHERE ${onlineConditions.join(' AND ')}) AS online_users
    FROM public.login_activity activity ${where.sql}
     GROUP BY district, state ORDER BY sessions DESC`, [...where.params, ...onlineParams]
  );
  res.json(districts);
}));

admin.get('/geo/states/:state/cities', async (req: Request, res: Response) => sendQuery(res, 'state city login statistics', async () => {
  const filters = getFilters({ ...req.query, state: req.params.state } as Record<string, unknown>);
  const where = whereFor(filters);
  const onlineParams: unknown[] = [];
  const onlineConditions = [
    'online.city = activity.city', 'online.district = activity.district', 'online.state = activity.state',
    `online.session_status = 'ONLINE'`, 'online.logout_time IS NULL', `online.last_activity_time >= ${ONLINE_WINDOW}`,
  ];
  if (filters.companyId) { onlineParams.push(filters.companyId); onlineConditions.push(`online.company_id = $${where.params.length + onlineParams.length}`); }
  if (filters.role) { onlineParams.push(filters.role); onlineConditions.push(`online.user_role = $${where.params.length + onlineParams.length}`); }
  if (filters.module) { onlineParams.push(filters.module); onlineConditions.push(`online.application_module = $${where.params.length + onlineParams.length}`); }
  const cities = await query(
    `SELECT city, state, district, COUNT(*)::int AS sessions,
            COUNT(DISTINCT user_id)::int AS unique_users, MAX(login_datetime) AS most_recent_login,
            AVG(latitude) AS latitude, AVG(longitude) AS longitude,
            (SELECT COUNT(DISTINCT online.user_id)::int FROM public.user_sessions online
             WHERE ${onlineConditions.join(' AND ')}) AS online_users
     FROM public.login_activity activity ${where.sql}
     GROUP BY city, state, district ORDER BY sessions DESC LIMIT 100`, [...where.params, ...onlineParams]
  );
  res.json(cities);
}));

admin.get('/geo/districts/:district/cities', async (req: Request, res: Response) => sendQuery(res, 'city login statistics', async () => {
  const filters = getFilters({ ...req.query, district: req.params.district } as Record<string, unknown>);
  const where = whereFor(filters);
  const onlineParams: unknown[] = [];
  const onlineConditions = [
    'online.city = activity.city', 'online.district = activity.district', 'online.state = activity.state',
    `online.session_status = 'ONLINE'`, 'online.logout_time IS NULL', `online.last_activity_time >= ${ONLINE_WINDOW}`,
  ];
  if (filters.companyId) { onlineParams.push(filters.companyId); onlineConditions.push(`online.company_id = $${where.params.length + onlineParams.length}`); }
  if (filters.role) { onlineParams.push(filters.role); onlineConditions.push(`online.user_role = $${where.params.length + onlineParams.length}`); }
  if (filters.module) { onlineParams.push(filters.module); onlineConditions.push(`online.application_module = $${where.params.length + onlineParams.length}`); }
  const cities = await query(
        `SELECT city, state, district, COUNT(*)::int AS sessions,
            COUNT(DISTINCT user_id)::int AS unique_users, MAX(login_datetime) AS most_recent_login,
          AVG(latitude) AS latitude, AVG(longitude) AS longitude,
            (SELECT COUNT(DISTINCT online.user_id)::int FROM public.user_sessions online
             WHERE ${onlineConditions.join(' AND ')}) AS online_users
     FROM public.login_activity activity ${where.sql}
         GROUP BY city, state, district ORDER BY sessions DESC`,
    [...where.params, ...onlineParams]
  );
  res.json(cities);
}));

admin.get('/geo/cities/:city', async (req: Request, res: Response) => sendQuery(res, 'city detail', async () => {
  const filters = getFilters({ ...req.query, city: req.params.city } as Record<string, unknown>);
  const where = whereFor(filters);
  const onlineFilters = onlineScope(filters, where.params.length + 1);
  const city = await queryOne(
    `SELECT country, state, district, city, COUNT(*)::int AS sessions,
            COUNT(DISTINCT user_id)::int AS unique_users, MAX(login_datetime) AS most_recent_login,
            COUNT(DISTINCT company_id)::int AS companies,
            (SELECT COUNT(DISTINCT online.user_id)::int FROM public.user_sessions online
             WHERE online.city = activity.city AND online.state = activity.state AND online.district = activity.district
               AND online.session_status = 'ONLINE' AND online.logout_time IS NULL
               AND online.last_activity_time >= ${ONLINE_WINDOW}${onlineFilters.sql}) AS online_users
     FROM public.login_activity activity ${where.sql}
     GROUP BY country, state, district, city`, where.params
      .concat(onlineFilters.params)
  );
  res.json(city || null);
}));

admin.get('/login-activity', async (req: Request, res: Response) => sendQuery(res, 'login activity', async () => {
  const filters = getFilters(req.query as Record<string, unknown>);
  const where = whereFor(filters);
  const { limit = '100', offset = '0', includeIp = 'false' } = req.query as Record<string, string>;
  const pageSize = Math.min(500, Math.max(1, Number(limit) || 100));
  const pageOffset = Math.max(0, Number(offset) || 0);
  const ipProjection = includeIp === 'true' && process.env.LOGIN_ANALYTICS_ALLOW_IP_VIEW === 'true'
    ? ', activity.ip_address::text AS ip_address' : '';
  const activity = await query(
    `SELECT activity.id, activity.user_id, company.name AS company_name,
            activity.user_role, activity.application_module, activity.login_datetime,
            activity.country, activity.state, activity.district, activity.city,
            activity.latitude, activity.longitude, activity.device_type, activity.browser,
            activity.operating_system${ipProjection}
     FROM public.login_activity activity JOIN public.companies company ON company.id = activity.company_id
     ${where.sql} ORDER BY activity.login_datetime DESC LIMIT $${where.params.length + 1} OFFSET $${where.params.length + 2}`,
    [...where.params, pageSize, pageOffset]
  );
  res.json(activity);
}));

admin.get('/online-users', async (req: Request, res: Response) => sendQuery(res, 'online users', async () => {
  const filters = getFilters(req.query as Record<string, unknown>);
  const onlineWhere = whereFor({
    role: filters.role, companyId: filters.companyId, module: filters.module,
    state: filters.state, district: filters.district, city: filters.city,
  });
  const onlineSql = onlineWhere.sql.replace(/\b(company_id|user_role|application_module|state|district|city)\b/g, 'session.$1');
  const users = await query(
    `SELECT DISTINCT ON (session.user_id, session.company_id)
            session.user_id, company.name AS company_name, session.user_role,
            session.application_module, session.login_time, session.last_activity_time,
            session.country, session.state, session.district, session.city,
            session.device_type, session.browser
     FROM public.user_sessions session
     JOIN public.companies company ON company.id = session.company_id
     ${onlineSql ? `${onlineSql} AND` : 'WHERE'} session.session_status = 'ONLINE' AND session.logout_time IS NULL
       AND session.last_activity_time >= ${ONLINE_WINDOW}
     ORDER BY session.user_id, session.company_id, session.last_activity_time DESC`,
    onlineWhere.params
  );
  res.json(users);
}));

admin.get('/company/:companyId', async (req: Request, res: Response) => sendQuery(res, 'company login statistics', async () => {
  const company = await queryOne<{ id: string; name: string; schema_name: string }>(
    `SELECT id, name, schema_name FROM public.companies WHERE id = $1`, [req.params.companyId]
  );
  if (!company) { res.status(404).json({ error: 'Company not found' }); return; }
  const users = await queryOne<{ total: string; active: string }>(
    `SELECT COUNT(*)::text AS total, COUNT(*) FILTER (WHERE is_active)::text AS active
     FROM ${schemaUsersTable(company.schema_name)}`
  );
  const logins = await query(
    `SELECT application_module, user_role, COUNT(*)::int AS sessions,
            COUNT(DISTINCT user_id)::int AS unique_users
     FROM public.login_activity WHERE company_id = $1 AND login_datetime >= CURRENT_DATE
     GROUP BY application_module, user_role ORDER BY sessions DESC`, [company.id]
  );
  res.json({ companyId: company.id, companyName: company.name, registeredUsers: Number(users?.total || 0), activeUsers: Number(users?.active || 0), logins });
}));

admin.get('/roles', async (_req: Request, res: Response) => sendQuery(res, 'role login statistics', async () => {
  const roles = await query(
    `SELECT user_role AS role, COUNT(*)::int AS sessions,
            COUNT(DISTINCT user_id)::int AS unique_users,
            COUNT(DISTINCT company_id)::int AS companies
     FROM public.login_activity WHERE login_datetime >= CURRENT_DATE
     GROUP BY user_role ORDER BY sessions DESC`
  );
  res.json(roles);
}));

router.use('/admin', admin);

export default router;
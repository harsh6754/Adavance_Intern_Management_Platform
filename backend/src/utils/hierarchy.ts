import { ensureTenantUserPermissions, query, queryOne, tenantTable, withTransaction } from '../db';
import { JwtPayload } from '../types';

export interface ReportingAssignment {
  reportsToUserId?: string | null;
  vpUserId?: string | null;
  directorUserId?: string | null;
  managerUserId?: string | null;
  teamLeadUserId?: string | null;
}

export interface RoleHierarchyEntry {
  name: string;
  level: number;
  departmentRequired: boolean;
  teamRequired: boolean;
  reportsToRequired: boolean;
}

export interface RoleHierarchySettings {
  roles: RoleHierarchyEntry[];
  isCompanyDefault: boolean;
}

export interface SavedRoleHierarchy {
  id: string;
  name: string;
  roles: RoleHierarchyEntry[];
  isDefault: boolean;
}

export class RoleHierarchyValidationError extends Error {}

const ADMIN_ROLES = new Set(['PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN']);

export async function ensureCompanyHierarchyAccessRequests(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS public.company_hierarchy_access_requests (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      requester_id UUID NOT NULL,
      requester_name VARCHAR(255) NOT NULL,
      requester_email VARCHAR(255) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      reviewed_by UUID,
      reviewed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS company_hierarchy_one_pending_request
    ON public.company_hierarchy_access_requests (company_id)
    WHERE status = 'PENDING'
  `);
}

function normalizeRoleName(role: string): string {
  return role.toUpperCase().replace(/[ -]/g, '_');
}

export function roleLevel(role: string): number | null {
  const normalizedRole = normalizeRoleName(role);
  if (normalizedRole === 'INTERN') return 1;
  if (['EMPLOYEE', 'ENGINEER', 'SOFTWARE_ENGINEER'].includes(normalizedRole)) return 2;
  if (['SENIOR_EMPLOYEE', 'SENIOR_ENGINEER', 'SENIOR_SOFTWARE_ENGINEER'].includes(normalizedRole)) return 3;
  if (normalizedRole === 'TEAM_LEAD') return 4;
  if (normalizedRole === 'MANAGER') return 5;
  if (normalizedRole === 'SENIOR_MANAGER') return 6;
  if (normalizedRole === 'DIRECTOR') return 7;
  if (normalizedRole === 'SENIOR_DIRECTOR') return 8;
  if (normalizedRole === 'VP') return 9;
  if (['SVP', 'EVP'].includes(normalizedRole)) return 10;
  if (['CTO', 'CXO'].includes(normalizedRole)) return 11;
  if (normalizedRole === 'CEO') return 12;
  return null;
}

export function roleRequirements(role: string): { department: boolean; team: boolean; reportsTo: boolean } {
  const normalizedRole = normalizeRoleName(role);
  const level = roleLevel(normalizedRole);
  return {
    department: level !== null && level <= 9,
    team: level !== null && level <= 3,
    reportsTo: normalizedRole !== 'CEO' && !['SVP', 'EVP'].includes(normalizedRole) && level !== null && level < 12,
  };
}

function defaultRoleHierarchy(roleNames: string[]): RoleHierarchyEntry[] {
  const hierarchy = [...new Set(roleNames.map(normalizeRoleName))]
    .filter((name) => !ADMIN_ROLES.has(name))
    .sort((a, b) => {
      const aLevel = roleLevel(a) ?? 2;
      const bLevel = roleLevel(b) ?? 2;
      return aLevel - bLevel || a.localeCompare(b);
    })
    .map((name, index) => {
      const level = roleLevel(name) ?? 2;
      const requirements = roleLevel(name) === null
        ? { department: true, team: true, reportsTo: true }
        : roleRequirements(name);
      return {
        name,
        level: index + 1,
        departmentRequired: requirements.department,
        teamRequired: requirements.team,
        reportsToRequired: requirements.reportsTo,
      };
    });
  const mostSeniorRole = hierarchy[hierarchy.length - 1];
  if (mostSeniorRole) mostSeniorRole.reportsToRequired = false;
  return hierarchy;
}

function parseRoleHierarchy(value: unknown): RoleHierarchyEntry[] {
  if (typeof value === 'string') {
    return parseRoleHierarchy(JSON.parse(value) as unknown);
  }
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return [];
    const candidate = entry as Partial<RoleHierarchyEntry>;
    if (
      typeof candidate.name !== 'string'
      || typeof candidate.departmentRequired !== 'boolean'
      || typeof candidate.teamRequired !== 'boolean'
      || typeof candidate.reportsToRequired !== 'boolean'
    ) return [];
    return [{
      name: normalizeRoleName(candidate.name),
      level: 0,
      departmentRequired: candidate.departmentRequired,
      teamRequired: candidate.teamRequired,
      reportsToRequired: candidate.reportsToRequired,
    }];
  });
}

function mergeRoleHierarchy(configured: unknown, roleNames: string[]): RoleHierarchyEntry[] {
  const defaults = defaultRoleHierarchy(roleNames);
  const allowedNames = new Set(defaults.map((entry) => entry.name));
  const seen = new Set<string>();
  const ordered = parseRoleHierarchy(configured).filter((entry) => {
    if (!allowedNames.has(entry.name) || seen.has(entry.name)) return false;
    seen.add(entry.name);
    return true;
  });

  for (const missing of defaults) {
    if (seen.has(missing.name)) continue;
    const defaultLevel = roleLevel(missing.name) ?? 2;
    const insertAt = ordered.findIndex((entry) => (roleLevel(entry.name) ?? 2) > defaultLevel);
    if (insertAt === -1) ordered.push(missing);
    else ordered.splice(insertAt, 0, missing);
    seen.add(missing.name);
  }

  return ordered.map((entry, index) => ({ ...entry, level: index + 1 }));
}

let platformRoleHierarchyMigration: Promise<void> | null = null;

export function ensurePlatformRoleHierarchy(): Promise<void> {
  if (platformRoleHierarchyMigration) return platformRoleHierarchyMigration;
  const migration = migratePlatformRoleHierarchy().catch((error: unknown) => {
    platformRoleHierarchyMigration = null;
    throw error;
  });
  platformRoleHierarchyMigration = migration;
  return migration;
}

async function migratePlatformRoleHierarchy(): Promise<void> {
  await query(`
    ALTER TABLE public.companies
    ADD COLUMN IF NOT EXISTS allow_company_role_hierarchy BOOLEAN NOT NULL DEFAULT FALSE
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS public.platform_role_hierarchy (
      id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
      roles JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_by UUID,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS public.platform_role_hierarchies (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(80) NOT NULL UNIQUE,
      roles JSONB NOT NULL,
      is_default BOOLEAN NOT NULL DEFAULT FALSE,
      created_by UUID,
      updated_by UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS platform_role_hierarchies_name_ci ON public.platform_role_hierarchies (LOWER(name))`);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS platform_role_hierarchies_one_default ON public.platform_role_hierarchies (is_default) WHERE is_default = TRUE`);
  const roles = await query<{ name: string }>('SELECT name FROM public.platform_roles ORDER BY name');
  const existing = await queryOne<{ roles: unknown }>(
    'SELECT roles FROM public.platform_role_hierarchy WHERE id = TRUE'
  );
  const saved = await queryOne<{ id: string }>('SELECT id FROM public.platform_role_hierarchies LIMIT 1');
  if (!saved) {
    const defaultRoles = existing?.roles ?? defaultRoleHierarchy(roles.map((role) => role.name));
    await query(
      `INSERT INTO public.platform_role_hierarchies (name, roles, is_default)
       VALUES ('Platform default', $1::jsonb, TRUE)
       ON CONFLICT (name) DO NOTHING`,
      [JSON.stringify(defaultRoles)]
    );
  }
  if (!existing) {
    await query(
      'INSERT INTO public.platform_role_hierarchy (id, roles) VALUES (TRUE, $1::jsonb) ON CONFLICT (id) DO NOTHING',
      [JSON.stringify(defaultRoleHierarchy(roles.map((role) => role.name)))]
    );
  }
}

async function ensureCompanyRoleHierarchyTable(schema: string): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'role_hierarchy_settings')} (
      id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
      roles JSONB NOT NULL,
      is_default BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by UUID,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'role_hierarchies')} (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(80) NOT NULL UNIQUE,
      roles JSONB NOT NULL,
      is_default BOOLEAN NOT NULL DEFAULT FALSE,
      created_by UUID,
      updated_by UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS role_hierarchies_name_ci ON ${tenantTable(schema, 'role_hierarchies')} (LOWER(name))`);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS role_hierarchies_one_default ON ${tenantTable(schema, 'role_hierarchies')} (is_default) WHERE is_default = TRUE`);
  const [legacy, saved] = await Promise.all([
    queryOne<{ roles: unknown; is_default: boolean; updated_by: string | null }>(
      `SELECT roles, is_default, updated_by FROM ${tenantTable(schema, 'role_hierarchy_settings')} WHERE id = TRUE`
    ),
    queryOne<{ id: string }>(`SELECT id FROM ${tenantTable(schema, 'role_hierarchies')} LIMIT 1`),
  ]);
  if (legacy && !saved) {
    await query(
      `INSERT INTO ${tenantTable(schema, 'role_hierarchies')} (name, roles, is_default, created_by, updated_by)
       VALUES ('Company default', $1::jsonb, $2, $3, $3)
       ON CONFLICT (name) DO NOTHING`,
      [JSON.stringify(legacy.roles), legacy.is_default, legacy.updated_by]
    );
  }
}

export async function getPlatformRoleHierarchy(): Promise<RoleHierarchyEntry[]> {
  await ensurePlatformRoleHierarchy();
  const [config, roleRows] = await Promise.all([
    queryOne<{ roles: unknown }>('SELECT roles FROM public.platform_role_hierarchies WHERE is_default = TRUE ORDER BY created_at LIMIT 1'),
    query<{ name: string }>('SELECT name FROM public.platform_roles ORDER BY name'),
  ]);
  return mergeRoleHierarchy(config?.roles, roleRows.map((role) => role.name));
}

export async function getPlatformRoleHierarchies(): Promise<SavedRoleHierarchy[]> {
  await ensurePlatformRoleHierarchy();
  const roleRows = await query<{ name: string }>('SELECT name FROM public.platform_roles ORDER BY name');
  const rows = await query<{ id: string; name: string; roles: unknown; is_default: boolean }>(
    'SELECT id, name, roles, is_default FROM public.platform_role_hierarchies ORDER BY is_default DESC, name'
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    roles: mergeRoleHierarchy(row.roles, roleRows.map((role) => role.name)),
    isDefault: row.is_default,
  }));
}

export async function getEffectiveRoleHierarchy(schema: string): Promise<RoleHierarchySettings> {
  await ensurePlatformRoleHierarchy();
  await ensureCompanyRoleHierarchyTable(schema);
  const [globalRoles, localConfig, roleRows] = await Promise.all([
    getPlatformRoleHierarchy(),
    queryOne<{ roles: unknown; is_default: boolean }>(
      `SELECT roles, is_default FROM ${tenantTable(schema, 'role_hierarchies')} WHERE is_default = TRUE ORDER BY created_at LIMIT 1`
    ),
    query<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} ORDER BY name`),
  ]);
  const localIsDefault = localConfig?.is_default === true;
  const roleNames = roleRows.map((role) => role.name);
  return {
    roles: mergeRoleHierarchy(localIsDefault ? localConfig?.roles : globalRoles, roleNames),
    isCompanyDefault: localIsDefault,
  };
}

export async function getCompanyRoleHierarchies(schema: string): Promise<SavedRoleHierarchy[]> {
  await ensurePlatformRoleHierarchy();
  await ensureCompanyRoleHierarchyTable(schema);
  const roleRows = await query<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} ORDER BY name`);
  const rows = await query<{ id: string; name: string; roles: unknown; is_default: boolean }>(
    `SELECT id, name, roles, is_default FROM ${tenantTable(schema, 'role_hierarchies')} ORDER BY is_default DESC, name`
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    roles: mergeRoleHierarchy(row.roles, roleRows.map((role) => role.name)),
    isDefault: row.is_default,
  }));
}

export async function getRoleHierarchyRank(schema: string, role: string): Promise<number | null> {
  const normalized = normalizeRoleName(role);
  const entry = (await getEffectiveRoleHierarchy(schema)).roles.find((item) => item.name === normalized);
  return entry?.level ?? null;
}

export async function getRoleHierarchyRequirements(
  schema: string,
  role: string
): Promise<{ department: boolean; team: boolean; reportsTo: boolean }> {
  const normalized = normalizeRoleName(role);
  const entry = (await getEffectiveRoleHierarchy(schema)).roles.find((item) => item.name === normalized);
  return {
    department: entry?.departmentRequired ?? false,
    team: entry?.teamRequired ?? false,
    reportsTo: entry?.reportsToRequired ?? false,
  };
}

function validateRoleHierarchyInput(value: unknown, roleNames: string[]): RoleHierarchyEntry[] {
  if (!Array.isArray(value)) throw new RoleHierarchyValidationError('Role hierarchy must be a list.');
  const allowedNames = new Set(defaultRoleHierarchy(roleNames).map((entry) => entry.name));
  const seen = new Set<string>();
  const result = value.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw new RoleHierarchyValidationError('Each hierarchy entry must be an object.');
    const candidate = item as Partial<RoleHierarchyEntry>;
    if (typeof candidate.name !== 'string') throw new RoleHierarchyValidationError('Each hierarchy entry needs a role name.');
    const name = normalizeRoleName(candidate.name);
    if (!allowedNames.has(name)) throw new RoleHierarchyValidationError(`Unknown role in hierarchy: ${name}.`);
    if (ADMIN_ROLES.has(name)) throw new RoleHierarchyValidationError(`${name} is an administrative role and cannot be placed in the reporting hierarchy.`);
    if (seen.has(name)) throw new RoleHierarchyValidationError(`Role ${name} appears more than once in the hierarchy.`);
    if (
      typeof candidate.departmentRequired !== 'boolean'
      || typeof candidate.teamRequired !== 'boolean'
      || typeof candidate.reportsToRequired !== 'boolean'
    ) throw new RoleHierarchyValidationError(`Role ${name} must define department, team, and reporting requirements.`);
    seen.add(name);
    return {
      name,
      level: 0,
      departmentRequired: candidate.departmentRequired,
      teamRequired: candidate.teamRequired,
      reportsToRequired: candidate.reportsToRequired,
    };
  });
  const hierarchy = mergeRoleHierarchy(result, roleNames);
  const mostSeniorRole = hierarchy[hierarchy.length - 1];
  if (mostSeniorRole?.reportsToRequired) {
    throw new RoleHierarchyValidationError('The most senior role cannot require a reporting manager.');
  }
  if (hierarchy.some((entry) => entry.teamRequired && !entry.departmentRequired)) {
    throw new RoleHierarchyValidationError('A role that requires a team must also require a department.');
  }
  return hierarchy;
}

async function validateReportingLines(schema: string, roles: RoleHierarchyEntry[]): Promise<void> {
  const rows = await query<{ employee_role: string; manager_role: string }>(
    `SELECT employee.role AS employee_role, manager.role AS manager_role
     FROM ${tenantTable(schema, 'users')} employee
     JOIN ${tenantTable(schema, 'users')} manager ON manager.id = employee.reports_to_user_id
     WHERE employee.is_active = TRUE AND manager.is_active = TRUE`
  );
  const levels = new Map(roles.map((entry) => [entry.name, entry.level]));
  for (const row of rows) {
    const employeeRole = normalizeRoleName(row.employee_role);
    if (ADMIN_ROLES.has(employeeRole)) continue;
    const managerRole = normalizeRoleName(row.manager_role);
    const employeeLevel = levels.get(employeeRole);
    const managerLevel = ADMIN_ROLES.has(managerRole) ? Number.MAX_SAFE_INTEGER : levels.get(managerRole);
    if (employeeLevel === undefined || managerLevel === undefined || managerLevel <= employeeLevel) {
      throw new RoleHierarchyValidationError(
        `This order would make an existing reporting line invalid for ${row.employee_role} reporting to ${row.manager_role}. Reassign the affected employee before saving.`
      );
    }
  }
}

async function validatePlatformDefaultHierarchy(roles: RoleHierarchyEntry[]): Promise<void> {
  const companies = await query<{ schema_name: string }>(
    `SELECT schema_name FROM public.companies WHERE domain != 'platform'`
  );
  for (const company of companies) {
    await ensureTenantUserPermissions(company.schema_name);
    await ensureCompanyRoleHierarchyTable(company.schema_name);
    const localDefault = await queryOne<{ id: string }>(
      `SELECT id FROM ${tenantTable(company.schema_name, 'role_hierarchies')} WHERE is_default = TRUE LIMIT 1`
    );
    if (localDefault) continue;
    const tenantRoles = await query<{ name: string }>(
      `SELECT name FROM ${tenantTable(company.schema_name, 'roles')} ORDER BY name`
    );
    await validateReportingLines(
      company.schema_name,
      mergeRoleHierarchy(roles, tenantRoles.map((role) => role.name))
    );
  }
}

export async function savePlatformRoleHierarchy(value: unknown, updatedBy: string): Promise<RoleHierarchyEntry[]> {
  await ensurePlatformRoleHierarchy();
  const roleRows = await query<{ name: string }>('SELECT name FROM public.platform_roles ORDER BY name');
  const roles = validateRoleHierarchyInput(value, roleRows.map((role) => role.name));
  await validatePlatformDefaultHierarchy(roles);
  await query(
    `INSERT INTO public.platform_role_hierarchy (id, roles, updated_by, updated_at)
     VALUES (TRUE, $1::jsonb, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET roles = EXCLUDED.roles, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [JSON.stringify(roles), updatedBy]
  );
  await query(
    `UPDATE public.platform_role_hierarchies
     SET roles = $1::jsonb, updated_by = $2, updated_at = NOW()
     WHERE is_default = TRUE`,
    [JSON.stringify(roles), updatedBy]
  );
  return roles;
}

function validateHierarchyName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length < 2 || name.length > 80) {
    throw new RoleHierarchyValidationError('Hierarchy name must be between 2 and 80 characters.');
  }
  return name;
}

export async function savePlatformRoleHierarchyNamed(
  nameValue: unknown,
  value: unknown,
  updatedBy: string
): Promise<SavedRoleHierarchy> {
  await ensurePlatformRoleHierarchy();
  const name = validateHierarchyName(nameValue);
  const roleRows = await query<{ name: string }>('SELECT name FROM public.platform_roles ORDER BY name');
  const roles = validateRoleHierarchyInput(value, roleRows.map((role) => role.name));
  const saved = await queryOne<{ id: string; name: string; roles: unknown; is_default: boolean }>(
    `INSERT INTO public.platform_role_hierarchies (name, roles, created_by, updated_by)
     VALUES ($1, $2::jsonb, $3, $3)
     RETURNING id, name, roles, is_default`,
    [name, JSON.stringify(roles), updatedBy]
  );
  if (!saved) throw new Error('Failed to save platform hierarchy.');
  return { id: saved.id, name: saved.name, roles, isDefault: saved.is_default };
}

export async function updatePlatformRoleHierarchyNamed(
  id: string,
  value: unknown,
  updatedBy: string
): Promise<SavedRoleHierarchy> {
  await ensurePlatformRoleHierarchy();
  const existing = await queryOne<{ name: string; is_default: boolean }>(
    'SELECT name, is_default FROM public.platform_role_hierarchies WHERE id = $1',
    [id]
  );
  if (!existing) throw new RoleHierarchyValidationError('Saved platform hierarchy not found.');
  const roleRows = await query<{ name: string }>('SELECT name FROM public.platform_roles ORDER BY name');
  const roles = validateRoleHierarchyInput(value, roleRows.map((role) => role.name));
  if (existing.is_default) await validatePlatformDefaultHierarchy(roles);
  const updated = await queryOne<{ id: string; name: string; is_default: boolean }>(
    `UPDATE public.platform_role_hierarchies
     SET roles = $1::jsonb, updated_by = $2, updated_at = NOW()
     WHERE id = $3 RETURNING id, name, is_default`,
    [JSON.stringify(roles), updatedBy, id]
  );
  if (!updated) throw new RoleHierarchyValidationError('Saved platform hierarchy not found.');
  if (updated.is_default) {
    await query(
      `UPDATE public.platform_role_hierarchy SET roles = $1::jsonb, updated_by = $2, updated_at = NOW()
       WHERE id = TRUE`,
      [JSON.stringify(roles), updatedBy]
    );
  }
  return { id: updated.id, name: updated.name, roles, isDefault: updated.is_default };
}

export async function setPlatformRoleHierarchyDefault(id: string, updatedBy: string): Promise<SavedRoleHierarchy> {
  await ensurePlatformRoleHierarchy();
  const selected = await queryOne<{ id: string; name: string; roles: unknown }>(
    'SELECT id, name, roles FROM public.platform_role_hierarchies WHERE id = $1',
    [id]
  );
  if (!selected) throw new RoleHierarchyValidationError('Saved platform hierarchy not found.');
  const roleRows = await query<{ name: string }>('SELECT name FROM public.platform_roles ORDER BY name');
  const roles = validateRoleHierarchyInput(selected.roles, roleRows.map((role) => role.name));
  await validatePlatformDefaultHierarchy(roles);
  await withHierarchyDefaultTransaction('public.platform_role_hierarchies', id, updatedBy);
  await query(
    `INSERT INTO public.platform_role_hierarchy (id, roles, updated_by, updated_at)
     VALUES (TRUE, $1::jsonb, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET roles = EXCLUDED.roles, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [JSON.stringify(roles), updatedBy]
  );
  return { id, name: selected.name, roles, isDefault: true };
}

async function withHierarchyDefaultTransaction(table: string, id: string, updatedBy: string): Promise<void> {
  if (table !== 'public.platform_role_hierarchies') {
    throw new Error('Unsupported hierarchy scope.');
  }
  await withTransaction(async (client) => {
    await client.query(`UPDATE ${table} SET is_default = FALSE, updated_at = NOW() WHERE is_default = TRUE`);
    const updated = await client.query(
      `UPDATE ${table} SET is_default = TRUE, updated_by = $2, updated_at = NOW() WHERE id = $1 RETURNING id`,
      [id, updatedBy]
    );
    if (!updated.rowCount) throw new RoleHierarchyValidationError('Saved platform hierarchy not found.');
  });
}

export async function saveCompanyRoleHierarchy(
  schema: string,
  value: unknown,
  updatedBy: string
): Promise<RoleHierarchyEntry[]> {
  await ensureCompanyRoleHierarchyTable(schema);
  const roleRows = await query<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} ORDER BY name`);
  const roles = validateRoleHierarchyInput(value, roleRows.map((role) => role.name));
  await validateReportingLines(schema, roles);
  const savedHierarchies = tenantTable(schema, 'role_hierarchies');
  const legacySettings = tenantTable(schema, 'role_hierarchy_settings');
  await withTransaction(async (client) => {
    const activeDefault = await client.query<{ id: string }>(
      `SELECT id FROM ${savedHierarchies} WHERE is_default = TRUE LIMIT 1`
    );
    if (activeDefault.rows[0]) {
      await client.query(
        `UPDATE ${savedHierarchies} SET roles = $1::jsonb, updated_by = $2, updated_at = NOW() WHERE id = $3`,
        [JSON.stringify(roles), updatedBy, activeDefault.rows[0].id]
      );
    } else {
      await client.query(
        `INSERT INTO ${savedHierarchies} (name, roles, is_default, created_by, updated_by)
         VALUES ('Company default', $1::jsonb, TRUE, $2, $2)`,
        [JSON.stringify(roles), updatedBy]
      );
    }
    await client.query(
      `INSERT INTO ${legacySettings} (id, roles, is_default, updated_by, updated_at)
       VALUES (TRUE, $1::jsonb, TRUE, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET roles = EXCLUDED.roles, is_default = TRUE, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(roles), updatedBy]
    );
  });
  return roles;
}

export async function saveCompanyRoleHierarchyNamed(
  schema: string,
  nameValue: unknown,
  value: unknown,
  updatedBy: string
): Promise<SavedRoleHierarchy> {
  await ensureCompanyRoleHierarchyTable(schema);
  const name = validateHierarchyName(nameValue);
  const roleRows = await query<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} ORDER BY name`);
  const roles = validateRoleHierarchyInput(value, roleRows.map((role) => role.name));
  const saved = await queryOne<{ id: string; name: string; is_default: boolean }>(
    `INSERT INTO ${tenantTable(schema, 'role_hierarchies')} (name, roles, created_by, updated_by)
     VALUES ($1, $2::jsonb, $3, $3)
     RETURNING id, name, is_default`,
    [name, JSON.stringify(roles), updatedBy]
  );
  if (!saved) throw new Error('Failed to save company hierarchy.');
  return { id: saved.id, name: saved.name, roles, isDefault: saved.is_default };
}

export async function updateCompanyRoleHierarchyNamed(
  schema: string,
  id: string,
  value: unknown,
  updatedBy: string
): Promise<SavedRoleHierarchy> {
  await ensureCompanyRoleHierarchyTable(schema);
  const existing = await queryOne<{ name: string; is_default: boolean }>(
    `SELECT name, is_default FROM ${tenantTable(schema, 'role_hierarchies')} WHERE id = $1`,
    [id]
  );
  if (!existing) throw new RoleHierarchyValidationError('Saved company hierarchy not found.');
  const roleRows = await query<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} ORDER BY name`);
  const roles = validateRoleHierarchyInput(value, roleRows.map((role) => role.name));
  if (existing.is_default) await validateReportingLines(schema, roles);
  const updated = await queryOne<{ id: string; name: string; is_default: boolean }>(
    `UPDATE ${tenantTable(schema, 'role_hierarchies')}
     SET roles = $1::jsonb, updated_by = $2, updated_at = NOW()
     WHERE id = $3 RETURNING id, name, is_default`,
    [JSON.stringify(roles), updatedBy, id]
  );
  if (!updated) throw new RoleHierarchyValidationError('Saved company hierarchy not found.');
  if (updated.is_default) {
    await query(
      `INSERT INTO ${tenantTable(schema, 'role_hierarchy_settings')} (id, roles, is_default, updated_by, updated_at)
       VALUES (TRUE, $1::jsonb, TRUE, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET roles = EXCLUDED.roles, is_default = TRUE, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(roles), updatedBy]
    );
  }
  return { id: updated.id, name: updated.name, roles, isDefault: updated.is_default };
}

export async function setCompanyRoleHierarchyDefault(
  schema: string,
  id: string,
  updatedBy: string
): Promise<SavedRoleHierarchy> {
  await ensureCompanyRoleHierarchyTable(schema);
  const selected = await queryOne<{ id: string; name: string; roles: unknown }>(
    `SELECT id, name, roles FROM ${tenantTable(schema, 'role_hierarchies')} WHERE id = $1`,
    [id]
  );
  if (!selected) throw new RoleHierarchyValidationError('Saved company hierarchy not found.');
  const roleRows = await query<{ name: string }>(`SELECT name FROM ${tenantTable(schema, 'roles')} ORDER BY name`);
  const roles = validateRoleHierarchyInput(selected.roles, roleRows.map((role) => role.name));
  await validateReportingLines(schema, roles);
  const savedHierarchies = tenantTable(schema, 'role_hierarchies');
  const legacySettings = tenantTable(schema, 'role_hierarchy_settings');
  await withTransaction(async (client) => {
    await client.query(`UPDATE ${savedHierarchies} SET is_default = FALSE, updated_at = NOW() WHERE is_default = TRUE`);
    const updated = await client.query(
      `UPDATE ${savedHierarchies} SET is_default = TRUE, updated_by = $2, updated_at = NOW() WHERE id = $1 RETURNING id`,
      [id, updatedBy]
    );
    if (!updated.rowCount) throw new RoleHierarchyValidationError('Saved company hierarchy not found.');
    await client.query(
      `INSERT INTO ${legacySettings} (id, roles, is_default, updated_by, updated_at)
       VALUES (TRUE, $1::jsonb, TRUE, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET roles = EXCLUDED.roles, is_default = TRUE, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(roles), updatedBy]
    );
  });
  return { id, name: selected.name, roles, isDefault: true };
}

export async function clearCompanyRoleHierarchy(schema: string): Promise<void> {
  await ensureCompanyRoleHierarchyTable(schema);
  await query(`DELETE FROM ${tenantTable(schema, 'role_hierarchies')}`);
  await query(`DELETE FROM ${tenantTable(schema, 'role_hierarchy_settings')} WHERE id = TRUE`);
}

const reportingHierarchyMigrations = new Map<string, Promise<void>>();

export function ensureReportingHierarchy(schema: string): Promise<void> {
  const existingMigration = reportingHierarchyMigrations.get(schema);
  if (existingMigration) return existingMigration;
  const migration = migrateReportingHierarchy(schema).catch((error: unknown) => {
    reportingHierarchyMigrations.delete(schema);
    throw error;
  });
  reportingHierarchyMigrations.set(schema, migration);
  return migration;
}

async function migrateReportingHierarchy(schema: string): Promise<void> {
  const users = tenantTable(schema, 'users');
  await query(`ALTER TABLE ${users} ADD COLUMN IF NOT EXISTS reports_to_user_id UUID`);
  await query(`CREATE INDEX IF NOT EXISTS users_reports_to_idx ON ${users} (reports_to_user_id)`);
  const constraint = await queryOne<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_reports_to_fk' AND conrelid = $1::regclass) AS exists`,
    [users]
  );
  if (!constraint?.exists) {
    await query(`ALTER TABLE ${users} ADD CONSTRAINT users_reports_to_fk FOREIGN KEY (reports_to_user_id) REFERENCES ${users}(id) ON DELETE SET NULL`);
  }

  await ensureReportingTable(schema);
  await ensureEmployeeReportingTable(schema);
  await query(
    `UPDATE ${users} u SET reports_to_user_id = COALESCE(r.team_lead_user_id, r.manager_user_id, r.director_user_id, r.vp_user_id)
     FROM ${tenantTable(schema, 'intern_reporting_assignments')} r
     WHERE r.intern_user_id = u.id AND u.reports_to_user_id IS NULL
       AND COALESCE(r.team_lead_user_id, r.manager_user_id, r.director_user_id, r.vp_user_id) IS NOT NULL`
  );
  await query(
    `UPDATE ${users} u SET reports_to_user_id = COALESCE(r.director_user_id, r.vp_user_id)
     FROM ${tenantTable(schema, 'employee_reporting_assignments')} r
     WHERE r.employee_user_id = u.id AND u.reports_to_user_id IS NULL
       AND COALESCE(r.director_user_id, r.vp_user_id) IS NOT NULL`
  );
}

async function ensureReportingTable(schema: string): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'intern_reporting_assignments')} (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      intern_user_id UUID NOT NULL UNIQUE,
      vp_user_id UUID,
      director_user_id UUID,
      manager_user_id UUID,
      team_lead_user_id UUID,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

export async function getInternReportingAssignment(schema: string, internUserId: string): Promise<ReportingAssignment> {
  await ensureReportingHierarchy(schema);
  await ensureReportingTable(schema);
  const row = await queryOne<ReportingAssignment & { id: string }>(
    `SELECT u.reports_to_user_id AS "reportsToUserId",
            assignment.vp_user_id AS "vpUserId", assignment.director_user_id AS "directorUserId",
            assignment.manager_user_id AS "managerUserId", assignment.team_lead_user_id AS "teamLeadUserId"
     FROM ${tenantTable(schema, 'users')} u
     LEFT JOIN ${tenantTable(schema, 'intern_reporting_assignments')} assignment ON assignment.intern_user_id = u.id
     WHERE u.id = $1`,
    [internUserId]
  );
  return row || {};
}

async function ensureEmployeeReportingTable(schema: string): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS ${tenantTable(schema, 'employee_reporting_assignments')} (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      employee_user_id UUID NOT NULL UNIQUE,
      vp_user_id UUID,
      director_user_id UUID,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

export async function saveReportingLine(schema: string, userId: string, reportsToUserId: string | null): Promise<void> {
  await ensureReportingHierarchy(schema);
  await query(`UPDATE ${tenantTable(schema, 'users')} SET reports_to_user_id = $1, updated_at = NOW() WHERE id = $2`, [reportsToUserId, userId]);
}

function canApproveLeaveUser(role: string, permissions?: string[] | null): boolean {
  const normalizedRole = (role || '').toUpperCase();
  if (['DIRECTOR', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'VP', 'SVP', 'EVP', 'CTO', 'CXO', 'CEO'].includes(normalizedRole)) {
    return true;
  }
  return Array.isArray(permissions)
    && (permissions.includes('APPROVE_INTERN_LEAVE') || permissions.includes('APPROVE_LEAVE'));
}

export async function getVisibleInternUserIds(schema: string, user: JwtPayload): Promise<string[]> {
  await ensureReportingHierarchy(schema);
  await ensureReportingTable(schema);
  const role = (user.role || '').toUpperCase();

  if (role === 'INTERN') {
    return [user.userId];
  }

  if (role === 'PRIMARY_ADMIN' || role === 'SUPER_ADMIN' || role === 'PLATFORM_ADMIN') {
    const rows = await query<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'users')} WHERE role = 'INTERN' AND is_active = true`
    );
    return rows.map((row) => row.id);
  }

  if (await getRoleHierarchyRank(schema, role) !== null) {
    const rows = await query<{ id: string }>(
      `WITH RECURSIVE reports AS (
         SELECT id FROM ${tenantTable(schema, 'users')} WHERE reports_to_user_id = $1
         UNION
         SELECT u.id FROM ${tenantTable(schema, 'users')} u JOIN reports r ON u.reports_to_user_id = r.id
       )
       SELECT id FROM reports WHERE id IN (SELECT user_id FROM ${tenantTable(schema, 'interns')})`,
      [user.userId]
    );
    return rows.map((row) => row.id);
  }

  if (Array.isArray(user.permissions) && user.permissions.includes('VIEW_INTERN_ATTENDANCE')) {
    const rows = await query<{ id: string }>(
      `SELECT id FROM ${tenantTable(schema, 'users')} WHERE role = 'INTERN' AND is_active = true`
    );
    return rows.map((row) => row.id);
  }

  return [];
}

export async function resolveLeaveApprover(schema: string, internUserId: string): Promise<string | null> {
  await ensureReportingHierarchy(schema);
  await ensureReportingTable(schema);
  const approvers = await query<{ id: string; role: string; permissions: string[] | null }>(
    `WITH RECURSIVE managers AS (
       SELECT u.id, u.reports_to_user_id, 1 AS depth, ARRAY[u.id] AS visited
       FROM ${tenantTable(schema, 'users')} u WHERE u.id = $1
       UNION ALL
       SELECT manager.id, manager.reports_to_user_id, reports.depth + 1, reports.visited || manager.id
       FROM managers reports JOIN ${tenantTable(schema, 'users')} manager ON manager.id = reports.reports_to_user_id
       WHERE NOT manager.id = ANY(reports.visited)
     )
     SELECT u.id, u.role, u.permissions FROM managers m
     JOIN ${tenantTable(schema, 'users')} u ON u.id = m.id
     WHERE m.depth > 1 AND u.is_active = true ORDER BY m.depth`
    , [internUserId]
  );
  for (const approver of approvers) {
    if (canApproveLeaveUser(approver.role, approver.permissions)) return approver.id;
  }

  const fallbackUsers = await query<{ id: string; role: string; permissions: string[] | null }>(
    `SELECT id, role, permissions FROM ${tenantTable(schema, 'users')}
    WHERE is_active = true AND (
      role IN ('PRIMARY_ADMIN', 'DIRECTOR', 'VP', 'SVP', 'EVP', 'CTO', 'CXO', 'CEO')
      OR permissions ? 'APPROVE_INTERN_LEAVE'
      OR permissions ? 'APPROVE_LEAVE'
    )
     ORDER BY CASE WHEN role = 'PRIMARY_ADMIN' THEN 1 WHEN role = 'DIRECTOR' THEN 2 WHEN role = 'VP' THEN 3 ELSE 4 END`
  );

  return fallbackUsers[0]?.id || null;
}

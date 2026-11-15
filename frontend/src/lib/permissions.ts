export const ROLE_LEVELS = {
  INTERN: 1,
  TEAM_LEAD: 2,
  MANAGER: 3,
  PRIMARY_ADMIN: 4,
  COMPANY_ADMIN: 4,
  DIRECTOR: 5,
  SUPER_ADMIN: 6,
  PLATFORM_ADMIN: 7,
} as const;

export function normalizeRole(role?: string): string {
  return typeof role === 'string' ? role.toUpperCase() : '';
}

export function isCompanyAdmin(role?: string): boolean {
  const normalizedRole = normalizeRole(role);
  return ['PRIMARY_ADMIN', 'COMPANY_ADMIN', 'SUPER_ADMIN'].includes(normalizedRole);
}

export function hasPermission(user: { permissions?: string[] } | null | undefined, permission: string): boolean {
  return Boolean(user && Array.isArray(user.permissions) && user.permissions.includes(permission));
}

export function hasMinRole(role: string | undefined, minimumRole: keyof typeof ROLE_LEVELS): boolean {
  const normalizedRole = normalizeRole(role);
  const currentLevel = ROLE_LEVELS[normalizedRole as keyof typeof ROLE_LEVELS];
  const minimumLevel = ROLE_LEVELS[minimumRole];

  return Boolean(currentLevel && minimumLevel && currentLevel >= minimumLevel);
}

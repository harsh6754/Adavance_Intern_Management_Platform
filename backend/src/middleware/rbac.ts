import { Request, Response, NextFunction } from 'express';
import { UserRole, ROLE_HIERARCHY } from '../types';

function normalizeRole(role?: string): UserRole | null {
  if (!role) return null;
  const normalized = role.toUpperCase();
  if (normalized in ROLE_HIERARCHY) {
    return normalized as UserRole;
  }
  return null;
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const role = normalizeRole(req.user.role);
    if (!role || !allowedRoles.includes(role)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

export function requireMinRole(minRole: UserRole) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const role = normalizeRole(req.user.role);
    if (!role) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    const userLevel = ROLE_HIERARCHY[role];
    const minLevel = ROLE_HIERARCHY[minRole];
    if (userLevel < minLevel) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

export function requireMinRoleOrPermission(minRole: UserRole, ...permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const role = normalizeRole(req.user.role);
    const hasRequiredRole = Boolean(role && ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[minRole]);
    const hasRequiredPermission = Array.isArray(req.user.permissions)
      && permissions.some((permission) => req.user!.permissions!.includes(permission));
    if (!hasRequiredRole && !hasRequiredPermission) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    next();
  };
}

export function requireRoleOrPermission(allowedRoles: string[], ...permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const userRole = req.user.role.toUpperCase();
    const hasAllowedRole = allowedRoles.some((role) => role.toUpperCase() === userRole);
    const hasRequiredPermission = Array.isArray(req.user.permissions)
      && permissions.some((permission) => req.user!.permissions!.includes(permission));
    if (!hasAllowedRole && !hasRequiredPermission) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    next();
  };
}

export function requirePlatformAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const role = normalizeRole(req.user.role);
  if (role !== 'PLATFORM_ADMIN') {
    res.status(403).json({ error: 'Platform admin access required' });
    return;
  }

  next();
}

export function requireSameTenant(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.user || !req.tenantSchema) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.schemaName !== req.tenantSchema) {
    res.status(403).json({ error: 'Tenant access denied' });
    return;
  }
  next();
}

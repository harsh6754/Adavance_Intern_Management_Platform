import { Request, Response, NextFunction } from 'express';

// Simple attribute-based access control (ABAC) helper.
// Policies are evaluated using the request, the user's JWT payload (on req.user),
// and optional resource attributes provided by the route (e.g. ownerId).

export type AbacContext = {
  req: Request;
  resource?: Record<string, unknown>;
};

export type Policy = (ctx: AbacContext) => boolean | Promise<boolean>;

function hasPermission(user: unknown, permission: string): boolean {
  if (!user || typeof user !== 'object') return false;
  const permissions = (user as { permissions?: unknown }).permissions;
  return Array.isArray(permissions) && permissions.includes(permission);
}

const policies: Record<string, Policy> = {
  // Allow when user has role SUPER_ADMIN or is the resource owner
  manageUsers: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN' || user.role === 'DIRECTOR') return true;
    const ownerId = ctx.resource?.ownerId as string | undefined;
    return ownerId ? ownerId === user.userId : false;
  },
  manageInterns: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    const allowed = ['SUPER_ADMIN', 'DIRECTOR', 'PRIMARY_ADMIN', 'MANAGER', 'TEAM_LEAD'];
    return allowed.includes(user.role);
  },
  conductOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  viewOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'VIEW_ONLINE_SESSION') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  createOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'CREATE_ONLINE_SESSION') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  scheduleOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'SCHEDULE_ONLINE_SESSION') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  editOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'EDIT_ONLINE_SESSION') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  cancelOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'CANCEL_ONLINE_SESSION') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  startOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'START_ONLINE_SESSION') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  joinOnlineSession: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'JOIN_ONLINE_SESSION') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
  manageOnlineSessionParticipants: (ctx) => {
    const user = ctx.req.user;
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return hasPermission(user, 'MANAGE_ONLINE_SESSION_PARTICIPANTS') || hasPermission(user, 'CONDUCT_ONLINE_SESSION');
  },
};

export function requirePolicy(policyName: string, resourceGetter?: (req: Request) => Record<string, unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const policy = policies[policyName];
      if (!policy) {
        res.status(500).json({ error: 'Policy not found' });
        return;
      }

      const ctx: AbacContext = { req, resource: resourceGetter ? resourceGetter(req) : undefined };
      const allowed = await Promise.resolve(policy(ctx));
      if (!allowed) {
        res.status(403).json({ error: 'Forbidden by policy' });
        return;
      }
      next();
    } catch (err) {
      console.error('ABAC error', err);
      res.status(500).json({ error: 'Authorization error' });
    }
  };
}

export function registerPolicy(name: string, fn: Policy) {
  policies[name] = fn;
}

export default policies;

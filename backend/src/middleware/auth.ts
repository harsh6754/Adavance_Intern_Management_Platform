import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ensureTenantSessionTables, ensureTenantUserPermissions, queryOne, tenantTable } from '../db';
import { JwtPayload, Company } from '../types';

export function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(
      token,
      process.env.JWT_SECRET || 'dev-secret'
    ) as JwtPayload;
    if (payload.passwordChangeRequired && !(req.baseUrl === '/api/password' && req.path === '/profile')) {
      res.status(403).json({
        error: 'Change your temporary password before continuing.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
      return;
    }
    req.user = payload;
    req.tenantSchema = payload.schemaName;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export async function resolveTenant(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const domain = req.params.domain || req.headers['x-company-domain'];
  if (!domain) {
    res.status(400).json({ error: 'Company domain required' });
    return;
  }

  const company = await queryOne<Company>(
    'SELECT * FROM companies WHERE domain = $1 AND status = $2',
    [domain, 'ACTIVE']
  );

  if (!company) {
    res.status(404).json({ error: 'Company not found or not active' });
    return;
  }

  await ensureTenantUserPermissions(company.schema_name);
  await ensureTenantSessionTables(company.schema_name);
  req.company = company;
  req.tenantSchema = company.schema_name;
  if (req.user) {
    const currentUser = await queryOne<{ role: string; permissions: string[] | null }>(
      `SELECT role, permissions FROM ${tenantTable(company.schema_name, 'users')} WHERE id = $1`,
      [req.user.userId]
    );
    if (currentUser) {
      req.user = {
        ...req.user,
        role: currentUser.role as JwtPayload['role'],
        permissions: Array.isArray(currentUser.permissions) ? currentUser.permissions : [],
      };
    }
  }
  next();
}

export function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(
        authHeader.slice(7),
        process.env.JWT_SECRET || 'dev-secret'
      ) as JwtPayload;
      req.user = payload;
      req.tenantSchema = payload.schemaName;
    } catch {
      // ignore invalid token for optional auth
    }
  }
  next();
}

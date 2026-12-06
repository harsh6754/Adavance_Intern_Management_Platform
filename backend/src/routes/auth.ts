import { Router, Request, Response } from 'express';
import Joi from 'joi';
import jwt from 'jsonwebtoken';
import { ensureTenantUserPermissions, query, queryOne, tenantTable } from '../db';
import { comparePassword } from '../utils/password';
import { Company, JwtPayload } from '../types';
import { getOrSetRedisJson } from '../redis';
import { trackLogin } from '../services/loginAnalytics';
import {
  createCaptchaChallenge,
  ensureSecuritySettingsTables,
  getCompanySecuritySettings,
  verifyCaptchaToken,
} from '../services/securitySettings';

const router = Router();

const loginSchema = Joi.object({
  loginId: Joi.string().required(),
  password: Joi.string().required(),
  captchaToken: Joi.string().allow('').optional(),
});

const adminLoginSchema = Joi.object({
  loginId: Joi.string().required(),
  password: Joi.string().required(),
  captchaToken: Joi.string().allow('').optional(),
});

async function checkCaptcha(companyId: string, token: string | undefined, clientIp: string, res: Response): Promise<boolean> {
  const settings = await getCompanySecuritySettings(companyId);
  if (!settings?.captcha_enabled) return true;
  if (!await verifyCaptchaToken(token || '', clientIp)) {
    res.status(400).json({ error: 'Solve the CAPTCHA challenge and try again. A new challenge may be required.' });
    return false;
  }
  return true;
}

router.get('/security-config', async (req: Request, res: Response) => {
  try {
    await ensureSecuritySettingsTables();
    const scope = req.query.scope === 'platform' ? 'platform' : 'company';
    const row = scope === 'platform'
      ? await queryOne<{ captcha_enabled: boolean }>(
        `SELECT setting.captcha_enabled FROM public.companies company
         JOIN public.company_security_settings setting ON setting.company_id = company.id
         WHERE company.domain = 'platform'`
      )
      : await queryOne<{ captcha_enabled: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM public.companies company
           JOIN public.company_security_settings setting ON setting.company_id = company.id
           WHERE company.status = 'ACTIVE' AND company.domain != 'platform' AND setting.captcha_enabled = TRUE
         ) AS captcha_enabled`
      );
    res.json({
      captchaEnabled: row?.captcha_enabled === true,
    });
  } catch (error) {
    console.error('Failed to load login security configuration:', error);
    res.status(500).json({ error: 'Failed to load login security configuration' });
  }
});

router.get('/captcha-challenge', async (req: Request, res: Response) => {
  try {
    await ensureSecuritySettingsTables();
    const enabled = await queryOne<{ captcha_enabled: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM public.company_security_settings WHERE captcha_enabled = TRUE
       ) AS captcha_enabled`
    );
    if (!enabled?.captcha_enabled) {
      res.status(404).json({ error: 'CAPTCHA is not enabled.' });
      return;
    }
    const challenge = await createCaptchaChallenge(req.ip || 'unknown');
    res.set('Cache-Control', 'no-store');
    res.json(challenge);
  } catch (error) {
    console.error('Failed to generate CAPTCHA challenge:', error);
    res.status(500).json({ error: 'Failed to generate CAPTCHA challenge' });
  }
});

const defaultCompanyAdminPermissions = [
  'MANAGE_USERS',
  'MANAGE_DEPARTMENTS',
  'MANAGE_TEAMS',
  'MANAGE_INTERNS',
  'MANAGE_TASKS',
  'MANAGE_CERTIFICATE_TEMPLATES',
  'ISSUE_CERTIFICATES',
  'APPROVE_ATTENDANCE',
  'VIEW_REPORTS',
  'CONDUCT_ONLINE_SESSION',
  'CREATE_ONLINE_SESSION',
  'SCHEDULE_ONLINE_SESSION',
  'VIEW_ONLINE_SESSION',
  'EDIT_ONLINE_SESSION',
  'CANCEL_ONLINE_SESSION',
  'START_ONLINE_SESSION',
  'JOIN_ONLINE_SESSION',
  'MANAGE_ONLINE_SESSION_PARTICIPANTS',
  'CREATE_FEEDBACK_FORM',
  'VIEW_FEEDBACK_RESPONSES',
  'MANAGE_COMPANY_SETTINGS',
];

router.get('/companies', async (_req: Request, res: Response) => {
  try {
    const companies = await getOrSetRedisJson(
      'auth:active-companies',
      () => query<Pick<Company, 'id' | 'name' | 'domain' | 'company_code' | 'logo_url' | 'status'>>(
        `SELECT id, name, domain, company_code, logo_url, status FROM companies WHERE status = 'ACTIVE' ORDER BY name`
      ),
      60
    );
    res.json(companies);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch companies' });
  }
});

router.post('/admin-login', async (req: Request, res: Response) => {
  try {
    const { error, value } = adminLoginSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const { loginId, password } = value;
    const company = await queryOne<Company>(
      'SELECT * FROM companies WHERE domain = $1 OR company_code = $2',
      ['platform', 'PLATFORM']
    );

    if (!company) {
      res.status(404).json({ error: 'Platform admin account not found' });
      return;
    }
    if (company.status !== 'ACTIVE') {
      res.status(403).json({ error: 'The platform administration account is not active' });
      return;
    }

    if (!await checkCaptcha(company.id, value.captchaToken, req.ip || 'unknown', res)) return;

    const schema = company.schema_name;
    await ensureTenantUserPermissions(schema);

    const user = await queryOne<Record<string, unknown>>(
      `SELECT * FROM ${tenantTable(schema, 'users')} WHERE (email = $1 OR employee_id = $1) AND role = 'PLATFORM_ADMIN' AND is_active = true`,
      [loginId]
    );

    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const valid = await comparePassword(password, user.password_hash as string);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const loginSessionId = await trackLogin(req, {
      id: user.id as string,
      role: 'PLATFORM_ADMIN',
      firstName: String(user.first_name || ''),
      lastName: String(user.last_name || ''),
      email: typeof user.email === 'string' ? user.email : null,
    }, company.id);

    const securitySettings = await getCompanySecuritySettings(company.id);
    const mustChangePassword = Boolean(user.must_change_password && securitySettings?.first_login_password_change_enabled);
    const payload: JwtPayload = {
      userId: user.id as string,
      companyId: company.id,
      schemaName: schema,
      companyCode: company.company_code,
      domain: company.domain,
      role: 'PLATFORM_ADMIN',
      sessionId: loginSessionId || undefined,
      email: user.email as string | undefined,
      permissions: (user.permissions as string[] | null) ?? [],
      passwordChangeRequired: mustChangePassword,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET || 'dev-secret', {
      expiresIn: '24h',
    });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: 'PLATFORM_ADMIN',
        employeeId: user.employee_id,
        mustChangePassword,
        permissions: (user.permissions as string[] | null) ?? [],
      },
      company: {
        id: company.id,
        name: company.name,
        domain: company.domain,
        logoUrl: company.logo_url,
        branding: company.branding,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Admin login failed' });
  }
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const { error, value } = loginSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const { loginId, password } = value;
    const companies = await query<Company>(
      'SELECT * FROM companies ORDER BY name'
    );

    const matches: Array<{ company: Company; user: Record<string, unknown> }> = [];

    for (const company of companies) {
      const schema = company.schema_name;
      await ensureTenantUserPermissions(schema);

      const user = await queryOne<Record<string, unknown>>(
        `SELECT * FROM ${tenantTable(schema, 'users')}
         WHERE (email = $1 OR employee_id = $1 OR intern_id = $1) AND is_active = true`,
        [loginId]
      );

      if (user) {
        matches.push({ company, user });
      }
    }

    if (!matches.length) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const activeMatch = matches.find(({ company }) => company.status === 'ACTIVE');
    const selectedMatch = activeMatch || matches[0];
    const { company, user } = selectedMatch;

    if (company.status === 'PENDING') {
      res.status(403).json({ error: 'Your company registration is still under review by the Super Admin.' });
      return;
    }

    if (company.status === 'REJECTED') {
      res.status(403).json({ error: 'Your company registration has been rejected. Please contact the platform administrator.' });
      return;
    }

    if (company.status === 'SUSPENDED' || company.status === 'DEACTIVATED') {
      res.status(403).json({ 
        error: 'Your company account has been deactivated by the platform administrator. Please contact the platform administrator to reactivate your account.',
        isCompanyDeactivated: true,
        companyStatus: company.status
      });
      return;
    }

    if (!await checkCaptcha(company.id, value.captchaToken, req.ip || 'unknown', res)) return;

    const valid = await comparePassword(password, user.password_hash as string);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const normalizedRole = String(user.role).toUpperCase() as JwtPayload['role'];
    const schema = company.schema_name;

    const loginSessionId = await trackLogin(req, {
      id: user.id as string,
      role: normalizedRole,
      firstName: String(user.first_name || ''),
      lastName: String(user.last_name || ''),
      email: typeof user.email === 'string' ? user.email : null,
    }, company.id);

    if (normalizedRole === 'SUPER_ADMIN') {
      const currentPermissions = Array.isArray(user.permissions) ? user.permissions : [];
      const missingPermissions = defaultCompanyAdminPermissions.filter((permission) => !currentPermissions.includes(permission));
      if (missingPermissions.length) {
        const mergedPermissions = [...currentPermissions, ...missingPermissions];
        await query(
          `UPDATE ${tenantTable(schema, 'users')} SET permissions = $1 WHERE id = $2`,
          [JSON.stringify(mergedPermissions), user.id as string]
        );
        user.permissions = mergedPermissions;
      }
    }

    const securitySettings = await getCompanySecuritySettings(company.id);
    const mustChangePassword = Boolean(user.must_change_password && securitySettings?.first_login_password_change_enabled);
    const payload: JwtPayload = {
      userId: user.id as string,
      companyId: company.id,
      schemaName: schema,
      companyCode: company.company_code,
      domain: company.domain,
      role: normalizedRole,
      sessionId: loginSessionId || undefined,
      email: user.email as string | undefined,
      internId: user.intern_id as string | undefined,
      permissions: (user.permissions as string[] | null) ?? [],
      passwordChangeRequired: mustChangePassword,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET || 'dev-secret', {
      expiresIn: '24h',
    });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: normalizedRole,
        employeeId: user.employee_id,
        internId: user.intern_id,
        mustChangePassword,
        permissions: (user.permissions as string[] | null) ?? [],
      },
      company: {
        id: company.id,
        name: company.name,
        domain: company.domain,
        logoUrl: company.logo_url,
        branding: company.branding,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed' });
  }
});

router.get('/me', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = jwt.verify(
      authHeader.slice(7),
      process.env.JWT_SECRET || 'dev-secret'
    ) as JwtPayload;

    await ensureTenantUserPermissions(payload.schemaName);

    // Check if company is still active
    const company = await queryOne<Company>(
      'SELECT id, name, domain, company_code, logo_url, branding, status FROM companies WHERE id = $1',
      [payload.companyId]
    );

    if (!company) {
      res.status(401).json({ 
        error: 'Company not found',
        isCompanyDeactivated: true
      });
      return;
    }

    // If company is deactivated, return error with explicit flag so frontend can show proper message
    if (company.status === 'SUSPENDED' || company.status === 'DEACTIVATED') {
      res.status(403).json({ 
        error: 'Your company account has been deactivated by the platform administrator. Please contact the platform administrator to reactivate your account.',
        isCompanyDeactivated: true,
        companyStatus: company.status
      });
      return;
    }

    const user = await queryOne(
      `SELECT id, email, first_name, last_name, role, employee_id, intern_id, department_id, team_id, permissions, is_active
       FROM ${tenantTable(payload.schemaName, 'users')} WHERE id = $1`,
      [payload.userId]
    );

    // Check if user is still active (may have been deactivated when company was suspended)
    if (!user || !(user.is_active as boolean)) {
      res.status(403).json({ 
        error: 'Your account has been deactivated. Please contact your company administrator.',
        isCompanyDeactivated: true
      });
      return;
    }

    // Remove is_active from response, it's checked above
    const { is_active, ...userWithoutIsActive } = user as any;

    res.json({ user: userWithoutIsActive, company });
  } catch (error: any) {
    if (error?.name === 'JsonWebTokenError') {
      res.status(401).json({ error: 'Invalid token' });
    } else if (error?.name === 'TokenExpiredError') {
      res.status(401).json({ error: 'Token expired. Please log in again.' });
    } else {
      res.status(401).json({ error: 'Authentication failed' });
    }
  }
});

export default router;

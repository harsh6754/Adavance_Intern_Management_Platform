export type UserRole =
  | 'PLATFORM_ADMIN'
  | 'SUPER_ADMIN'
  | 'VP'
  | 'DIRECTOR'
  | 'PRIMARY_ADMIN'
  | 'MANAGER'
  | 'TEAM_LEAD'
  | 'INTERN';

export const ROLE_HIERARCHY: Record<UserRole, number> = {
  PLATFORM_ADMIN: 7,
  SUPER_ADMIN: 6,
  VP: 5,
  DIRECTOR: 4,
  PRIMARY_ADMIN: 3,
  MANAGER: 2,
  TEAM_LEAD: 1,
  INTERN: 0,
};

export interface JwtPayload {
  userId: string;
  companyId: string;
  schemaName: string;
  companyCode: string;
  domain: string;
  role: UserRole;
  email?: string;
  internId?: string;
  permissions?: string[];
  sessionId?: string;
  passwordChangeRequired?: boolean;
}

export interface Company {
  id: string;
  name: string;
  domain: string;
  company_code: string;
  schema_name: string;
  company_type?: string;
  email: string;
  logo_url?: string;
  status: string;
  hr_name?: string;
  hr_email?: string;
  hr_phone?: string;
  branding?: Record<string, unknown>;
  policies?: Record<string, unknown>;
}

export interface AuthUser {
  id: string;
  email?: string;
  first_name: string;
  last_name: string;
  role: UserRole;
  employee_id?: string;
  intern_id?: string;
  department_id?: string;
  team_id?: string;
  permissions?: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      tenantSchema?: string;
      company?: Company;
    }
  }
}

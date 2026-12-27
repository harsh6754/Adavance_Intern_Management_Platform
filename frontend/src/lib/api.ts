const rawApiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
export const API_BASE = rawApiBase.replace(/\/$/, '');

export interface ApiOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
}

export class ApiError extends Error {
  constructor(message: string, public readonly code?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${API_BASE}${normalizedPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Request failed with status ${res.status}`);
  }

  if (!res.ok) {
    const errorData = data as { error?: string; code?: string };
    throw new ApiError(errorData.error || 'Request failed', errorData.code);
  }
  return data as T;
}

export interface Company {
  id: string;
  name: string;
  domain: string;
  company_code?: string;
  companyCode?: string;
  logo_url?: string;
  status: string;
  portalUrl?: string;
  branding?: {
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
  };
}

export interface AuthUser {
  id: string;
  email?: string;
  firstName: string;
  lastName: string;
  role: string;
  employeeId?: string;
  internId?: string;
  mustChangePassword?: boolean;
  permissions?: string[];
}

export interface LoginResponse {
  token: string;
  user: AuthUser;
  company: Company;
}

export interface DashboardAnalytics {
  interns: { total: number; active: number };
  employees: { total: number; active: number };
  tasks: { pending: number; inProgress: number; submitted: number; completed: number; overdue: number };
  attendance: { presentToday: number };
  organization: { departments: number; teams: number };
  leaves: { pending: number; approved: number; rejected: number };
  certificates: { pending: number; issued: number };
  upcomingSessions: number;
  activity: { id: string; actor: string; action: string; occurred_at: string; entity_type: string }[];
  taskList: { id: string; title: string; status: string; priority: string; due_date: string | null }[];
  leaveQueue: { id: string; first_name: string; last_name: string; leave_type: string | null; total_days: number; start_date: string; end_date: string; created_at: string }[];
  upcomingSessionList: { id: string; title: string; start_time: string; duration_minutes: number; status: string; host_name: string }[];
  departmentBreakdown: { id: string; name: string; intern_count: number; employee_count: number }[];
}

export interface OnlineSession {
  id: string;
  title: string;
  description: string;
  startTime: string;
  durationMinutes: number;
  meetingUrl: string;
  hostName: string;
  status: 'DRAFT' | 'SCHEDULED' | 'UPCOMING' | 'LIVE' | 'COMPLETED' | 'CANCELLED' | 'ENDED';
}

export interface OnlineSessionDetails extends OnlineSession {
  hostUserId: string;
  participants: Array<{
    id: string;
    internId?: string;
    firstName: string;
    lastName: string;
  }>;
}

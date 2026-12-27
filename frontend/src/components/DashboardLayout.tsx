'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, Users, CheckSquare, Clock, Award, Settings, ShieldCheck,
  LogOut, Building2, BarChart3, Bell, Video, Menu, X, Sparkles, Image, FileText, User, Mail, Network, MessageSquareText, MapPinned, Check, LifeBuoy,
} from 'lucide-react';
import clsx from 'clsx';
import { useApi, useAuth } from '@/lib/auth-context';
import AppIcon from './AppIcon';
import { formatDateTime } from '@/lib/date-format';

interface BellNotification {
  id: string;
  title: string;
  message: string | null;
  type: string;
  is_read: boolean;
  created_at: string;
}

interface PlatformBellNotification {
  id?: string;
  domain: string;
  status: string;
  message: string;
  action: string;
  timestamp: string;
}

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  minRole?: number;
  requiredPermission?: string | string[];
  allowedRoles?: string[];
  section?: string;
};

const tenantNavItems: NavItem[] = [
  { href: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, minRole: 1, requiredPermission: 'VIEW_DASHBOARD' },
  { href: 'interns', label: 'Interns', icon: Users, minRole: 2, requiredPermission: ['VIEW_INTERNS', 'MANAGE_INTERNS'] },
  { href: 'tasks', label: 'Tasks', icon: CheckSquare, minRole: 1, requiredPermission: ['VIEW_TASKS', 'CREATE_TASK', 'ASSIGN_TASK', 'UPDATE_TASK', 'DELETE_TASK', 'MANAGE_TASKS'] },
  { href: 'attendance', label: 'Attendance', icon: Clock, minRole: 1, requiredPermission: ['VIEW_ATTENDANCE', 'APPROVE_ATTENDANCE'] },
  { href: 'analytics', label: 'Analytics', icon: BarChart3, minRole: 3, requiredPermission: 'VIEW_REPORTS' },
  { href: 'certificates', label: 'Certificates', icon: Award, minRole: 1, requiredPermission: ['MANAGE_CERTIFICATE_TEMPLATES', 'ISSUE_CERTIFICATES'] },
  { href: 'employees', label: 'Employees', icon: Users, minRole: 3, requiredPermission: ['VIEW_EMPLOYEES', 'MANAGE_USERS'] },
  { href: 'departments-teams', label: 'Departments & Teams', icon: Building2, minRole: 1, requiredPermission: ['MANAGE_DEPARTMENTS', 'MANAGE_TEAMS'] },
  { href: 'administration', label: 'Administration', icon: ShieldCheck, minRole: 4, requiredPermission: ['MANAGE_USERS', 'MANAGE_ACCOUNT_STATUS'] },
  { href: 'support', label: 'Nexora Support', icon: LifeBuoy, allowedRoles: ['PRIMARY_ADMIN', 'SUPER_ADMIN', 'COMPANY_ADMIN'] },
  { href: 'online-sessions', label: 'Online Sessions', icon: Video, minRole: 1, requiredPermission: ['VIEW_ONLINE_SESSION', 'CONDUCT_ONLINE_SESSION', 'CREATE_ONLINE_SESSION', 'SCHEDULE_ONLINE_SESSION', 'EDIT_ONLINE_SESSION', 'CANCEL_ONLINE_SESSION', 'START_ONLINE_SESSION', 'JOIN_ONLINE_SESSION', 'MANAGE_ONLINE_SESSION_PARTICIPANTS'] },
  { href: 'notifications', label: 'Notifications', icon: Bell, minRole: 0 },
  { href: 'feedback', label: 'Feedback', icon: MessageSquareText, minRole: 0 },
  { href: 'profile', label: 'My Profile', icon: User, minRole: 0 },
  { href: 'settings', label: 'Settings', icon: Settings, minRole: 0 },
  { href: 'super-admin', label: 'Super Admin', icon: ShieldCheck, minRole: 7 },
];

const platformNavItems: NavItem[] = [
  { href: 'super-admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: 'support', label: 'Nexora Support', icon: LifeBuoy },
  { href: 'super-admin/companies', label: 'Companies', icon: Building2 },
  { href: 'certificates', label: 'Certificate Templates', icon: Award },
  { href: 'super-admin/email-templates', label: 'Email Templates', icon: Mail, section: 'Administration' },
  { href: 'super-admin/roles', label: 'Roles', icon: ShieldCheck, section: 'Administration' },
  { href: 'super-admin/departments-teams', label: 'Departments & Teams', icon: Network, section: 'Administration' },
  { href: 'super-admin/system-settings', label: 'System Settings', icon: Settings, section: 'Administration' },
  { href: 'super-admin/employees', label: 'Employees', icon: Users },
  { href: 'super-admin/interns', label: 'Interns', icon: Users },
  { href: 'super-admin/analytics', label: 'Analytics', icon: BarChart3 },
  { href: 'super-admin/login-analytics', label: 'User Login Analytics', icon: MapPinned },
  { href: 'super-admin/content-management', label: 'Content Management', icon: Sparkles },
  { href: 'super-admin/media-library', label: 'Media Library', icon: Image },
  { href: 'super-admin/notifications', label: 'Notifications', icon: Bell },
  { href: 'super-admin/audit-logs', label: 'Audit Logs', icon: FileText },
  { href: 'super-admin/feedback', label: 'Feedback', icon: MessageSquareText },
  { href: 'super-admin/settings', label: 'Platform Settings', icon: Settings },
  { href: 'super-admin/profile', label: 'Admin Profile', icon: User },
];

const ROLE_LEVEL: Record<string, number> = {
  INTERN: 1, TEAM_LEAD: 2, MANAGER: 3, PRIMARY_ADMIN: 4, COMPANY_ADMIN: 4, DIRECTOR: 5, SUPER_ADMIN: 6, PLATFORM_ADMIN: 7,
};

export function DashboardLayout({ domain, children }: { domain: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, company, logout, isLoading } = useAuth();
  const api = useApi();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notificationLoading, setNotificationLoading] = useState(true);
  const [notificationError, setNotificationError] = useState('');
  const [notifications, setNotifications] = useState<BellNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const notificationMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isLoading) {
      setReady(true);
    }
  }, [isLoading]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    if (!user || !company || company.domain !== domain) {
      router.replace('/login');
    }
  }, [ready, router, user, company, domain]);

  useEffect(() => {
    if (ready && user?.mustChangePassword && pathname !== `/${domain}/change-password`) {
      router.replace(`/${domain}/change-password`);
    }
  }, [ready, user?.mustChangePassword, pathname, router, domain]);

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    setNotificationError('');
    try {
      if (user.role === 'PLATFORM_ADMIN') {
        const response = await api.get<{ notifications: PlatformBellNotification[] }>('/platform/notifications');
        const seenKey = `platform-notifications-seen:${user.id}`;
        const storedSeenAt = localStorage.getItem(seenKey);
        const seenAt = storedSeenAt ? Number(storedSeenAt) : Date.now();
        if (!storedSeenAt) localStorage.setItem(seenKey, String(seenAt));
        const rows = (response.notifications ?? []).map((item, index) => {
          const createdAt = item.timestamp;
          return {
            id: item.id || `${item.domain}-${createdAt}-${index}`,
            title: item.action || item.status || 'Notification',
            message: item.message,
            type: item.status || 'INFO',
            is_read: new Date(createdAt).getTime() <= seenAt,
            created_at: createdAt,
          };
        });
        setNotifications(rows);
        setUnreadCount(rows.filter((item) => !item.is_read).length);
      } else {
        const response = await api.get<{ notifications: BellNotification[]; unreadCount: number }>(`/${domain}/notifications/summary`);
        setNotifications(response.notifications ?? []);
        setUnreadCount(response.unreadCount ?? 0);
      }
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Failed to load notifications');
    } finally {
      setNotificationLoading(false);
    }
  }, [api, domain, user]);

  useEffect(() => {
    if (!user) return;
    void refreshNotifications();
    const interval = window.setInterval(() => void refreshNotifications(), 30_000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshNotifications();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refreshNotifications, user]);

  useEffect(() => {
    if (!notificationOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !notificationMenuRef.current?.contains(event.target)) {
        setNotificationOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNotificationOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [notificationOpen]);

  const markNotificationRead = async (notification: BellNotification) => {
    if (notification.is_read) return;
    if (user?.role === 'PLATFORM_ADMIN') {
      const seenKey = `platform-notifications-seen:${user.id}`;
      const currentSeenAt = Number(localStorage.getItem(seenKey)) || 0;
      const notificationTime = new Date(notification.created_at).getTime();
      localStorage.setItem(seenKey, String(Math.max(currentSeenAt, notificationTime)));
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, is_read: true } : item));
      setUnreadCount((current) => Math.max(0, current - 1));
      return;
    }
    try {
      await api.patch(`/${domain}/notifications/${notification.id}/read`, {});
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, is_read: true } : item));
      setUnreadCount((current) => Math.max(0, current - 1));
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Failed to mark notification as read');
    }
  };

  const markAllNotificationsRead = async () => {
    if (user?.role === 'PLATFORM_ADMIN') {
      const latestTimestamp = notifications.reduce((latest, item) => Math.max(latest, new Date(item.created_at).getTime()), 0);
      localStorage.setItem(`platform-notifications-seen:${user.id}`, String(latestTimestamp || Date.now()));
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
      return;
    }
    try {
      await api.patch(`/${domain}/notifications/read-all`, {});
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Failed to mark notifications as read');
    }
  };

  if (isLoading || !ready || !user || !company || company.domain !== domain) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div className="app-loader" aria-hidden>
            <AppIcon size={88} />
          </div>
          <div className="text-sm text-slate-500">Loading…</div>
        </div>
      </div>
    );
  }

  const userLevel = ROLE_LEVEL[user.role] || 0;
  const navItems = user.role === 'PLATFORM_ADMIN' ? platformNavItems : tenantNavItems;
  const primaryColor = company.branding?.primaryColor || '#2563eb';
  const isDashboardPage = pathname === `/${domain}/dashboard` || pathname === `/${domain}/super-admin`;
  const notificationsHref = user.role === 'PLATFORM_ADMIN'
    ? `/${domain}/super-admin/notifications`
    : `/${domain}/notifications`;

  const handleLogout = () => {
    logout();
    router.push('/login');
  };

  return (
    <div className="h-screen overflow-hidden bg-[#f7f5fb] lg:flex">
      <aside className={clsx('fixed inset-y-0 left-0 z-30 h-screen w-72 overflow-hidden border-r border-slate-200 bg-white shadow-sm transition-transform duration-200 lg:static lg:translate-x-0 lg:h-screen', mobileOpen ? 'translate-x-0' : '-translate-x-full')}>
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 p-5">
            <div className="flex items-center gap-2">
              {company.logo_url ? (
                <img src={company.logo_url} alt="" className="h-8 w-8 rounded-lg object-cover" />
              ) : (
                <Building2 className="h-8 w-8" style={{ color: primaryColor }} />
              )}
              <div>
                <p className="truncate text-sm font-semibold text-slate-900">{company.name}</p>
                <p className="text-xs capitalize text-slate-500">{user.role.replace('_', ' ').toLowerCase()}</p>
              </div>
            </div>
            <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(false)}>
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="sidebar-nav min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
            {navItems
              .filter((item) => {
                if (item.allowedRoles && !item.allowedRoles.includes(user.role)) return false;
                const requiredPermissions = item.requiredPermission
                  ? (Array.isArray(item.requiredPermission) ? item.requiredPermission : [item.requiredPermission])
                  : [];
                const hasRequiredPermission = requiredPermissions.length > 0 && Array.isArray(user.permissions)
                  && user.permissions.some((permission) => requiredPermissions.includes(permission));
                if ('minRole' in item && item.minRole && userLevel < item.minRole && !hasRequiredPermission) return false;
                if ('requiredPermission' in item && item.requiredPermission) {
                  return hasRequiredPermission || (!item.minRole || userLevel >= item.minRole) || userLevel >= ROLE_LEVEL.SUPER_ADMIN;
                }
                return true;
              })
              .map((item, index) => {
                const { href, label, icon: Icon } = item;
                const path = `/${domain}/${href}`;
                const isDashboardRoot = href === 'super-admin';
                const active = isDashboardRoot
                  ? pathname === path
                  : pathname === path || pathname.startsWith(`${path}/`);
                const showSection = item.section && item.section !== navItems[index - 1]?.section;

                return (
                  <div key={href}>
                    {showSection && (
                      <p className="mb-1 mt-4 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        {item.section}
                      </p>
                    )}
                    <Link
                      href={path}
                      className={clsx(
                        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                        active ? 'text-white' : 'text-slate-600 hover:bg-slate-100'
                      )}
                      style={active ? { backgroundImage: 'linear-gradient(110deg, #5db6e5, #9b1cf3)' } : undefined}
                      onClick={() => setMobileOpen(false)}
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </Link>
                  </div>
                );
              })}
          </nav>

          <div className="border-t border-slate-200 p-3">
            <button onClick={handleLogout} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50">
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </div>
      </aside>

      <main className="flex h-screen min-w-0 flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-20 shrink-0 border-b border-slate-200 bg-white/90 px-4 py-3 shadow-sm backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)}>
                <Menu className="h-5 w-5" />
              </button>
              <div>
                <h1 className="text-lg font-semibold text-slate-900">{isDashboardPage ? `Hi ${user.firstName}!` : `Welcome, ${user.firstName}`}</h1>
                {isDashboardPage && <p className="text-sm text-slate-500">Here is your overview for today</p>}
                {user.internId && <p className="text-sm text-slate-500">{user.internId}</p>}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="relative" ref={notificationMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setNotificationOpen((open) => !open);
                    void refreshNotifications();
                  }}
                  aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
                  aria-expanded={notificationOpen}
                  className="relative rounded-full border border-slate-200 p-2 text-slate-500 hover:bg-slate-100"
                >
                  <Bell className="h-5 w-5" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 py-0.5 text-center text-[10px] font-bold leading-4 text-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
                {notificationOpen && (
                  <section className="absolute right-0 top-full z-50 mt-3 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl" role="dialog" aria-label="Notifications">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
                        <p className="mt-0.5 text-xs text-slate-500">{unreadCount} new</p>
                      </div>
                      {unreadCount > 0 && (
                        <button type="button" onClick={() => void markAllNotificationsRead()} className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:text-teal-950">
                          <Check className="h-3.5 w-3.5" /> Mark all {user.role === 'PLATFORM_ADMIN' ? 'viewed' : 'read'}
                        </button>
                      )}
                    </div>
                    {notificationError && <p role="alert" className="px-4 py-3 text-xs text-rose-700">{notificationError}</p>}
                    {notificationLoading ? (
                      <p className="px-4 py-8 text-center text-sm text-slate-500">Loading notifications…</p>
                    ) : notifications.length === 0 ? (
                      <p className="px-4 py-8 text-center text-sm text-slate-500">You&apos;re all caught up.</p>
                    ) : (
                      <div className="max-h-96 overflow-y-auto">
                        {notifications.map((notification) => (
                          <button
                            key={notification.id}
                            type="button"
                            onClick={() => void markNotificationRead(notification)}
                            className={clsx(
                              'block w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50',
                              !notification.is_read && 'bg-teal-50/60'
                            )}
                          >
                            <span className="flex items-start justify-between gap-3">
                              <span className="text-sm font-semibold text-slate-900">{notification.title}</span>
                              {!notification.is_read && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-teal-600" aria-label="Unread" />}
                            </span>
                            <span className="mt-1 block line-clamp-2 text-xs leading-5 text-slate-600">{notification.message || 'No detailed message was provided.'}</span>
                            <span className="mt-1.5 block text-[11px] text-slate-400">{formatDateTime(notification.created_at)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <Link href={notificationsHref} onClick={() => setNotificationOpen(false)} className="block border-t border-slate-100 px-4 py-3 text-center text-sm font-semibold text-teal-800 hover:bg-slate-50">
                      View all notifications
                    </Link>
                  </section>
                )}
              </div>
              <Link href={`/${domain}/profile`} aria-label="Open my profile" className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold text-white" style={{ backgroundColor: primaryColor }}>
                {user.firstName[0]}{user.lastName[0]}
              </Link>
            </div>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto bg-[#f7f5fb] p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}

export function StatCard({ title, value, subtitle, color, icon, trend }: { title: string; value: string | number; subtitle?: string; color?: string; icon?: React.ReactNode; trend?: { direction: 'up' | 'down'; percent: number } }) {
  return (
    <div className="card" style={{ padding: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <p className="text-sm font-medium text-slate-500">{title}</p>
          <p className="mt-2 text-2xl font-semibold" style={{ color: color || '#0f172a' }}>{value}</p>
          {subtitle && <p className="mt-1 text-xs text-slate-400">{subtitle}</p>}
        </div>
        {icon && (
          <div style={{ width: 48, height: 48, borderRadius: 12, background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {icon}
          </div>
        )}
      </div>
      {trend && (
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 12, color: trend.direction === 'up' ? '#16a34a' : '#dc2626', fontWeight: 700 }}>{trend.direction === 'up' ? `+${trend.percent}%` : `-${trend.percent}%`}</div>
          <div style={{ fontSize: 12, color: '#64748b' }}>vs last week</div>
        </div>
      )}
    </div>
  );
}

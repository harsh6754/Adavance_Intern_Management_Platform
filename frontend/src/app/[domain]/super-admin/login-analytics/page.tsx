'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity, Building2, CalendarDays, Clock3, MapPinned, RefreshCw,
  ShieldCheck, Smartphone, Users,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { DashboardLayout } from '@/components/DashboardLayout';
import { DashboardBarChart } from '@/components/ChartWidgets';
import IndiaLoginMap, { LoginCityStatistic, LoginDistrictStatistic, LoginStateStatistic } from '@/components/IndiaLoginMap';
import { useApi, useAuth } from '@/lib/auth-context';
import { API_BASE } from '@/lib/api';

interface CompanyStat {
  companyId: string;
  companyName: string;
  registeredUsers: number;
  activeUsers: number;
  loginSessions: number;
  loginUsers: number;
  onlineUsers: number;
}
interface RoleStat { role: string; unique_users: number; sessions: number; }
interface ModuleStat { module: string; unique_users: number; sessions: number; }
interface RecentLogin {
  id: string;
  user_id: string;
  user_name: string;
  user_email: string | null;
  company_name: string;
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
interface TopCity { city: string; state: string; sessions: number; unique_users: number; }
interface AnalyticsOverview {
  filters: { from: string; to: string };
  totals: {
    registeredUsers: number;
    activeUsers: number;
    uniqueLoggedInToday: number;
    totalSessionsToday: number;
    uniqueLoggedInRange: number;
    totalSessions: number;
    onlineUsers: number;
    onlineSessions: number;
    newUsersLoggedIn: number;
    uniqueCities: number;
    uniqueStates: number;
  };
  companies: CompanyStat[];
  roles: RoleStat[];
  modules: ModuleStat[];
  recent: RecentLogin[];
  topCities: TopCity[];
}
interface CountryStat { country: string; sessions: number; unique_users: number; states: number; cities: number; }
interface CityDetail extends LoginCityStatistic { country: string; companies: number; }

type DateRange = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'custom';

function localDateInput(date: Date) {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return adjusted.toISOString().slice(0, 10);
}

function toIsoStart(date: string) {
  return new Date(`${date}T00:00:00`).toISOString();
}

function toIsoEnd(date: string) {
  const end = new Date(`${date}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return end.toISOString();
}

function displayName(role: string) {
  return role.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function dateTime(value: string) {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function MetricCard({ label, value, note, icon: Icon, accent }: {
  label: string;
  value: number;
  note: string;
  icon: typeof Users;
  accent: string;
}) {
  return <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-slate-500">{label}</p><span className={`flex h-9 w-9 items-center justify-center rounded-lg ${accent}`}><Icon className="h-4 w-4" /></span></div><p className="mt-3 text-3xl font-semibold tabular-nums text-slate-950">{value.toLocaleString()}</p><p className="mt-1 text-xs text-slate-500">{note}</p></div>;
}

export default function PlatformLoginAnalyticsPage({ params }: { params: { domain: string } }) {
  const router = useRouter();
  const { user, token, isLoading: authLoading } = useAuth();
  const api = useApi();
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [states, setStates] = useState<LoginStateStatistic[]>([]);
  const [countries, setCountries] = useState<CountryStat[]>([]);
  const [districts, setDistricts] = useState<LoginDistrictStatistic[]>([]);
  const [cities, setCities] = useState<LoginCityStatistic[]>([]);
  const [cityDetail, setCityDetail] = useState<CityDetail | null>(null);
  const [range, setRange] = useState<DateRange>('7d');
  const [customFrom, setCustomFrom] = useState(() => localDateInput(new Date(Date.now() - 6 * 86400000)));
  const [customTo, setCustomTo] = useState(() => localDateInput(new Date()));
  const [role, setRole] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [moduleName, setModuleName] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  useEffect(() => {
    if (!authLoading && user?.role !== 'PLATFORM_ADMIN') router.replace(`/${params.domain}/dashboard`);
  }, [authLoading, params.domain, router, user?.role]);

  const filterString = useMemo(() => {
    const search = new URLSearchParams();
    search.set('range', range);
    if (range === 'custom' && customFrom && customTo) {
      search.set('from', toIsoStart(customFrom));
      search.set('to', toIsoEnd(customTo));
    }
    if (role) search.set('role', role);
    if (companyId) search.set('companyId', companyId);
    if (moduleName) search.set('module', moduleName);
    return search.toString();
  }, [companyId, customFrom, customTo, moduleName, range, role]);

  const mapFilterString = useMemo(() => {
    const search = new URLSearchParams();
    search.set('range', range);
    if (range === 'custom' && customFrom && customTo) {
      search.set('from', toIsoStart(customFrom));
      search.set('to', toIsoEnd(customTo));
    }
    if (role) search.set('role', role);
    if (companyId) search.set('companyId', companyId);
    if (moduleName) search.set('module', moduleName);
    return search.toString();
  }, [companyId, customFrom, customTo, moduleName, range, role]);

  const refresh = useCallback(async () => {
    if (user?.role !== 'PLATFORM_ADMIN') return;
    setIsLoading(true);
    setError('');
    try {
      const [overviewData, stateData, countryData] = await Promise.all([
        api.get<AnalyticsOverview>(`/analytics/admin/overview?${filterString}`),
        api.get<LoginStateStatistic[]>(`/analytics/admin/geo/states?${mapFilterString}`),
        api.get<CountryStat[]>(`/analytics/admin/geo/country?${filterString}`),
      ]);
      setOverview(overviewData);
      setStates(stateData);
      setCountries(countryData);
      setLastUpdated(new Date());
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Login analytics could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [api, filterString, mapFilterString, user?.role]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    let socket: { disconnect: () => void; on: (event: string, callback: () => void) => void } | null = null;
    if (user?.role !== 'PLATFORM_ADMIN' || !token) return;
    let cancelled = false;
    void import('socket.io-client').then(({ io }) => {
      if (cancelled) return;
      const socketUrl = API_BASE.replace(/\/api\/?$/, '');
      const connection = io(socketUrl, { auth: { token }, transports: ['websocket', 'polling'] });
      connection.on('login-analytics-update', () => { void refresh(); });
      socket = connection;
    }).catch(() => {});
    return () => { cancelled = true; socket?.disconnect(); };
  }, [refresh, token, user?.role]);

  useEffect(() => {
    if (!selectedState) {
      setDistricts([]);
      setCities([]);
      setSelectedDistrict('');
      setSelectedCity('');
      return;
    }
    let cancelled = false;
    const statePath = encodeURIComponent(selectedState);
    Promise.all([
      api.get<LoginDistrictStatistic[]>(`/analytics/admin/geo/states/${statePath}/districts?${mapFilterString}`),
      api.get<LoginCityStatistic[]>(`/analytics/admin/geo/states/${statePath}/cities?${mapFilterString}`),
    ]).then(([districtData, cityData]) => {
      if (!cancelled) { setDistricts(districtData); setCities(cityData); }
    }).catch((requestError) => {
      if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not load state detail.');
    });
    return () => { cancelled = true; };
  }, [api, mapFilterString, selectedState]);

  useEffect(() => {
    if (!selectedDistrict || !selectedState) return;
    let cancelled = false;
    api.get<LoginCityStatistic[]>(`/analytics/admin/geo/districts/${encodeURIComponent(selectedDistrict)}/cities?${mapFilterString}&state=${encodeURIComponent(selectedState)}`)
      .then((cityData) => { if (!cancelled) setCities(cityData); })
      .catch((requestError) => { if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not load city detail.'); });
    return () => { cancelled = true; };
  }, [api, mapFilterString, selectedDistrict, selectedState]);

  useEffect(() => {
    if (!selectedCity) { setCityDetail(null); return; }
    let cancelled = false;
    const params = new URLSearchParams(filterString);
    if (selectedState) params.set('state', selectedState);
    if (selectedDistrict) params.set('district', selectedDistrict);
    api.get<CityDetail | null>(`/analytics/admin/geo/cities/${encodeURIComponent(selectedCity)}?${params.toString()}`)
      .then((detail) => { if (!cancelled) setCityDetail(detail); })
      .catch((requestError) => { if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not load city detail.'); });
    return () => { cancelled = true; };
  }, [api, filterString, selectedCity, selectedDistrict, selectedState]);

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') return;
    const interval = window.setInterval(() => { void refresh(); }, 30000);
    return () => window.clearInterval(interval);
  }, [refresh, user?.role]);

  const stateChart = useMemo(() => ({
    labels: states.slice(0, 10).map((item) => item.state),
    datasets: [{ label: 'Login sessions', data: states.slice(0, 10).map((item) => item.sessions), backgroundColor: '#0f766e', borderRadius: 4 }],
  }), [states]);
  const companyChart = useMemo(() => ({
    labels: (overview?.companies || []).slice(0, 8).map((item) => item.companyName),
    datasets: [{ label: 'Login sessions', data: (overview?.companies || []).slice(0, 8).map((company) => company.loginSessions), backgroundColor: '#2563eb', borderRadius: 4 }],
  }), [overview]);

  const clearFilters = () => {
    setRange('7d'); setRole(''); setCompanyId(''); setModuleName('');
    setSelectedState(''); setSelectedDistrict(''); setSelectedCity('');
  };

  if (authLoading || user?.role !== 'PLATFORM_ADMIN') return <DashboardLayout domain={params.domain}><div className="card p-6 text-sm text-slate-500">Verifying Platform Admin access…</div></DashboardLayout>;

  return <DashboardLayout domain={params.domain}>
    <div className="space-y-5">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end">
        <div className="flex items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><MapPinned className="h-5 w-5" /></span><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-800">Platform operations · approximate IP geography</p><h1 className="mt-1 text-2xl font-bold text-slate-950">User Login Analytics</h1><p className="mt-1 text-sm text-slate-500">Login sessions, active sessions, and regional usage across all portals.</p></div></div>
        <div className="flex items-center gap-2"><span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Live updates</span><span className="hidden text-xs text-slate-400 sm:inline">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</span><button type="button" onClick={() => void refresh()} disabled={isLoading} className="btn-secondary gap-2"><RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh</button></div>
      </header>

      <section aria-label="Login analytics filters" className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <label className="text-xs font-semibold text-slate-500">Date range<select className="input-field mt-1 py-2" value={range} onChange={(event) => setRange(event.target.value as DateRange)}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="month">This month</option><option value="custom">Custom range</option></select></label>
          <label className="text-xs font-semibold text-slate-500">User role<select className="input-field mt-1 py-2" value={role} onChange={(event) => setRole(event.target.value)}><option value="">All roles</option>{[...new Set([...(overview?.roles || []).map((item) => item.role), 'INTERN', 'EMPLOYEE', 'MANAGER', 'PRIMARY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'])].sort().map((item) => <option key={item} value={item}>{displayName(item)}</option>)}</select></label>
          <label className="text-xs font-semibold text-slate-500">Company<select className="input-field mt-1 py-2" value={companyId} onChange={(event) => setCompanyId(event.target.value)}><option value="">All companies</option>{overview?.companies.map((company) => <option key={company.companyId} value={company.companyId}>{company.companyName}</option>)}</select></label>
          <label className="text-xs font-semibold text-slate-500">Portal module<select className="input-field mt-1 py-2" value={moduleName} onChange={(event) => setModuleName(event.target.value)}><option value="">All portals</option><option value="INTERN">Intern portal</option><option value="EMPLOYEE">Employee portal</option><option value="COMPANY_ADMIN">Company admin</option><option value="PLATFORM_ADMIN">Platform admin</option></select></label>
          <label className="text-xs font-semibold text-slate-500">State<select className="input-field mt-1 py-2" value={selectedState} onChange={(event) => { setSelectedState(event.target.value); setSelectedDistrict(''); setSelectedCity(''); }}><option value="">All states</option>{states.map((item) => <option key={item.state} value={item.state}>{item.state}</option>)}</select></label>
          <label className="text-xs font-semibold text-slate-500">District<select className="input-field mt-1 py-2" disabled={!selectedState} value={selectedDistrict} onChange={(event) => { setSelectedDistrict(event.target.value); setSelectedCity(''); }}><option value="">All districts</option>{districts.map((item) => <option key={item.district} value={item.district}>{item.district}</option>)}</select></label>
          <label className="text-xs font-semibold text-slate-500">City<select className="input-field mt-1 py-2" disabled={!selectedState} value={selectedCity} onChange={(event) => setSelectedCity(event.target.value)}><option value="">All cities</option>{[...new Set(cities.map((item) => item.city))].map((city) => <option key={city} value={city}>{city}</option>)}</select></label>
        </div>
        {range === 'custom' && <div className="mt-3 flex flex-wrap items-end gap-3"><label className="text-xs font-semibold text-slate-500">From<input type="date" className="input-field mt-1 py-2" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} /></label><label className="text-xs font-semibold text-slate-500">To<input type="date" className="input-field mt-1 py-2" value={customTo} onChange={(event) => setCustomTo(event.target.value)} /></label></div>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">Geo location is estimated from IP; VPNs and mobile carriers may affect accuracy. Browser GPS is never requested.</p><button type="button" onClick={clearFilters} className="text-xs font-semibold text-teal-800 hover:text-teal-950">Clear filters</button></div>
      </section>

      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{error}</div>}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Registered users" value={overview?.totals.registeredUsers || 0} note={`${overview?.totals.activeUsers || 0} active accounts`} icon={Users} accent="bg-blue-50 text-blue-800" />
        <MetricCard label="Unique users today" value={overview?.totals.uniqueLoggedInToday || 0} note="Distinct accounts with a login today" icon={Activity} accent="bg-emerald-50 text-emerald-800" />
        <MetricCard label="Currently online" value={overview?.totals.onlineUsers || 0} note={`${overview?.totals.onlineSessions || 0} sessions active in last 2 min`} icon={Smartphone} accent="bg-teal-50 text-teal-800" />
        <MetricCard label="Sessions today" value={overview?.totals.totalSessionsToday || 0} note={`${overview?.totals.totalSessions || 0} sessions in selected range`} icon={Clock3} accent="bg-amber-50 text-amber-800" />
        <MetricCard label="First-time login users" value={overview?.totals.newUsersLoggedIn || 0} note="First recorded successful login" icon={Users} accent="bg-violet-50 text-violet-800" />
        <MetricCard label="Known cities" value={overview?.totals.uniqueCities || 0} note="Cities with approximate IP location" icon={MapPinned} accent="bg-rose-50 text-rose-800" />
        <MetricCard label="Known states" value={overview?.totals.uniqueStates || 0} note="States with approximate IP location" icon={Building2} accent="bg-cyan-50 text-cyan-800" />
        <MetricCard label="Countries" value={countries.length} note={countries.map((item) => item.country).slice(0, 2).join(', ') || 'No location data yet'} icon={CalendarDays} accent="bg-slate-100 text-slate-700" />
      </section>

      {isLoading && !overview ? <div className="card p-8 text-center text-sm text-slate-500">Loading login analytics…</div> : <>
        <IndiaLoginMap states={states} districts={districts} cities={cities} selectedState={selectedState} selectedDistrict={selectedDistrict} onSelectState={(state) => { setSelectedState(state); setSelectedDistrict(''); setSelectedCity(''); }} onSelectDistrict={(district) => { setSelectedDistrict(district); setSelectedCity(''); }} onSelectCity={setSelectedCity} />

        {cityDetail && <section className="grid gap-3 rounded-lg border border-teal-200 bg-teal-50/50 p-4 sm:grid-cols-2 xl:grid-cols-5"><div className="xl:col-span-5"><p className="text-xs font-semibold uppercase tracking-wide text-teal-800">Selected city</p><h2 className="mt-1 text-lg font-semibold text-slate-950">{cityDetail.city}, {cityDetail.state}</h2></div><div><p className="text-xs text-slate-500">Login sessions</p><p className="mt-1 text-xl font-semibold">{cityDetail.sessions}</p></div><div><p className="text-xs text-slate-500">Unique users</p><p className="mt-1 text-xl font-semibold">{cityDetail.unique_users}</p></div><div><p className="text-xs text-slate-500">Online now</p><p className="mt-1 text-xl font-semibold">{cityDetail.online_users}</p></div><div><p className="text-xs text-slate-500">Companies</p><p className="mt-1 text-xl font-semibold">{cityDetail.companies}</p></div><div><p className="text-xs text-slate-500">Most recent login</p><p className="mt-1 text-sm font-semibold">{cityDetail.most_recent_login ? dateTime(cityDetail.most_recent_login) : '—'}</p></div></section>}

        <section className="grid gap-4 xl:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-5"><div className="mb-4"><h2 className="font-semibold text-slate-900">Top states by sessions</h2><p className="mt-1 text-xs text-slate-500">Login session volume for current filters.</p></div>{states.length ? <DashboardBarChart data={stateChart} options={{ responsive: true, indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { ticks: { autoSkip: false } } } }} /> : <p className="py-8 text-center text-sm text-slate-500">No located state data.</p>}</div>
          <div className="rounded-lg border border-slate-200 bg-white p-5"><div className="mb-4"><h2 className="font-semibold text-slate-900">Company login sessions</h2><p className="mt-1 text-xs text-slate-500">Actual session totals within the selected date range.</p></div>{overview?.companies.length ? <DashboardBarChart data={companyChart} options={{ responsive: true, indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { ticks: { autoSkip: false } } } }} /> : <p className="py-8 text-center text-sm text-slate-500">No company login data.</p>}</div>
        </section>

        <section className="grid gap-4 xl:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Role-wise logins</h2><p className="mt-1 text-xs text-slate-500">Sessions and distinct users.</p></div><div className="divide-y divide-slate-100">{overview?.roles.map((item) => <div key={item.role} className="flex items-center justify-between gap-3 px-5 py-3"><span className="text-sm font-medium text-slate-800">{displayName(item.role)}</span><span className="text-xs tabular-nums text-slate-500">{item.unique_users} users · <strong className="text-slate-800">{item.sessions} sessions</strong></span></div>)}{!overview?.roles.length && <p className="p-6 text-center text-sm text-slate-500">No login data in this range.</p>}</div></div>
          <div className="rounded-lg border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold text-slate-900">Top cities</h2><p className="mt-1 text-xs text-slate-500">Aggregated login volume within the selected range.</p></div><div className="divide-y divide-slate-100">{overview?.topCities.map((item) => <button key={`${item.city}-${item.state}`} type="button" onClick={() => { setSelectedState(item.state); setSelectedCity(item.city); }} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50"><span className="text-sm font-medium text-slate-800">{item.city}<span className="ml-2 text-xs font-normal text-slate-500">{item.state}</span></span><span className="text-xs font-semibold text-slate-600">{item.sessions} sessions · {item.unique_users} users</span></button>)}{!overview?.topCities.length && <p className="p-6 text-center text-sm text-slate-500">City data will appear when GeoIP lookup is configured.</p>}</div></div>
        </section>

        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="font-semibold text-slate-900">Recent login activity</h2><p className="mt-1 text-xs text-slate-500">Latest successful login sessions across portals.</p></div><span className="text-xs text-slate-500">IP addresses are withheld from this view</span></div><div className="overflow-x-auto"><table className="w-full min-w-[1080px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3 font-semibold">Login time</th><th className="px-4 py-3 font-semibold">User</th><th className="px-4 py-3 font-semibold">Company</th><th className="px-4 py-3 font-semibold">Role / portal</th><th className="px-4 py-3 font-semibold">Approximate location</th><th className="px-4 py-3 font-semibold">Device</th></tr></thead><tbody className="divide-y divide-slate-100">{overview?.recent.map((login) => <tr key={login.id} className="hover:bg-slate-50"><td className="whitespace-nowrap px-5 py-3 text-slate-600">{dateTime(login.login_datetime)}</td><td className="px-4 py-3"><p className="font-medium text-slate-800">{login.user_name}</p><p className="mt-1 text-xs text-slate-500">{login.user_email}</p></td><td className="px-4 py-3 font-medium text-slate-800">{login.company_name}</td><td className="px-4 py-3"><p className="font-medium text-slate-800">{displayName(login.user_role)}</p><p className="mt-1 text-xs text-slate-500">{displayName(login.application_module)}</p></td><td className="px-4 py-3 text-slate-600">{[login.city, login.district, login.state, login.country].filter((value) => value && value !== 'Unknown').join(', ') || 'Unknown location'}</td><td className="px-4 py-3 text-slate-600">{login.device_type} · {login.browser} · {login.operating_system}</td></tr>)}{!overview?.recent.length && <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500">No logins recorded for this date range.</td></tr>}</tbody></table></div></section>
      </>}
    </div>
  </DashboardLayout>;
}

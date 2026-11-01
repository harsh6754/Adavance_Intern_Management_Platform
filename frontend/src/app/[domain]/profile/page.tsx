'use client';

import { useState } from 'react';
import { Check, Lock, UserRound, X } from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth } from '@/lib/auth-context';

const PERMISSION_GROUPS = [
  { title: 'Dashboard', items: [{ label: 'View dashboard', value: 'VIEW_DASHBOARD' }] },
  { title: 'Employee Management', items: [{ label: 'View employees', value: 'VIEW_EMPLOYEES' }, { label: 'Create employee', value: 'CREATE_EMPLOYEE' }, { label: 'Edit employee', value: 'EDIT_EMPLOYEE' }, { label: 'Delete employee', value: 'DELETE_EMPLOYEE' }] },
  { title: 'Intern Management', items: [{ label: 'View interns', value: 'VIEW_INTERNS' }, { label: 'Create intern', value: 'CREATE_INTERN' }, { label: 'Edit intern', value: 'EDIT_INTERN' }, { label: 'Delete intern', value: 'DELETE_INTERN' }] },
  { title: 'Task Management', items: [{ label: 'View tasks', value: 'VIEW_TASKS' }, { label: 'Create tasks', value: 'CREATE_TASK' }, { label: 'Assign tasks', value: 'ASSIGN_TASK' }, { label: 'Update tasks', value: 'UPDATE_TASK' }, { label: 'Delete tasks', value: 'DELETE_TASK' }] },
  { title: 'Leave Management', items: [{ label: 'Apply leave', value: 'APPLY_LEAVE' }, { label: 'View leave', value: 'VIEW_LEAVE' }, { label: 'Approve leave', value: 'APPROVE_LEAVE' }] },
  { title: 'Attendance', items: [{ label: 'View attendance', value: 'VIEW_ATTENDANCE' }, { label: 'Manage attendance', value: 'MANAGE_ATTENDANCE' }] },
  { title: 'Certificate Management', items: [{ label: 'Manage certificate templates', value: 'MANAGE_CERTIFICATE_TEMPLATES' }, { label: 'Issue certificates', value: 'ISSUE_CERTIFICATES' }] },
  { title: 'Online Sessions', items: [{ label: 'View sessions', value: 'VIEW_ONLINE_SESSION' }, { label: 'Create sessions', value: 'CREATE_ONLINE_SESSION' }, { label: 'Schedule sessions', value: 'SCHEDULE_ONLINE_SESSION' }, { label: 'Edit sessions', value: 'EDIT_ONLINE_SESSION' }, { label: 'Start or join sessions', value: 'START_ONLINE_SESSION' }, { label: 'Manage participants', value: 'MANAGE_ONLINE_SESSION_PARTICIPANTS' }] },
  { title: 'Company Settings', items: [{ label: 'Manage company settings', value: 'MANAGE_COMPANY_SETTINGS' }] },
] as const;

export default function ProfilePage({ params }: { params: { domain: string } }) {
  const { user, company } = useAuth();
  const [tab, setTab] = useState<'details' | 'permissions'>('details');
  const permissions = user?.permissions || [];

  if (!user) return null;

  return (
    <DashboardLayout domain={params.domain}>
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-600">Account center</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">My Profile</h1>
          <p className="mt-1 text-sm text-slate-500">View your employee information and access assigned by your company administrator.</p>
        </div>

        <div className="flex gap-2 border-b border-slate-200">
          <button type="button" onClick={() => setTab('details')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'details' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500'}`}><UserRound className="mr-2 inline h-4 w-4" />Profile Details</button>
          <button type="button" onClick={() => setTab('permissions')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'permissions' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500'}`}><Lock className="mr-2 inline h-4 w-4" />Application Permissions</button>
        </div>

        {tab === 'details' ? (
          <div className="grid gap-6 lg:grid-cols-[1fr,280px]">
            <div className="card space-y-6">
              <section><h2 className="mb-4 text-lg font-bold text-slate-900">Personal Information</h2><div className="grid gap-4 sm:grid-cols-2"><Info label="Full name" value={`${user.firstName} ${user.lastName}`} /><Info label="Email address" value={user.email || 'Not available'} /><Info label="Employee ID" value={user.employeeId || 'Not assigned'} /></div></section>
              <section className="border-t border-slate-100 pt-6"><h2 className="mb-4 text-lg font-bold text-slate-900">Professional Information</h2><div className="grid gap-4 sm:grid-cols-2"><Info label="Designation" value={user.role.replaceAll('_', ' ')} /><Info label="Company" value={company?.name || 'Not available'} /><Info label="Company code" value={company?.company_code || 'Not available'} /></div></section>
            </div>
            <div className="card h-fit bg-slate-900 text-white"><p className="text-xs font-semibold uppercase tracking-wider text-blue-300">Access summary</p><p className="mt-3 text-4xl font-bold">{permissions.length}</p><p className="mt-1 text-sm text-slate-300">permissions assigned</p><div className="mt-6 flex items-center gap-2 text-sm text-emerald-300"><Check className="h-4 w-4" /> Managed by company admin</div></div>
          </div>
        ) : (
          <div className="card"><div className="mb-5 flex items-start justify-between"><div><h2 className="text-xl font-bold text-slate-900">Application Permissions</h2><p className="mt-1 text-sm text-slate-500">Read-only access summary for your employee account.</p></div><Lock className="h-5 w-5 text-slate-400" /></div><div className="grid gap-4 md:grid-cols-2">{PERMISSION_GROUPS.map((group) => <section key={group.title} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><h3 className="mb-3 font-semibold text-slate-800">{group.title}</h3><div className="space-y-2">{group.items.map((item) => { const allowed = permissions.includes(item.value); return <div key={item.value} className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-sm"><span className="text-slate-600">{item.label}</span>{allowed ? <span className="inline-flex items-center gap-1 font-semibold text-emerald-600"><Check className="h-4 w-4" />Allowed</span> : <span className="inline-flex items-center gap-1 text-slate-400"><X className="h-4 w-4" />Not assigned</span>}</div>; })}</div></section>)}</div></div>
        )}
      </div>
    </DashboardLayout>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 font-medium capitalize text-slate-800">{value}</p></div>;
}

'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Building2, Check, CircleAlert, Download, Eye, MessageSquareText,
  Plus, Search, Send, Star, Users, X,
} from 'lucide-react';
import { useApi, useAuth } from '@/lib/auth-context';

type QuestionType = 'TEXT' | 'RATING' | 'SINGLE_CHOICE';
type AudienceMode = 'ALL' | 'INDIVIDUAL';

interface FeedbackQuestion {
  id: string;
  label: string;
  type: QuestionType;
  required: boolean;
  options: string[];
}

interface FeedbackCompany {
  id: string;
  name: string;
  domain: string;
}

interface FeedbackUser {
  id: string;
  companyId: string;
  companyName: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
}

interface FeedbackFormSummary {
  id: string;
  company_id: string;
  company_name: string;
  domain: string;
  title: string;
  description: string;
  questions: FeedbackQuestion[];
  created_by: string;
  created_by_role: string;
  created_at: string;
  recipient_count: number;
  response_count: number;
}

interface FeedbackResponse {
  assignment_id: string;
  user_id: string;
  response: Array<{ questionId: string; value: string | number }> | null;
  assigned_at: string;
  submitted_at: string | null;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
}

interface FeedbackFormDetail {
  form: FeedbackFormSummary;
  responses: FeedbackResponse[];
}

const ROLE_LABELS: Record<string, string> = {
  INTERN: 'Intern', EMPLOYEE: 'Employee', ENGINEER: 'Engineer', SENIOR_EMPLOYEE: 'Senior employee',
  SENIOR_ENGINEER: 'Senior engineer', TEAM_LEAD: 'Team lead', MANAGER: 'Manager',
  SENIOR_MANAGER: 'Senior manager', DIRECTOR: 'Director', SENIOR_DIRECTOR: 'Senior director',
  VP: 'Vice president', SVP: 'Senior vice president', EVP: 'Executive vice president',
  CTO: 'CTO', CXO: 'CXO', CEO: 'CEO', PRIMARY_ADMIN: 'Company admin', SUPER_ADMIN: 'Company admin',
};
const ROLE_IDS = Object.keys(ROLE_LABELS);

function makeQuestion(): FeedbackQuestion {
  return { id: crypto.randomUUID(), label: '', type: 'TEXT', required: true, options: ['', ''] };
}

function displayDate(value: string) {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function StatusPill({ complete, total }: { complete: number; total: number }) {
  const done = complete >= total && total > 0;
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${done ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{complete} / {total} submitted</span>;
}

export default function FeedbackManagement({ platformMode, domain, canCreate = true }: { platformMode: boolean; domain: string; canCreate?: boolean }) {
  const api = useApi();
  const { user, company } = useAuth();
  const [companies, setCompanies] = useState<FeedbackCompany[]>([]);
  const [users, setUsers] = useState<FeedbackUser[]>([]);
  const [forms, setForms] = useState<FeedbackFormSummary[]>([]);
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [targetRoles, setTargetRoles] = useState<string[]>(['INTERN', 'EMPLOYEE', 'ENGINEER', 'SENIOR_EMPLOYEE', 'SENIOR_ENGINEER', 'TEAM_LEAD', 'MANAGER', 'DIRECTOR', 'PRIMARY_ADMIN', 'SUPER_ADMIN']);
  const [targetMode, setTargetMode] = useState<AudienceMode>('ALL');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState<FeedbackQuestion[]>([makeQuestion()]);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [formSearch, setFormSearch] = useState('');
  const [detail, setDetail] = useState<FeedbackFormDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [targetData, formData] = await Promise.all([
        canCreate ? api.get<{ companies: FeedbackCompany[]; users: FeedbackUser[]; roles: string[] }>('/feedback/targets') : Promise.resolve(null),
        api.get<FeedbackFormSummary[]>('/feedback/admin/forms'),
      ]);
      if (targetData) {
        setCompanies(targetData.companies);
        setUsers(targetData.users);
      }
      setForms(formData);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Feedback data could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [api, canCreate]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    if (!platformMode && company && selectedCompanies.length === 0) setSelectedCompanies([company.id]);
  }, [company, platformMode, selectedCompanies.length]);

  const eligibleUsers = useMemo(() => users.filter((recipient) =>
    selectedCompanies.includes(recipient.companyId)
      && (targetMode === 'INDIVIDUAL' ? targetRoles.includes(recipient.role) : true)
  ), [selectedCompanies, targetMode, targetRoles, users]);

  const filteredUsers = useMemo(() => {
    const query = recipientSearch.trim().toLowerCase();
    return eligibleUsers.filter((recipient) => !query ||
      `${recipient.firstName} ${recipient.lastName} ${recipient.email} ${recipient.companyName} ${recipient.role}`.toLowerCase().includes(query)
    );
  }, [eligibleUsers, recipientSearch]);

  const filteredForms = useMemo(() => {
    const query = formSearch.trim().toLowerCase();
    return forms.filter((form) => !query || `${form.title} ${form.company_name} ${form.domain}`.toLowerCase().includes(query));
  }, [formSearch, forms]);

  const updateQuestion = (id: string, update: Partial<FeedbackQuestion>) => {
    setQuestions((current) => current.map((question) => question.id === id ? { ...question, ...update } : question));
  };

  const toggleCompany = (companyId: string) => {
    setSelectedCompanies((current) => {
      const next = current.includes(companyId) ? current.filter((id) => id !== companyId) : [...current, companyId];
      setSelectedUsers([]);
      return next;
    });
  };

  const toggleRecipient = (userId: string) => {
    setSelectedUsers((current) => current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId]);
  };

  const toggleRole = (role: string) => {
    setTargetRoles((current) => current.includes(role) ? current.filter((item) => item !== role) : [...current, role]);
  };

  const createForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!selectedCompanies.length) { setError('Choose at least one company.'); return; }
    if (targetMode === 'INDIVIDUAL' && !selectedUsers.length) { setError('Choose at least one recipient.'); return; }
    if (!targetRoles.length) { setError('Choose at least one recipient role.'); return; }
    if (questions.some((question) => !question.label.trim())) { setError('Add a question label for each question.'); return; }
    if (questions.some((question) => question.type === 'SINGLE_CHOICE' && question.options.filter((option) => option.trim()).length < 2)) {
      setError('Each choice question needs at least two options.'); return;
    }

    setIsSaving(true);
    try {
      const cleanQuestions = questions.map((question) => ({
        ...question,
        label: question.label.trim(),
        options: question.type === 'SINGLE_CHOICE' ? question.options.map((option) => option.trim()).filter(Boolean) : [],
      }));
      const result = await api.post<{ forms: Array<{ recipientCount: number }>; message: string }>('/feedback/admin/forms', {
        title: title.trim(), description: description.trim(), questions: cleanQuestions,
        targetMode, companyIds: selectedCompanies,
        targetUserIds: targetMode === 'INDIVIDUAL' ? selectedUsers : [], targetRoles,
      });
      const recipientCount = result.forms.reduce((count, form) => count + form.recipientCount, 0);
      setNotice(`Feedback form created for ${recipientCount} recipient${recipientCount === 1 ? '' : 's'}.`);
      setTitle(''); setDescription(''); setQuestions([makeQuestion()]); setSelectedUsers([]); setTargetMode('ALL');
      await refresh();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Feedback form could not be created.');
    } finally {
      setIsSaving(false);
    }
  };

  const openResponses = async (formId: string) => {
    setError('');
    try {
      const responseDetail = await api.get<FeedbackFormDetail>(`/feedback/admin/forms/${formId}`);
      setDetail(responseDetail);
    } catch (detailError) {
      setError(detailError instanceof Error ? detailError.message : 'Feedback responses could not be loaded.');
    }
  };

  const downloadResponses = () => {
    if (!detail) return;
    const questionList = detail.form.questions;
    const rows: string[][] = [
      ['Company', 'Recipient', 'Email', 'Role', 'Submitted at', ...questionList.map((question) => question.label)],
      ...detail.responses.map((response) => {
        const answers = new Map((response.response || []).map((answer) => [answer.questionId, String(answer.value)]));
        return [detail.form.company_name, `${response.first_name} ${response.last_name}`, response.email, ROLE_LABELS[response.role] || response.role, response.submitted_at ? displayDate(response.submitted_at) : 'Pending', ...questionList.map((question) => answers.get(question.id) || '')];
      }),
    ];
    const csv = rows.map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${detail.form.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-responses.csv`; anchor.click(); URL.revokeObjectURL(url);
  };

  const formCount = forms.length;
  const responseCount = forms.reduce((total, form) => total + form.response_count, 0);
  const recipientCount = forms.reduce((total, form) => total + form.recipient_count, 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end"><div className="flex items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><MessageSquareText className="h-5 w-5" /></span><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-800">People insights</p><h1 className="mt-1 text-2xl font-bold text-slate-950">Feedback</h1><p className="mt-1 text-sm text-slate-500">{platformMode ? 'Create company-specific feedback and review responses across the platform.' : 'Create feedback for your company and review submitted responses.'}</p></div></div><button type="button" onClick={() => void refresh()} className="btn-secondary">Refresh data</button></header>

      {error && <div role="alert" className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {notice && <div role="status" className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><Check className="h-4 w-4" />{notice}</div>}

      <section className="grid gap-3 sm:grid-cols-3"><div className="card p-4"><p className="text-sm text-slate-500">Forms created</p><p className="mt-2 text-2xl font-semibold text-slate-950">{formCount}</p></div><div className="card p-4"><p className="text-sm text-slate-500">Responses received</p><p className="mt-2 text-2xl font-semibold text-slate-950">{responseCount}</p></div><div className="card p-4"><p className="text-sm text-slate-500">Assigned recipients</p><p className="mt-2 text-2xl font-semibold text-slate-950">{recipientCount}</p></div></section>

      {canCreate && <form onSubmit={createForm} className="card space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-teal-800">Form builder</p><h2 className="mt-1 text-lg font-semibold text-slate-950">Create feedback form</h2><p className="mt-1 text-sm text-slate-500">Respondents see the form in the app and submit once.</p></div><span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600"><Users className="h-3.5 w-3.5" />{targetMode === 'ALL' ? eligibleUsers.length : selectedUsers.length} recipients selected</span></div>

        <div className="grid gap-4 md:grid-cols-2"><label className="block text-sm font-medium text-slate-700 md:col-span-2">Form title<input className="input-field mt-1.5" required minLength={3} maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Quarterly team feedback" /></label><label className="block text-sm font-medium text-slate-700 md:col-span-2">Description<textarea className="input-field mt-1.5 min-h-20 resize-y" maxLength={3000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Share context for the feedback request." /></label></div>

        <fieldset className="border-t border-slate-100 pt-4"><legend className="text-sm font-semibold text-slate-900">Company audience</legend><p className="mt-1 text-xs text-slate-500">Platform Admin can select multiple companies. Company Admin is limited to their own.</p><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{companies.map((option) => <label key={option.id} className={`flex cursor-pointer items-center gap-3 rounded-md border p-3 ${selectedCompanies.includes(option.id) ? 'border-teal-300 bg-teal-50' : 'border-slate-200 hover:bg-slate-50'} ${!platformMode ? 'cursor-not-allowed opacity-80' : ''}`}><input type="checkbox" checked={selectedCompanies.includes(option.id)} disabled={!platformMode && option.id === company?.id} onChange={() => platformMode && toggleCompany(option.id)} className="h-4 w-4 accent-teal-700" /><Building2 className="h-4 w-4 shrink-0 text-slate-500" /><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{option.name}</span><span className="block text-xs text-slate-500">{option.domain}</span></span></label>)}</div></fieldset>

        <fieldset className="border-t border-slate-100 pt-4"><legend className="text-sm font-semibold text-slate-900">Who should receive it?</legend><div className="mt-3 flex flex-wrap gap-2"><label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${targetMode === 'ALL' ? 'border-teal-300 bg-teal-50 text-teal-950' : 'border-slate-200 text-slate-700'}`}><input type="radio" name="targetMode" checked={targetMode === 'ALL'} onChange={() => { setTargetMode('ALL'); setSelectedUsers([]); }} className="accent-teal-700" />All selected roles</label><label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${targetMode === 'INDIVIDUAL' ? 'border-teal-300 bg-teal-50 text-teal-950' : 'border-slate-200 text-slate-700'}`}><input type="radio" name="targetMode" checked={targetMode === 'INDIVIDUAL'} onChange={() => setTargetMode('INDIVIDUAL')} className="accent-teal-700" />Selected individuals</label></div>
          <div className="mt-4 flex flex-wrap gap-2">{ROLE_IDS.map((role) => <label key={role} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs ${targetRoles.includes(role) ? 'border-slate-300 bg-slate-100 text-slate-800' : 'border-slate-200 text-slate-500'}`}><input type="checkbox" checked={targetRoles.includes(role)} onChange={() => toggleRole(role)} className="h-3.5 w-3.5 accent-teal-700" />{ROLE_LABELS[role]}</label>)}</div>
          {targetMode === 'INDIVIDUAL' && <div className="mt-4 rounded-md border border-slate-200"><div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center"><label className="relative flex-1"><span className="sr-only">Search recipients</span><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input-field py-2 pl-9" placeholder="Search by name, email, role, company…" value={recipientSearch} onChange={(event) => setRecipientSearch(event.target.value)} /></label><span className="text-xs text-slate-500">{selectedUsers.length} selected</span></div><div className="max-h-56 divide-y divide-slate-100 overflow-y-auto">{filteredUsers.map((recipient) => <label key={`${recipient.companyId}:${recipient.id}`} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-50"><input type="checkbox" checked={selectedUsers.includes(recipient.id)} onChange={() => toggleRecipient(recipient.id)} className="h-4 w-4 accent-teal-700" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-900">{recipient.firstName} {recipient.lastName}</span><span className="block truncate text-xs text-slate-500">{recipient.email} · {recipient.companyName}</span></span><span className="shrink-0 text-xs text-slate-500">{ROLE_LABELS[recipient.role] || recipient.role}</span></label>)}{filteredUsers.length === 0 && <p className="p-5 text-center text-sm text-slate-500">No recipients match. Select a company and role first.</p>}</div></div>}
        </fieldset>

        <section className="border-t border-slate-100 pt-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-slate-900">Questions</h3><p className="mt-1 text-xs text-slate-500">Add open text, five-star rating, or single-choice questions.</p></div><button type="button" onClick={() => setQuestions((current) => [...current, makeQuestion()])} disabled={questions.length >= 30} className="btn-secondary gap-2"><Plus className="h-4 w-4" />Add question</button></div>
          <div className="mt-4 space-y-3">{questions.map((question, index) => <div key={question.id} className="rounded-lg border border-slate-200 p-4"><div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold text-slate-700">Question {index + 1}</p>{questions.length > 1 && <button type="button" aria-label={`Remove question ${index + 1}`} onClick={() => setQuestions((current) => current.filter((item) => item.id !== question.id))} className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-800"><X className="h-4 w-4" /></button>}</div><div className="mt-3 grid gap-3 md:grid-cols-[1fr_200px]"><input className="input-field" required maxLength={500} value={question.label} onChange={(event) => updateQuestion(question.id, { label: event.target.value })} placeholder="Enter the question" /><select className="input-field" value={question.type} onChange={(event) => updateQuestion(question.id, { type: event.target.value as QuestionType })}><option value="TEXT">Long answer</option><option value="RATING">Five-star rating</option><option value="SINGLE_CHOICE">Single choice</option></select></div><label className="mt-3 inline-flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={question.required} onChange={(event) => updateQuestion(question.id, { required: event.target.checked })} className="h-4 w-4 accent-teal-700" />Required response</label>{question.type === 'SINGLE_CHOICE' && <div className="mt-3 grid gap-2 sm:grid-cols-2">{question.options.map((option, optionIndex) => <div key={`${question.id}-${optionIndex}`} className="flex items-center gap-2"><input className="input-field py-2" value={option} onChange={(event) => updateQuestion(question.id, { options: question.options.map((current, currentIndex) => currentIndex === optionIndex ? event.target.value : current) })} placeholder={`Option ${optionIndex + 1}`} /><button type="button" aria-label="Remove choice" onClick={() => updateQuestion(question.id, { options: question.options.filter((_, currentIndex) => currentIndex !== optionIndex) })} disabled={question.options.length <= 2} className="rounded p-2 text-slate-500 hover:bg-rose-50 disabled:opacity-30"><X className="h-4 w-4" /></button></div>)}<button type="button" onClick={() => updateQuestion(question.id, { options: [...question.options, ''] })} disabled={question.options.length >= 12} className="text-left text-sm font-medium text-teal-800">+ Add option</button></div>}</div>)}</div>
        </section>

        <div className="flex justify-end border-t border-slate-100 pt-4"><button type="submit" disabled={isSaving} className="btn-primary gap-2"><Send className="h-4 w-4" />{isSaving ? 'Creating…' : 'Create and assign form'}</button></div>
      </form>}

      <section className="card overflow-hidden !p-0"><div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center"><div><h2 className="font-semibold text-slate-900">Feedback forms and responses</h2><p className="mt-1 text-sm text-slate-500">{platformMode ? 'Responses grouped by company.' : `Forms assigned in ${company?.name || domain}.`}</p></div><label className="relative w-full sm:w-72"><span className="sr-only">Search feedback forms</span><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="input-field py-2 pl-9" placeholder="Search title or company" value={formSearch} onChange={(event) => setFormSearch(event.target.value)} /></label></div>
        {isLoading ? <p className="p-8 text-center text-sm text-slate-500">Loading feedback…</p> : filteredForms.length ? <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3 font-semibold">Form</th>{platformMode && <th className="px-4 py-3 font-semibold">Company</th>}<th className="px-4 py-3 font-semibold">Created</th><th className="px-4 py-3 font-semibold">Responses</th><th className="px-5 py-3 text-right font-semibold">Details</th></tr></thead><tbody className="divide-y divide-slate-100">{filteredForms.map((form) => <tr key={form.id} className="hover:bg-slate-50"><td className="px-5 py-3"><p className="font-medium text-slate-900">{form.title}</p><p className="mt-1 text-xs text-slate-500">{form.questions.length} questions</p></td>{platformMode && <td className="px-4 py-3"><p className="font-medium text-slate-800">{form.company_name}</p><p className="text-xs text-slate-500">{form.domain}</p></td>}<td className="px-4 py-3 text-slate-600">{displayDate(form.created_at)}</td><td className="px-4 py-3"><StatusPill complete={form.response_count} total={form.recipient_count} /></td><td className="px-5 py-3 text-right"><button type="button" onClick={() => void openResponses(form.id)} className="inline-flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Eye className="h-4 w-4" />Review</button></td></tr>)}</tbody></table></div> : <div className="px-5 py-12 text-center"><MessageSquareText className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-800">No feedback forms found</p><p className="mt-1 text-sm text-slate-500">Create a form above to collect feedback from recipients.</p></div>}
      </section>

      {detail && <div className="fixed inset-0 z-[110] flex justify-end bg-slate-950/45" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setDetail(null); }}><aside className="flex h-full w-full max-w-3xl flex-col overflow-hidden border-l border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="feedback-detail-title"><header className="flex items-start justify-between gap-3 border-b border-slate-100 p-5"><div><button type="button" onClick={() => setDetail(null)} className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft className="h-3.5 w-3.5" />Back to forms</button><h2 id="feedback-detail-title" className="text-xl font-semibold text-slate-950">{detail.form.title}</h2><p className="mt-1 text-sm text-slate-500">{detail.form.company_name} · {detail.responses.filter((response) => response.submitted_at).length} of {detail.responses.length} responses</p></div><div className="flex gap-2"><button type="button" onClick={downloadResponses} className="btn-secondary gap-2"><Download className="h-4 w-4" />Export</button><button type="button" aria-label="Close responses" onClick={() => setDetail(null)} className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></div></header><div className="flex-1 space-y-5 overflow-y-auto p-5">{detail.responses.map((response) => { const answerMap = new Map((response.response || []).map((answer) => [answer.questionId, answer.value])); return <article key={response.assignment_id} className="rounded-lg border border-slate-200"><div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3"><div><p className="font-semibold text-slate-900">{response.first_name} {response.last_name}</p><p className="text-xs text-slate-500">{response.email} · {ROLE_LABELS[response.role] || response.role}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${response.submitted_at ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{response.submitted_at ? `Submitted ${displayDate(response.submitted_at)}` : 'Pending'}</span></div>{response.submitted_at && <div className="space-y-4 p-4">{detail.form.questions.map((question) => <div key={question.id}><p className="text-xs font-semibold uppercase text-slate-500">{question.label}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-800">{question.type === 'RATING' && answerMap.has(question.id) ? <span className="inline-flex items-center gap-1"><Star className="h-4 w-4 fill-amber-400 text-amber-500" />{answerMap.get(question.id)} / 5</span> : String(answerMap.get(question.id) ?? 'No answer')}</p></div>)}</div>}</article>; })}</div></aside></div>}
    </div>
  );
}
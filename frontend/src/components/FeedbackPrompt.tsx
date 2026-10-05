'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, LoaderCircle, MessageSquareText, Send, Star } from 'lucide-react';
import { useApi, useAuth } from '@/lib/auth-context';

interface FeedbackQuestion {
  id: string;
  label: string;
  type: 'TEXT' | 'RATING' | 'SINGLE_CHOICE';
  required: boolean;
  options?: string[];
}

interface AssignedFeedback {
  assignment_id: string;
  id: string;
  title: string;
  description: string;
  questions: FeedbackQuestion[];
}

export default function FeedbackPrompt() {
  const { user, isLoading } = useAuth();
  const api = useApi();
  const [forms, setForms] = useState<AssignedFeedback[]>([]);
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!user || isLoading) return;
    try {
      const pending = await api.get<AssignedFeedback[]>('/feedback/assigned');
      setForms(pending);
    } catch {
      // Keep the application usable if the feedback service is temporarily unavailable.
    }
  }, [api, isLoading, user]);

  useEffect(() => {
    if (!user || isLoading) return;
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 20000);
    return () => window.clearInterval(interval);
  }, [isLoading, refresh, user]);

  const currentForm = forms[0];
  useEffect(() => {
    setAnswers({});
    setError('');
  }, [currentForm?.assignment_id]);

  const submit = async () => {
    if (!currentForm) return;
    const incomplete = currentForm.questions.some((question) => question.required
      && (answers[question.id] === undefined || answers[question.id] === ''));
    if (incomplete) {
      setError('Please complete every required question.');
      return;
    }
    setError('');
    setIsSubmitting(true);
    try {
      await api.post(`/feedback/${currentForm.assignment_id}/submit`, {
        answers: currentForm.questions.map((question) => ({ questionId: question.id, value: answers[question.id] ?? '' })),
      });
      setForms((previous) => previous.filter((form) => form.assignment_id !== currentForm.assignment_id));
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Your response could not be submitted. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!currentForm || isLoading || !user) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="assigned-feedback-title">
      <section className="my-auto w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start gap-4 border-b border-slate-100 px-5 py-5 sm:px-7"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><MessageSquareText className="h-5 w-5" /></span><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-teal-800">Feedback requested</p><h1 id="assigned-feedback-title" className="mt-1 text-xl font-semibold text-slate-950">{currentForm.title}</h1>{currentForm.description && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600">{currentForm.description}</p>}</div></div>

        <div className="max-h-[60vh] space-y-5 overflow-y-auto px-5 py-5 sm:px-7">
          {currentForm.questions.map((question, index) => <fieldset key={question.id} className="space-y-2.5"><legend className="text-sm font-semibold text-slate-800">{index + 1}. {question.label}{question.required && <span className="ml-1 text-rose-700" aria-label="required">*</span>}</legend>
            {question.type === 'TEXT' && <textarea aria-label={question.label} value={String(answers[question.id] ?? '')} onChange={(event) => setAnswers((previous) => ({ ...previous, [question.id]: event.target.value }))} className="input-field min-h-24 resize-y" placeholder="Write your response…" />}
            {question.type === 'RATING' && <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={question.label}>{[1, 2, 3, 4, 5].map((rating) => <button key={rating} type="button" role="radio" aria-checked={answers[question.id] === rating} aria-label={`${rating} out of 5`} onClick={() => setAnswers((previous) => ({ ...previous, [question.id]: rating }))} className={`flex h-10 w-11 items-center justify-center gap-1 rounded-md border text-sm font-semibold ${answers[question.id] === rating ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Star className={`h-3.5 w-3.5 ${answers[question.id] === rating ? 'fill-amber-400 text-amber-500' : ''}`} />{rating}</button>)}</div>}
            {question.type === 'SINGLE_CHOICE' && <div className="grid gap-2 sm:grid-cols-2">{(question.options || []).map((option) => <label key={option} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2.5 text-sm ${answers[question.id] === option ? 'border-teal-300 bg-teal-50 text-teal-950' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}><input type="radio" name={question.id} checked={answers[question.id] === option} onChange={() => setAnswers((previous) => ({ ...previous, [question.id]: option }))} className="accent-teal-700" />{option}</label>)}</div>}
          </fieldset>)}
          {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">{error}</p>}
        </div>

        <footer className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7"><p className="text-xs text-slate-500">Submit your response to continue. Your answers are visible to the form administrator.</p><button type="button" onClick={() => void submit()} disabled={isSubmitting} className="btn-primary gap-2"><Send className="h-4 w-4" />{isSubmitting ? <><LoaderCircle className="h-4 w-4 animate-spin" />Submitting…</> : <><Check className="h-4 w-4" />Submit feedback</>}</button></footer>
      </section>
    </div>
  );
}
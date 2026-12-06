'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Video } from 'lucide-react';
import { formatTime } from '@/lib/date-format';

export interface DashboardScheduleItem {
  id: string;
  title: string;
  startTime: string;
  detail?: string;
}

export function DashboardSchedule({
  domain, items, loading, error,
}: {
  domain: string;
  items: DashboardScheduleItem[];
  loading: boolean;
  error?: string;
}) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(() => new Date().toDateString());
  const days = useMemo(() => {
    const firstWeekday = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
    return Array.from({ length: 42 }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index - firstWeekday + 1));
  }, [month]);
  const selectedItems = items.filter((item) => new Date(item.startTime).toDateString() === selectedDate);
  const upcomingItems = items
    .filter((item) => new Date(item.startTime).getTime() >= Date.now())
    .sort((left, right) => new Date(left.startTime).getTime() - new Date(right.startTime).getTime())
    .slice(0, 5);
  const agenda = selectedItems.length ? selectedItems : upcomingItems;
  const selectedLabel = new Date(selectedDate).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <section className="card overflow-hidden p-0" aria-label="Calendar and agenda">
      <div className="grid min-h-[22rem] lg:grid-cols-[0.9fr_1.1fr]">
        <div className="border-b border-slate-100 p-5 lg:border-b-0 lg:border-r sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-100 to-violet-100 text-violet-800"><CalendarDays className="h-5 w-5" /></span>
              <div><h3 className="font-semibold text-slate-900">Calendar</h3><p className="text-xs text-slate-500">Your schedule at a glance</p></div>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Previous month" onClick={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1))} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" aria-label="Next month" onClick={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1))} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>

          <p className="mt-4 text-center text-sm font-semibold text-slate-700">
            {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
          </p>
          <div className="mt-3 grid grid-cols-7 text-center text-[0.68rem] font-semibold uppercase tracking-wide text-slate-400">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day} className="py-2">{day}</span>)}
          </div>
          <div className="grid grid-cols-7 text-center">
            {days.map((day) => {
              const isCurrentMonth = day.getMonth() === month.getMonth();
              const isSelected = day.toDateString() === selectedDate;
              const hasEvent = items.some((item) => new Date(item.startTime).toDateString() === day.toDateString());
              return (
                <button
                  type="button"
                  key={day.toISOString()}
                  aria-label={day.toLocaleDateString()}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedDate(day.toDateString())}
                  className={`relative mx-auto my-0.5 flex h-9 w-9 items-center justify-center rounded-full text-sm transition ${isSelected ? 'bg-gradient-to-br from-sky-500 to-fuchsia-600 font-semibold text-white shadow-sm' : isCurrentMonth ? 'text-slate-700 hover:bg-violet-50' : 'text-slate-300 hover:bg-slate-50'}`}
                >
                  {day.getDate()}
                  {hasEvent && !isSelected && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-fuchsia-500" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div><h3 className="font-semibold text-slate-900">Agenda</h3><p className="mt-1 text-sm text-slate-500">{selectedItems.length ? selectedLabel : 'Upcoming sessions'}</p></div>
            <Link href={`/${domain}/online-sessions`} aria-label="Open all sessions" className="rounded-lg p-2 text-violet-700 transition hover:bg-violet-50"><Video className="h-5 w-5" /></Link>
          </div>
          {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
          {agenda.length ? (
            <div className="mt-4 space-y-3">
              {agenda.map((item, index) => (
                <div key={item.id} className={`flex items-center gap-3 rounded-xl border p-3 ${index === 0 ? 'border-transparent bg-gradient-to-r from-sky-500 to-fuchsia-600 text-white shadow-sm' : 'border-slate-100 bg-white text-slate-800'}`}>
                  <span className={`w-14 shrink-0 text-xs font-semibold ${index === 0 ? 'text-white/80' : 'text-slate-500'}`}><Clock3 className="mr-1 inline h-3.5 w-3.5" />{formatTime(item.startTime)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{item.title}</span>
                    <span className={`mt-0.5 block truncate text-xs ${index === 0 ? 'text-white/75' : 'text-slate-500'}`}>{item.detail || 'Company session'}</span>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">{loading ? 'Loading your schedule…' : 'No upcoming sessions scheduled.'}</p>
          )}
        </div>
      </div>
    </section>
  );
}

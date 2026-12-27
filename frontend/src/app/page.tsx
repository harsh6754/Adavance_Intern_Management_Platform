'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Bell,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Clock3,
  ClipboardList,
  FileText,
  GraduationCap,
  PlayCircle,
  Quote,
  Rocket,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Video,
} from 'lucide-react';

interface LandingPageMediaAsset {
  id: string;
  name: string;
  altText?: string | null;
  fileUrl: string;
  mimeType?: string | null;
  sectionKey?: string | null;
  status?: string;
}

interface LandingPageContent {
  hero: {
    badge?: string;
    title?: string;
    subtitle?: string;
    ctaText?: string;
    ctaUrl?: string;
    secondaryCtaText?: string;
    secondaryCtaUrl?: string;
  };
  featureIntro: {
    title?: string;
    subtitle?: string;
  };
  connectedWorkspace?: {
    title?: string;
    subtitle?: string;
    employeeTitle?: string;
    employeeDescription?: string;
    internTitle?: string;
    internDescription?: string;
    analyticsTitle?: string;
    analyticsDescription?: string;
    sessionsTitle?: string;
    sessionsDescription?: string;
  };
  benefits: string[];
  features: Array<{
    id: string;
    title: string;
    description?: string | null;
    imageUrl?: string | null;
    iconName?: string | null;
  }>;
  media: LandingPageMediaAsset[];
}

interface PublicPlatformData {
  stats: {
    companyCount: number;
    employeeCount: number;
    internCount: number;
  };
  testimonials: Array<{
    id: string;
    quote: string;
    role: string;
    submittedAt: string;
  }>;
}

const featureCards = [
  {
    icon: ClipboardList,
    title: 'Task Management',
    description: 'Assign work to one or many interns, define priorities, and track every submission from a single workspace.',
  },
  {
    icon: FileText,
    title: 'Document & Video Resources',
    description: 'Attach learning materials, guidelines, and reference videos directly to tasks for richer onboarding.',
  },
  {
    icon: Users,
    title: 'Intern Management',
    description: 'Organize interns by department, monitor group progress, and keep lifecycle updates centralized.',
  },
  {
    icon: BarChart3,
    title: 'Performance Tracking',
    description: 'Review productivity, completion trends, and performance insights through intuitive dashboards.',
  },
  {
    icon: CalendarCheck2,
    title: 'Attendance & Leave',
    description: 'Track attendance history, check-ins, check-outs, and leave requests without manual follow-up.',
  },
  {
    icon: Video,
    title: 'Online Sessions',
    description: 'Schedule sessions, share join links, and keep communication aligned for remote collaboration.',
  },
  {
    icon: Bell,
    title: 'Notifications',
    description: 'Keep employees and interns informed with reminders, task updates, and important announcements.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure & Role-Based',
    description: 'Protect sensitive operations with role-based access, secure authentication, and tenant-aware workflows.',
  },
];

const workflowSteps = [
  { title: 'Add Interns', description: 'Create profiles, assign departments, and prepare onboarding journeys for each intern.' },
  { title: 'Assign Tasks', description: 'Publish tasks with deadlines, priorities, instructions, and attached resources in seconds.' },
  { title: 'Monitor Progress', description: 'Track submissions, attendance, and engagement through a live operational view.' },
  { title: 'Evaluate Performance', description: 'Use analytics to review outcomes, provide feedback, and improve future onboarding.' },
];

const benefits = [
  'Reduce manual intern management overhead',
  'Centralize task, attendance, and performance data',
  'Improve visibility across teams and departments',
  'Strengthen collaboration between employees and interns',
  'Create a structured path for learning and growth',
  'Save time with automated workflows and reporting',
];

export default function HomePage() {
  const [content, setContent] = useState<LandingPageContent | null>(null);
  const [platformData, setPlatformData] = useState<PublicPlatformData | null>(null);
  const [platformDataError, setPlatformDataError] = useState(false);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);

  useEffect(() => {
    const loadContent = async () => {
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api'}/content/public`);
        const data = await res.json();
        setContent(data);
      } catch {
        setContent(null);
      }
    };

    loadContent();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/$/, '');

    fetch(`${apiBase}/feedback/public`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Failed to load public platform data');
        return response.json() as Promise<PublicPlatformData>;
      })
      .then(setPlatformData)
      .catch(() => {
        if (!controller.signal.aborted) setPlatformDataError(true);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!content?.media?.length) return;
    const interval = setInterval(() => {
      setActiveMediaIndex((previous) => (previous + 1) % content.media.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [content?.media]);

  const hero = content?.hero;
  const featureIntro = content?.featureIntro;
  const connectedWorkspace = content?.connectedWorkspace;
  const benefitList = content?.benefits || benefits;
  const featureList = content?.features?.length ? content.features : featureCards;
  const mediaItems = content?.media || [];
  const workspaceCards = [
    { title: connectedWorkspace?.employeeTitle || 'Employee Dashboard', description: connectedWorkspace?.employeeDescription || 'Assign work and review progress', icon: Users },
    { title: connectedWorkspace?.internTitle || 'Intern Dashboard', description: connectedWorkspace?.internDescription || 'View tasks and access resources', icon: GraduationCap },
    { title: connectedWorkspace?.analyticsTitle || 'Analytics', description: connectedWorkspace?.analyticsDescription || 'Track performance and productivity', icon: BarChart3 },
    { title: connectedWorkspace?.sessionsTitle || 'Online Sessions', description: connectedWorkspace?.sessionsDescription || 'Host remote learning and check-ins', icon: Video },
  ];

  return (
    <div className="min-h-screen overflow-hidden bg-[#f8fafc] text-slate-900 selection:bg-teal-100 selection:text-teal-950">
      <nav className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
          <Link href="/" className="group flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-950 text-white shadow-sm transition group-hover:bg-teal-800">
              <Building2 className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-bold tracking-tight text-slate-950">Intern Dashboard</span>
              <span className="block text-[11px] font-medium text-slate-500">People & program operations</span>
            </span>
          </Link>
          <div className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="transition hover:text-teal-800">Platform</a>
            <a href="#how-it-works" className="transition hover:text-teal-800">How it works</a>
            <a href="#benefits" className="transition hover:text-teal-800">Why us</a>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/login" className="hidden rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 sm:inline-flex">Sign in</Link>
            <Link href="/register" className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800">Get started <ArrowUpRight className="h-4 w-4" /></Link>
          </div>
        </div>
      </nav>

      <main>
        <section className="relative isolate">
          <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[42rem] bg-[radial-gradient(ellipse_at_75%_10%,rgba(20,184,166,0.12),transparent_38%),linear-gradient(180deg,#f0fdfa_0%,#f8fafc_70%)]" />
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 pb-16 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[0.95fr_1.05fr] lg:px-8 lg:pb-24 lg:pt-24">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-teal-900 shadow-sm">
              <Sparkles className="h-3.5 w-3.5 text-teal-700" />
              {hero?.badge || 'The operating system for internship programs'}
            </div>
            <h1 className="mt-7 text-[2.7rem] font-semibold leading-[1.08] tracking-[-0.045em] text-slate-950 sm:text-6xl lg:text-[4.15rem]">
              {hero?.title || <>Turn early talent into your team&apos;s <span className="text-teal-700">next advantage.</span></>}
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
              {hero?.subtitle || 'One thoughtful workspace to onboard interns, guide meaningful work, and see progress clearly—from their first day to their final milestone.'}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={hero?.ctaUrl || '/register'} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition hover:-translate-y-0.5 hover:bg-teal-800">
                {hero?.ctaText || 'Build your program'} <ArrowRight className="h-4 w-4" />
              </Link>
              <a href={hero?.secondaryCtaUrl || '#features'} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-6 py-3.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-white">
                <PlayCircle className="h-4 w-4 text-teal-700" /> {hero?.secondaryCtaText || 'Explore the platform'}
              </a>
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs font-medium text-slate-600">
              <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-teal-700" />Simple to roll out</span>
              <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-teal-700" />Role-aware by design</span>
              <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-teal-700" />Built for growing teams</span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-2xl lg:ml-auto">
            <div className="absolute -inset-5 -z-10 rounded-[2.5rem] bg-teal-200/30 blur-2xl" />
            <div className="overflow-hidden rounded-[1.6rem] border border-slate-200 bg-white shadow-[0_35px_100px_-45px_rgba(15,23,42,0.35)]">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 text-white"><Building2 className="h-4 w-4" /></div>
                  <div><p className="text-sm font-semibold text-slate-900">Program overview</p><p className="text-xs text-slate-500">Your people, at a glance</p></div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600"><span className="h-1.5 w-1.5 rounded-full bg-teal-600" />Example workspace</span>
              </div>
              <div className="grid gap-3 bg-slate-50/70 p-4 sm:grid-cols-3 sm:p-5">
                <div className="rounded-xl border border-slate-200/80 bg-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-500">Active companies</span><Building2 className="h-4 w-4 text-teal-700" /></div><p className="mt-3 text-2xl font-bold tracking-tight text-slate-950">{platformData?.stats.companyCount.toLocaleString() ?? '—'}</p><p className="mt-1 text-[11px] text-slate-500">Organizations on the platform</p></div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-500">Employees</span><Users className="h-4 w-4 text-teal-700" /></div><p className="mt-3 text-2xl font-bold tracking-tight text-slate-950">{platformData?.stats.employeeCount.toLocaleString() ?? '—'}</p><p className="mt-1 text-[11px] text-slate-500">Active team members</p></div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-500">Interns</span><GraduationCap className="h-4 w-4 text-teal-700" /></div><p className="mt-3 text-2xl font-bold tracking-tight text-slate-950">{platformData?.stats.internCount.toLocaleString() ?? '—'}</p><p className="mt-1 text-[11px] text-slate-500">Active learning journeys</p></div>
              </div>
              <div className="grid gap-5 p-5 sm:grid-cols-[1.1fr_0.9fr] sm:p-6">
                <div>
                  <div className="flex items-start justify-between"><div><p className="text-sm font-semibold text-slate-900">Program activity</p><p className="mt-1 text-xs text-slate-500">Task progress this week</p></div><span className="rounded-lg bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800">This week</span></div>
                  <div className="mt-5 flex h-32 items-end gap-2 border-b border-l border-slate-100 px-2 pb-0.5 pt-3">
                    {[42, 58, 48, 76, 63, 89, 70, 96, 78, 84, 66, 92].map((height, index) => <div key={index} className="group relative flex h-full flex-1 items-end"><div className={`w-full rounded-t-md transition ${index === 7 ? 'bg-teal-600' : 'bg-teal-200 group-hover:bg-teal-400'}`} style={{ height: `${height}%` }} /></div>)}
                  </div>
                  <div className="mt-2 flex justify-between text-[10px] font-medium text-slate-400"><span>Mon</span><span>Wed</span><span>Fri</span><span>Today</span></div>
                </div>
                <div>
                  <div className="flex items-center justify-between"><div><p className="text-sm font-semibold text-slate-900">Upcoming</p><p className="mt-1 text-xs text-slate-500">Next on the program</p></div><CalendarCheck2 className="h-4 w-4 text-slate-400" /></div>
                  <div className="mt-4 space-y-3">
                    <div className="flex gap-3 rounded-xl border border-slate-100 p-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><ClipboardList className="h-4 w-4" /></span><div className="min-w-0"><p className="truncate text-xs font-semibold text-slate-800">Product research brief</p><p className="mt-1 text-[10px] text-slate-500">Due today · Design team</p></div></div>
                    <div className="flex gap-3 rounded-xl border border-slate-100 p-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-700"><Video className="h-4 w-4" /></span><div className="min-w-0"><p className="truncate text-xs font-semibold text-slate-800">Weekly mentor check-in</p><p className="mt-1 text-[10px] text-slate-500">Tomorrow · 10:30 AM</p></div></div>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3.5 text-[11px] text-slate-500 sm:px-6">
                <span className="inline-flex items-center gap-1.5"><BadgeCheck className="h-3.5 w-3.5 text-teal-700" />A more connected intern experience</span>
                <span>Illustrative preview · sample data</span>
              </div>
            </div>
          </div>
          </div>
        </section>

        {mediaItems.length > 0 && (
          <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-800">Media library</p>
                  <h2 className="mt-2 text-2xl font-semibold text-slate-900">Application Highlights</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">Auto rotating every 5s</span>
              </div>
              <div className="media-carousel-shell">
                <div className="media-carousel-track" style={{ transform: `translateX(-${activeMediaIndex * 100}%)` }}>
                  {mediaItems.map((item) => (
                    <article key={item.id} className="media-carousel-slide">
                      <div className="media-carousel-image-wrap">
                        <img src={item.fileUrl} alt={item.altText || item.name} className="media-carousel-image" />
                      </div>
                      <div className="media-carousel-copy">
                        <span className="media-category">{item.sectionKey || 'Platform Asset'}</span>
                        <h3>{item.name}</h3>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
              <div className="mt-4 flex items-center justify-center gap-2">
                {mediaItems.map((item, idx) => (
                  <button key={item.id} onClick={() => setActiveMediaIndex(idx)} className={`h-2 rounded-full transition-all ${activeMediaIndex === idx ? 'w-7 bg-teal-700' : 'w-2 bg-slate-300'}`} aria-label={`Show ${item.name}`} />
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="rounded-3xl border border-slate-200 bg-white/80 p-8 shadow-sm">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-800">A connected workspace</p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900">{connectedWorkspace?.title || 'A complete platform designed for modern teams.'}</h2>
              <p className="mt-4 text-lg text-slate-600">{connectedWorkspace?.subtitle || 'From task execution to performance reviews, the experience is built to feel polished, intuitive, and ready for enterprise use.'}</p>
            </div>
            <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {workspaceCards.map(({ title, description, icon: Icon }) => (
                <div key={title} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 flex h-24 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-800"><Icon className="h-6 w-6" /></span>
                  </div>
                  <h3 className="font-semibold text-slate-900">{title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-800">The platform</p>
            <h2 className="mt-3 text-3xl font-semibold text-slate-900 sm:text-4xl">{featureIntro?.title || 'Everything needed to run a structured, high-impact internship program.'}</h2>
            {featureIntro?.subtitle ? <p className="mt-4 text-lg text-slate-600">{featureIntro.subtitle}</p> : null}
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {featureList.map((feature, index) => {
              const Icon = featureCards.find((item) => item.title === feature.title)?.icon || ClipboardList;
              const featureKey = 'id' in feature && feature.id ? feature.id : `${feature.title}-${index}`;
              return (
                <div key={featureKey} className="card transition hover:-translate-y-1 hover:shadow-lg">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-800">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h3 className="mt-5 text-lg font-semibold text-slate-900">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-7 text-slate-600">{feature.description || 'A polished capability for modern internship programs.'}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="rounded-3xl border border-slate-200 bg-slate-900 px-6 py-10 text-white sm:px-8 lg:px-10">
            <div className="text-center">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-300">How it works</p>
              <h2 className="mt-3 text-3xl font-semibold sm:text-4xl">A simple workflow that turns complex operations into a clear process.</h2>
            </div>
            <div className="mt-10 grid gap-6 lg:grid-cols-4">
              {workflowSteps.map((step, index) => (
                <div key={step.title} className="rounded-2xl border border-white/10 bg-white/10 p-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-500/20 text-sm font-semibold text-teal-200">
                    0{index + 1}
                  </div>
                  <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-7 text-slate-300">{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-teal-50 via-white to-slate-50 px-6 py-8 sm:flex-row sm:items-end sm:px-8">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-800">Community voices</p>
                <h2 className="mt-3 text-3xl font-semibold text-slate-900">Feedback from the people who make it work.</h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">Hear from company administrators, employees, and interns using the platform.</p>
              </div>
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-teal-100 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                Recent platform feedback
              </div>
            </div>
            {platformDataError ? (
              <p className="px-6 py-10 text-center text-sm text-slate-500 sm:px-8">Feedback is temporarily unavailable. Please try again later.</p>
            ) : platformData?.testimonials.length ? (
              <div className="grid gap-4 p-6 sm:grid-cols-2 sm:p-8 lg:grid-cols-3">
                {platformData.testimonials.slice(0, 5).map((testimonial) => (
                  <article key={testimonial.id} className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
                    <Quote className="h-5 w-5 text-teal-700" />
                    <p className="mt-4 flex-1 whitespace-pre-wrap text-sm leading-7 text-slate-700">{testimonial.quote}</p>
                    <div className="mt-5 border-t border-slate-200 pt-4">
                      <p className="text-sm font-semibold text-slate-900">{testimonial.role}</p>
                      <p className="mt-1 text-xs text-slate-500">{new Date(testimonial.submittedAt).toLocaleDateString()}</p>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="px-6 py-10 text-center text-sm text-slate-500 sm:px-8">
                {platformData ? 'Feedback will appear here once responses are submitted.' : 'Loading community feedback…'}
              </p>
            )}
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl gap-6 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div className="card">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-800">For employees & managers</p>
            <h3 className="mt-3 text-2xl font-semibold text-slate-900">Give teams the clarity to lead effectively.</h3>
            <ul className="mt-5 space-y-3 text-sm text-slate-600">
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Assign and organize tasks with priorities and deadlines.</li>
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Monitor submissions, attendance, and intern activity in one place.</li>
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Host online sessions and review performance at a glance.</li>
            </ul>
          </div>
          <div className="card">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-800">For interns</p>
            <h3 className="mt-3 text-2xl font-semibold text-slate-900">Create a structured and engaging intern experience.</h3>
            <ul className="mt-5 space-y-3 text-sm text-slate-600">
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> View assigned tasks, deadlines, and helpful resources in one place.</li>
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Access document and video attachments directly from each task.</li>
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Join sessions, track progress, and stay informed through updates.</li>
            </ul>
          </div>
        </section>

        <section id="benefits" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
          <div className="grid gap-8 rounded-3xl border border-slate-200 bg-white/80 p-8 shadow-sm lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-teal-800">Why teams choose us</p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900">A stronger internship program starts with clearer systems.</h2>
              <p className="mt-4 text-lg text-slate-600">The platform helps teams reduce manual effort while improving visibility, accountability, and learning outcomes.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {benefitList.map((benefit) => (
                <div key={benefit} className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <Rocket className="mt-0.5 h-5 w-5 text-teal-700" />
                  <p className="text-sm text-slate-700">{benefit}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-slate-950 px-8 py-12 text-center text-white shadow-xl sm:px-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-500/20 text-teal-200">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h2 className="mt-6 text-3xl font-semibold sm:text-4xl">Built for trust, accountability, and growth.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-300">Secure authentication, role-based access, private tenant workflows, and an enterprise-ready experience give organizations confidence at every stage.</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/register" className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-50">Get started <ArrowRight className="h-4 w-4" /></Link>
              <Link href="/login" className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-white/10">Sign in</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white/70 py-10">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 text-sm text-slate-600 sm:px-6 lg:grid-cols-4 lg:px-8">
          <div>
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Building2 className="h-5 w-5 text-teal-700" /> Intern Dashboard
            </div>
            <p className="mt-3 leading-7">A polished platform for managing interns, tasks, attendance, sessions, and performance from one centralized experience.</p>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Platform</h3>
            <ul className="mt-3 space-y-2">
              <li><a href="#features" className="transition hover:text-teal-800">Features</a></li>
              <li><a href="#how-it-works" className="transition hover:text-teal-800">How It Works</a></li>
              <li><a href="/register" className="transition hover:text-teal-800">Get Started</a></li>
            </ul>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Company</h3>
            <ul className="mt-3 space-y-2">
              <li><a href="/login" className="transition hover:text-teal-800">Login</a></li>
              <li><a href="/register" className="transition hover:text-teal-800">Register</a></li>
              <li><a href="/privacy-policy" className="transition hover:text-teal-800">Privacy Policy</a></li>
              <li><a href="/terms" className="transition hover:text-teal-800">Terms of Service</a></li>
              <li><a href="#" className="transition hover:text-teal-800">Contact</a></li>
            </ul>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Security</h3>
            <ul className="mt-3 space-y-2">
              <li>Role-based access</li>
              <li>Secure authentication</li>
              <li>Tenant-aware architecture</li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}

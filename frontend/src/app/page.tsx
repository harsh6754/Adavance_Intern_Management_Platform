'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  Bell,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  ClipboardList,
  FileText,
  PlayCircle,
  Rocket,
  ShieldCheck,
  Sparkles,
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
    if (!content?.media?.length) return;
    const interval = setInterval(() => {
      setActiveMediaIndex((previous) => (previous + 1) % content.media.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [content?.media]);

  const hero = content?.hero;
  const featureIntro = content?.featureIntro;
  const benefitList = content?.benefits || benefits;
  const featureList = content?.features?.length ? content.features : featureCards;
  const mediaItems = content?.media || [];

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_#eff6ff,_#f8fafc_55%,_#eef2ff_100%)] text-slate-900">
      <nav className="sticky top-0 z-50 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <Building2 className="h-6 w-6 text-blue-600" />
            Intern Dashboard
          </Link>
          <div className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="transition hover:text-blue-600">Features</a>
            <a href="#how-it-works" className="transition hover:text-blue-600">How It Works</a>
            <a href="#benefits" className="transition hover:text-blue-600">Benefits</a>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/login" className="btn-secondary hidden sm:inline-flex">Login</Link>
            <Link href="/register" className="btn-primary">Get Started</Link>
          </div>
        </div>
      </nav>

      <main>
        <section className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:px-8 lg:py-24">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700">
              <Sparkles className="h-4 w-4" />
              {hero?.badge || 'Customer-ready intern operations platform'}
            </div>
            <h1 className="mt-6 text-4xl font-bold leading-tight text-slate-900 sm:text-5xl lg:text-6xl">
              {hero?.title || 'Manage interns, assign work, and grow talent from one modern workspace.'}
            </h1>
            <p className="mt-6 text-lg leading-8 text-slate-600 sm:text-xl">
              {hero?.subtitle || 'A complete platform for task assignment, document sharing, attendance, analytics, and communication—built to help organizations run internship programs with clarity and confidence.'}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={hero?.ctaUrl || '/register'} className="btn-primary inline-flex items-center justify-center gap-2 px-7 py-3 text-lg">
                {hero?.ctaText || 'Get Started'} <ArrowRight className="h-5 w-5" />
              </Link>
              <a href={hero?.secondaryCtaUrl || '#features'} className="btn-secondary inline-flex items-center justify-center gap-2 px-7 py-3 text-lg">
                <PlayCircle className="h-5 w-5" /> {hero?.secondaryCtaText || 'Explore Features'}
              </a>
            </div>
            <div className="mt-8 flex flex-wrap gap-4 text-sm text-slate-600">
              <div className="flex items-center gap-2 rounded-full bg-white px-3 py-2 shadow-sm">
                <CheckCircle2 className="h-4 w-4 text-green-600" /> Secure onboarding
              </div>
              <div className="flex items-center gap-2 rounded-full bg-white px-3 py-2 shadow-sm">
                <CheckCircle2 className="h-4 w-4 text-green-600" /> Real-time visibility
              </div>
              <div className="flex items-center gap-2 rounded-full bg-white px-3 py-2 shadow-sm">
                <CheckCircle2 className="h-4 w-4 text-green-600" /> Enterprise-ready experience
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white/90 p-4 shadow-2xl shadow-blue-100/70 sm:p-6">
            <div className="rounded-2xl border border-slate-200 bg-slate-950 p-4 text-white sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-slate-400">Operations Overview</p>
                  <p className="mt-1 text-xl font-semibold">Intern Program</p>
                </div>
                <div className="rounded-full bg-blue-500/20 px-3 py-1 text-sm font-medium text-blue-300">Live</div>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-white/10 p-4">
                  <p className="text-sm text-slate-400">Tasks Assigned</p>
                  <p className="mt-2 text-3xl font-semibold">128</p>
                </div>
                <div className="rounded-2xl bg-white/10 p-4">
                  <p className="text-sm text-slate-400">Attendance Rate</p>
                  <p className="mt-2 text-3xl font-semibold">94%</p>
                </div>
              </div>

              <div className="mt-6 rounded-2xl bg-white/10 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-300">Weekly Progress</p>
                  <p className="text-sm font-medium text-blue-300">+18%</p>
                </div>
                <div className="mt-3 h-2 rounded-full bg-slate-800">
                  <div className="h-2 w-[78%] rounded-full bg-gradient-to-r from-blue-400 to-cyan-300" />
                </div>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-white/10 p-3">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Sessions</p>
                  <p className="mt-1 font-semibold">12</p>
                </div>
                <div className="rounded-2xl bg-white/10 p-3">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Resources</p>
                  <p className="mt-1 font-semibold">24</p>
                </div>
                <div className="rounded-2xl bg-white/10 p-3">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Feedback</p>
                  <p className="mt-1 font-semibold">9</p>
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
                  <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-600">Media Library</p>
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
                  <button key={item.id} onClick={() => setActiveMediaIndex(idx)} className={`h-2 rounded-full transition-all ${activeMediaIndex === idx ? 'w-7 bg-blue-600' : 'w-2 bg-slate-300'}`} aria-label={`Show ${item.name}`} />
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="rounded-3xl border border-slate-200 bg-white/80 p-8 shadow-sm">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-600">Product Preview</p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900">A complete platform designed for modern teams.</h2>
              <p className="mt-4 text-lg text-slate-600">From task execution to performance reviews, the experience is built to feel polished, intuitive, and ready for enterprise use.</p>
            </div>
            <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {[
                ['Employee Dashboard', 'Assign work and review progress'],
                ['Intern Dashboard', 'View tasks and access resources'],
                ['Analytics', 'Track performance and productivity'],
                ['Online Sessions', 'Host remote learning and check-ins'],
              ].map(([title, label]) => (
                <div key={title} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 h-24 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400" />
                  <h3 className="font-semibold text-slate-900">{title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-600">Key Features</p>
            <h2 className="mt-3 text-3xl font-semibold text-slate-900 sm:text-4xl">{featureIntro?.title || 'Everything needed to run a structured, high-impact internship program.'}</h2>
            {featureIntro?.subtitle ? <p className="mt-4 text-lg text-slate-600">{featureIntro.subtitle}</p> : null}
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {featureList.map((feature, index) => {
              const Icon = featureCards.find((item) => item.title === feature.title)?.icon || ClipboardList;
              const featureKey = 'id' in feature && feature.id ? feature.id : `${feature.title}-${index}`;
              return (
                <div key={featureKey} className="card transition hover:-translate-y-1 hover:shadow-lg">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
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
              <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-300">How It Works</p>
              <h2 className="mt-3 text-3xl font-semibold sm:text-4xl">A simple workflow that turns complex operations into a clear process.</h2>
            </div>
            <div className="mt-10 grid gap-6 lg:grid-cols-4">
              {workflowSteps.map((step, index) => (
                <div key={step.title} className="rounded-2xl border border-white/10 bg-white/10 p-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/20 text-sm font-semibold text-blue-200">
                    0{index + 1}
                  </div>
                  <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-7 text-slate-300">{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl gap-6 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div className="card">
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-600">For Employees & Managers</p>
            <h3 className="mt-3 text-2xl font-semibold text-slate-900">Give teams the clarity to lead effectively.</h3>
            <ul className="mt-5 space-y-3 text-sm text-slate-600">
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Assign and organize tasks with priorities and deadlines.</li>
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Monitor submissions, attendance, and intern activity in one place.</li>
              <li className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" /> Host online sessions and review performance at a glance.</li>
            </ul>
          </div>
          <div className="card">
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-600">For Interns</p>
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
              <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-600">Why Organizations Choose It</p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900">A stronger internship program starts with clearer systems.</h2>
              <p className="mt-4 text-lg text-slate-600">The platform helps teams reduce manual effort while improving visibility, accountability, and learning outcomes.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {benefitList.map((benefit) => (
                <div key={benefit} className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <Rocket className="mt-0.5 h-5 w-5 text-blue-600" />
                  <p className="text-sm text-slate-700">{benefit}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-slate-950 px-8 py-12 text-center text-white shadow-xl sm:px-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/20 text-blue-300">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h2 className="mt-6 text-3xl font-semibold sm:text-4xl">Built for trust, accountability, and growth.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-300">Secure authentication, role-based access, private tenant workflows, and an enterprise-ready experience give organizations confidence at every stage.</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/register" className="btn-primary inline-flex items-center justify-center gap-2 px-7 py-3 text-lg">Request a Demo</Link>
              <Link href="/login" className="btn-secondary inline-flex items-center justify-center gap-2 px-7 py-3 text-lg">View Platform</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white/70 py-10">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 text-sm text-slate-600 sm:px-6 lg:grid-cols-4 lg:px-8">
          <div>
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Building2 className="h-5 w-5 text-blue-600" /> Intern Dashboard
            </div>
            <p className="mt-3 leading-7">A polished platform for managing interns, tasks, attendance, sessions, and performance from one centralized experience.</p>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Platform</h3>
            <ul className="mt-3 space-y-2">
              <li><a href="#features" className="transition hover:text-blue-600">Features</a></li>
              <li><a href="#how-it-works" className="transition hover:text-blue-600">How It Works</a></li>
              <li><a href="/register" className="transition hover:text-blue-600">Get Started</a></li>
            </ul>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Company</h3>
            <ul className="mt-3 space-y-2">
              <li><a href="/login" className="transition hover:text-blue-600">Login</a></li>
              <li><a href="/register" className="transition hover:text-blue-600">Register</a></li>
              <li><a href="#" className="transition hover:text-blue-600">Contact</a></li>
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

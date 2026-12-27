'use client';

import { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import {
  SAPage, SAPageHeader, SACard, SAAlert, SABadge, SAEmpty, SASkeleton,
} from '@/components/SuperAdminShell';
import { useApi, useAuth } from '@/lib/auth-context';
import { Sparkles, Save, Plus, FileText, Layers } from 'lucide-react';
import { PRIVACY_POLICY_CONTENT, TERMS_OF_SERVICE_CONTENT } from '@/lib/legal-content';

interface ContentItem {
  section_key: string; section_name: string;
  content_value: Record<string, unknown> | string[];
  status: string; updated_at: string;
}
interface FeatureItem {
  id: string; title: string; description: string | null;
  image_url: string | null; icon_name: string | null;
  order_index: number; status: string;
}

const SECTION_DEFAULTS: Record<string, { name: string; value: Record<string, unknown> | string[] }> = {
  hero: {
    name: 'Hero Section',
    value: {
      badge: 'Customer-ready intern operations platform',
      title: 'Manage interns, assign work, and grow talent from one modern workspace.',
      subtitle: 'A complete platform for task assignment, document sharing, attendance, analytics, and communication.',
      ctaText: 'Get Started', ctaUrl: '/register',
      secondaryCtaText: 'Explore Features', secondaryCtaUrl: '#features',
    },
  },
  features_intro: {
    name: 'Features Intro',
    value: {
      title: 'Everything needed to run a structured, high-impact internship program.',
      subtitle: 'From onboarding to performance reviews, this experience keeps every stakeholder aligned.',
    },
  },
  connected_workspace: {
    name: 'Connected Workspace',
    value: {
      title: 'A complete platform designed for modern teams.',
      subtitle: 'From task execution to performance reviews, the experience is built to feel polished, intuitive, and ready for enterprise use.',
      employeeTitle: 'Employee Dashboard',
      employeeDescription: 'Assign work and review progress',
      internTitle: 'Intern Dashboard',
      internDescription: 'View tasks and access resources',
      analyticsTitle: 'Analytics',
      analyticsDescription: 'Track performance and productivity',
      sessionsTitle: 'Online Sessions',
      sessionsDescription: 'Host remote learning and check-ins',
    },
  },
  benefits: {
    name: 'Benefits',
    value: ['Reduce manual intern management overhead', 'Centralize task, attendance, and performance data'],
  },
  privacy_policy: {
    name: 'Privacy Policy',
    value: {
      title: 'Privacy Policy',
      body: PRIVACY_POLICY_CONTENT,
    },
  },
  terms_of_service: {
    name: 'Terms of Service',
    value: {
      title: 'Terms of Service',
      body: TERMS_OF_SERVICE_CONTENT,
    },
  },
};

export default function ContentManagementPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [content, setContent] = useState<Record<string, ContentItem>>({});
  const [features, setFeatures] = useState<FeatureItem[]>([]);
  const [activeTab, setActiveTab] = useState<'sections' | 'features'>('sections');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') { setLoading(false); return; }
    api.get<{ content: ContentItem[]; features: FeatureItem[] }>('/content/admin')
      .then(d => {
        setContent(Object.fromEntries((d.content ?? []).map(c => [c.section_key, c])));
        setFeatures(d.features ?? []);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, user?.role, api]);

  const updateField = (key: string, field: string, val: string) => {
    const current = content[key]?.content_value ?? SECTION_DEFAULTS[key].value;
    const next = Array.isArray(current) ? [...current] : { ...(current as Record<string, unknown>) };
    if (Array.isArray(next)) next[Number(field)] = val; else next[field] = val;
    setContent(prev => ({
      ...prev,
      [key]: { ...(prev[key] ?? { section_key: key, section_name: SECTION_DEFAULTS[key].name, status: 'DRAFT', updated_at: '' }), content_value: next as Record<string, unknown> },
    }));
  };

  const saveSection = async (key: string) => {
    const entry = content[key];
    const contentValue = entry?.content_value ?? SECTION_DEFAULTS[key].value;
    if (
      (key === 'privacy_policy' || key === 'terms_of_service')
      && !String((contentValue as Record<string, unknown>).body ?? '').trim()
    ) {
      setError('Add the legal document content before publishing.');
      return;
    }
    setSaving(key);
    try {
      await api.post('/content/admin/content', { sectionKey: key, sectionName: SECTION_DEFAULTS[key].name, contentValue, status: 'PUBLISHED' });
      setMsg(`"${SECTION_DEFAULTS[key].name}" published.`);
      setContent(prev => ({
        ...prev,
        [key]: {
          ...(prev[key] ?? { section_key: key, section_name: SECTION_DEFAULTS[key].name, updated_at: '' }),
          content_value: contentValue,
          status: 'PUBLISHED',
        },
      }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setSaving(''); }
  };

  const saveFeature = async (f: FeatureItem, idx: number) => {
    setSaving(`feat-${idx}`);
    try {
      if (f.id) {
        await api.put(`/content/admin/features/${f.id}`, { title: f.title, description: f.description, iconName: f.icon_name, orderIndex: f.order_index, status: 'PUBLISHED' });
      } else {
        const created = await api.post<FeatureItem>('/content/admin/features', { title: f.title, description: f.description, iconName: f.icon_name, orderIndex: f.order_index, status: 'PUBLISHED' });
        setFeatures(prev => prev.map((item, i) => i === idx ? created : item));
      }
      setMsg('Feature saved.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); }
    finally { setSaving(''); }
  };

  const disableContentSection = async (key: string) => {
    try {
      await api.patch(`/content/admin/content/${key}/status`, { status: 'DRAFT' });
      setContent(prev => ({ ...prev, [key]: { ...(prev[key] || {}), status: 'DRAFT' } }));
      setMsg('Content section moved to draft.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not disable section'); }
  };

  const deleteContentSection = async (key: string) => {
    try {
      await api.delete(`/content/admin/content/${key}`);
      setContent(prev => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setMsg('Content section deleted.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete section'); }
  };

  const disableFeature = async (id: string) => {
    try {
      await api.patch(`/content/admin/features/${id}/status`, { status: 'DRAFT' });
      setFeatures(prev => prev.map(f => f.id === id ? { ...f, status: 'DRAFT' } : f));
      setMsg('Feature disabled.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not disable feature'); }
  };

  const deleteFeature = async (id: string) => {
    try {
      await api.delete(`/content/admin/features/${id}`);
      setFeatures(prev => prev.filter(f => f.id !== id));
      setMsg('Feature deleted.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete feature'); }
  };

  const sections = useMemo(() => Object.keys(SECTION_DEFAULTS), []);

  return (
    <DashboardLayout domain={params.domain}>
      <SAPage>
        <SAPageHeader icon={<Sparkles size={18} />} iconColor="violet"
          title="Content Management"
          subtitle="Edit landing page sections, hero content, features, and platform messaging."
          >
          <div style={{ display: 'flex', background: '#f1f5f9', borderRadius: '0.5rem', padding: '0.2rem' }}>
            {(['sections', 'features'] as const).map(t => (
              <button key={t} onClick={() => setActiveTab(t)}
                style={{
                  padding: '0.35rem 0.9rem', borderRadius: '0.4rem', border: 'none', cursor: 'pointer',
                  fontSize: '0.8rem', fontWeight: 600, fontFamily: 'inherit',
                  background: activeTab === t ? '#fff' : 'transparent',
                  color: activeTab === t ? '#0f172a' : '#64748b',
                  boxShadow: activeTab === t ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
                }}>
                {t === 'sections' ? <><FileText size={13} style={{ marginRight: 5, verticalAlign: -2 }} />Sections</> : <><Layers size={13} style={{ marginRight: 5, verticalAlign: -2 }} />Features</>}
              </button>
            ))}
          </div>
        </SAPageHeader>

        {msg && <SAAlert type="success">{msg}</SAAlert>}
        {error && <SAAlert type="error">{error}</SAAlert>}

        <SAAlert type="info">
          Privacy Policy and Terms are published publicly only after a platform administrator reviews and publishes them. Replace the legal draft text with approved content first.
        </SAAlert>

        {loading ? <SACard><SASkeleton rows={6} /></SACard> : activeTab === 'sections' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {sections.map(key => {
              const def = SECTION_DEFAULTS[key];
              const entry = content[key];
              const current = entry?.content_value ?? def.value;
              return (
                <SACard key={key}
                  title={def.name}
                  subtitle={`Key: ${key}`}
                  actions={
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      {entry && <SABadge status={entry.status} />}
                      <button className="sa-btn primary sm" disabled={saving === key}
                        onClick={() => saveSection(key)}>
                        <Save size={12} /> {saving === key ? 'Saving…' : 'Publish'}
                      </button>
                      <button className="sa-btn ghost sm" onClick={() => disableContentSection(key)}>Disable</button>
                      <button className="sa-btn red sm" onClick={() => deleteContentSection(key)}>Delete</button>
                    </div>
                  }>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                    {Array.isArray(current)
                      ? current.map((v, i) => (
                        <div key={i} className="sa-field" style={{ gridColumn: 'span 2' }}>
                          <label className="sa-label">Benefit {i + 1}</label>
                          <input className="sa-input" value={String(v)}
                            onChange={e => updateField(key, String(i), e.target.value)} />
                        </div>
                      ))
                      : Object.entries(current as Record<string, unknown>).map(([k, v]) => (
                        <div key={k} className="sa-field"
                          style={{ gridColumn: String(v).length > 60 ? 'span 2' : 'span 1' }}>
                          <label className="sa-label">{k}</label>
                          {String(v).length > 80
                            ? <textarea className="sa-textarea" value={String(v ?? '')}
                                onChange={e => updateField(key, k, e.target.value)} />
                            : <input className="sa-input" value={String(v ?? '')}
                                onChange={e => updateField(key, k, e.target.value)} />}
                        </div>
                      ))}
                  </div>
                </SACard>
              );
            })}
          </div>
        ) : (
          <SACard title="Platform Features" subtitle="Feature cards shown on the landing page"
            actions={
              <button className="sa-btn primary sm" onClick={() => setFeatures(prev => [
                ...prev, { id: '', title: 'New Feature', description: 'Describe this capability.', image_url: null, icon_name: 'Sparkles', order_index: prev.length, status: 'DRAFT' }
              ])}>
                <Plus size={12} /> Add Feature
              </button>
            }>
            {features.length === 0 ? (
              <SAEmpty icon={<Sparkles size={20} />} title="No features yet"
                sub="Add your first feature card to display on the landing page." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {features.map((f, i) => (
                  <div key={f.id || i} style={{ border: '1px solid #e2e8f0', borderRadius: '0.65rem', padding: '1rem', background: '#f8fafc' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                      <div className="sa-field">
                        <label className="sa-label">Title</label>
                        <input className="sa-input" value={f.title}
                          onChange={e => setFeatures(prev => prev.map((item, idx) => idx === i ? { ...item, title: e.target.value } : item))} />
                      </div>
                      <div className="sa-field">
                        <label className="sa-label">Icon name</label>
                        <input className="sa-input" value={f.icon_name ?? ''}
                          onChange={e => setFeatures(prev => prev.map((item, idx) => idx === i ? { ...item, icon_name: e.target.value } : item))} />
                      </div>
                      <div className="sa-field" style={{ gridColumn: 'span 2' }}>
                        <label className="sa-label">Description</label>
                        <textarea className="sa-textarea" value={f.description ?? ''}
                          onChange={e => setFeatures(prev => prev.map((item, idx) => idx === i ? { ...item, description: e.target.value } : item))} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <SABadge status={f.status} />
                      <div style={{ display: 'flex', gap: '0.45rem' }}>
                        <button className="sa-btn primary sm" disabled={saving === `feat-${i}`}
                          onClick={() => saveFeature(f, i)}>
                          <Save size={12} /> {saving === `feat-${i}` ? 'Saving…' : 'Publish'}
                        </button>
                        <button className="sa-btn ghost sm" onClick={() => disableFeature(f.id)}>Disable</button>
                        <button className="sa-btn red sm" onClick={() => deleteFeature(f.id)}>Delete</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SACard>
        )}
      </SAPage>
    </DashboardLayout>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useApi, useAuth } from '@/lib/auth-context';

interface LandingPageContentItem {
  section_key: string;
  section_name: string;
  content_value: Record<string, unknown> | string[];
  status: string;
  updated_at: string;
}

interface LandingPageFeatureItem {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  icon_name: string | null;
  order_index: number;
  status: string;
}

const sectionDefaults: Record<string, { sectionName: string; defaultValue: Record<string, unknown> | string[] }> = {
  hero: {
    sectionName: 'Hero Section',
    defaultValue: {
      badge: 'Customer-ready intern operations platform',
      title: 'Manage interns, assign work, and grow talent from one modern workspace.',
      subtitle: 'A complete platform for task assignment, document sharing, attendance, analytics, and communication.',
      ctaText: 'Get Started',
      ctaUrl: '/register',
      secondaryCtaText: 'Explore Features',
      secondaryCtaUrl: '#features',
    },
  },
  features_intro: {
    sectionName: 'Feature Intro',
    defaultValue: {
      title: 'Everything needed to run a structured, high-impact internship program.',
      subtitle: 'From onboarding to performance reviews, this experience keeps every stakeholder aligned.',
    },
  },
  benefits: {
    sectionName: 'Benefits',
    defaultValue: [
      'Reduce manual intern management overhead',
      'Centralize task, attendance, and performance data',
    ],
  },
};

export default function ContentManagementPage({ params }: { params: { domain: string } }) {
  const { user, token } = useAuth();
  const apiClient = useApi();
  const [content, setContent] = useState<Record<string, LandingPageContentItem>>({});
  const [features, setFeatures] = useState<LandingPageFeatureItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user?.role !== 'PLATFORM_ADMIN') {
      setContent({});
      setFeatures([]);
      setError('');
      setMessage('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    const loadData = async () => {
      setLoading(true);
      setError('');
      try {
        const data = await apiClient.get<{ content: LandingPageContentItem[]; features: LandingPageFeatureItem[] }>('/content/admin');
        if (isMounted) {
          setContent(Object.fromEntries((data.content || []).map((item) => [item.section_key, item])));
          setFeatures(data.features || []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to load content management data');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [token, user?.role]);

  const sections = useMemo(() => Object.keys(sectionDefaults), []);

  const updateSectionValue = (sectionKey: string, field: string, value: string) => {
    const entry = content[sectionKey];
    const currentValue = entry?.content_value || sectionDefaults[sectionKey].defaultValue;
    const nextValue = Array.isArray(currentValue)
      ? [...currentValue]
      : { ...(currentValue as Record<string, unknown>) };

    if (Array.isArray(nextValue)) {
      const index = Number(field);
      nextValue[index] = value;
    } else {
      nextValue[field] = value;
    }

    setContent((prev) => ({
      ...prev,
      [sectionKey]: {
        ...(prev[sectionKey] || {
          section_key: sectionKey,
          section_name: sectionDefaults[sectionKey].sectionName,
          content_value: nextValue,
          status: 'DRAFT',
          updated_at: new Date().toISOString(),
        }),
        content_value: nextValue,
      },
    }));
  };

  const saveSection = async (sectionKey: string) => {
    const entry = content[sectionKey];
    if (!entry) return;

    setSaving(true);
    setMessage('');
    setError('');
    try {
      await apiClient.post('/content/admin/content', {
        sectionKey,
        sectionName: sectionDefaults[sectionKey].sectionName,
        contentValue: entry.content_value,
        status: 'PUBLISHED',
      });
      setMessage(`Saved ${sectionDefaults[sectionKey].sectionName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save content');
    } finally {
      setSaving(false);
    }
  };

  const saveFeature = async (feature: LandingPageFeatureItem) => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      if (feature.id) {
        await apiClient.put(`/content/admin/features/${feature.id}`, {
          title: feature.title,
          description: feature.description,
          imageUrl: feature.image_url,
          iconName: feature.icon_name,
          orderIndex: feature.order_index,
          status: 'PUBLISHED',
        });
      } else {
        await apiClient.post('/content/admin/features', {
          title: feature.title,
          description: feature.description,
          imageUrl: feature.image_url,
          iconName: feature.icon_name,
          orderIndex: feature.order_index,
          status: 'PUBLISHED',
        });
      }
      setMessage('Feature saved successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save feature');
    } finally {
      setSaving(false);
    }
  };

  const addFeature = () => {
    setFeatures((current) => [
      ...current,
      {
        id: '',
        title: 'New Feature',
        description: 'Describe the new capability.',
        image_url: null,
        icon_name: 'Sparkles',
        order_index: current.length,
        status: 'DRAFT',
      },
    ]);
  };

  if (loading) {
    return (
      <DashboardLayout domain={params.domain}>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-600">Loading content management...</div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Content Management</h1>
          <p className="text-sm text-slate-500">Edit platform landing page content, feature blocks, and brand messaging.</p>
        </div>

        {message ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div> : null}
        {error ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}

        <div className="grid gap-6 xl:grid-cols-[1fr_0.9fr]">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Content sections</h2>
                <p className="text-sm text-slate-500">Maintain the headline, hero, and benefits content that customers see first.</p>
              </div>
            </div>

            <div className="mt-6 space-y-5">
              {sections.map((sectionKey) => {
                const section = sectionDefaults[sectionKey];
                const entry = content[sectionKey];
                const current = entry?.content_value ?? section.defaultValue;

                return (
                  <div key={sectionKey} className="rounded-3xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">{section.sectionName}</p>
                        <p className="text-xs uppercase tracking-[0.2em] text-slate-500">{sectionKey}</p>
                      </div>
                      <button
                        onClick={() => saveSection(sectionKey)}
                        className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
                        disabled={saving}
                      >
                        Save
                      </button>
                    </div>

                    <div className="mt-4 grid gap-4">
                      {Array.isArray(current)
                        ? current.map((entryValue, index) => (
                            <label key={index} className="space-y-1 text-sm text-slate-600">
                              <span className="font-medium text-slate-700">Benefit {index + 1}</span>
                              <input
                                value={String(entryValue)}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                                onChange={(event) => updateSectionValue(sectionKey, String(index), event.target.value)}
                              />
                            </label>
                          ))
                        : Object.entries(current as Record<string, unknown>).map(([key, value]) => (
                            <label key={key} className="space-y-1 text-sm text-slate-600">
                              <span className="font-medium text-slate-700">{key}</span>
                              <input
                                value={String(value ?? '')}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                                onChange={(event) => updateSectionValue(sectionKey, key, event.target.value)}
                              />
                            </label>
                          ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Platform features</h2>
                <p className="text-sm text-slate-500">Manage the feature cards displayed on the platform landing page.</p>
              </div>
              <button onClick={addFeature} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Add feature</button>
            </div>

            <div className="mt-6 space-y-4">
              {features.map((feature, index) => (
                <div key={feature.id || `${feature.title}-${index}`} className="rounded-3xl border border-slate-200 bg-slate-50 p-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="space-y-1 text-sm text-slate-600">
                      <span className="font-medium text-slate-700">Title</span>
                      <input
                        value={feature.title}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                        onChange={(event) =>
                          setFeatures((current) => current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, title: event.target.value } : item
                          ))
                        }
                      />
                    </label>
                    <label className="space-y-1 text-sm text-slate-600">
                      <span className="font-medium text-slate-700">Icon</span>
                      <input
                        value={feature.icon_name || ''}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                        onChange={(event) =>
                          setFeatures((current) => current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, icon_name: event.target.value } : item
                          ))
                        }
                      />
                    </label>
                  </div>
                  <label className="space-y-1 text-sm text-slate-600">
                    <span className="font-medium text-slate-700">Description</span>
                    <textarea
                      value={feature.description || ''}
                      className="min-h-[120px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                      onChange={(event) =>
                        setFeatures((current) => current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, description: event.target.value } : item
                        ))
                      }
                    />
                  </label>
                  <button
                    onClick={() => saveFeature(feature)}
                    className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
                    disabled={saving}
                  >
                    Save feature
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

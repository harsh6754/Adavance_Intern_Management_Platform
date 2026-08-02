'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { OnlineSession } from '@/lib/api';

interface InternOption {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  intern_id?: string;
  team_id?: string;
}

interface TeamOption {
  id: string;
  name: string;
}

export default function OnlineSessionsPage({ params }: { params: { domain: string } }) {
  const { user } = useAuth();
  const apiClient = useApi();
  const [sessions, setSessions] = useState<OnlineSession[]>([]);
  const [internOptions, setInternOptions] = useState<InternOption[]>([]);
  const [teamOptions, setTeamOptions] = useState<TeamOption[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startTime, setStartTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [selectedInternIds, setSelectedInternIds] = useState<string[]>([]);
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isIntern = user?.role === 'INTERN';
  const canCreate = !isIntern && (user?.permissions || []).includes('CONDUCT_ONLINE_SESSION');

  const load = async () => {
    try {
      const endpoint = isIntern ? `/${params.domain}/sessions/me` : `/${params.domain}/sessions`;
      const data = await apiClient.get<OnlineSession[]>(endpoint);
      setSessions(data);
    } catch {
      setSessions([]);
    }
  };

  useEffect(() => {
    load();
    if (!isIntern) {
      apiClient.get<InternOption[]>(`/${params.domain}/interns`).then(setInternOptions).catch(() => {});
      apiClient.get<TeamOption[]>(`/${params.domain}/teams`).then(setTeamOptions).catch(() => {});
    }
  }, [params.domain, isIntern]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');

    try {
      await apiClient.post(`/${params.domain}/sessions`, {
        title: title.trim(),
        description: description.trim(),
        startTime: new Date(startTime).toISOString(),
        durationMinutes: Number(durationMinutes),
        internIds: selectedInternIds,
        teamIds: selectedTeamIds,
      });
      setMessage('Session created successfully.');
      setTitle('');
      setDescription('');
      setStartTime('');
      setDurationMinutes('60');
      setSelectedInternIds([]);
      setSelectedTeamIds([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create session.');
    } finally {
      setLoading(false);
    }
  };

  const statusClasses = useMemo(() => ({
    UPCOMING: 'bg-blue-100 text-blue-700',
    LIVE: 'bg-green-100 text-green-700',
    COMPLETED: 'bg-gray-100 text-gray-700',
  }), []);

  return (
    <DashboardLayout domain={params.domain}>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">Online Sessions</h2>
          <p className="text-sm text-gray-500">Schedule and join virtual sessions with your interns.</p>
        </div>
      </div>

      {message && <div className="mb-4 rounded border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="mb-4 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {canCreate && (
        <form onSubmit={handleCreate} className="card mb-6 space-y-4">
          <h3 className="text-lg font-semibold">Create Session</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Title</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className="input-field" placeholder="Interview or coaching session" required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Start time</label>
              <input type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="input-field" required />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Duration (minutes)</label>
              <input type="number" min="5" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} className="input-field" required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Invite interns</label>
              <select multiple value={selectedInternIds} onChange={(e) => setSelectedInternIds(Array.from(e.target.selectedOptions, (option) => option.value))} className="input-field min-h-[120px]">
                {internOptions.map((intern) => (
                  <option key={intern.user_id} value={intern.user_id}>{intern.first_name} {intern.last_name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Invite groups</label>
            <select multiple value={selectedTeamIds} onChange={(e) => setSelectedTeamIds(Array.from(e.target.selectedOptions, (option) => option.value))} className="input-field min-h-[120px]">
              <option value="">No group</option>
              {teamOptions.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Description</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} className="input-field" rows={3} placeholder="Agenda or notes" />
          </div>
          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? 'Creating...' : 'Create Session'}
          </button>
        </form>
      )}

      <div className="space-y-4">
        {sessions.map((session) => (
          <div key={session.id} className="card flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold">{session.title}</h3>
                <span className={`rounded px-2 py-1 text-xs font-medium ${statusClasses[session.status] || 'bg-gray-100 text-gray-700'}`}>{session.status}</span>
              </div>
              <p className="mt-1 text-sm text-gray-600">{session.description || 'No description provided.'}</p>
              <p className="mt-2 text-sm text-gray-500">Host: {session.hostName}</p>
              <p className="text-sm text-gray-500">Starts: {new Date(session.startTime).toLocaleString()}</p>
              <p className="text-sm text-gray-500">Duration: {session.durationMinutes} minutes</p>
            </div>
            <div className="flex flex-col gap-2">
              <a href={`/${params.domain}/online-sessions/${session.id}`} className="btn-primary text-center">Join Session</a>
            </div>
          </div>
        ))}
        {sessions.length === 0 && <div className="card text-center text-gray-500">No sessions available yet.</div>}
      </div>
    </DashboardLayout>
  );
}

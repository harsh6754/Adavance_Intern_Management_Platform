'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { OnlineSessionDetails } from '@/lib/api';

type SocketClient = {
  connected: boolean;
  on: (event: string, handler: (...args: any[]) => void) => void;
  off: (event: string, handler?: (...args: any[]) => void) => void;
  emit: (event: string, ...args: any[]) => void;
  disconnect: () => void;
};

interface PresenceEntry {
  userId: string;
  name: string;
  role: string;
  joinedAt: string;
}

interface ChatMessage {
  id: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
}

interface JoinResult {
  sessionId: string;
  title: string;
  meetingUrl: string;
  joinToken: string;
  expiresAt: string;
  isHost: boolean;
  status: string;
}

export default function SessionRoomPage({ params }: { params: { domain: string; sessionId: string } }) {
  const { user, token, isLoading: authLoading } = useAuth();
  const apiClient = useApi();
  const searchParams = useSearchParams();
  const meetingCode = searchParams.get('code');
  const [session, setSession] = useState<OnlineSessionDetails | null>(null);
  const [presence, setPresence] = useState<PresenceEntry[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinResult, setJoinResult] = useState<JoinResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [joinError, setJoinError] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const socketRef = useRef<SocketClient | null>(null);
  const isHost = Boolean(user && session?.hostUserId && user.id === session.hostUserId);
  const channelName = useMemo(() => `online-session-${params.sessionId}`, [params.sessionId]);
  const socketBaseUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/api$/, '') || 'http://localhost:4000';

  useEffect(() => {
    let channel: BroadcastChannel | null = null;

    const load = async () => {
      if (authLoading || !user) return;
      try {
        const data = await apiClient.get<OnlineSessionDetails>(`/${params.domain}/sessions/${params.sessionId}`);
        setSession(data);
        setError('');
        setPresence(
          (data.participants || []).map((participant) => ({
            userId: participant.id,
            name: `${participant.firstName} ${participant.lastName}`,
            role: participant.internId ? 'INTERN' : 'HOST',
            joinedAt: new Date().toISOString(),
          }))
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load session.');
      } finally {
        setLoading(false);
      }
    };

    load();

    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(channelName);
      channel.addEventListener('message', (event) => {
        const payload = event.data;
        if (!payload) return;
        if (payload.type === 'presence') {
          setPresence((current) => {
            const next = current.filter((entry) => entry.userId !== payload.user.userId);
            return [...next, payload.user];
          });
        }
        if (payload.type === 'leave') {
          setPresence((current) => current.filter((entry) => entry.userId !== payload.userId));
        }
        if (payload.type === 'message') {
          setMessages((current) => [...current, payload.message]);
        }
      });
    }

    return () => {
      if (channel) channel.close();
    };
  }, [apiClient, authLoading, channelName, params.domain, params.sessionId, user]);

  const handleJoinSession = async () => {
    if (!user) {
      setJoinError('You must be logged in to join this session.');
      return;
    }
    setJoinError('');
    setJoining(true);
    try {
      const result = await apiClient.get<JoinResult>(
        `/${params.domain}/sessions/${params.sessionId}/join${meetingCode ? `?code=${encodeURIComponent(meetingCode)}` : ''}`
      );
      setJoinResult(result);
      setJoined(true);
      if (typeof window !== 'undefined' && result.meetingUrl) {
        window.location.href = result.meetingUrl;
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join session.');
    } finally {
      setJoining(false);
    }
  };

  useEffect(() => {
    if (!meetingCode || authLoading || !user || !session || joined) return;
    handleJoinSession();
  }, [apiClient, authLoading, meetingCode, params.domain, params.sessionId, session, joined, user]);

  useEffect(() => {
    if (!user || !joined || !session) return;

    let cancelled = false;

    const initializeSocket = async () => {
      const { io } = await import('socket.io-client');
      if (cancelled) return;

      const socket: SocketClient = io(socketBaseUrl, {
        transports: ['websocket'],
        auth: { token: token || undefined },
      });

      const onConnect = () => {
        setSocketConnected(true);
        socket.emit('join-session', params.sessionId);
      };

      const onSessionMessage = (payload: ChatMessage) => {
        setMessages((current) => [...current, payload]);
      };

      socket.on('connect', onConnect);
      socket.on('joined-session', () => undefined);
      socket.on('session-message', onSessionMessage);
      socket.on('disconnect', () => setSocketConnected(false));
      socketRef.current = socket;

      const entry: PresenceEntry = {
        userId: user.id,
        name: `${user.firstName} ${user.lastName}`,
        role: user.role,
        joinedAt: new Date().toISOString(),
      };

      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(channelName);
        channel.postMessage({ type: 'presence', user: entry });
        channel.close();
      }

      setPresence((current) => {
        const filtered = current.filter((item) => item.userId !== user.id);
        return [...filtered, entry];
      });
    };

    initializeSocket();

    return () => {
      cancelled = true;
      if (typeof BroadcastChannel !== 'undefined' && user && joined) {
        const channel = new BroadcastChannel(channelName);
        channel.postMessage({ type: 'leave', userId: user.id });
        channel.close();
      }
      if (socketRef.current) {
        socketRef.current.emit('leave-session', params.sessionId);
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [channelName, joined, params.domain, params.sessionId, session, socketBaseUrl, token, user]);

  const sendMessage = () => {
    if (!draft.trim() || !user) return;
    const message: ChatMessage = {
      id: `${user.id}-${Date.now()}`,
      userId: user.id,
      name: `${user.firstName} ${user.lastName}`,
      text: draft.trim(),
      createdAt: new Date().toISOString(),
    };

    if (socketRef.current?.connected) {
      socketRef.current.emit('session-message', {
        sessionId: params.sessionId,
        userId: user.id,
        name: message.name,
        text: message.text,
        createdAt: message.createdAt,
      });
    } else if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(channelName);
      channel.postMessage({ type: 'message', message });
      channel.close();
    }

    setMessages((current) => [...current, message]);
    setDraft('');
  };

  if (loading) {
    return (
      <DashboardLayout domain={params.domain}>
        <div className="card text-center text-gray-500">Loading live session…</div>
      </DashboardLayout>
    );
  }

  if (error || !session) {
    return (
      <DashboardLayout domain={params.domain}>
        <div className="card text-center">
          <h2 className="text-xl font-semibold">Session unavailable</h2>
          <p className="mt-2 text-sm text-gray-500">{error || 'The requested session could not be loaded.'}</p>
          <Link href={`/${params.domain}/online-sessions`} className="btn-primary mt-4 inline-block">
            Back to sessions
          </Link>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout domain={params.domain}>
      <div className="space-y-6">
        <div className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold">{session.title}</h2>
              <p className="mt-2 text-sm text-gray-600">{session.description || 'Join the live room to discuss progress and answer questions.'}</p>
            </div>
            <div className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700">
              {session.status}
            </div>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
              <div className="text-gray-500">Host</div>
              <div className="font-medium">{session.hostName}</div>
            </div>
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
              <div className="text-gray-500">Starts</div>
              <div className="font-medium">{new Date(session.startTime).toLocaleString()}</div>
            </div>
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
              <div className="text-gray-500">Duration</div>
              <div className="font-medium">{session.durationMinutes} mins</div>
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="card space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">Live room</h3>
                <p className="text-sm text-gray-500">Host and interns can join and discuss in real time.</p>
              </div>
              <button onClick={handleJoinSession} className="btn-primary" disabled={joining}>
                {joining ? 'Joining…' : joined ? 'Joined' : 'Join live room'}
              </button>
            </div>

            <div className="rounded-xl border border-dashed border-brand-300 bg-brand-50 p-4 text-sm text-brand-800">
              <div className="font-semibold">{isHost ? 'Host controls' : 'Attendee view'}</div>
              <div className="mt-2">
                {isHost
                  ? 'You can lead the session, share updates, and direct the conversation from this room.'
                  : 'You can follow the live agenda, ask questions, and stay visible to the host.'}
              </div>
            </div>

            <div className="rounded-xl border border-gray-200 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h4 className="font-semibold">Live chat</h4>
                <span className="text-sm text-gray-500">{messages.length} messages</span>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto rounded-lg bg-gray-50 p-3">
                {messages.length === 0 && <div className="text-sm text-gray-500">No messages yet. Start the conversation.</div>}
                {messages.map((message) => (
                  <div key={message.id} className="rounded bg-white p-2 shadow-sm">
                    <div className="text-sm font-medium">{message.name}</div>
                    <div className="text-sm text-gray-700">{message.text}</div>
                    <div className="text-xs text-gray-400">{new Date(message.createdAt).toLocaleTimeString()}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  className="input-field flex-1"
                  placeholder="Type a message"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      sendMessage();
                    }
                  }}
                />
                <button onClick={sendMessage} className="btn-primary">Send</button>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="card">
              <h3 className="text-lg font-semibold">Participants</h3>
              <div className="mt-3 space-y-2">
                {presence.map((entry) => (
                  <div key={entry.userId} className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-sm">
                    <div>
                      <div className="font-medium">{entry.name}</div>
                      <div className="text-gray-500">{entry.role}</div>
                    </div>
                    <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-700">Live</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <h3 className="text-lg font-semibold">Session agenda</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-gray-600">
                <li>Welcome and introductions</li>
                <li>Discuss progress and blockers</li>
                <li>Share action items before the session ends</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

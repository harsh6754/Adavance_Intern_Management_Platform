'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuth, useApi } from '@/lib/auth-context';
import { OnlineSessionDetails } from '@/lib/api';
import { confirmAction } from '@/lib/swal';
import { formatDateTime, formatTime } from '@/lib/date-format';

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
  const router = useRouter();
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
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [mediaError, setMediaError] = useState('');
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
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
    if (!user || !joined || !session || !joinResult) return;

    let cancelled = false;

    const initializeSocket = async () => {
      const { io } = await import('socket.io-client');
      if (cancelled) return;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        setMediaError('');
      } catch {
        setMediaError('Camera or microphone access was denied. You can still use chat and join without video.');
      }

      const socket: SocketClient = io(socketBaseUrl, {
        transports: ['websocket'],
        auth: { token: token || undefined, meetingToken: joinResult.joinToken },
      });

      const onConnect = () => {
        setSocketConnected(true);
        socket.emit('join-video', { sessionId: params.sessionId, meetingToken: joinResult.joinToken });
      };

      const createPeerConnection = async (peerUserId: string, initiator: boolean) => {
        let peer = peerConnectionsRef.current.get(peerUserId);
        if (peer) return peer;
        peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        peerConnectionsRef.current.set(peerUserId, peer);
        localStreamRef.current?.getTracks().forEach((track) => peer?.addTrack(track, localStreamRef.current as MediaStream));
        peer.ontrack = (event) => {
          const stream = event.streams[0];
          if (stream) setRemoteStreams((current) => ({ ...current, [peerUserId]: stream }));
        };
        peer.onicecandidate = (event) => {
          if (event.candidate) socket.emit('video-ice-candidate', { targetUserId: peerUserId, candidate: event.candidate.toJSON() });
        };
        if (initiator) {
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          socket.emit('video-offer', { targetUserId: peerUserId, offer });
        }
        return peer;
      };

      socket.on('video-peers', async (payload: { peerIds: string[] }) => {
        for (const peerId of payload.peerIds || []) await createPeerConnection(peerId, true);
      });
      socket.on('video-offer', async (payload: { fromUserId: string; offer: RTCSessionDescriptionInit }) => {
        const peer = await createPeerConnection(payload.fromUserId, false);
        await peer.setRemoteDescription(new RTCSessionDescription(payload.offer));
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        socket.emit('video-answer', { targetUserId: payload.fromUserId, answer });
      });
      socket.on('video-answer', async (payload: { fromUserId: string; answer: RTCSessionDescriptionInit }) => {
        const peer = peerConnectionsRef.current.get(payload.fromUserId);
        if (peer) await peer.setRemoteDescription(new RTCSessionDescription(payload.answer));
      });
      socket.on('video-ice-candidate', async (payload: { fromUserId: string; candidate: RTCIceCandidateInit }) => {
        const peer = peerConnectionsRef.current.get(payload.fromUserId);
        if (peer) await peer.addIceCandidate(new RTCIceCandidate(payload.candidate));
      });
      socket.on('video-peer-left', (payload: { userId: string }) => {
        const peer = peerConnectionsRef.current.get(payload.userId);
        peer?.close();
        peerConnectionsRef.current.delete(payload.userId);
        setRemoteStreams((current) => {
          const next = { ...current };
          delete next[payload.userId];
          return next;
        });
      });

      const onSessionMessage = (payload: ChatMessage) => {
        setMessages((current) => [...current, payload]);
      };

      socket.on('connect', onConnect);
      socket.on('joined-session', () => undefined);
      socket.on('session-message', onSessionMessage);
      socket.on('meeting-error', (message: string) => setMediaError(message));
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
        socketRef.current.emit('leave-video', { sessionId: params.sessionId, userId: user.id });
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      peerConnectionsRef.current.forEach((peer) => peer.close());
      peerConnectionsRef.current.clear();
      screenStreamRef.current?.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      screenStreamRef.current = null;
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setRemoteStreams({});
    };
  }, [channelName, joined, joinResult, params.domain, params.sessionId, session, socketBaseUrl, token, user]);

  const toggleCamera = () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCameraEnabled(track.enabled);
  };

  const toggleMicrophone = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicrophoneEnabled(track.enabled);
  };

  const stopScreenShare = async () => {
    const screenStream = screenStreamRef.current;
    if (!screenStream) return;
    screenStreamRef.current = null;
    const cameraTrack = localStreamRef.current?.getVideoTracks()[0] ?? null;
    await Promise.all(Array.from(peerConnectionsRef.current.values()).map(async (peer) => {
      const sender = peer.getSenders().find((item) => item.track?.kind === 'video');
      if (sender) await sender.replaceTrack(cameraTrack);
    }));
    screenStream.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    setScreenSharing(false);
  };

  const toggleScreenShare = async () => {
    if (screenStreamRef.current) {
      await stopScreenShare();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      screenStreamRef.current = stream;
      await Promise.all(Array.from(peerConnectionsRef.current.values()).map(async (peer) => {
        const sender = peer.getSenders().find((item) => item.track?.kind === 'video');
        if (sender) await sender.replaceTrack(track);
      }));
      if (localVideoRef.current) {
        const audioTracks = localStreamRef.current?.getAudioTracks() ?? [];
        localVideoRef.current.srcObject = new MediaStream([track, ...audioTracks]);
      }
      track.onended = () => { void stopScreenShare(); };
      setScreenSharing(true);
      setMediaError('');
    } catch {
      setMediaError('Screen sharing was cancelled or is not available in this browser.');
    }
  };

  const leaveMeeting = () => {
    setJoined(false);
    router.push(`/${params.domain}/online-sessions`);
  };

  const endMeeting = async () => {
    if (!(await confirmAction('End this meeting for everyone?', { confirmText: 'End meeting' }))) return;
    try {
      await apiClient.post(`/${params.domain}/sessions/${params.sessionId}/end`, {});
      setJoined(false);
      router.push(`/${params.domain}/online-sessions`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to end the meeting.');
    }
  };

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
              <div className="font-medium">{formatDateTime(session.startTime)}</div>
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

            {mediaError && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{mediaError}</div>}

            {joined && <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-900">
                  <video ref={localVideoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
                  <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">You</span>
                </div>
                {Object.entries(remoteStreams).map(([peerId, stream]) => <RemoteVideo key={peerId} stream={stream} label="Participant" />)}
                {Object.keys(remoteStreams).length === 0 && <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500">Waiting for participants to join…</div>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={toggleMicrophone} className="btn-secondary">{microphoneEnabled ? 'Mute microphone' : 'Unmute microphone'}</button>
                <button type="button" onClick={toggleCamera} className="btn-secondary">{cameraEnabled ? 'Turn camera off' : 'Turn camera on'}</button>
                <button type="button" onClick={toggleScreenShare} className="btn-secondary">{screenSharing ? 'Stop sharing' : 'Share screen'}</button>
                <button type="button" onClick={leaveMeeting} className="btn-secondary">Leave meeting</button>
                {isHost && <button type="button" onClick={endMeeting} className="btn-secondary">End for everyone</button>}
                <span className="text-xs text-slate-500">{socketConnected ? 'Video signaling connected' : 'Connecting video…'}</span>
              </div>
            </div>}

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
                    <div className="text-xs text-gray-400">{formatTime(message.createdAt)}</div>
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

function RemoteVideo({ stream, label }: { stream: MediaStream; label: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
    return () => {
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [stream]);

  return <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-900"><video ref={videoRef} autoPlay playsInline className="h-full w-full object-cover" /><span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">{label}</span></div>;
}

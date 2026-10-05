import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { queryOne, tenantTable } from './db';
import { JwtPayload } from './types';

let io: Server | null = null;
const videoSockets = new Map<string, string>();

type SessionDescriptionPayload = { type: string; sdp?: string | null };
type IceCandidatePayload = {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
};

function sessionPeerKey(sessionId: string, userId: string): string {
  return `${sessionId}:${userId}`;
}

export function initSocketServer(server: HttpServer) {
  io = new Server(server, {
    cors: {
      origin: process.env.FRONTEND_BASE_URL || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string') {
      next(new Error('Authentication required'));
      return;
    }
    try {
      socket.data.authUser = jwt.verify(
        token,
        process.env.JWT_SECRET || 'dev-secret',
      ) as JwtPayload;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    console.log('Socket connected:', socket.id);
    const connectedUser = socket.data.authUser as JwtPayload | undefined;
    if (connectedUser?.role === 'PLATFORM_ADMIN') socket.join('platform-admin-analytics');

    socket.on('join-session', (sessionId: string) => {
      if (socket.data.sessionId === sessionId) {
        socket.join(`online-session-${sessionId}`);
        socket.emit('joined-session', sessionId);
      }
    });

    socket.on('leave-session', (sessionId: string) => {
      if (socket.data.sessionId === sessionId) socket.leave(`online-session-${sessionId}`);
    });

    socket.on('session-message', (payload: { sessionId: string; text: string }) => {
      const authUser = socket.data.authUser as JwtPayload | undefined;
      if (!authUser || socket.data.sessionId !== payload.sessionId || typeof payload.text !== 'string') return;
      const text = payload.text.trim().slice(0, 2000);
      if (!text) return;
      io?.to(`online-session-${payload.sessionId}`).emit('session-message', {
        id: `${authUser.userId}-${Date.now()}`,
        userId: authUser.userId,
        name: socket.data.displayName as string,
        text,
        createdAt: new Date().toISOString(),
      });
    });

    socket.on('join-video', async (payload: { sessionId: string; meetingToken: string }) => {
      try {
        const authUser = socket.data.authUser as JwtPayload | undefined;
        if (!authUser || typeof payload?.sessionId !== 'string' || typeof payload.meetingToken !== 'string') {
          socket.emit('meeting-error', 'A valid meeting invitation is required.');
          return;
        }
        const meetingClaim = jwt.verify(
          payload.meetingToken,
          process.env.JWT_SECRET || 'dev-secret',
        ) as { userId: string; sessionId: string; schemaName: string; purpose: string };
        if (
          meetingClaim.purpose !== 'online-session' ||
          meetingClaim.userId !== authUser.userId ||
          meetingClaim.sessionId !== payload.sessionId ||
          meetingClaim.schemaName !== authUser.schemaName
        ) {
          socket.emit('meeting-error', 'This meeting invitation is invalid or expired. Join again to refresh it.');
          return;
        }

        const schema = meetingClaim.schemaName;
        const session = await queryOne<{
          hostUserId: string; title: string; status: string; endTime: string;
          firstName: string; lastName: string;
        }>(
          `SELECT s.host_user_id AS "hostUserId", s.title, s.status,
                  s.end_time AS "endTime", u.first_name AS "firstName", u.last_name AS "lastName"
           FROM ${tenantTable(schema, 'online_sessions')} s
           JOIN ${tenantTable(schema, 'users')} u ON u.id = $2
           WHERE s.id = $1`,
          [payload.sessionId, authUser.userId],
        );
        if (!session || session.status === 'CANCELLED' || session.status === 'ENDED' || new Date(session.endTime).getTime() < Date.now()) {
          socket.emit('meeting-error', 'This meeting is no longer available.');
          return;
        }

        const isHost = session.hostUserId === authUser.userId;
        const isParticipant = isHost || await queryOne(
          `SELECT 1 FROM ${tenantTable(schema, 'online_session_participants')}
           WHERE session_id = $1 AND user_id = $2`,
          [payload.sessionId, authUser.userId],
        );
        if (!isParticipant) {
          socket.emit('meeting-error', 'You are not invited to this meeting.');
          return;
        }

        const room = `video-session-${payload.sessionId}`;
        const peers = await io?.in(room).fetchSockets() || [];
        const existingPeerIds = peers
          .map(peer => peer.data.videoUserId as string | undefined)
          .filter((userId): userId is string => Boolean(userId && userId !== authUser.userId));
        socket.data.sessionId = payload.sessionId;
        socket.data.videoUserId = authUser.userId;
        socket.data.displayName = `${session.firstName} ${session.lastName}`;
        videoSockets.set(sessionPeerKey(payload.sessionId, authUser.userId), socket.id);
        await socket.join(`online-session-${payload.sessionId}`);
        await socket.join(room);
        socket.emit('video-peers', { peerIds: existingPeerIds });
        socket.to(room).emit('video-peer-joined', { userId: authUser.userId });
      } catch (error) {
        console.error('Meeting socket join failed:', error);
        socket.emit('meeting-error', 'Unable to join the live meeting. Please rejoin.');
      }
    });

    socket.on('leave-video', (payload: { sessionId: string }) => {
      const userId = socket.data.videoUserId as string | undefined;
      if (!userId || socket.data.sessionId !== payload.sessionId) return;
      socket.leave(`video-session-${payload.sessionId}`);
      const key = sessionPeerKey(payload.sessionId, userId);
      if (videoSockets.get(key) === socket.id) videoSockets.delete(key);
      socket.to(`video-session-${payload.sessionId}`).emit('video-peer-left', { userId });
    });

    socket.on('video-offer', (payload: { targetUserId: string; offer: SessionDescriptionPayload }) => {
      const sessionId = socket.data.sessionId as string | undefined;
      if (!sessionId || !socket.data.videoUserId) return;
      const targetSocketId = videoSockets.get(sessionPeerKey(sessionId, payload.targetUserId));
      if (targetSocketId) io?.to(targetSocketId).emit('video-offer', { fromUserId: socket.data.videoUserId, offer: payload.offer });
    });

    socket.on('video-answer', (payload: { targetUserId: string; answer: SessionDescriptionPayload }) => {
      const sessionId = socket.data.sessionId as string | undefined;
      if (!sessionId || !socket.data.videoUserId) return;
      const targetSocketId = videoSockets.get(sessionPeerKey(sessionId, payload.targetUserId));
      if (targetSocketId) io?.to(targetSocketId).emit('video-answer', { fromUserId: socket.data.videoUserId, answer: payload.answer });
    });

    socket.on('video-ice-candidate', (payload: { targetUserId: string; candidate: IceCandidatePayload }) => {
      const sessionId = socket.data.sessionId as string | undefined;
      if (!sessionId || !socket.data.videoUserId) return;
      const targetSocketId = videoSockets.get(sessionPeerKey(sessionId, payload.targetUserId));
      if (targetSocketId) io?.to(targetSocketId).emit('video-ice-candidate', { fromUserId: socket.data.videoUserId, candidate: payload.candidate });
    });

    socket.on('disconnect', () => {
      const videoUserId = socket.data.videoUserId as string | undefined;
      const sessionId = socket.data.sessionId as string | undefined;
      if (videoUserId && sessionId) {
        const key = sessionPeerKey(sessionId, videoUserId);
        if (videoSockets.get(key) === socket.id) videoSockets.delete(key);
        socket.to(`video-session-${sessionId}`).emit('video-peer-left', { userId: videoUserId });
      }
      console.log('Socket disconnected:', socket.id);
    });
  });
}

export function getSocketServer(): Server | null {
  return io;
}

export function emitLoginAnalyticsUpdate(event: { companyId: string; role: string; module: string; state: string; city: string }): void {
  io?.to('platform-admin-analytics').emit('login-analytics-update', event);
}

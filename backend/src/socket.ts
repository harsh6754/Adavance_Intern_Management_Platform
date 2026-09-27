import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';

let io: Server | null = null;
const videoSockets = new Map<string, string>();

export function initSocketServer(server: HttpServer) {
  io = new Server(server, {
    cors: {
      origin: process.env.FRONTEND_BASE_URL || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.on('connection', (socket: Socket) => {
    console.log('Socket connected:', socket.id);

    socket.on('join-session', (sessionId: string) => {
      socket.join(`online-session-${sessionId}`);
      socket.emit('joined-session', sessionId);
    });

    socket.on('leave-session', (sessionId: string) => {
      socket.leave(`online-session-${sessionId}`);
    });

    socket.on('session-message', (payload: { sessionId: string; userId: string; name: string; text: string }) => {
      io?.to(`online-session-${payload.sessionId}`).emit('session-message', payload);
    });

    socket.on('join-video', async (payload: { sessionId: string; userId: string }) => {
      const room = `video-session-${payload.sessionId}`;
      socket.data.videoUserId = payload.userId;
      videoSockets.set(payload.userId, socket.id);
      const peers = await io?.in(room).fetchSockets() || [];
      const existingPeerIds = peers
        .map((peer) => peer.data.videoUserId as string | undefined)
        .filter((userId): userId is string => Boolean(userId && userId !== payload.userId));
      socket.join(room);
      socket.emit('video-peers', { peerIds: existingPeerIds });
      socket.to(room).emit('video-peer-joined', { userId: payload.userId });
    });

    socket.on('leave-video', (payload: { sessionId: string; userId: string }) => {
      socket.leave(`video-session-${payload.sessionId}`);
      if (videoSockets.get(payload.userId) === socket.id) videoSockets.delete(payload.userId);
      socket.to(`video-session-${payload.sessionId}`).emit('video-peer-left', { userId: payload.userId });
    });

    socket.on('video-offer', (payload: { targetUserId: string; offer: RTCSessionDescriptionInit }) => {
      const targetSocketId = videoSockets.get(payload.targetUserId);
      if (targetSocketId) io?.to(targetSocketId).emit('video-offer', { fromUserId: socket.data.videoUserId, offer: payload.offer });
    });

    socket.on('video-answer', (payload: { targetUserId: string; answer: RTCSessionDescriptionInit }) => {
      const targetSocketId = videoSockets.get(payload.targetUserId);
      if (targetSocketId) io?.to(targetSocketId).emit('video-answer', { fromUserId: socket.data.videoUserId, answer: payload.answer });
    });

    socket.on('video-ice-candidate', (payload: { targetUserId: string; candidate: RTCIceCandidateInit }) => {
      const targetSocketId = videoSockets.get(payload.targetUserId);
      if (targetSocketId) io?.to(targetSocketId).emit('video-ice-candidate', { fromUserId: socket.data.videoUserId, candidate: payload.candidate });
    });

    socket.on('disconnect', () => {
      const videoUserId = socket.data.videoUserId as string | undefined;
      if (videoUserId && videoSockets.get(videoUserId) === socket.id) videoSockets.delete(videoUserId);
      console.log('Socket disconnected:', socket.id);
    });
  });
}

export function getSocketServer(): Server | null {
  return io;
}

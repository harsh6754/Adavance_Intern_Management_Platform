import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';

let io: Server | null = null;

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

    socket.on('disconnect', () => {
      console.log('Socket disconnected:', socket.id);
    });
  });
}

export function getSocketServer(): Server | null {
  return io;
}

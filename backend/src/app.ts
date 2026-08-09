import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import authRoutes from './routes/auth';
import companyRoutes from './routes/company';
import departmentRoutes from './routes/departments';
import teamRoutes from './routes/teams';
import userRoutes from './routes/users';
import internRoutes from './routes/interns';
import taskRoutes from './routes/tasks';
import attendanceRoutes from './routes/attendance';
import analyticsRoutes from './routes/analytics';
import certificateRoutes from './routes/certificates';
import passwordRoutes from './routes/password';
import onlineSessionRoutes from './routes/onlineSessions';
import contentRoutes from './routes/content';
import platformRoutes from './routes/platform';

const app = express();
const bodyLimit = process.env.EXPRESS_JSON_LIMIT || '25mb';

app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || '*', credentials: true }));
app.use(morgan('dev'));
app.use(express.json({ limit: bodyLimit }));
app.use(express.urlencoded({ extended: true, limit: bodyLimit }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'intern-dashboard-api' });
});

app.use('/api/auth', authRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/platform', platformRoutes);
app.use('/api', departmentRoutes);
app.use('/api', teamRoutes);
app.use('/api', userRoutes);
app.use('/api', internRoutes);
app.use('/api', taskRoutes);
app.use('/api', attendanceRoutes);
app.use('/api', analyticsRoutes);
app.use('/api/password', passwordRoutes);
app.use('/api', certificateRoutes);
app.use('/api', onlineSessionRoutes);
app.use('/api/content', contentRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const payloadError = err as { type?: string; status?: number; message?: string };

  if (payloadError?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request body is too large for this endpoint' });
    return;
  }

  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;

import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';

import env from './config/env';
import { apiKeyMiddleware } from './middleware/apiKey';
import authRoutes from './routes/auth';
import healthRoutes from './routes/health';
import monthsRoutes from './routes/months';

const app = express();
const allowedOrigins = env.CORS_ORIGIN.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  }),
);

app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api', apiKeyMiddleware);

app.get('/api', (_req: Request, res: Response) => {
  res.status(200).json({
    name: 'gastos-backend',
    message: 'API initialized successfully',
    version: '1.0.0',
  });
});

app.use('/api/health', healthRoutes);
app.use('/api/months', monthsRoutes);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({
    message: 'Internal server error',
  });
});

export default app;

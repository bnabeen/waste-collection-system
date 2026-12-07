import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';

import { allowedOrigins } from './config/env.js';
import { errorHandler, notFound } from './lib/errors.js';
import { logger } from './lib/logger.js';
import { originCheck } from './middleware/originCheck.js';
import { authRouter, meRouter } from './modules/auth/auth.router.js';
import { invitationsRouter } from './modules/auth/invitations.router.js';
import { serviceAreasRouter } from './modules/service-areas/serviceAreas.router.js';
import { staffInvitationsRouter, usersRouter } from './modules/users/users.router.js';

/** Builds the Express app without listening (used by server.ts and the tests). */
export function buildApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(pinoHttp({ logger, genReqId: (req) => (req.headers['x-request-id'] as string) || randomUUID() }));
  app.use(helmet());
  app.use(cors({ origin: allowedOrigins, credentials: true, allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(originCheck);

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  const api = express.Router();
  api.use('/auth', authRouter);
  api.use('/me', meRouter);
  api.use('/invitations', invitationsRouter);
  api.use('/staff-invitations', staffInvitationsRouter);
  api.use('/users', usersRouter);
  api.use('/service-areas', serviceAreasRouter);
  api.use(() => {
    throw notFound('Unknown API endpoint.');
  });
  app.use('/api/v1', api);

  app.use(errorHandler);
  return app;
}

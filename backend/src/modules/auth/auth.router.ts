import { Router } from 'express';
import rateLimit from 'express-rate-limit';

import { prisma } from '../../lib/prisma.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { toUserDto, userWithAccess } from '../users/users.dto.js';
import { loginSchema, registerSchema } from './auth.schema.js';
import { recordLogin, registerResident, verifyCredentials } from './auth.service.js';
import { endSession, startSession } from './session.js';

const limited = (limit: number, windowMs: number) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait and try again.' } },
  });

export const authRouter = Router();

/** POST /auth/login — public, rate limited. */
authRouter.post('/login', limited(10, 15 * 60_000), async (req, res) => {
  const body = loginSchema.parse(req.body);
  const user = await verifyCredentials(body.identifier, body.password);
  const session = await startSession(req, res, user.id, body.client);
  await recordLogin(req, user);
  res.json({ user: toUserDto(user), session });
});

/** POST /auth/register — resident self-registration from the mobile app. */
authRouter.post('/register', limited(20, 60 * 60_000), async (req, res) => {
  const body = registerSchema.parse(req.body);
  const user = await registerResident(req, body);
  const session = await startSession(req, res, user.id, body.client);
  res.status(201).json({ user: toUserDto(user), session });
});

/** POST /auth/logout — revoke the current session and clear the cookie. */
authRouter.post('/logout', async (req, res) => {
  await endSession(req, res);
  res.status(204).end();
});

export const meRouter = Router();

/** GET /me — identity, roles and scopes. */
meRouter.get('/', requireAuth, async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, include: userWithAccess });
  res.json({ user: toUserDto(user) });
});

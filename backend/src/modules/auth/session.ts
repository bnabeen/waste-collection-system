import type { CookieOptions, Request, Response } from 'express';

import { env, isProduction } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { hashToken, newToken } from '../../lib/tokens.js';

export const SESSION_COOKIE = 'sw_session';

export type ClientKind = 'web' | 'mobile';

const cookieOptions = (maxAgeMs: number): CookieOptions => ({
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax',
  path: '/',
  maxAge: maxAgeMs,
});

/**
 * Create a session row (only the SHA-256 hash of the token is stored).
 * Web: token goes into the HttpOnly `sw_session` cookie and is never returned in the body.
 * Mobile: token is returned once so the app can keep it in expo-secure-store and send it as
 * `Authorization: Bearer <token>` (same session table, same revocation).
 */
export async function startSession(req: Request, res: Response, userId: string, client: ClientKind) {
  const { token, hash } = newToken();
  const ttlMs = client === 'mobile' ? env.MOBILE_SESSION_TTL_DAYS * 86_400_000 : env.SESSION_TTL_HOURS * 3_600_000;
  const expiresAt = new Date(Date.now() + ttlMs);
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hash,
      expiresAt,
      ipAddress: req.ip?.slice(0, 45),
      userAgent: req.get('user-agent')?.slice(0, 255),
    },
  });
  if (client === 'web') {
    res.cookie(SESSION_COOKIE, token, cookieOptions(ttlMs));
    return { expiresAt };
  }
  return { token, expiresAt };
}

/** The session token from the cookie or the bearer header. */
export function readSessionToken(req: Request): string | undefined {
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7).trim() || undefined;
  const cookie: unknown = req.cookies?.[SESSION_COOKIE];
  return typeof cookie === 'string' && cookie ? cookie : undefined;
}

export async function endSession(req: Request, res: Response) {
  const token = readSessionToken(req);
  if (token) {
    await prisma.session.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(0), maxAge: undefined });
}

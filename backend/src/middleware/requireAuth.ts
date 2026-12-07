import type { RequestHandler } from 'express';

import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { hashToken } from '../lib/tokens.js';
import { readSessionToken } from '../modules/auth/session.js';

/** Load the session (cookie or bearer token), its user and active role assignments. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token = readSessionToken(req);
  if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in.');

  const now = new Date();
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { roleAssignments: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= now || session.user.status !== 'ACTIVE') {
    throw new AppError(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again.');
  }

  req.auth = {
    userId: session.userId,
    organizationId: session.user.organizationId,
    sessionId: session.id,
    assignments: session.user.roleAssignments
      .filter((a) => a.effectiveFrom <= now && (!a.effectiveUntil || a.effectiveUntil > now))
      .map((a) => ({ role: a.role, serviceAreaId: a.scopeKind === 'ORGANIZATION' ? null : a.serviceAreaId })),
  };
  next();
};

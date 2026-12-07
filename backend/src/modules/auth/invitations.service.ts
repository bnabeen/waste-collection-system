import type { Request } from 'express';

import { writeAudit } from '../../lib/audit.js';
import { AppError, conflict } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { hashToken } from '../../lib/tokens.js';
import { toUserDto, userWithAccess } from '../users/users.dto.js';
import { hashPassword } from './auth.service.js';

const invalidLink = () => new AppError(404, 'INVITATION_INVALID', 'This invitation link is invalid or has expired. Ask an administrator for a new one.');

async function findOpenInvitation(token: string) {
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true, serviceArea: { select: { name: true } } },
  });
  if (!invitation || invitation.acceptedAt || invitation.expiresAt <= new Date() || invitation.user.status !== 'INVITED') {
    throw invalidLink();
  }
  return invitation;
}

/** GET /invitations/:token — what the accept page shows. */
export async function describeInvitation(token: string) {
  const inv = await findOpenInvitation(token);
  return {
    email: inv.email,
    displayName: inv.user.displayName,
    role: inv.role,
    serviceArea: inv.serviceArea?.name ?? null,
    expiresAt: inv.expiresAt,
  };
}

/** POST /invitations/:token/accept — set a password and activate the account. */
export async function acceptInvitation(req: Request, token: string, input: { password: string; displayName?: string; phone?: string }) {
  const inv = await findOpenInvitation(token);
  if (input.phone) {
    const taken = await prisma.user.findFirst({ where: { organizationId: inv.organizationId, phone: input.phone, id: { not: inv.userId } } });
    if (taken) throw conflict('An account with this phone number already exists.', 'ACCOUNT_EXISTS');
  }
  const passwordHash = await hashPassword(input.password);
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.invitation.updateMany({ where: { id: inv.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
    if (claimed.count !== 1) throw invalidLink();
    const user = await tx.user.update({
      where: { id: inv.userId },
      data: {
        passwordHash,
        status: 'ACTIVE',
        version: { increment: 1 },
        ...(input.displayName ? { displayName: input.displayName } : {}),
        ...(input.phone ? { phone: input.phone } : {}),
      },
      include: userWithAccess,
    });
    await writeAudit(tx, req, { organizationId: inv.organizationId, actorId: user.id, action: 'auth.invitation_accepted', entityType: 'user', entityId: user.id });
    return toUserDto(user);
  });
}

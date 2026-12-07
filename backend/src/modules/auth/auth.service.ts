import type { Request } from 'express';
import argon2 from 'argon2';

import { writeAudit } from '../../lib/audit.js';
import { normalizeEmail, normalizePhone } from '../../lib/contact.js';
import { AppError, conflict } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { userWithAccess } from '../users/users.dto.js';

const INVALID = () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email/phone or password.');

// Hash used to keep timing equal when the account does not exist (§4.3).
const dummyHash = argon2.hash('timing-equalizer-not-a-password');

export const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });

/** Login flow §4.3: generic error for unknown user, wrong password or non-active status. */
export async function verifyCredentials(identifier: string, password: string) {
  const isEmail = identifier.includes('@');
  const where = isEmail ? { email: normalizeEmail(identifier) } : { phone: normalizePhone(identifier) };
  // Single-organization deployment for now: contact details are unique within it.
  const user = await prisma.user.findFirst({ where, include: userWithAccess });

  if (!user?.passwordHash) {
    await argon2.verify(await dummyHash, password);
    throw INVALID();
  }
  const ok = await argon2.verify(user.passwordHash, password);
  if (!ok || user.status !== 'ACTIVE') throw INVALID();
  return user;
}

export async function recordLogin(req: Request, user: { id: string; organizationId: string }) {
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await writeAudit(tx, req, { organizationId: user.organizationId, actorId: user.id, action: 'auth.login', entityType: 'user', entityId: user.id });
  });
}

export async function registerResident(
  req: Request,
  input: { displayName: string; phone: string; email?: string; serviceAreaId: string; password: string },
) {
  const area = await prisma.serviceArea.findFirst({ where: { id: input.serviceAreaId, active: true } });
  if (!area) throw new AppError(422, 'VALIDATION_FAILED', 'Some fields are invalid.', [{ field: 'serviceAreaId', message: 'Select a valid service area.' }]);

  const taken = await prisma.user.findFirst({
    where: {
      organizationId: area.organizationId,
      OR: [{ phone: input.phone }, ...(input.email ? [{ email: input.email }] : [])],
    },
    select: { phone: true },
  });
  if (taken) {
    throw conflict(
      taken.phone === input.phone ? 'An account with this phone number already exists. Sign in instead.' : 'An account with this email already exists.',
      'ACCOUNT_EXISTS',
    );
  }

  const passwordHash = await hashPassword(input.password);
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        organizationId: area.organizationId,
        displayName: input.displayName,
        phone: input.phone,
        email: input.email,
        passwordHash,
        status: 'ACTIVE',
        lastLoginAt: new Date(),
        roleAssignments: { create: { role: 'RESIDENT', scopeKind: 'SERVICE_AREA', serviceAreaId: area.id } },
      },
      include: userWithAccess,
    });
    await writeAudit(tx, req, {
      organizationId: area.organizationId,
      actorId: user.id,
      action: 'auth.register',
      entityType: 'user',
      entityId: user.id,
      changes: { role: 'RESIDENT', serviceArea: area.code },
    });
    return user;
  });
}

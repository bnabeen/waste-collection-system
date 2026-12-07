import type { Prisma, RoleCode } from '@prisma/client';
import type { Request } from 'express';

import { env } from '../../config/env.js';
import { writeAudit } from '../../lib/audit.js';
import { areaScope } from '../../lib/authz.js';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { newToken } from '../../lib/tokens.js';
import type { AuthContext } from '../../types/express.js';
import { scopeFor } from './users.schema.js';
import { toUserDto, userWithAccess } from './users.dto.js';

const invalidArea = () =>
  new AppError(422, 'VALIDATION_FAILED', 'Some fields are invalid.', [
    { field: 'serviceAreaId', message: 'Residents, collectors and area supervisors need a valid service area.' },
  ]);

async function assertArea(organizationId: string, serviceAreaId: string | null) {
  if (!serviceAreaId) return;
  const area = await prisma.serviceArea.findFirst({ where: { id: serviceAreaId, organizationId, active: true } });
  if (!area) throw invalidArea();
}

/** Users visible to the caller: admins see the organization, supervisors their areas. */
export async function listUsers(
  auth: AuthContext,
  query: { q?: string; role?: RoleCode; status?: 'INVITED' | 'ACTIVE' | 'SUSPENDED'; serviceAreaId?: string; limit: number; cursor?: string },
) {
  const scope = areaScope(auth, ['ADMIN', 'SUPERVISOR']);
  const assignmentFilter: Prisma.RoleAssignmentWhereInput = {
    ...(query.role ? { role: query.role } : {}),
    ...(query.serviceAreaId ? { serviceAreaId: query.serviceAreaId } : {}),
  };
  const where: Prisma.UserWhereInput = {
    organizationId: auth.organizationId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { displayName: { contains: query.q, mode: 'insensitive' } },
            { email: { contains: query.q, mode: 'insensitive' } },
            { phone: { contains: query.q } },
          ],
        }
      : {}),
    AND: [
      ...(Object.keys(assignmentFilter).length ? [{ roleAssignments: { some: assignmentFilter } }] : []),
      ...(scope === 'ALL' ? [] : [{ roleAssignments: { some: { serviceAreaId: { in: scope } } } }]),
    ],
  };

  const rows = await prisma.user.findMany({
    where,
    include: userWithAccess,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  return { items: page.map(toUserDto), nextCursor: hasMore ? page[page.length - 1].id : null };
}

async function loadForUpdate(auth: AuthContext, id: string, expectedVersion: number) {
  const user = await prisma.user.findFirst({ where: { id, organizationId: auth.organizationId }, include: userWithAccess });
  if (!user) throw notFound('User not found.');
  if (user.version !== expectedVersion) {
    throw conflict('This account was changed by someone else. Reload and try again.', 'VERSION_CONFLICT');
  }
  return user;
}

async function assertNotLastAdmin(tx: Prisma.TransactionClient, organizationId: string, userId: string) {
  const otherAdmins = await tx.user.count({
    where: { organizationId, status: 'ACTIVE', id: { not: userId }, roleAssignments: { some: { role: 'ADMIN' } } },
  });
  if (otherAdmins === 0) throw conflict('At least one active administrator must remain.', 'LAST_ADMIN');
}

/** PATCH /users/:id/access — replace the user's role assignment. */
export async function updateAccess(
  req: Request,
  auth: AuthContext,
  id: string,
  input: { role: RoleCode; serviceAreaId: string | null; expectedVersion: number },
) {
  if (id === auth.userId) throw forbidden('You cannot change your own access.');
  const scope = scopeFor(input.role, input.serviceAreaId);
  if (!scope.ok) throw invalidArea();
  await assertArea(auth.organizationId, scope.serviceAreaId);
  const user = await loadForUpdate(auth, id, input.expectedVersion);
  const before = toUserDto(user);

  return prisma.$transaction(async (tx) => {
    if (before.roles.some((r) => r.role === 'ADMIN') && input.role !== 'ADMIN') await assertNotLastAdmin(tx, auth.organizationId, id);
    // History of the previous assignment is kept in the audit event.
    await tx.roleAssignment.deleteMany({ where: { userId: id } });
    const updated = await tx.user.update({
      where: { id, version: input.expectedVersion },
      data: {
        version: { increment: 1 },
        roleAssignments: { create: { role: input.role, scopeKind: scope.scopeKind, serviceAreaId: scope.serviceAreaId } },
      },
      include: userWithAccess,
    });
    // Access changed: sign the user out everywhere so new permissions apply.
    await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await writeAudit(tx, req, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'user.access_changed',
      entityType: 'user',
      entityId: id,
      changes: { from: before.roles, to: { role: input.role, serviceAreaId: scope.serviceAreaId } } as Prisma.InputJsonValue,
    });
    return toUserDto(updated);
  });
}

/** POST /users/:id/suspend and /reactivate. */
export async function setStatus(req: Request, auth: AuthContext, id: string, expectedVersion: number, status: 'ACTIVE' | 'SUSPENDED') {
  if (id === auth.userId) throw forbidden('You cannot change your own account status.');
  const user = await loadForUpdate(auth, id, expectedVersion);
  if (user.status === 'INVITED') throw conflict('This person has not accepted the invitation yet.', 'INVALID_STATE');
  if (user.status === status) return toUserDto(user);

  return prisma.$transaction(async (tx) => {
    if (status === 'SUSPENDED' && user.roleAssignments.some((a) => a.role === 'ADMIN')) {
      await assertNotLastAdmin(tx, auth.organizationId, id);
    }
    const updated = await tx.user.update({
      where: { id, version: expectedVersion },
      data: { status, version: { increment: 1 } },
      include: userWithAccess,
    });
    if (status === 'SUSPENDED') {
      await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await writeAudit(tx, req, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: status === 'SUSPENDED' ? 'user.suspended' : 'user.reactivated',
      entityType: 'user',
      entityId: id,
    });
    return toUserDto(updated);
  });
}

function inviteUrl(token: string) {
  return `${env.ADMIN_PORTAL_URL.replace(/\/$/, '')}/invite/${token}`;
}

/**
 * POST /staff-invitations — create an INVITED account and a single-use link.
 * Email delivery comes with the notifications module; until then the link is
 * returned to the administrator to pass on.
 */
export async function inviteStaff(
  req: Request,
  auth: AuthContext,
  input: { displayName: string; email: string; role: 'COLLECTOR' | 'SUPERVISOR' | 'ADMIN'; serviceAreaId: string | null },
) {
  const scope = scopeFor(input.role, input.serviceAreaId);
  if (!scope.ok) throw invalidArea();
  await assertArea(auth.organizationId, scope.serviceAreaId);
  const existing = await prisma.user.findFirst({ where: { organizationId: auth.organizationId, email: input.email } });
  if (existing) throw conflict('An account with this email already exists.', 'ACCOUNT_EXISTS');

  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + env.INVITATION_TTL_HOURS * 3_600_000);
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        organizationId: auth.organizationId,
        displayName: input.displayName,
        email: input.email,
        status: 'INVITED',
        roleAssignments: { create: { role: input.role, scopeKind: scope.scopeKind, serviceAreaId: scope.serviceAreaId } },
      },
      include: userWithAccess,
    });
    await tx.invitation.create({
      data: {
        organizationId: auth.organizationId,
        userId: user.id,
        email: input.email,
        role: input.role,
        serviceAreaId: scope.serviceAreaId,
        tokenHash: hash,
        expiresAt,
        invitedById: auth.userId,
      },
    });
    await writeAudit(tx, req, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'user.invited',
      entityType: 'user',
      entityId: user.id,
      changes: { role: input.role, serviceAreaId: scope.serviceAreaId },
    });
    return { user: toUserDto(user), inviteUrl: inviteUrl(token), expiresAt };
  });
}

/** POST /users/:id/invitations — issue a new link (the old ones stop working). */
export async function reissueInvitation(req: Request, auth: AuthContext, id: string) {
  const user = await prisma.user.findFirst({ where: { id, organizationId: auth.organizationId }, include: userWithAccess });
  if (!user) throw notFound('User not found.');
  if (user.status !== 'INVITED' || !user.email) throw conflict('Only pending invitations can be re-sent.', 'INVALID_STATE');
  const assignment = user.roleAssignments[0];
  if (!assignment) throw conflict('This invitation has no role.', 'INVALID_STATE');

  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + env.INVITATION_TTL_HOURS * 3_600_000);
  await prisma.$transaction(async (tx) => {
    await tx.invitation.updateMany({ where: { userId: id, acceptedAt: null }, data: { expiresAt: new Date() } });
    await tx.invitation.create({
      data: {
        organizationId: auth.organizationId,
        userId: id,
        email: user.email!,
        role: assignment.role,
        serviceAreaId: assignment.serviceAreaId,
        tokenHash: hash,
        expiresAt,
        invitedById: auth.userId,
      },
    });
    await writeAudit(tx, req, { organizationId: auth.organizationId, actorId: auth.userId, action: 'user.invitation_reissued', entityType: 'user', entityId: id });
  });
  return { user: toUserDto(user), inviteUrl: inviteUrl(token), expiresAt };
}

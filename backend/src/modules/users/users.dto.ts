import type { Prisma, RoleCode } from '@prisma/client';

/** Highest role first: decides which app a user lands in. */
export const ROLE_PRIORITY: RoleCode[] = ['ADMIN', 'SUPERVISOR', 'COLLECTOR', 'RESIDENT'];

export const userWithAccess = {
  roleAssignments: { include: { serviceArea: { select: { id: true, code: true, name: true } } } },
} satisfies Prisma.UserInclude;

export type UserWithAccess = Prisma.UserGetPayload<{ include: typeof userWithAccess }>;

function activeAssignments(user: UserWithAccess, now = new Date()) {
  return user.roleAssignments
    .filter((a) => a.effectiveFrom <= now && (!a.effectiveUntil || a.effectiveUntil > now))
    .sort((a, b) => ROLE_PRIORITY.indexOf(a.role) - ROLE_PRIORITY.indexOf(b.role));
}

/** Account DTO used by GET /me and GET /users. Never includes password material. */
export function toUserDto(user: UserWithAccess) {
  const roles = activeAssignments(user).map((a) => ({
    role: a.role,
    serviceArea: a.serviceArea ? { id: a.serviceArea.id, code: a.serviceArea.code, name: a.serviceArea.name } : null,
  }));
  return {
    id: user.id,
    displayName: user.displayName,
    email: user.email,
    phone: user.phone,
    status: user.status,
    primaryRole: roles[0]?.role ?? null,
    serviceArea: roles[0]?.serviceArea ?? null,
    roles,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    version: user.version,
  };
}

export type UserDto = ReturnType<typeof toUserDto>;

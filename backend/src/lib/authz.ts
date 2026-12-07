import type { RoleCode } from '@prisma/client';

import type { AuthContext } from '../types/express.js';
import { forbidden } from './errors.js';

/** True if the user holds one of `roles` for `serviceAreaId` (or organization-wide). */
export function hasRole(auth: AuthContext, roles: RoleCode[], serviceAreaId?: string | null): boolean {
  return auth.assignments.some(
    (a) => roles.includes(a.role) && (a.serviceAreaId === null || a.serviceAreaId === serviceAreaId),
  );
}

/** True if the user holds one of `roles` in any scope. */
export function hasAnyRole(auth: AuthContext, roles: RoleCode[]): boolean {
  return auth.assignments.some((a) => roles.includes(a.role));
}

/** Area filter for list queries: 'ALL' or the list of permitted area ids. */
export function areaScope(auth: AuthContext, roles: RoleCode[]): 'ALL' | string[] {
  const matching = auth.assignments.filter((a) => roles.includes(a.role));
  if (matching.some((a) => a.serviceAreaId === null)) return 'ALL';
  return matching.map((a) => a.serviceAreaId!);
}

export function assertAnyRole(auth: AuthContext, roles: RoleCode[]) {
  if (!hasAnyRole(auth, roles)) throw forbidden();
}

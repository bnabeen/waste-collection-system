import { z } from 'zod';

import { normalizeEmail } from '../../lib/contact.js';

export const roleCode = z.enum(['RESIDENT', 'COLLECTOR', 'SUPERVISOR', 'ADMIN']);
export const staffRole = z.enum(['COLLECTOR', 'SUPERVISOR', 'ADMIN']);

export const listUsersQuery = z.object({
  q: z.string().trim().max(100).optional(),
  role: roleCode.optional(),
  status: z.enum(['INVITED', 'ACTIVE', 'SUSPENDED']).optional(),
  serviceAreaId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.uuid().optional(),
});

const access = { role: roleCode, serviceAreaId: z.uuid().nullable() };

export const updateAccessSchema = z.object({ ...access, expectedVersion: z.number().int().positive() });
export const versionSchema = z.object({ expectedVersion: z.number().int().positive() });

export const inviteSchema = z.object({
  displayName: z.string().trim().min(2, 'Enter a name.').max(120),
  email: z.string().trim().max(254).pipe(z.email('Enter a valid email address.')).transform(normalizeEmail),
  role: staffRole,
  serviceAreaId: z.uuid().nullable(),
});

/** Residents and collectors work in one service area; admins are organization-wide. */
export function scopeFor(role: z.infer<typeof roleCode>, serviceAreaId: string | null) {
  if (role === 'ADMIN') return { ok: true as const, scopeKind: 'ORGANIZATION' as const, serviceAreaId: null };
  if (role === 'SUPERVISOR' && !serviceAreaId) return { ok: true as const, scopeKind: 'ORGANIZATION' as const, serviceAreaId: null };
  if (!serviceAreaId) return { ok: false as const };
  return { ok: true as const, scopeKind: 'SERVICE_AREA' as const, serviceAreaId };
}

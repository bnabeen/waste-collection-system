import type { RoleCode } from '@prisma/client';

export interface AuthContext {
  userId: string;
  organizationId: string;
  sessionId: string;
  assignments: { role: RoleCode; serviceAreaId: string | null }[]; // null = organization-wide
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

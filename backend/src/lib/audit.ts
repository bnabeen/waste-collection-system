import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

type Tx = Prisma.TransactionClient;

/** Append an audit event inside the caller's transaction. */
export function writeAudit(
  tx: Tx,
  req: Request,
  event: { organizationId: string; actorId: string | null; action: string; entityType: string; entityId?: string; changes?: Prisma.InputJsonValue },
) {
  return tx.auditEvent.create({
    data: {
      organizationId: event.organizationId,
      actorId: event.actorId,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      changeSummary: event.changes,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      ipAddress: req.ip?.slice(0, 45),
    },
  });
}

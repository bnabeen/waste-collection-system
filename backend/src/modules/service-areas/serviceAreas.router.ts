import { Router } from 'express';

import { prisma } from '../../lib/prisma.js';

/**
 * GET /service-areas — active areas (id, code, name). Public and read-only for now because
 * resident registration needs the list before sign-in. Creating and editing areas belongs to
 * the configuration module, which is not built yet.
 */
export const serviceAreasRouter = Router();

serviceAreasRouter.get('/', async (_req, res) => {
  const items = await prisma.serviceArea.findMany({
    where: { active: true, organization: { active: true } },
    select: { id: true, code: true, name: true },
    orderBy: { code: 'asc' },
  });
  res.json({ items });
});

import { Router } from 'express';
import { z } from 'zod';

import { assertAnyRole } from '../../lib/authz.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { inviteSchema, listUsersQuery, updateAccessSchema, versionSchema } from './users.schema.js';
import { inviteStaff, listUsers, reissueInvitation, setStatus, updateAccess } from './users.service.js';

const id = z.uuid();

/** /users — account administration (admins; supervisors may list users in their areas). */
export const usersRouter = Router();
usersRouter.use(requireAuth);

usersRouter.get('/', async (req, res) => {
  assertAnyRole(req.auth!, ['ADMIN', 'SUPERVISOR']);
  res.json(await listUsers(req.auth!, listUsersQuery.parse(req.query)));
});

usersRouter.patch('/:id/access', async (req, res) => {
  assertAnyRole(req.auth!, ['ADMIN']);
  res.json({ user: await updateAccess(req, req.auth!, id.parse(req.params.id), updateAccessSchema.parse(req.body)) });
});

usersRouter.post('/:id/suspend', async (req, res) => {
  assertAnyRole(req.auth!, ['ADMIN']);
  const { expectedVersion } = versionSchema.parse(req.body);
  res.json({ user: await setStatus(req, req.auth!, id.parse(req.params.id), expectedVersion, 'SUSPENDED') });
});

usersRouter.post('/:id/reactivate', async (req, res) => {
  assertAnyRole(req.auth!, ['ADMIN']);
  const { expectedVersion } = versionSchema.parse(req.body);
  res.json({ user: await setStatus(req, req.auth!, id.parse(req.params.id), expectedVersion, 'ACTIVE') });
});

usersRouter.post('/:id/invitations', async (req, res) => {
  assertAnyRole(req.auth!, ['ADMIN']);
  res.status(201).json(await reissueInvitation(req, req.auth!, id.parse(req.params.id)));
});

/** /staff-invitations — provision collector, supervisor or admin accounts. */
export const staffInvitationsRouter = Router();
staffInvitationsRouter.post('/', requireAuth, async (req, res) => {
  assertAnyRole(req.auth!, ['ADMIN']);
  res.status(201).json(await inviteStaff(req, req.auth!, inviteSchema.parse(req.body)));
});

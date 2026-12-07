import { Router } from 'express';
import { z } from 'zod';

import { acceptInvitationSchema } from './auth.schema.js';
import { acceptInvitation, describeInvitation } from './invitations.service.js';

const token = z.string().min(20).max(100);

/** Public invitation endpoints (the link is the credential). */
export const invitationsRouter = Router();

invitationsRouter.get('/:token', async (req, res) => {
  res.json({ invitation: await describeInvitation(token.parse(req.params.token)) });
});

invitationsRouter.post('/:token/accept', async (req, res) => {
  const user = await acceptInvitation(req, token.parse(req.params.token), acceptInvitationSchema.parse(req.body));
  res.json({ user });
});

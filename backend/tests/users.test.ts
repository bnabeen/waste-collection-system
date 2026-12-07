import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { prisma } from '../src/lib/prisma.js';
import { app, ORIGIN, PASSWORD, resetDb, webLogin } from './helpers.js';

let ctx: Awaited<ReturnType<typeof resetDb>>;
beforeEach(async () => {
  ctx = await resetDb();
});
afterAll(() => prisma.$disconnect());

async function registerResident(phone = '9800000011') {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ displayName: 'Resident', phone, serviceAreaId: ctx.wardA.id, password: PASSWORD, client: 'mobile' });
  return res.body as { user: { id: string; version: number }; session: { token: string } };
}

describe('user administration', () => {
  it('admin sees newly registered residents in GET /users', async () => {
    await registerResident();
    const admin = await webLogin('admin@test.local');
    const res = await admin.get('/api/v1/users');
    expect(res.status).toBe(200);
    expect(res.body.items.map((u: { displayName: string; primaryRole: string }) => [u.displayName, u.primaryRole])).toEqual([
      ['Resident', 'RESIDENT'],
      ['Admin', 'ADMIN'],
    ]);
    expect((await admin.get('/api/v1/users?role=RESIDENT&q=resi')).body.items).toHaveLength(1);
  });

  it('residents cannot list users', async () => {
    const { session } = await registerResident();
    const res = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${session.token}`);
    expect(res.status).toBe(403);
  });

  it('invites a collector who accepts and then signs in on mobile', async () => {
    const admin = await webLogin('admin@test.local');
    const invite = await admin
      .post('/api/v1/staff-invitations')
      .set('Origin', ORIGIN)
      .send({ displayName: 'Team 02', email: 'Team02@Test.local', role: 'COLLECTOR', serviceAreaId: ctx.wardA.id });
    expect(invite.status).toBe(201);
    expect(invite.body.user.status).toBe('INVITED');
    const token = (invite.body.inviteUrl as string).split('/invite/')[1];

    // Invited accounts cannot sign in yet.
    expect((await request(app).post('/api/v1/auth/login').send({ identifier: 'team02@test.local', password: PASSWORD })).status).toBe(401);

    const info = await request(app).get(`/api/v1/invitations/${token}`);
    expect(info.body.invitation).toMatchObject({ email: 'team02@test.local', role: 'COLLECTOR', serviceArea: 'Ward A' });

    const accept = await request(app).post(`/api/v1/invitations/${token}/accept`).send({ password: PASSWORD });
    expect(accept.status).toBe(200);
    expect(accept.body.user.status).toBe('ACTIVE');
    // Single use.
    expect((await request(app).post(`/api/v1/invitations/${token}/accept`).send({ password: PASSWORD })).status).toBe(404);

    const login = await request(app).post('/api/v1/auth/login').send({ identifier: 'team02@test.local', password: PASSWORD, client: 'mobile' });
    expect(login.status).toBe(200);
    expect(login.body.user.primaryRole).toBe('COLLECTOR');
  });

  it('suspending a user revokes their sessions; reactivating lets them sign in again', async () => {
    const { user, session } = await registerResident();
    const admin = await webLogin('admin@test.local');

    const suspended = await admin.post(`/api/v1/users/${user.id}/suspend`).set('Origin', ORIGIN).send({ expectedVersion: user.version });
    expect(suspended.status).toBe(200);
    expect(suspended.body.user.status).toBe('SUSPENDED');
    expect((await request(app).get('/api/v1/me').set('Authorization', `Bearer ${session.token}`)).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/login').send({ identifier: '9800000011', password: PASSWORD })).status).toBe(401);

    const stale = await admin.post(`/api/v1/users/${user.id}/reactivate`).set('Origin', ORIGIN).send({ expectedVersion: user.version });
    expect(stale.status).toBe(409);
    const ok = await admin.post(`/api/v1/users/${user.id}/reactivate`).set('Origin', ORIGIN).send({ expectedVersion: suspended.body.user.version });
    expect(ok.body.user.status).toBe('ACTIVE');
  });

  it('changes role and area, and protects the last administrator', async () => {
    const { user } = await registerResident();
    const admin = await webLogin('admin@test.local');
    const res = await admin
      .patch(`/api/v1/users/${user.id}/access`)
      .set('Origin', ORIGIN)
      .send({ role: 'COLLECTOR', serviceAreaId: ctx.wardB.id, expectedVersion: user.version });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ primaryRole: 'COLLECTOR', serviceArea: { name: 'Ward B' } });

    const collectorNeedsArea = await admin
      .patch(`/api/v1/users/${user.id}/access`)
      .set('Origin', ORIGIN)
      .send({ role: 'COLLECTOR', serviceAreaId: null, expectedVersion: res.body.user.version });
    expect(collectorNeedsArea.status).toBe(422);

    const self = await admin
      .post(`/api/v1/users/${ctx.admin.id}/suspend`)
      .set('Origin', ORIGIN)
      .send({ expectedVersion: 1 });
    expect(self.status).toBe(403);
  });
});

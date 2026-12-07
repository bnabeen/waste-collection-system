import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { prisma } from '../src/lib/prisma.js';
import { app, ORIGIN, PASSWORD, resetDb, webLogin } from './helpers.js';

let ctx: Awaited<ReturnType<typeof resetDb>>;
beforeEach(async () => {
  ctx = await resetDb();
});
afterAll(() => prisma.$disconnect());

describe('resident registration and login', () => {
  it('registers a resident (mobile), returns a bearer token and an audit event', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      displayName: 'Sita Sharma',
      phone: '+977 9812345678',
      serviceAreaId: ctx.wardA.id,
      password: PASSWORD,
      client: 'mobile',
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ displayName: 'Sita Sharma', phone: '9812345678', primaryRole: 'RESIDENT', status: 'ACTIVE' });
    expect(res.body.user.serviceArea.name).toBe('Ward A');
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect(typeof res.body.session.token).toBe('string');

    const me = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${res.body.session.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.displayName).toBe('Sita Sharma');
    expect(await prisma.auditEvent.count({ where: { action: 'auth.register' } })).toBe(1);
  });

  it('rejects a duplicate phone number and invalid fields', async () => {
    const body = { displayName: 'A', phone: '123', serviceAreaId: 'nope', password: 'short' };
    const bad = await request(app).post('/api/v1/auth/register').send(body);
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(['displayName', 'password', 'phone', 'serviceAreaId']);

    const ok = { displayName: 'Ram', phone: '9800000011', serviceAreaId: ctx.wardA.id, password: PASSWORD };
    expect((await request(app).post('/api/v1/auth/register').send(ok)).status).toBe(201);
    const dup = await request(app).post('/api/v1/auth/register').send(ok);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('ACCOUNT_EXISTS');
  });

  it('logs in by phone or email; web gets an HttpOnly cookie and no token in the body', async () => {
    await request(app).post('/api/v1/auth/register').send({ displayName: 'Ram', phone: '9800000011', email: 'Ram@Example.com', serviceAreaId: ctx.wardA.id, password: PASSWORD });

    const web = await request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ identifier: 'ram@example.com', password: PASSWORD });
    expect(web.status).toBe(200);
    expect(web.body.session.token).toBeUndefined();
    expect(web.headers['set-cookie'][0]).toMatch(/^sw_session=.+HttpOnly/);

    const mobile = await request(app).post('/api/v1/auth/login').send({ identifier: '9800000011', password: PASSWORD, client: 'mobile' });
    expect(mobile.status).toBe(200);
    expect(mobile.body.session.token).toBeTruthy();
  });

  it('gives the same generic error for a wrong password and an unknown account', async () => {
    const wrong = await request(app).post('/api/v1/auth/login').send({ identifier: 'admin@test.local', password: 'wrong-password' });
    const unknown = await request(app).post('/api/v1/auth/login').send({ identifier: 'nobody@test.local', password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('logout revokes the session', async () => {
    const agent = await webLogin('admin@test.local');
    expect((await agent.get('/api/v1/me')).status).toBe(200);
    expect((await agent.post('/api/v1/auth/logout').set('Origin', ORIGIN)).status).toBe(204);
    expect((await agent.get('/api/v1/me')).status).toBe(401);
  });

  it('blocks state-changing requests from an unknown origin', async () => {
    const res = await request(app).post('/api/v1/auth/login').set('Origin', 'https://evil.example').send({ identifier: 'admin@test.local', password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it('lists active service areas publicly', async () => {
    const res = await request(app).get('/api/v1/service-areas');
    expect(res.body.items.map((a: { name: string }) => a.name)).toEqual(['Ward A', 'Ward B']);
  });
});

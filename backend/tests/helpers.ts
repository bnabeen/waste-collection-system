import argon2 from 'argon2';
import request from 'supertest';

import { buildApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

export const app = buildApp();
export const PASSWORD = 'test-password-123';
export const ORIGIN = 'http://127.0.0.1:5173';

/** Empty the auth tables and create one organization, two areas and an admin. */
export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE audit_events, invitations, sessions, role_assignments, users, service_areas, organizations CASCADE',
  );
  const org = await prisma.organization.create({ data: { name: 'Test org' } });
  const wardA = await prisma.serviceArea.create({ data: { organizationId: org.id, code: 'WARD-A', name: 'Ward A' } });
  const wardB = await prisma.serviceArea.create({ data: { organizationId: org.id, code: 'WARD-B', name: 'Ward B' } });
  const admin = await prisma.user.create({
    data: {
      organizationId: org.id,
      displayName: 'Admin',
      email: 'admin@test.local',
      passwordHash: await argon2.hash(PASSWORD),
      status: 'ACTIVE',
      roleAssignments: { create: { role: 'ADMIN', scopeKind: 'ORGANIZATION' } },
    },
  });
  return { org, wardA, wardB, admin };
}

/** Sign in through the API as a browser would and return a cookie-carrying agent. */
export async function webLogin(identifier: string, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').set('Origin', ORIGIN).send({ identifier, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

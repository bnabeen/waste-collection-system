/**
 * Demo identity data (backend-foundation.md §12.6, auth slice): one organization,
 * service areas Ward A/B/C and one ADMIN, one COLLECTOR and one RESIDENT.
 * Passwords come from SEED_PASSWORD in .env (development only). Safe to run repeatedly.
 */
import { PrismaClient, type RoleCode } from '@prisma/client';
import argon2 from 'argon2';

const prisma = new PrismaClient();
const ORG_ID = '00000000-0000-4000-8000-000000000001';

async function main() {
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 8) throw new Error('Set SEED_PASSWORD (8+ characters) in .env before seeding.');
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  const org = await prisma.organization.upsert({
    where: { id: ORG_ID },
    update: {},
    create: { id: ORG_ID, name: 'SafaiRoute Demo Municipality', timeZone: 'Asia/Kathmandu' },
  });

  const areas: Record<string, string> = {};
  for (const [code, name] of [['WARD-A', 'Ward A'], ['WARD-B', 'Ward B'], ['WARD-C', 'Ward C']]) {
    const area = await prisma.serviceArea.upsert({
      where: { organizationId_code: { organizationId: org.id, code } },
      update: { name, active: true },
      create: { organizationId: org.id, code, name },
    });
    areas[code] = area.id;
  }

  const people: { displayName: string; email?: string; phone?: string; role: RoleCode; area: string | null }[] = [
    { displayName: 'Operations admin', email: 'admin@safairoute.local', role: 'ADMIN', area: null },
    { displayName: 'Team 02 collector', email: 'collector@safairoute.local', phone: '9800000002', role: 'COLLECTOR', area: 'WARD-A' },
    { displayName: 'Resident 01', email: 'resident@safairoute.local', phone: '9800000001', role: 'RESIDENT', area: 'WARD-A' },
  ];

  for (const p of people) {
    const serviceAreaId = p.area ? areas[p.area] : null;
    const existing = await prisma.user.findFirst({ where: { organizationId: org.id, email: p.email } });
    if (existing) continue;
    await prisma.user.create({
      data: {
        organizationId: org.id,
        displayName: p.displayName,
        email: p.email,
        phone: p.phone,
        passwordHash,
        status: 'ACTIVE',
        roleAssignments: {
          create: { role: p.role, scopeKind: serviceAreaId ? 'SERVICE_AREA' : 'ORGANIZATION', serviceAreaId },
        },
      },
    });
  }
  console.log(`Seeded organization, ${Object.keys(areas).length} service areas and ${people.length} accounts.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

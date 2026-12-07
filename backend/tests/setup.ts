import { execSync } from 'node:child_process';

// Tests run against the separate smartwaste_test database (created by docker/init-test-db.sql).
process.loadEnvFile('.env');
if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set.');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
execSync('npx prisma migrate deploy', { stdio: 'ignore', env: process.env });

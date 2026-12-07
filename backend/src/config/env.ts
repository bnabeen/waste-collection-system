import { z } from 'zod';

/** Environment variables, validated once at start-up (backend-foundation.md §3.2). */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  CORS_ORIGIN: z.string().default('http://127.0.0.1:5173'),
  ADMIN_PORTAL_URL: z.string().default('http://127.0.0.1:5173'),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(12),
  MOBILE_SESSION_TTL_DAYS: z.coerce.number().positive().default(30),
  INVITATION_TTL_HOURS: z.coerce.number().positive().default(72),
});

export const env = schema.parse(process.env);
export const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
export const isProduction = env.NODE_ENV === 'production';

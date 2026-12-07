import { z } from 'zod';

import { NEPAL_MOBILE, normalizeEmail, normalizePhone } from '../../lib/contact.js';

const client = z.enum(['web', 'mobile']).default('web');
const password = z.string().min(8, 'Password must be at least 8 characters.').max(128);
const email = z.string().trim().max(254).pipe(z.email('Enter a valid email address.')).transform(normalizeEmail);
const phone = z
  .string()
  .transform(normalizePhone)
  .refine((v) => NEPAL_MOBILE.test(v), 'Enter a 10-digit mobile number starting with 98 or 97.');

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your email or phone.').max(254),
  password: z.string().min(1, 'Enter your password.').max(128),
  client,
});

/** Resident self-registration (mobile "Create account"). Staff accounts come from invitations. */
export const registerSchema = z.object({
  displayName: z.string().trim().min(2, 'Enter your full name.').max(120),
  phone,
  email: email.optional(),
  serviceAreaId: z.uuid('Select your service area.'),
  password,
  client,
});

export const acceptInvitationSchema = z.object({
  password,
  displayName: z.string().trim().min(2).max(120).optional(),
  phone: phone.optional(),
});

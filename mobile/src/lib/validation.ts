/** Small field validators used by the mock forms (zod schemas arrive with the API in Stage 2). */
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
export const isNepalPhone = (v: string) => /^9[78]\d{8}$/.test(v.replace(/\s/g, ''));
export const isEmailOrPhone = (v: string) => isEmail(v) || isNepalPhone(v);
export const required = (v: string | undefined, message: string) => (v && v.trim() ? undefined : message);

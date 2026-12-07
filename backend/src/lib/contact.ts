/** Normalizers shared by registration, login and invitations. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Nepal mobile numbers: keep digits, drop a leading +977 / 977. */
export function normalizePhone(phone: string) {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 13 && digits.startsWith('977') ? digits.slice(3) : digits;
}

export const NEPAL_MOBILE = /^9[78]\d{8}$/;

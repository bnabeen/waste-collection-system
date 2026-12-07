import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes, URL-safe. Only the SHA-256 hash is stored. */
export function newToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

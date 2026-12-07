import type { RequestHandler } from 'express';

import { allowedOrigins } from '../config/env.js';
import { forbidden } from '../lib/errors.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for cookie sessions: a state-changing request that carries an Origin
 * header must come from an allowed origin. Native mobile clients send no Origin and
 * authenticate with a bearer token instead of the cookie.
 */
export const originCheck: RequestHandler = (req, _res, next) => {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin && !allowedOrigins.includes(origin)) throw forbidden('Request origin is not allowed.');
  next();
};

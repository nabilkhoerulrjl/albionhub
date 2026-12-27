import type { NextFunction, Request, Response } from 'express';
import { db, type PublicUserRecord } from '../db/database.js';

export const DEFAULT_LOCAL_USER_ID = 'local-owner';
export const SESSION_COOKIE_NAME = 'albionhub_session';

declare global {
  namespace Express {
    interface Request {
      user: PublicUserRecord | null;
      userId: string | null;
    }
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return false;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string, maxAgeSec: number): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function authContext(req: Request, _res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (rawToken) {
    const user = db.getUserBySessionToken(rawToken);
    if (user) {
      req.user = user;
      req.userId = user.id;
      next();
      return;
    }
  }
  req.user = null;
  req.userId = null;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || !req.userId) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

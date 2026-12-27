import { Router } from 'express';
import { db } from '../db/database.js';
import {
  clearSessionCookie,
  isSecureRequest,
  parseCookies,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from '../middleware/authContext.js';
import { createRateLimiter } from '../middleware/security.js';
import { generateToken, hashPassword, verifyPassword } from '../utils/crypto.js';

export const authRouter = Router();

const SESSION_TTL_SEC = 30 * 24 * 3600; // 30 days
const OAUTH_STATE_COOKIE = 'albionhub_oauth_state';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15,
});

function isGoogleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

function getPublicOrigin(req: import('express').Request): string {
  const configured = process.env.PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = isSecureRequest(req) ? 'https' : 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3001';
  return `${proto}://${Array.isArray(host) ? host[0] : host}`;
}

authRouter.get('/me', (req, res) => {
  res.json({
    user: req.user,
    googleEnabled: isGoogleConfigured(),
  });
});

authRouter.post('/register', authRateLimiter, (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const rawName = typeof req.body?.displayName === 'string' ? req.body.displayName : '';
  const displayName = rawName.replace(/[\x00-\x1F\x7F]/g, '').trim();

  if (!EMAIL_REGEX.test(email) || email.length > 160) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (displayName.length < 2 || displayName.length > 50) {
    res.status(400).json({ error: 'Display name must be between 2 and 50 characters.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  const existing = db.findUserByEmail(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = hashPassword(password);
  const user = db.createLocalUser({ email, passwordHash, displayName });
  const rawToken = db.createSession(user.id, SESSION_TTL_SEC);
  setSessionCookie(req, res, rawToken, SESSION_TTL_SEC);

  res.status(201).json({ user });
});

authRouter.post('/login', authRateLimiter, (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const found = db.findUserByEmail(email);
  if (!found || !found.passwordHash || !verifyPassword(password, found.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const rawToken = db.createSession(found.id, SESSION_TTL_SEC);
  setSessionCookie(req, res, rawToken, SESSION_TTL_SEC);

  res.json({
    user: {
      id: found.id,
      provider: found.provider,
      email: found.email,
      displayName: found.displayName,
      avatarUrl: found.avatarUrl,
      createdAt: found.createdAt,
    },
  });
});

authRouter.post('/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (rawToken) {
    db.deleteSession(rawToken);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// -----------------------------------------------------------------------------
// Google SSO (OAuth 2.0 Authorization Code + CSRF state cookie)
// -----------------------------------------------------------------------------
authRouter.get('/google', (req, res) => {
  if (!isGoogleConfigured()) {
    res.status(503).json({ error: 'Google SSO is not configured on this server.' });
    return;
  }

  const state = generateToken(24);
  const cookieAttrs = [
    `${OAUTH_STATE_COOKIE}=${encodeURIComponent(state)}`,
    'Path=/api/auth/google',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=600',
  ];
  if (isSecureRequest(req)) cookieAttrs.push('Secure');
  res.append('Set-Cookie', cookieAttrs.join('; '));

  const redirectUri = `${getPublicOrigin(req)}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

authRouter.get('/google/callback', async (req, res) => {
  if (!isGoogleConfigured()) {
    res.redirect('/?authError=google_not_configured');
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const cookies = parseCookies(req.headers.cookie);
  const expectedState = cookies[OAUTH_STATE_COOKIE];

  // Clear one-time state cookie
  res.append(
    'Set-Cookie',
    `${OAUTH_STATE_COOKIE}=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0`
  );

  if (!code || !state || !expectedState || state !== expectedState) {
    res.redirect('/?authError=invalid_oauth_state');
    return;
  }

  try {
    const redirectUri = `${getPublicOrigin(req)}/api/auth/google/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
        client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      res.redirect('/?authError=token_exchange_failed');
      return;
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      res.redirect('/?authError=missing_access_token');
      return;
    }

    const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!userRes.ok) {
      res.redirect('/?authError=userinfo_failed');
      return;
    }

    const profile = (await userRes.json()) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
    };

    if (!profile.sub || !profile.email) {
      res.redirect('/?authError=incomplete_profile');
      return;
    }

    const user = db.findOrCreateGoogleUser({
      providerId: profile.sub,
      email: profile.email,
      displayName: profile.name || profile.email.split('@')[0],
      avatarUrl: profile.picture ?? null,
    });

    const rawToken = db.createSession(user.id, SESSION_TTL_SEC);
    setSessionCookie(req, res, rawToken, SESSION_TTL_SEC);
    res.redirect('/');
  } catch (err) {
    console.error('[Auth] Google OAuth callback error:', err);
    res.redirect('/?authError=oauth_exception');
  }
});

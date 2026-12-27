import type { NextFunction, Request, Response } from 'express';

export const DEFAULT_LOCAL_USER_ID = 'local-owner';

declare global {
  namespace Express {
    interface Request {
      userId: string;
    }
  }
}

/**
 * Auth-ready context middleware.
 * Currently resolves to the seeded single-owner account ('local-owner').
 * When Google SSO is enabled later, replace this resolver to read the verified
 * OAuth session cookie / JWT and assign req.userId = session.userId.
 */
export function authContext(req: Request, _res: Response, next: NextFunction): void {
  req.userId = DEFAULT_LOCAL_USER_ID;
  next();
}

import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

import env from '../config/env';

export type AuthenticatedRequest = Request & {
  userId?: string;
};

export function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authorization = req.header('authorization');
  const token = authorization?.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : undefined;

  if (!token) {
    res.status(401).json({ message: 'Authentication token is required.' });
    return;
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET);

    if (typeof payload === 'string' || !payload.sub) {
      res.status(401).json({ message: 'Authentication token is invalid.' });
      return;
    }

    req.userId = payload.sub;
    next();
  } catch {
    res.status(401).json({ message: 'Authentication token is invalid or expired.' });
  }
}

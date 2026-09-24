import { NextFunction, Request, Response } from 'express';

import env from '../config/env';

export function apiKeyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const providedKey = req.header('x-api-key');

  if (env.NODE_ENV === 'test') {
    next();
    return;
  }

  if (!providedKey || providedKey !== env.API_KEY) {
    res.status(401).json({
      message: 'Unauthorized: missing or invalid x-api-key header',
    });
    return;
  }

  next();
}

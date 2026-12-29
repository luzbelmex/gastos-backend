import bcrypt from 'bcrypt';
import { Router } from 'express';
import jwt from 'jsonwebtoken';

import env from '../config/env';
import { authenticate, AuthenticatedRequest } from '../middleware/authenticate';
import { User } from '../models/User';

const router = Router();
const passwordMinimumLength = 8;

function createToken(userId: string): string {
  return jwt.sign({ sub: userId }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

function serializeUser(user: { _id: { toString(): string }; name?: string | null; email: string }) {
  return {
    id: user._id.toString(),
    name: user.name ?? '',
    email: user.email,
  };
}

router.post('/register', async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ message: 'A valid email address is required.' });
      return;
    }

    if (password.length < passwordMinimumLength) {
      res.status(400).json({
        message: `Password must contain at least ${passwordMinimumLength} characters.`,
      });
      return;
    }

    const existingUser = await User.exists({ email });
    if (existingUser) {
      res.status(409).json({ message: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, passwordHash });

    res.status(201).json({
      token: createToken(user._id.toString()),
      user: serializeUser(user),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const user = await User.findOne({ email }).select('+passwordHash');

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      res.status(401).json({ message: 'Invalid email or password.' });
      return;
    }

    res.status(200).json({
      token: createToken(user._id.toString()),
      user: serializeUser(user),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/me', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ message: 'User not found.' });
      return;
    }

    res.status(200).json({ user: serializeUser(user) });
  } catch (error) {
    next(error);
  }
});

export default router;

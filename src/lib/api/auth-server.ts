import jwt from 'jsonwebtoken';

import { getJwtSecret } from '@/lib/jwt-secret';

export function verifyAccessToken(token: string): { sub: string; email: string } | null {
  try {
    return jwt.verify(token, getJwtSecret()) as { sub: string; email: string };
  } catch {
    return null;
  }
}

export function generateAccessToken(userId: string, email: string): string {
  return jwt.sign({ sub: userId, email }, getJwtSecret(), { expiresIn: '15m' });
}
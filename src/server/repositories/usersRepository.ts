import { db } from '../db';
import { randomUUID } from 'crypto';
import { createHash } from 'crypto';
import type { SignupInput } from '../validation/schemas';

export interface User {
  id: string;
  email: string;
  password_hash: string;
  email_verified: number;
  created_at: string;
  updated_at: string;
}

export interface RefreshToken {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export interface PasswordResetToken {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  used: number;
  created_at: string;
}

export interface EmailVerificationToken {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  used: number;
  created_at: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const usersRepository = {
  async getByEmail(email: string): Promise<User | undefined> {
    return await db.prepare('SELECT * FROM users WHERE email = ?').get(email) as User | undefined;
  },

  async getById(id: string): Promise<User | undefined> {
    return await db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
  },

  async create(data: SignupInput & { password_hash: string }): Promise<User> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO users (id, email, password_hash, email_verified, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    await stmt.run(id, data.email, data.password_hash, 0, now, now);
    return (await this.getById(id))!;
  },

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    const now = new Date().toISOString();
    await db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(passwordHash, now, userId);
  },

  async setEmailVerified(userId: string): Promise<void> {
    const now = new Date().toISOString();
    await db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(now, userId);
  },
};

export const refreshTokensRepository = {
  async create(userId: string, tokenHash: string, expiresAt: string): Promise<RefreshToken> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    await stmt.run(id, userId, tokenHash, expiresAt, now);
    return (await this.getById(id))!;
  },

  async getById(id: string): Promise<RefreshToken | undefined> {
    return await db.prepare('SELECT * FROM refresh_tokens WHERE id = ?').get(id) as RefreshToken | undefined;
  },

  async getByTokenHash(tokenHash: string): Promise<RefreshToken | undefined> {
    return await db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?').get(tokenHash) as RefreshToken | undefined;
  },

  async delete(id: string): Promise<boolean> {
    const result = await db.prepare('DELETE FROM refresh_tokens WHERE id = ?').run(id);
    return result.changes > 0;
  },

  async deleteByUserId(userId: string): Promise<void> {
    await db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').run(userId);
  },

  async deleteExpired(): Promise<void> {
    const now = new Date().toISOString();
    await db.prepare('DELETE FROM refresh_tokens WHERE expires_at < ?').run(now);
  },
};

export const passwordResetTokensRepository = {
  async create(userId: string, rawToken: string, expiresAt: string): Promise<PasswordResetToken> {
    const id = randomUUID();
    const tokenHash = hashToken(rawToken);
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    await stmt.run(id, userId, tokenHash, expiresAt, 0, now);
    return (await this.getById(id))!;
  },

  async getById(id: string): Promise<PasswordResetToken | undefined> {
    return await db.prepare('SELECT * FROM password_reset_tokens WHERE id = ?').get(id) as PasswordResetToken | undefined;
  },

  async getByTokenHash(tokenHash: string): Promise<PasswordResetToken | undefined> {
    return await db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').get(tokenHash) as PasswordResetToken | undefined;
  },

  async markUsed(id: string): Promise<void> {
    await db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ?').run(id);
  },

  async deleteExpired(): Promise<void> {
    const now = new Date().toISOString();
    await db.prepare('DELETE FROM password_reset_tokens WHERE expires_at < ?').run(now);
  },
};

export const emailVerificationTokensRepository = {
  async create(userId: string, rawToken: string, expiresAt: string): Promise<EmailVerificationToken> {
    const id = randomUUID();
    const tokenHash = hashToken(rawToken);
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, used, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    await stmt.run(id, userId, tokenHash, expiresAt, 0, now);
    return (await this.getById(id))!;
  },

  async getById(id: string): Promise<EmailVerificationToken | undefined> {
    return await db.prepare('SELECT * FROM email_verification_tokens WHERE id = ?').get(id) as EmailVerificationToken | undefined;
  },

  async getByTokenHash(tokenHash: string): Promise<EmailVerificationToken | undefined> {
    return await db.prepare('SELECT * FROM email_verification_tokens WHERE token_hash = ?').get(tokenHash) as EmailVerificationToken | undefined;
  },

  async markUsed(id: string): Promise<void> {
    await db.prepare('UPDATE email_verification_tokens SET used = 1 WHERE id = ?').run(id);
  },

  async deleteExpired(): Promise<void> {
    const now = new Date().toISOString();
    await db.prepare('DELETE FROM email_verification_tokens WHERE expires_at < ?').run(now);
  },
};
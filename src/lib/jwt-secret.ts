/**
 * The secret used to sign and verify login tokens.
 *
 * Locally a development default is used. On Vercel, JWT_SECRET must be set:
 * a missing secret fails loudly instead of silently signing tokens with a
 * value anyone can read in the source code.
 */
const DEV_SECRET = 'dev-secret-change-in-production';

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.VERCEL) {
    throw new Error('JWT_SECRET is not set. Add it in the Vercel project environment variables.');
  }
  return DEV_SECRET;
}

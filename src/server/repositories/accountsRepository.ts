import { db } from '../db';
import type { AccountInput } from '../validation/schemas';
import { randomUUID as uuidv4 } from 'node:crypto';

function rowToAccount(row: any) {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    type: row.type,
    bank_name: row.bank_name ?? null,
    account_number_last4: row.account_number_last4 ?? null,
    opening_balance: row.opening_balance,
    currency: row.currency,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const DEFAULT_ACCOUNTS: { name: string; type: string }[] = [
  { name: 'Cash', type: 'cash' },
  { name: 'Bank Account', type: 'bank_account' },
  { name: 'Credit Card', type: 'credit_card' },
];

export const accountsRepository = {
  async listByUser(userId: string) {
    const rows = await db.prepare('SELECT * FROM accounts WHERE user_id = ? ORDER BY created_at').all(userId) as any[];
    return rows.map(rowToAccount);
  },
  async getById(id: string) {
    const row = await db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as any | undefined;
    return row ? rowToAccount(row) : undefined;
  },
  /** Same as getById but proves the account belongs to the user. */
  async getByIdForUser(id: string, userId: string) {
    const row = await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(id, userId) as any | undefined;
    return row ? rowToAccount(row) : undefined;
  },
  /** Find an account by exact name (case-insensitive) for a user. */
  async findByName(userId: string, name: string) {
    const row = await db.prepare('SELECT * FROM accounts WHERE user_id = ? AND lower(name) = lower(?)').get(userId, name) as any | undefined;
    return row ? rowToAccount(row) : undefined;
  },
  /** Find a bank account by bank + last four digits of the account number. */
  async findByBankAndLast4(userId: string, bankName: string | null, last4: string | null) {
    if (!last4) return undefined;
    let row: any;
    if (bankName) {
      row = await db.prepare(
        'SELECT * FROM accounts WHERE user_id = ? AND account_number_last4 = ? AND lower(bank_name) = lower(?)'
      ).get(userId, last4, bankName) as any | undefined;
      if (row) return rowToAccount(row);
    }
    row = await db.prepare(
      'SELECT * FROM accounts WHERE user_id = ? AND account_number_last4 = ?'
    ).get(userId, last4) as any | undefined;
    return row ? rowToAccount(row) : undefined;
  },
  /** Provision the same default accounts the app has always used, once per user. */
  async ensureDefaults(userId: string) {
    const now = new Date().toISOString();
    const stmt = db.prepare(
      'INSERT OR IGNORE INTO accounts (id, user_id, name, type, opening_balance, currency, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, 1, ?, ?)'
    );
    for (const acc of DEFAULT_ACCOUNTS) {
      await stmt.run(uuidv4(), userId, acc.name, acc.type, 'INR', now, now);
    }
  },
  async create(userId: string, data: AccountInput) {
    const id = uuidv4();
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO accounts (id, user_id, name, type, bank_name, account_number_last4, opening_balance, currency, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    await stmt.run(
      id, userId, data.name, data.type,
      data.bank_name ?? null, data.account_number_last4 ?? null,
      data.opening_balance ?? 0, data.currency ?? 'INR', data.is_active ? 1 : 0, now, now
    );
    return (await this.getById(id))!;
  },
  /** Returns the existing account or creates it. Never duplicates per user. */
  async findOrCreate(userId: string, data: AccountInput) {
    const byIdentity = await this.findByBankAndLast4(userId, data.bank_name ?? null, data.account_number_last4 ?? null);
    if (byIdentity) return byIdentity;
    const byName = await this.findByName(userId, data.name);
    if (byName) return byName;
    try {
      return await this.create(userId, data);
    } catch (err) {
      // UNIQUE(user_id, name) race – another request created it first
      const existing = await this.findByName(userId, data.name);
      if (existing) return existing;
      throw err;
    }
  },
  async update(id: string, userId: string, data: Partial<AccountInput>) {
    const sets: string[] = [];
    const params: any[] = [];
    if (data.name !== undefined) { sets.push('name = ?'); params.push(data.name); }
    if (data.type !== undefined) { sets.push('type = ?'); params.push(data.type); }
    if (data.bank_name !== undefined) { sets.push('bank_name = ?'); params.push(data.bank_name); }
    if (data.account_number_last4 !== undefined) { sets.push('account_number_last4 = ?'); params.push(data.account_number_last4); }
    if (data.opening_balance !== undefined) { sets.push('opening_balance = ?'); params.push(data.opening_balance); }
    if (data.currency !== undefined) { sets.push('currency = ?'); params.push(data.currency); }
    if (data.is_active !== undefined) { sets.push('is_active = ?'); params.push(data.is_active ? 1 : 0); }
    if (!sets.length) return await this.getByIdForUser(id, userId);
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(id, userId);
    await db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).run(...params);
    return await this.getByIdForUser(id, userId);
  },
  async delete(id: string, userId: string) {
    const result = await db.prepare('DELETE FROM accounts WHERE id = ? AND user_id = ?').run(id, userId);
    return result.changes > 0;
  },
};

/**
 * Remove an account without silently losing its transactions.
 *  - unassign (default): transactions keep all data, account link is cleared
 *  - reassign: transactions move to another account of the same user
 *  - delete:  transactions of the account are deleted explicitly by the caller's choice
 */
export async function deleteAccountSafely(
  userId: string,
  accountId: string,
  mode: 'unassign' | 'reassign' | 'delete',
  reassignTo?: string,
): Promise<{ ok: boolean; affected: number; error?: string }> {
  const account = await accountsRepository.getByIdForUser(accountId, userId);
  if (!account) return { ok: false, affected: 0, error: 'not_found' };

  const now = new Date().toISOString();
  let txStatement: { sql: string; args: unknown[] };
  if (mode === 'reassign') {
    if (!reassignTo || reassignTo === accountId) return { ok: false, affected: 0, error: 'invalid_target' };
    const target = await accountsRepository.getByIdForUser(reassignTo, userId);
    if (!target) return { ok: false, affected: 0, error: 'target_not_found' };
    txStatement = {
      sql: 'UPDATE transactions SET account_id = ?, account = ?, updated_at = ? WHERE user_id = ? AND account_id = ?',
      args: [target.id, target.name, now, userId, accountId],
    };
  } else if (mode === 'delete') {
    txStatement = {
      sql: 'DELETE FROM transactions WHERE user_id = ? AND account_id = ?',
      args: [userId, accountId],
    };
  } else {
    // unassign: clear the FK, keep the legacy account label untouched
    txStatement = {
      sql: 'UPDATE transactions SET account_id = NULL, updated_at = ? WHERE user_id = ? AND account_id = ?',
      args: [now, userId, accountId],
    };
  }

  // Both statements run atomically: either the transactions are handled and
  // the account is removed, or nothing changes.
  const [txResult] = await db.batch([
    txStatement,
    { sql: 'DELETE FROM accounts WHERE id = ? AND user_id = ?', args: [accountId, userId] },
  ]);
  return { ok: true, affected: txResult.changes };
}

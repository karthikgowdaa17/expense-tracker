import { db } from '../db';
import type { BudgetInput } from '../validation/schemas';
import { randomUUID as uuidv4 } from 'node:crypto';

function rowToBudget(row: any) {
  return {
    id: row.id,
    user_id: row.user_id,
    category_id: row.category_id,
    month: row.month,
    amount: row.amount,
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const budgetsRepository = {
  async listByUser(userId: string, month?: string) {
    let sql = 'SELECT * FROM budgets WHERE user_id = ?';
    const params: any[] = [userId];
    if (month) { sql += ' AND month = ?'; params.push(month); }
    sql += ' ORDER BY month DESC';
    const rows = await db.prepare(sql).all(...params) as any[];
    return rows.map(rowToBudget);
  },
  async getById(id: string, userId: string) {
    const row = await db.prepare('SELECT * FROM budgets WHERE id = ? AND user_id = ?').get(id, userId) as any | undefined;
    return row ? rowToBudget(row) : undefined;
  },
  async create(userId: string, data: BudgetInput) {
    const id = uuidv4();
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO budgets (id, user_id, category_id, month, amount, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    await stmt.run(id, userId, data.category_id, data.month, data.amount, data.notes ?? null, now, now);
    return (await this.getById(id, userId))!;
  },
  async update(id: string, userId: string, data: Partial<BudgetInput>) {
    const sets: string[] = [];
    const params: any[] = [];
    if (data.amount !== undefined) { sets.push('amount = ?'); params.push(data.amount); }
    if (data.notes !== undefined) { sets.push('notes = ?'); params.push(data.notes); }
    if (!sets.length) return await this.getById(id, userId);
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(id, userId);
    await db.prepare(`UPDATE budgets SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).run(...params);
    return await this.getById(id, userId);
  },
  async delete(id: string, userId: string) {
    const result = await db.prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?').run(id, userId);
    return result.changes > 0;
  },
};
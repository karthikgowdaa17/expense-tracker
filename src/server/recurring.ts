import { db } from './db';
import { eventBus } from './events/eventBus';
import { recurringTransactionsRepository } from './repositories/recurringTransactionsRepository';
import { transactionsRepository } from './repositories/transactionsRepository';
import { notificationsRepository } from './repositories/notificationsRepository';

type Recurring = Awaited<ReturnType<typeof recurringTransactionsRepository.listByUser>>[number];

function isDue(rec: Recurring, now: Date, nowStr: string): boolean {
  if (!rec.is_active) return false;
  if (rec.end_date && rec.end_date < nowStr) return false;

  const lastGen = rec.last_generated ? new Date(rec.last_generated) : null;
  if (!lastGen) return now >= new Date(rec.start_date);

  const lastGenStr = lastGen.toISOString().split('T')[0]!;
  switch (rec.frequency) {
    case 'daily':
      return nowStr > lastGenStr;
    case 'weekly':
      return now.getTime() - lastGen.getTime() >= 7 * 24 * 60 * 60 * 1000;
    case 'monthly':
      return (
        now.getFullYear() > lastGen.getFullYear() ||
        (now.getFullYear() === lastGen.getFullYear() && now.getMonth() > lastGen.getMonth())
      );
    case 'quarterly':
      return (
        now.getFullYear() > lastGen.getFullYear() ||
        (now.getFullYear() === lastGen.getFullYear() && now.getMonth() - lastGen.getMonth() >= 3)
      );
    case 'yearly':
      return now.getFullYear() > lastGen.getFullYear();
    default:
      return false;
  }
}

/**
 * Create transactions for every active recurring definition of this user that
 * is due. Runs when the user opens the app (there is no always-on server to run
 * it on a timer) and from the "Generate" button on the Recurring page.
 *
 * Each definition is "claimed" with a conditional UPDATE before its transaction
 * is created, so two requests arriving together can never generate it twice.
 */
export async function generateDueRecurringForUser(userId: string) {
  const list = await recurringTransactionsRepository.listByUser(userId);
  const now = new Date();
  const nowStr = now.toISOString().split('T')[0]!;
  const generated: Awaited<ReturnType<typeof transactionsRepository.create>>[] = [];

  for (const rec of list) {
    if (!isDue(rec, now, nowStr)) continue;

    const claim = await db
      .prepare(
        'UPDATE recurring_transactions SET last_generated = ?, updated_at = ? WHERE id = ? AND user_id = ? AND last_generated IS ?',
      )
      .run(nowStr, now.toISOString(), rec.id, userId, rec.last_generated ?? null);
    if (claim.changes !== 1) continue; // another request generated it already

    // Day of month for the generated transaction
    const genDate = new Date(now);
    if (rec.frequency === 'monthly' || rec.frequency === 'quarterly' || rec.frequency === 'yearly') {
      const day = rec.day_of_month ?? now.getDate();
      genDate.setDate(Math.min(day, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()));
    }

    try {
      const created = await transactionsRepository.create(userId, {
        date: genDate.toISOString().split('T')[0]!,
        type: 'expense',
        amount: rec.amount,
        category: rec.category,
        subcategory: rec.subcategory ?? undefined,
        description: rec.description ?? rec.name,
        payment_method: rec.payment_method,
        account: rec.account,
        account_id: undefined,
        transfer_direction: null,
        notes: `Recurring: ${rec.name}`,
        is_recurring: true,
        recurring_id: rec.id,
      } as any);
      generated.push(created);
      eventBus.publish({ type: 'transaction.created', payload: created });
    } catch (err) {
      // Release the claim so the next attempt can retry
      await db
        .prepare('UPDATE recurring_transactions SET last_generated = ? WHERE id = ? AND user_id = ?')
        .run(rec.last_generated ?? null, rec.id, userId);
      throw err;
    }
  }

  if (generated.length > 0) {
    await notificationsRepository.create(userId, {
      type: 'recurring_generated',
      title: 'Recurring transactions generated',
      message: `${generated.length} recurring transaction(s) created for ${nowStr}.`,
    });
  }

  return generated;
}

import { eventBus } from '../events/eventBus';
import { db } from '../db';
import { type User } from '../repositories/usersRepository';
import { profilesRepository } from '../repositories/profilesRepository';
import { categoriesRepository } from '../repositories/categoriesRepository';
import { accountsRepository, deleteAccountSafely } from '../repositories/accountsRepository';
import { transactionsRepository } from '../repositories/transactionsRepository';
import { budgetsRepository } from '../repositories/budgetsRepository';
import { recurringTransactionsRepository } from '../repositories/recurringTransactionsRepository';
import { notificationsRepository } from '../repositories/notificationsRepository';
import { userSettingsRepository } from '../repositories/userSettingsRepository';
import { generateDueRecurringForUser } from '../recurring';

import { profileSchema, categorySchema, accountSchema, transactionSchema, budgetSchema, recurringTransactionSchema, userSettingsSchema } from '../validation/schemas';

const EXPENSE_KEYWORDS: Record<string, string[]> = {
  'Food & Dining': ['swiggy', 'zomato', 'restaurant', 'food', 'dinner', 'lunch', 'breakfast', 'cafe', 'biryani', 'pizza', 'burger', 'dosa', 'idli', 'mess', 'canteen', 'tiffin'],
  'Groceries': ['grocery', 'groceries', 'bigbasket', 'zepto', 'blinkit', 'instamart', 'dmart', 'reliance fresh', 'more', 'spencer', 'vegetable', 'fruit', 'milk', 'bread', 'egg', 'rice', 'dal', 'atta'],
  'Transportation': ['uber', 'ola', 'rapido', 'namma yatri', 'metro', 'bus', 'auto', 'rickshaw', 'cab', 'taxi', 'fuel', 'petrol', 'diesel', 'cng', 'parking', 'toll', 'fastag'],
  'Shopping': ['amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'meesho', 'shopping', 'shop', 'clothes', 'shoes', 'electronics', 'mobile', 'laptop', 'headphone', 'watch'],
  'Bills & Utilities': ['electricity', 'bescom', 'water bill', 'gas bill', 'broadband', 'internet', 'wifi', 'airtel', 'jio', 'vi', 'bsnl', 'recharge', 'bbps', 'phone bill', 'mobile bill'],
  'Healthcare': ['apollo', '1mg', 'pharmeasy', 'netmeds', 'hospital', 'pharmacy', 'medical', 'clinic', 'diagnostic', 'doctor', 'medicine', 'health', 'dental', 'eye'],
  'Entertainment': ['movie', 'cinema', 'pvr', 'inox', 'concert', 'event', 'bookmyshow', 'game', 'steam', 'playstation', 'xbox'],
  'Subscriptions': ['netflix', 'spotify', 'prime', 'hotstar', 'sony liv', 'zee5', 'youtube premium', 'apple music', 'gaana', 'wynk', 'subscription', 'prime video', 'disney'],
  'Education': ['course', 'udemy', 'coursera', 'education', 'training', 'certification', 'degree', 'college', 'university', 'book', 'books'],
  'Travel': ['flight', 'train', 'irctc', 'booking', 'hotel', 'makemytrip', 'goibibo', 'travel', 'vacation', 'holiday'],
  'Personal Care': ['salon', 'spa', 'grooming', 'beauty', 'haircut', 'massage', 'wellness', 'fitness', 'gym'],
  'Rent / Housing': ['rent', 'landlord', 'housing', 'house rent', 'flat rent', 'pg', 'hostel', 'accommodation'],
  'Other': [],
};

const INCOME_KEYWORDS: Record<string, string[]> = {
  'Salary': ['salary', 'payroll', 'stipend', 'wages', 'credited', 'deposit', 'transfer from'],
  'Freelance': ['freelance', 'upwork', 'fiverr', 'freelancer', 'contract', 'project payment', 'client payment'],
  'Business': ['business', 'revenue', 'sales', 'turnover', 'profit', 'merchant', 'shop income'],
  'Interest': ['interest', 'fd interest', 'savings interest', 'bank interest', 'rd interest'],
  'Investment': ['investment', 'mutual fund', 'stock', 'equity', 'dividend', 'capital gain', 'sip', 'redemption'],
  'Gift': ['gift', 'cashback', 'refund', 'reward', 'bonus', 'prize'],
  'Other Income': [],
};

function normalizeText(text: string): string {
  return text.toLowerCase().trim().replace(/[^a-z0-9\s]/g, ' ');
}

function calculateMatchScore(description: string, keywords: string[]): number {
  const normalized = normalizeText(description);
  let score = 0;
  for (const keyword of keywords) {
    if (normalized.includes(keyword.toLowerCase())) {
      score += keyword.length;
    }
  }
  return score;
}

function suggestCategory(description: string, categories: any[], type: 'income' | 'expense'): string | null {
  if (!description || !categories.length) return null;
  
  const userCategories = categories.filter(c => c.type === type);
  if (!userCategories.length) return null;
  
  const keywordMap = type === 'expense' ? EXPENSE_KEYWORDS : INCOME_KEYWORDS;
  
  let bestMatch: { category: any; score: number } | null = null;
  
  for (const [categoryName, keywords] of Object.entries(keywordMap)) {
    const matchingCategory = userCategories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
    if (!matchingCategory) continue;
    
    const score = calculateMatchScore(description, keywords);
    if (score > 0 && (!bestMatch || score > bestMatch.score)) {
      bestMatch = { category: matchingCategory, score };
    }
  }
  
  if (bestMatch && bestMatch.score >= 3) {
    return bestMatch.category.name;
  }
  
  // Fallback to "Other" category of the appropriate type
  const otherCategory = userCategories.find(c => c.name.toLowerCase() === 'other');
  if (otherCategory) return otherCategory.name;
  
  // If no "Other" category, return the first category of the type
  return userCategories[0]?.name ?? null;
}
 
import { authenticateRequest } from './auth';
import { readBody, type ApiRequest as IncomingMessage, type ApiResponse as ServerResponse } from '../http';

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export async function getUserId(req: IncomingMessage): Promise<string | null> {
  const user = await authenticateRequest(req);
  return user?.id ?? null;
}

export async function requireAuth(req: IncomingMessage): Promise<User> {
  const user = await authenticateRequest(req);
  if (!user) {
    throw new ValidationError('Authentication required');
  }
  return user;
}


function sendJson(res: ServerResponse, status: number, body: any) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function validate(schema: any, data: any) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const msg = result.error.issues.map((e: any) => `${e.path.join('.')}: ${e.message}`).join('; ');
    throw new ValidationError(msg);
  }
  return result.data;
}

/**
 * Validate a partial update. Zod fills `.default()` values even inside
 * `.partial()`, which would silently reset fields the client did not send
 * (e.g. re-activating a paused recurring item), so keep only the sent keys.
 */
function validatePartial(schema: any, data: any): Record<string, any> {
  const parsed = validate(schema.partial(), data);
  const sent = data && typeof data === 'object' ? data : {};
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => key in sent));
}

export async function handleProfiles(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  if (req.method === 'GET' && req.url === '/api/profiles') {
    const profile = await profilesRepository.getById(userId);
    if (!profile) {
      // Create default profile if missing
      const now = new Date().toISOString();
            await db.prepare(`
        INSERT INTO profiles (id, full_name, avatar_url, currency, theme, financial_year_start_month, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(userId, null, null, 'INR', 'system', 4, now, now);
      const newProfile = await profilesRepository.getById(userId);
      return sendJson(res, 200, newProfile);
    }
    return sendJson(res, 200, profile);
  }
  if (req.method === 'PATCH' && req.url === '/api/profiles') {
    const body = await readBody(req);
    const data = validate(profileSchema, body);
    const updated = await profilesRepository.upsert(userId, data);
    eventBus.publish({ type: 'profile.updated', payload: updated });
    return sendJson(res, 200, updated);
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleCategories(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/api/categories') {
    await categoriesRepository.ensureDefaults(userId);
    const list = await categoriesRepository.listByUser(userId);
    return sendJson(res, 200, list);
  }
  if (req.method === 'POST' && url.pathname === '/api/categories') {
    const body = await readBody(req);
    const data = validate(categorySchema, body);
    const created = await categoriesRepository.create(userId, data);
    eventBus.publish({ type: 'category.created', payload: created });
    return sendJson(res, 201, created);
  }
  const id = url.pathname.split('/').pop();
  if (req.method === 'PATCH' && id && url.pathname.startsWith('/api/categories/')) {
    const body = await readBody(req);
    const data = validatePartial(categorySchema, body);
    const updated = await categoriesRepository.update(id, userId, data);
    if (!updated) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'category.updated', payload: updated });
    return sendJson(res, 200, updated);
  }
  if (req.method === 'DELETE' && id && url.pathname.startsWith('/api/categories/')) {
    const ok = await categoriesRepository.delete(id, userId);
    if (!ok) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'category.deleted', payload: { id } });
    return sendJson(res, 204, null);
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleAccounts(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/api/accounts') {
    // Provision default accounts on first access (same defaults the app has always used)
    await accountsRepository.ensureDefaults(userId);
    const list = await accountsRepository.listByUser(userId);
    return sendJson(res, 200, list);
  }
  if (req.method === 'POST' && url.pathname === '/api/accounts') {
    const body = await readBody(req);
    const data = validate(accountSchema, body);
    try {
      // Reuse an existing matching account instead of duplicating it
      const created = await accountsRepository.findOrCreate(userId, data);
      eventBus.publish({ type: 'account.created', payload: created });
      return sendJson(res, 201, created);
    } catch (err: any) {
      if (String(err?.message || '').includes('UNIQUE')) {
        return sendJson(res, 409, { error: 'An account with this name already exists' });
      }
      throw err;
    }
  }
  const id = url.pathname.split('/').pop();
  if (req.method === 'PATCH' && id && url.pathname.startsWith('/api/accounts/')) {
    const body = await readBody(req);
    if (body.reassign_transactions_to !== undefined && body.reassign_transactions_to !== null) {
      const target = await accountsRepository.getByIdForUser(body.reassign_transactions_to, userId);
      if (!target) return sendJson(res, 400, { error: 'Reassign target account not found' });
      await db.prepare('UPDATE transactions SET account_id = ?, account = ?, updated_at = ? WHERE user_id = ? AND account_id = ?')
        .run(target.id, target.name, new Date().toISOString(), userId, id);
    }
    const data = validatePartial(accountSchema, body);
    const updated = await accountsRepository.update(id, userId, data);
    if (!updated) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'account.updated', payload: updated });
    return sendJson(res, 200, updated);
  }
  if (req.method === 'DELETE' && id && url.pathname.startsWith('/api/accounts/')) {
    const modeParam = url.searchParams.get('mode');
    const mode = modeParam === 'delete' || modeParam === 'reassign' ? modeParam : 'unassign';
    const reassignTo = url.searchParams.get('reassign_to') || undefined;
    const result = await deleteAccountSafely(userId, id, mode, reassignTo);
    if (!result.ok) {
      const status = result.error === 'not_found' ? 404 : 400;
      return sendJson(res, status, { error: result.error });
    }
    eventBus.publish({ type: 'account.deleted', payload: { id, mode, affected: result.affected } });
    return sendJson(res, 200, { deleted: true, mode, affected_transactions: result.affected });
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleTransactions(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);
  const parseTransactionFilters = () => ({
    dateFrom: url.searchParams.get('dateFrom') || undefined,
    dateTo: url.searchParams.get('dateTo') || undefined,
    type: url.searchParams.get('type') || undefined,
    category: url.searchParams.get('category') || undefined,
    paymentMethod: url.searchParams.get('paymentMethod') || undefined,
    account: url.searchParams.get('account') || undefined,
    accountId: url.searchParams.get('accountId') || undefined,
    search: url.searchParams.get('search') || undefined,
    limit: url.searchParams.get('limit') ? parseInt(url.searchParams.get('limit')!, 10) : undefined,
    offset: url.searchParams.get('offset') ? parseInt(url.searchParams.get('offset')!, 10) : undefined,
  });

  if (req.method === 'GET' && url.pathname === '/api/transactions/export') {
    // Export: CSV or PDF
    const format = url.searchParams.get('format') || 'csv';
    if (format !== 'csv' && format !== 'pdf') {
      return sendJson(res, 400, { error: 'Unsupported export format' });
    }
    const list = await transactionsRepository.listByUser(userId, parseTransactionFilters());

    const csvField = (value: unknown) => {
      const str = value === null || value === undefined ? '' : String(value);
      return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const header = 'date,type,amount,category,description,payment_method,account,transfer_direction,notes\n';
    const rows = list.map(t =>
      [t.date, t.type, t.amount, t.category, t.description, t.payment_method, t.account, t.transfer_direction, t.notes]
        .map(csvField)
        .join(',')
    ).join('\n');
    const filename = `transactions-${new Date().toISOString().split('T')[0]}`;

    if (format === 'csv') {
      res.writeHead(200, {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="${filename}.csv"`,
      });
      res.end(header + rows);
      return;
    }

    // PDF placeholder: client renders CSV data via pdfjs-dist
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}.pdf"`,
    });
    res.end(header + rows);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/transactions') {
    // No always-on server to run a timer, so due recurring transactions are
    // created when the app loads its transactions.
    await generateDueRecurringForUser(userId);
    const filters = parseTransactionFilters();
    const list = await transactionsRepository.listByUser(userId, filters);
    return sendJson(res, 200, list);
  }
  if (req.method === 'POST' && url.pathname === '/api/transactions') {
    const body = await readBody(req);
    const data = validate(transactionSchema, body);

    // A transaction can only point at the caller's own account
    if (data.account_id && !await accountsRepository.getByIdForUser(data.account_id, userId)) {
      return sendJson(res, 400, { error: 'Invalid account_id' });
    }

    // Auto-categorize if no category provided
    if (!data.category) {
      const categories = await categoriesRepository.listByUser(userId);
      const suggested = suggestCategory(data.description, categories, data.type);
      if (suggested) {
        data.category = suggested;
      }
    }

    // Handle multi-account transfers: create an out-transaction in the source
    // account and a matching in-transaction in the destination account, linked
    // via split_from so they net out in the All Accounts view.
    if (data.type === 'transfer' && body.to_account) {
      const destAccount = await accountsRepository.findByName(userId, body.to_account);
      if (!destAccount) {
        return sendJson(res, 400, { error: 'Destination account not found' });
      }

      const source = await transactionsRepository.create(userId, {
        ...data,
        transfer_direction: 'out',
        notes: data.notes ? `Transfer to ${body.to_account}. ${data.notes}` : `Transfer to ${body.to_account}`,
      } as any);

      const destination = await transactionsRepository.create(userId, {
        ...data,
        type: 'income',
        transfer_direction: 'in',
        account: destAccount.name,
        account_id: destAccount.id,
        split_from: source.id,
        notes: data.notes ? `Transfer from ${data.account}. ${data.notes}` : `Transfer from ${data.account}`,
      } as any);

      eventBus.publish({ type: 'transaction.created', payload: source });
      eventBus.publish({ type: 'transaction.created', payload: destination });
      return sendJson(res, 201, { source, destination });
    }

    const created = await transactionsRepository.create(userId, data);
    eventBus.publish({ type: 'transaction.created', payload: created });
    return sendJson(res, 201, created);
  }
  const id = url.pathname.split('/').pop();
  if (req.method === 'PATCH' && id && url.pathname.startsWith('/api/transactions/')) {
    const body = await readBody(req);
    const data = validatePartial(transactionSchema, body);
    if (data.account_id && !await accountsRepository.getByIdForUser(data.account_id, userId)) {
      return sendJson(res, 400, { error: 'Invalid account_id' });
    }
    const updated = await transactionsRepository.update(id, userId, data);
    if (!updated) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'transaction.updated', payload: updated });
    return sendJson(res, 200, updated);
  }
  if (req.method === 'DELETE' && id && url.pathname.startsWith('/api/transactions/')) {
    const ok = await transactionsRepository.delete(id, userId);
    if (!ok) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'transaction.deleted', payload: { id } });
    return sendJson(res, 204, null);
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleBudgets(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/api/budgets') {
    const month = url.searchParams.get('month') || undefined;
    const list = await budgetsRepository.listByUser(userId, month);
    return sendJson(res, 200, list);
  }
  if (req.method === 'POST' && url.pathname === '/api/budgets') {
    const body = await readBody(req);
    const data = validate(budgetSchema, body);
    const created = await budgetsRepository.create(userId, data);
    eventBus.publish({ type: 'budget.created', payload: created });

    // Over-budget alert: check if current month spending already exceeds this budget
    const category = (await categoriesRepository.listByUser(userId)).find(c => c.id === data.category_id);
    if (category) {
      const [year, month] = data.month.split('-').map(Number);
      const start = new Date(year, month - 1, 1).toISOString().split('T')[0];
      const end = new Date(year, month, 0).toISOString().split('T')[0];
      const spending = await transactionsRepository.listByUser(userId, {
        dateFrom: start,
        dateTo: end,
        type: 'expense',
        category: category.name,
      });
      const used = spending.reduce((sum, t) => sum + t.amount, 0);
      if (used > created.amount) {
        await notificationsRepository.create(userId, {
          type: 'over_budget',
          title: `Over budget: ${category.name}`,
          message: `You have spent ₹${used} against a budget of ₹${created.amount} for ${category.name} in ${data.month}.`,
          related_entity_type: 'budget',
          related_entity_id: created.id,
        });
      }
    }

    return sendJson(res, 201, created);
  }
  const id = url.pathname.split('/').pop();
  if (req.method === 'PATCH' && id && url.pathname.startsWith('/api/budgets/')) {
    const body = await readBody(req);
    const data = validatePartial(budgetSchema, body);
    const updated = await budgetsRepository.update(id, userId, data);
    if (!updated) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'budget.updated', payload: updated });
    return sendJson(res, 200, updated);
  }
  if (req.method === 'DELETE' && id && url.pathname.startsWith('/api/budgets/')) {
    const ok = await budgetsRepository.delete(id, userId);
    if (!ok) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'budget.deleted', payload: { id } });
    return sendJson(res, 204, null);
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleRecurring(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/api/recurring') {
    const list = await recurringTransactionsRepository.listByUser(userId);
    return sendJson(res, 200, list);
  }
  if (req.method === 'POST' && url.pathname === '/api/recurring') {
    const body = await readBody(req);
    const data = validate(recurringTransactionSchema, body);
    const created = await recurringTransactionsRepository.create(userId, data);
    eventBus.publish({ type: 'recurring_transaction.created', payload: created });
    return sendJson(res, 201, created);
  }
  const id = url.pathname.split('/').pop();
  if (req.method === 'PATCH' && id && url.pathname.startsWith('/api/recurring/')) {
    const body = await readBody(req);
    const data = validatePartial(recurringTransactionSchema, body);
    const updated = await recurringTransactionsRepository.update(id, userId, data);
    if (!updated) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'recurring_transaction.updated', payload: updated });
    return sendJson(res, 200, updated);
  }
  if (req.method === 'DELETE' && id && url.pathname.startsWith('/api/recurring/')) {
    const ok = await recurringTransactionsRepository.delete(id, userId);
    if (!ok) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'recurring_transaction.deleted', payload: { id } });
    return sendJson(res, 204, null);
  }
  if (req.method === 'POST' && url.pathname === '/api/recurring/toggle') {
    const body = await readBody(req);
    const { id: recId } = body;
    const updated = await recurringTransactionsRepository.toggleActive(recId, userId);
    if (!updated) return sendJson(res, 404, { error: 'Not found' });
    eventBus.publish({ type: 'recurring_transaction.updated', payload: updated });
    return sendJson(res, 200, updated);
  }

  // Auto-generate transactions from active recurring definitions that are due
  if (req.method === 'POST' && url.pathname === '/api/recurring/generate') {
    const generated = await generateDueRecurringForUser(userId);
    return sendJson(res, 200, { generated: generated.length, transactions: generated });
  }

  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handlePayments(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/api/payments/summary') {
    const dateFrom = url.searchParams.get('dateFrom') || undefined;
    const dateTo = url.searchParams.get('dateTo') || undefined;
    const method = url.searchParams.get('method') || undefined;

    const filters: any = {};
    if (dateFrom) filters.dateFrom = dateFrom;
    if (dateTo) filters.dateTo = dateTo;
    if (method) filters.paymentMethod = method;

    const transactions = await transactionsRepository.listByUser(userId, filters);

    const byMethodMap: Record<string, { expense: number; income: number; count: number }> = {};
    let totalExpenses = 0;
    let totalIncome = 0;

    transactions.forEach(t => {
      const m = t.payment_method;
      if (!byMethodMap[m]) {
        byMethodMap[m] = { expense: 0, income: 0, count: 0 };
      }
      if (t.type === 'expense') {
        byMethodMap[m].expense += t.amount;
        totalExpenses += t.amount;
      } else if (t.type === 'income') {
        byMethodMap[m].income += t.amount;
        totalIncome += t.amount;
      }
      byMethodMap[m].count += 1;
    });

    const PAYMENT_METHODS_INFO: Record<string, { label: string; icon: string }> = {
      upi: { label: 'UPI', icon: 'smartphone' },
      credit_card: { label: 'Credit Card', icon: 'credit-card' },
      debit_card: { label: 'Debit Card', icon: 'credit-card' },
      bank_transfer: { label: 'Bank Transfer', icon: 'building-2' },
      cash: { label: 'Cash', icon: 'banknote' },
      other: { label: 'Other', icon: 'more-horizontal' },
    };

    const byMethod = Object.entries(byMethodMap)
      .map(([method, data]) => {
        const total = data.expense + data.income;
        return {
          method,
          label: PAYMENT_METHODS_INFO[method]?.label || method,
          icon: PAYMENT_METHODS_INFO[method]?.icon || 'more-horizontal',
          expense: data.expense,
          income: data.income,
          count: data.count,
          expensePercent: total > 0 ? parseFloat(((data.expense / total) * 100).toFixed(1)) : 0,
          incomePercent: total > 0 ? parseFloat(((data.income / total) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => (b.expense + b.income) - (a.expense + a.income));

    return sendJson(res, 200, {
      totalExpenses,
      totalIncome,
      netFlow: totalIncome - totalExpenses,
      byMethod,
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/payments/transactions') {
    const dateFrom = url.searchParams.get('dateFrom') || undefined;
    const dateTo = url.searchParams.get('dateTo') || undefined;
    const method = url.searchParams.get('method') || undefined;
    const limit = url.searchParams.get('limit') ? parseInt(url.searchParams.get('limit')!, 10) : undefined;
    const offset = url.searchParams.get('offset') ? parseInt(url.searchParams.get('offset')!, 10) : undefined;

    const filters: any = {};
    if (dateFrom) filters.dateFrom = dateFrom;
    if (dateTo) filters.dateTo = dateTo;
    if (method) filters.paymentMethod = method;
    if (limit) filters.limit = limit;
    if (offset) filters.offset = offset;

    const transactions = await transactionsRepository.listByUser(userId, filters);
    return sendJson(res, 200, transactions);
  }

  if (req.method === 'GET' && url.pathname === '/api/payments/methods') {
    const methods = [
      { value: 'upi', label: 'UPI', icon: 'smartphone' },
      { value: 'credit_card', label: 'Credit Card', icon: 'credit-card' },
      { value: 'debit_card', label: 'Debit Card', icon: 'credit-card' },
      { value: 'bank_transfer', label: 'Bank Transfer', icon: 'building-2' },
      { value: 'cash', label: 'Cash', icon: 'banknote' },
      { value: 'other', label: 'Other', icon: 'more-horizontal' },
    ];
    return sendJson(res, 200, methods);
  }

  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleUserSettings(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/api/settings') {
    const settings = await userSettingsRepository.getOrCreate(userId);
    return sendJson(res, 200, settings);
  }
  if ((req.method === 'POST' || req.method === 'PATCH') && url.pathname === '/api/settings') {
    const body = await readBody(req);
    const data = validate(userSettingsSchema, body);
    const updated = await userSettingsRepository.upsert(userId, data);
    eventBus.publish({ type: 'user_settings.updated', payload: updated });
    return sendJson(res, 200, updated);
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleSync(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/api/sync/status') {
    const lastSyncedAt = new Date(Date.now() - Math.random() * 86400000).toISOString();
    return sendJson(res, 200, {
      lastSyncedAt,
      pendingChanges: 0,
      isOnline: true,
      serverVersion: '1.0.0',
      clientVersion: '1.0.0',
      needsUpdate: false,
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/sync/trigger') {
    return sendJson(res, 200, {
      success: true,
      syncedAt: new Date().toISOString(),
      changesApplied: 0,
      conflicts: [],
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/sync/pending') {
    return sendJson(res, 200, { registered: true });
  }

  if (req.method === 'DELETE' && url.pathname === '/api/sync/pending') {
    return sendJson(res, 200, { cleared: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/version') {
    return sendJson(res, 200, {
      version: '1.0.0',
      buildDate: new Date().toISOString(),
    });
  }

  sendJson(res, 405, { error: 'Method not allowed' });
}

export async function handleNotifications(req: IncomingMessage, res: ServerResponse) {
  const userId = await getUserId(req);
  if (!userId) return sendJson(res, 401, { error: 'Authentication required' });
  const url = new URL(req.url!, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/api/notifications') {
    const unreadOnly = url.searchParams.get('unread') === 'true';
    const list = await notificationsRepository.listByUser(userId, unreadOnly);
    return sendJson(res, 200, list);
  }

  // PATCH /api/notifications/:id/read
  const readMatch = url.pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (req.method === 'PATCH' && readMatch) {
    {
      const ok = await notificationsRepository.markRead(decodeURIComponent(readMatch[1]), userId);
      if (!ok) return sendJson(res, 404, { error: 'Not found' });
      return sendJson(res, 200, { success: true });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/notifications/mark-all-read') {
    const count = await notificationsRepository.markAllRead(userId);
    return sendJson(res, 200, { success: true, count });
  }

  sendJson(res, 405, { error: 'Method not allowed' });
}
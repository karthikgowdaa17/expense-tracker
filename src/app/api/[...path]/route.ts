import { ApiResponse, InvalidJsonError, toApiRequest, type ApiRequest } from '@/server/http';
import {
  handleProfiles,
  handleCategories,
  handleAccounts,
  handleTransactions,
  handleBudgets,
  handleRecurring,
  handleUserSettings,
  handleNotifications,
  handlePayments,
  handleSync,
  ValidationError,
} from '@/server/routes';
import {
  handleAuthLogin,
  handleAuthSignup,
  handleAuthRefresh,
  handleAuthMe,
  handleAuthForgotPassword,
  handleAuthResetPassword,
  handleAuthVerifyEmail,
  handleAuthResendVerification,
} from '@/server/routes/auth';

// The API reads and writes the database on every request: never cache it.
export const dynamic = 'force-dynamic';

type Handler = (req: ApiRequest, res: ApiResponse) => Promise<unknown>;

const exactRoutes: Record<string, { method: string; handler: Handler }> = {
  '/api/auth/login': { method: 'POST', handler: handleAuthLogin },
  '/api/auth/signup': { method: 'POST', handler: handleAuthSignup },
  '/api/auth/refresh': { method: 'POST', handler: handleAuthRefresh },
  '/api/auth/me': { method: 'GET', handler: handleAuthMe },
  '/api/auth/forgot-password': { method: 'POST', handler: handleAuthForgotPassword },
  '/api/auth/reset-password': { method: 'POST', handler: handleAuthResetPassword },
  '/api/auth/verify-email': { method: 'POST', handler: handleAuthVerifyEmail },
  '/api/auth/resend-verification': { method: 'POST', handler: handleAuthResendVerification },
};

const prefixRoutes: { prefix: string; handler: Handler }[] = [
  { prefix: '/api/profiles', handler: handleProfiles },
  { prefix: '/api/categories', handler: handleCategories },
  { prefix: '/api/accounts', handler: handleAccounts },
  { prefix: '/api/transactions', handler: handleTransactions },
  { prefix: '/api/budgets', handler: handleBudgets },
  { prefix: '/api/recurring', handler: handleRecurring },
  { prefix: '/api/payments', handler: handlePayments },
  { prefix: '/api/sync', handler: handleSync },
  { prefix: '/api/notifications', handler: handleNotifications },
];

function json(status: number, body: unknown) {
  return Response.json(body, { status });
}

async function dispatch(request: Request): Promise<Response> {
  const req = await toApiRequest(request);
  const res = new ApiResponse();
  const pathname = new URL(request.url).pathname;

  if (request.method === 'GET' && (pathname === '/api/health' || pathname === '/api/status')) {
    return json(200, { status: 'ok' });
  }

  try {
    const exact = exactRoutes[pathname];
    if (exact) {
      if (request.method !== exact.method) return json(405, { error: 'Method not allowed' });
      await exact.handler(req, res);
    } else if (pathname === '/api/version') {
      await handleSync(req, res);
    } else if (pathname === '/api/settings') {
      await handleUserSettings(req, res);
    } else {
      const route = prefixRoutes.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
      if (!route) return json(404, { error: 'Not found' });
      await route.handler(req, res);
    }
  } catch (err) {
    if (err instanceof ValidationError || err instanceof InvalidJsonError) {
      return json(400, { error: err.message });
    }
    console.error('API request error:', err);
    return json(500, { error: 'Internal server error' });
  }

  if (!res.finished) return json(404, { error: 'Not found' });
  return res.toResponse();
}

export const GET = dispatch;
export const POST = dispatch;
export const PATCH = dispatch;
export const PUT = dispatch;
export const DELETE = dispatch;

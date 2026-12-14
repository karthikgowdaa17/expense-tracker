/**
 * Minimal request/response types for the API handlers.
 *
 * The handlers were written for Node's http server (req.method, req.url,
 * req.headers, res.writeHead, res.end). These two types keep that shape so the
 * handler logic is unchanged, and convert to/from the Web Request/Response
 * that Next.js route handlers use.
 */

export interface ApiRequest {
  method: string;
  /** Path plus query string, e.g. "/api/transactions?type=expense" */
  url: string;
  headers: Record<string, string | undefined>;
  /** Raw request body text ('' when there is none) */
  body: string;
}

export class ApiResponse {
  statusCode = 404;
  headers: Record<string, string> = {};
  body: string | null = null;
  finished = false;

  setHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  writeHead(status: number, headers?: Record<string, string>) {
    this.statusCode = status;
    if (headers) Object.assign(this.headers, headers);
    return this;
  }

  end(body?: string) {
    this.body = body ?? null;
    this.finished = true;
  }

  toResponse(): Response {
    // 204/304 responses must not carry a body
    const body = this.statusCode === 204 || this.statusCode === 304 ? null : this.body;
    return new Response(body, { status: this.statusCode, headers: this.headers });
  }
}

export async function toApiRequest(request: Request): Promise<ApiRequest> {
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    body: hasBody ? await request.text() : '',
  };
}

export class InvalidJsonError extends Error {
  constructor() {
    super('Invalid JSON');
    this.name = 'InvalidJsonError';
  }
}

export function readBody(req: ApiRequest): Promise<any> {
  if (!req.body) return Promise.resolve({});
  try {
    return Promise.resolve(JSON.parse(req.body));
  } catch {
    return Promise.reject(new InvalidJsonError());
  }
}

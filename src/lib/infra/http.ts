export class HttpError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly url: string;
  readonly body: unknown;

  constructor(params: {
    message: string;
    status: number;
    statusText: string;
    url: string;
    body?: unknown;
  }) {
    super(params.message);
    this.name = 'HttpError';
    this.status = params.status;
    this.statusText = params.statusText;
    this.url = params.url;
    this.body = params.body;
  }
}

export interface HttpRequestOptions extends Omit<RequestInit, 'headers'> {
  headers?: Record<string, string>;
  bearerToken?: string | null;
  timeoutMs?: number;
}

function extractErrorMessage(body: unknown, fallbackStatus: number): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message;
    }
    if (typeof record.error === 'string' && record.error.trim()) {
      return record.error;
    }
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === 'string' && nested.message.trim()) {
        return nested.message;
      }
    }
  }
  return `HTTP ${fallbackStatus}`;
}

export async function httpRequest<T>(
  url: string,
  options: HttpRequestOptions = {}
): Promise<T> {
  const { bearerToken, timeoutMs = 20000, headers, body, ...rest } = options;
  const controller = new AbortController();
  const timer =
    timeoutMs > 0 ? globalThis.setTimeout(() => controller.abort(), timeoutMs) : undefined;

  const requestHeaders: Record<string, string> = {
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...(headers ?? {}),
  };

  if (bearerToken) {
    requestHeaders.Authorization = `Bearer ${bearerToken}`;
  }

  try {
    const response = await fetch(url, {
      ...rest,
      body,
      headers: requestHeaders,
      signal: options.signal ?? controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    const parsedBody: unknown = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : await response.text().catch(() => null);

    if (!response.ok) {
      throw new HttpError({
        message: extractErrorMessage(parsedBody, response.status),
        status: response.status,
        statusText: response.statusText,
        url,
        body: parsedBody,
      });
    }

    return parsedBody as T;
  } finally {
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
    }
  }
}

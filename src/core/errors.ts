/**
 * Shared error taxonomy. Adapters translate provider responses into these.
 */

export class AdapterError extends Error {
  readonly provider: string;
  constructor(provider: string, message: string) {
    super(`[${provider}] ${message}`);
    this.provider = provider;
    this.name = 'AdapterError';
  }
}

export class AuthError extends AdapterError {
  constructor(provider: string, message = 'authentication failed') {
    super(provider, message);
    this.name = 'AuthError';
  }
}

export class NotFoundError extends AdapterError {
  readonly resourceId?: string;
  constructor(provider: string, resourceId?: string, message?: string) {
    super(provider, message ?? `resource not found${resourceId ? `: ${resourceId}` : ''}`);
    this.resourceId = resourceId;
    this.name = 'NotFoundError';
  }
}

export class RateLimitError extends AdapterError {
  readonly retryAfter?: number; // seconds
  constructor(provider: string, retryAfter?: number, message = 'rate limited') {
    super(provider, message + (retryAfter ? ` (retry after ${retryAfter}s)` : ''));
    this.retryAfter = retryAfter;
    this.name = 'RateLimitError';
  }
}

export class NotImplementedError extends AdapterError {
  readonly method: string;
  constructor(provider: string, method: string) {
    super(provider, `${method} is not implemented yet for this adapter (stub)`);
    this.method = method;
    this.name = 'NotImplementedError';
  }
}

export class ValidationError extends AdapterError {
  constructor(provider: string, message: string) {
    super(provider, `invalid credentials/config: ${message}`);
    this.name = 'ValidationError';
  }
}

/**
 * Helper used by HTTP-based adapters to translate fetch responses into
 * the right error subclass before throwing.
 */
export async function throwForStatus(provider: string, res: Response, ctx?: string): Promise<void> {
  if (res.ok) return;
  let bodySnippet = '';
  try {
    const text = await res.text();
    bodySnippet = text.slice(0, 300);
  } catch {
    /* ignore */
  }
  const where = ctx ? ` (${ctx})` : '';
  switch (res.status) {
    case 401:
    case 403:
      throw new AuthError(provider, `${res.status}${where}: ${bodySnippet}`);
    case 404:
      throw new NotFoundError(provider, undefined, `${res.status}${where}: ${bodySnippet}`);
    case 429: {
      const ra = Number(res.headers.get('retry-after'));
      throw new RateLimitError(provider, Number.isFinite(ra) && ra > 0 ? ra : undefined, `${res.status}${where}`);
    }
    default:
      throw new AdapterError(provider, `${res.status}${where}: ${bodySnippet}`);
  }
}

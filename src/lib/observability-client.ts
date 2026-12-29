'use client';

import type { ErrorEvent } from '@sentry/browser';

// ============================================================================
// CompoundOS — Client-only Sentry Observability (Zero behavior change)
// ============================================================================

const FALLBACK_PUBLIC_SENTRY_DSN =
  'https://ed97dc423ae02977830f908ca9820c63@o4512682745069568.ingest.us.sentry.io/4512682749394944';

export interface ClientExceptionContext {
  tags?: Record<string, string | number | boolean | undefined>;
  extra?: Record<string, unknown>;
}

type CaptureExceptionFn = (
  exception: unknown,
  hint?: {
    tags?: Record<string, string | number | boolean>;
    extra?: Record<string, unknown>;
  },
) => string;

let initialized = false;
let captureExceptionFn: CaptureExceptionFn | null = null;
let loadPromise: Promise<CaptureExceptionFn | null> | null = null;

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '0.0.0.0' ||
    normalized === '::1' ||
    normalized === '[::1]' ||
    normalized.endsWith('.local')
  );
}

function isDevOrLocalHost(eventUrl?: string): boolean {
  if (process.env.NODE_ENV !== 'production') {
    return true;
  }
  if (typeof window !== 'undefined' && isLocalHostname(window.location.hostname)) {
    return true;
  }
  if (eventUrl) {
    try {
      const parsed = new URL(eventUrl);
      if (isLocalHostname(parsed.hostname)) {
        return true;
      }
    } catch {
      // ignore unparseable URL
    }
  }
  return false;
}

/**
 * Strip query string and fragment from a URL so sensitive parameters
 * (pin/code/token/key/invite/password/secret, etc.) are never transmitted.
 */
export function stripUrlQuery(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      // fall through to manual stripping
    }
  }

  return trimmed.split(/[?#]/)[0] ?? '';
}

/**
 * Shared Sentry beforeSend hook:
 * - Drops dev / localhost / 127.0.0.1 events
 * - Strips query strings from event.request.url and breadcrumb data URLs
 * - Removes event.request.headers, cookies, and query_string
 */
export function sanitizeSentryEvent(event: ErrorEvent): ErrorEvent | null {
  if (isDevOrLocalHost(event.request?.url)) {
    return null;
  }

  if (event.request) {
    if (typeof event.request.url === 'string') {
      event.request.url = stripUrlQuery(event.request.url);
    }
    delete event.request.query_string;
    delete event.request.headers;
    delete event.request.cookies;
  }

  if (Array.isArray(event.breadcrumbs)) {
    for (const crumb of event.breadcrumbs) {
      if (!crumb || typeof crumb !== 'object' || !crumb.data || typeof crumb.data !== 'object') {
        continue;
      }
      const data = crumb.data as Record<string, unknown>;
      for (const field of ['url', 'from', 'to'] as const) {
        if (typeof data[field] === 'string') {
          data[field] = stripUrlQuery(data[field]);
        }
      }
      delete data.headers;
      delete data.cookies;
      delete data.cookie;
    }
  }

  return event;
}

function resolveDsn(): string {
  const configured = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  return configured || FALLBACK_PUBLIC_SENTRY_DSN;
}

function normalizeTags(
  tags?: ClientExceptionContext['tags'],
): Record<string, string | number | boolean> | undefined {
  if (!tags) return undefined;
  const cleaned: Record<string, string | number | boolean> = {};
  let hasAny = false;
  for (const [key, value] of Object.entries(tags)) {
    if (value !== undefined) {
      cleaned[key] = value;
      hasAny = true;
    }
  }
  return hasAny ? cleaned : undefined;
}

/**
 * Initialize browser Sentry SDK once per page.
 * Safe no-op during SSR; never throws.
 */
export function initObservability(): void {
  if (typeof window === 'undefined' || initialized) {
    return;
  }
  initialized = true;

  try {
    const dsn = resolveDsn();
    if (!dsn) return;

    loadPromise = import('./observability-sentry-runtime')
      .then(({ init, captureException }) => {
        init({
          dsn,
          // Sentry v11 replacement for sendDefaultPii: false — disable all default PII collection
          dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: false,
            httpBodies: [],
            urlQueryParams: false,
          },
          environment: process.env.NODE_ENV || 'production',
          maxBreadcrumbs: 20,
          tracesSampleRate: 0,
          ignoreErrors: [/ResizeObserver loop/, /AbortError/],
          beforeSend(event) {
            return sanitizeSentryEvent(event);
          },
        });
        captureExceptionFn = captureException as CaptureExceptionFn;
        return captureExceptionFn;
      })
      .catch(() => {
        captureExceptionFn = null;
        return null;
      });
  } catch {
    // Never throw from observability bootstrap
  }
}

/**
 * Report a client-side exception to Sentry with optional tags/extra.
 * Safe no-op when uninitialized, on server, or filtered; never throws.
 */
export function captureClientException(
  error: unknown,
  context?: ClientExceptionContext,
): void {
  if (typeof window === 'undefined' || !initialized) {
    return;
  }

  const dispatch = (capture: CaptureExceptionFn) => {
    try {
      const tags = normalizeTags(context?.tags);
      const extra = context?.extra;
      if (tags || extra) {
        capture(error, {
          ...(tags ? { tags } : {}),
          ...(extra ? { extra } : {}),
        });
      } else {
        capture(error);
      }
    } catch {
      // Never throw from observability reporting
    }
  };

  try {
    if (captureExceptionFn) {
      dispatch(captureExceptionFn);
    } else if (loadPromise) {
      void loadPromise.then((capture) => {
        if (capture) {
          dispatch(capture);
        }
      });
    }
  } catch {
    // Never throw from observability reporting
  }
}

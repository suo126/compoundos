/**
 * Dynamic IANA display timezone registry & date/time formatters (SSR-safe, zero React/DOM deps).
 *
 * Resolution order for `getDisplayTimeZone()`:
 * 1. Explicitly configured timezone via `configureDisplayTimeZone(tz)` (e.g. from GET /api/dashboard `timezone`).
 * 2. Browser resolved IANA timezone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) when running in browser.
 * 3. Safe fallback `DEFAULT_DISPLAY_TIMEZONE` ('Asia/Singapore').
 */

export const DEFAULT_DISPLAY_TIMEZONE = 'Asia/Singapore';

let configuredTimeZone: string | null = null;

const validTimeZoneCache = new Map<string, boolean>();
const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();
const timeFormatterCache = new Map<string, Intl.DateTimeFormat>();

export function isValidIanaTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const clean = tz.trim();
  if (!clean) return false;

  const cached = validTimeZoneCache.get(clean);
  if (cached !== undefined) return cached;

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: clean });
    validTimeZoneCache.set(clean, true);
    return true;
  } catch {
    validTimeZoneCache.set(clean, false);
    return false;
  }
}

/**
 * Configure the active display timezone (validated against IANA database).
 * Pass `null` or `''` to clear explicit configuration and fall back to browser / default timezone.
 */
export function configureDisplayTimeZone(
  tz: string | null | undefined,
): string {
  if (tz === null || tz === '') {
    configuredTimeZone = null;
    return getDisplayTimeZone();
  }
  if (isValidIanaTimeZone(tz)) {
    configuredTimeZone = tz.trim();
  }
  return getDisplayTimeZone();
}

/**
 * Resolve current display timezone: configured -> browser resolvedOptions -> DEFAULT_DISPLAY_TIMEZONE.
 * Safe in SSR / Edge Workers where `window` is undefined.
 */
export function getDisplayTimeZone(): string {
  if (configuredTimeZone) {
    return configuredTimeZone;
  }

  if (typeof window !== 'undefined' && typeof Intl !== 'undefined') {
    try {
      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (isValidIanaTimeZone(browserTz)) {
        return browserTz.trim();
      }
    } catch {
      // Fall through to safe default
    }
  }

  return DEFAULT_DISPLAY_TIMEZONE;
}

function resolveTimeZone(tz?: string): string {
  if (tz && isValidIanaTimeZone(tz)) {
    return tz.trim();
  }
  return getDisplayTimeZone();
}

function getDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = dateFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

function getTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = timeFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    timeFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

/**
 * Format `now` (default current Date) as `YYYY-MM-DD` in the target or active display timezone.
 */
export function getTodayDateStringInTimeZone(
  now: Date = new Date(),
  tz?: string,
): string {
  const effectiveTz = resolveTimeZone(tz);
  const safeDate = Number.isNaN(now.getTime()) ? new Date() : now;
  return getDateFormatter(effectiveTz).format(safeDate);
}

/**
 * Format a Date or ISO timestamp as `YYYY-MM-DD` in the target or active display timezone.
 */
export function formatDateInTimeZone(
  input: Date | string | null | undefined,
  tz?: string,
): string {
  if (!input) return '';
  const dt = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(dt.getTime())) {
    return typeof input === 'string' ? input.slice(0, 10) : '';
  }
  return getDateFormatter(resolveTimeZone(tz)).format(dt);
}

/**
 * Format a Date or ISO timestamp as `HH:mm` (00:00–23:59) in the target or active display timezone.
 */
export function formatTimeInTimeZone(
  input: Date | string,
  tz?: string,
): string {
  const dt = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(dt.getTime())) return '--:--';
  const formatted = getTimeFormatter(resolveTimeZone(tz)).format(dt);
  return formatted.startsWith('24:') ? `00:${formatted.slice(3)}` : formatted;
}

/**
 * Format an ISO timestamp compactly as `今天 HH:mm` or `M/D HH:mm` in the target or active display timezone.
 */
export function formatCompactTimestampInTimeZone(
  isoStr: string,
  tz?: string,
  now: Date = new Date(),
): string {
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return '';
  const effectiveTz = resolveTimeZone(tz);
  const datePart = getDateFormatter(effectiveTz).format(dt);
  const todayPart = getTodayDateStringInTimeZone(now, effectiveTz);
  const timePart = formatTimeInTimeZone(dt, effectiveTz);
  if (datePart === todayPart) {
    return `今天 ${timePart}`;
  }
  const [, mm, dd] = datePart.split('-');
  return `${Number(mm)}/${Number(dd)} ${timePart}`;
}

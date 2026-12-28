/**
 * Inline duration parser for TodayActionDock 10-second quick notes.
 * Pure module (zero React/Zod/DOM imports) for deterministic testing.
 *
 * Rules (P1-07):
 * - Bare `m` is STRICTLY lowercase (rejects 512M, 500M, 500MB, 500Mbps, 500mAh, 500ms, 500mg, 500ml).
 * - Chinese `分钟` and full English `minutes`/`mins`/`min` remain case-insensitive.
 * - Distance / capacity contexts (跑/游/骑/徒步/走/海拔/距离/km/内存/显存/容量 etc.) prevent bare `Nm` parsing.
 * - Bare `Nm` only accepts 1 <= N <= 240 (e.g. `500m` is always rejected).
 */

const CN_NUMERALS: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const DISTANCE_OR_CAPACITY_CONTEXT_BEFORE =
  /(?:跑(?:了|步|完)?|游(?:了|泳|完)?|骑(?:了|行|完)?|徒步|走(?:了|完)?|爬(?:了|升)?|海拔|距离|长度|高度|宽度|深度|全长|配速|km|公里|千米|米|内存|显存|容量|硬盘|磁盘|带宽|网速|流量|文件|包体|体积|大小|权重|参数)\s*(?:约|大概|大约|共|一共|累计|达|到|至|超过|不到|近)?\s*$/i;

const DISTANCE_OR_CAPACITY_CONTEXT_GLOBAL =
  /(?:内存|显存|容量|海拔|配速|km|公里)/i;

const MAX_BARE_M_MINUTES = 240;
const MAX_TOTAL_MINUTES = 600;

export function extractInlineDurationMinutes(text: string): number | undefined {
  if (!text || !text.trim()) return undefined;

  // 1) "1个半小时" / "一个半小时" / "2个半小时"
  const halfAfterHour = text.match(
    /(?:^|[^\d.])(\d(?:\.\d)?|[一二两三四五六七八九])\s*个半\s*小时/,
  );
  if (halfAfterHour) {
    const rawNum = halfAfterHour[1] ?? '';
    const base =
      rawNum in CN_NUMERALS ? CN_NUMERALS[rawNum]! : Number(rawNum);
    const mins = Math.round((base + 0.5) * 60);
    if (Number.isFinite(mins) && mins >= 1 && mins <= MAX_TOTAL_MINUTES) {
      return mins;
    }
  }

  // 2) Compound hour + minute: "1小时30分钟" / "1小时30分" / "1h30m" / "1h 30 mins"
  //    Note: short minute unit `m` is strictly lowercase (no uppercase M).
  const hourAndMin = text.match(
    /(?:^|[^\d.a-zA-Z])(\d{1,2})\s*(?:个小时|小时|(?:hours?|hrs?)(?![a-zA-Z])|[hH](?![a-zA-Z]))\s*(\d{1,2})\s*(?:分钟|分|[mM][iI][nN](?:[uU][tT][eE])?[sS]?(?![a-zA-Z])|m(?![a-zA-Z²³]))/,
  );
  if (hourAndMin) {
    const hours = Number(hourAndMin[1]);
    const extraMins = Number(hourAndMin[2]);
    if (
      Number.isFinite(hours) &&
      Number.isFinite(extraMins) &&
      extraMins < 60
    ) {
      const mins = Math.round(hours * 60 + extraMins);
      if (mins >= 1 && mins <= MAX_TOTAL_MINUTES) {
        return mins;
      }
    }
  }

  // 3) "半小时" / "半个小时"
  if (/半个?小时/.test(text)) {
    return 30;
  }

  // 4) Explicit minute words (case-insensitive for 分钟 / minutes / mins / min)
  for (const m of text.matchAll(
    /(?:^|[^\d.])(\d{1,3})\s*(?:分钟|minutes?|mins?)(?![a-zA-Z])/gi,
  )) {
    const mins = Math.round(Number(m[1]));
    if (Number.isFinite(mins) && mins >= 1 && mins <= MAX_TOTAL_MINUTES) {
      return mins;
    }
  }

  // 5) Explicit hours: "1.5h" / "2小时" / "两小时" / "2 hours"
  for (const m of text.matchAll(
    /(?:^|[^\d.a-zA-Z])(\d{1,2}(?:\.\d{1,2})?|[一二两三四五六七八九])\s*(?:个小时|小时|hours?|hrs?|h)(?![a-zA-Z])/gi,
  )) {
    const rawNum = m[1] ?? '';
    const hours =
      rawNum in CN_NUMERALS ? CN_NUMERALS[rawNum]! : Number(rawNum);
    const mins = Math.round(hours * 60);
    if (Number.isFinite(mins) && mins >= 1 && mins <= MAX_TOTAL_MINUTES) {
      return mins;
    }
  }

  // 6) Bare lowercase `Nm` / `N m` ONLY:
  //    - No `i` flag (rejects 512M, 500M, 500MB, 500Mbps)
  //    - Negative lookahead rejects ms, mg, ml, mAh, mm, m/s, m², etc.
  //    - Rejects distance / capacity contexts (跑了500m, 游泳100m, 内存128m, etc.)
  //    - Only accepts 1 <= N <= 240 (500m always rejected)
  for (const m of text.matchAll(
    /(?:^|[^\d.a-zA-Z])(\d{1,3})\s*m(?![a-zA-Z²³]|\/s)/g,
  )) {
    const mins = Math.round(Number(m[1]));
    if (
      !Number.isFinite(mins) ||
      mins < 1 ||
      mins > MAX_BARE_M_MINUTES
    ) {
      continue;
    }
    const matchIndex = m.index ?? 0;
    const prefixStart = Math.max(0, matchIndex - 16);
    const prefix = text.slice(prefixStart, matchIndex + (m[0].startsWith(m[1]!) ? 0 : 1));
    if (
      DISTANCE_OR_CAPACITY_CONTEXT_BEFORE.test(prefix) ||
      DISTANCE_OR_CAPACITY_CONTEXT_GLOBAL.test(prefix)
    ) {
      continue;
    }
    return mins;
  }

  return undefined;
}

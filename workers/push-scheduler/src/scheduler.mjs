/**
 * PushScheduler — one global SQLite-backed Durable Object that owns the
 * queue of scheduled Web Push notifications and fires them via alarm().
 *
 * One DO instance ("global") is enough for a personal app: alarm() wakes the
 * object at the earliest fire_at (precision ~ to the second, zero polling).
 */

import { sendWebPush } from './webpush.mjs';

const MAX_PENDING_SCHEDULES = 100;
const MAX_DUE_PER_ALARM = 10;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 5000;
const MAX_HORIZON_MS = 7 * 24 * 60 * 60 * 1000;
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export class PushScheduler {
  /**
   * @param {DurableObjectState} state
   * @param {Record<string, string>} env
   */
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sql = state.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS schedules (
        tag TEXT PRIMARY KEY,
        fire_at INTEGER NOT NULL,
        payload TEXT NOT NULL,
        subscription TEXT NOT NULL,
        ttl INTEGER NOT NULL,
        urgency TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        repeat_interval_ms INTEGER,
        created_at INTEGER NOT NULL
      )
    `);
    try {
      this.sql.exec('ALTER TABLE schedules ADD COLUMN repeat_interval_ms INTEGER');
    } catch {
      // column already exists
    }
    this.sql.exec(
      'CREATE INDEX IF NOT EXISTS idx_schedules_fire_at ON schedules (fire_at)',
    );
  }

  async fetch(request) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/schedule' && request.method === 'POST') {
        return await this.handleSchedule(await request.json());
      }
      if (
        url.pathname === '/cancel' &&
        (request.method === 'DELETE' || request.method === 'POST')
      ) {
        return await this.handleCancel(await request.json());
      }
      if (url.pathname === '/status' && request.method === 'GET') {
        return await this.handleStatus();
      }
      return jsonResponse({ ok: false, error: 'Not found' }, 404);
    } catch (err) {
      return jsonResponse(
        {
          ok: false,
          error: err instanceof Error ? err.message : 'Scheduler error',
        },
        500,
      );
    }
  }

  async handleSchedule(body) {
    const tag = String(body?.tag ?? '');
    if (!TAG_PATTERN.test(tag)) {
      return jsonResponse({ ok: false, error: 'Invalid tag' }, 400);
    }

    const now = Date.now();
    let fireAt = Number(body?.fireAt);
    if (!Number.isFinite(fireAt)) {
      return jsonResponse({ ok: false, error: 'Invalid fireAt' }, 400);
    }
    if (fireAt < now - 60_000) {
      return jsonResponse(
        { ok: false, error: 'fireAt is more than 60s in the past' },
        400,
      );
    }
    if (fireAt > now + MAX_HORIZON_MS) {
      return jsonResponse(
        { ok: false, error: 'fireAt is more than 7 days ahead' },
        400,
      );
    }
    fireAt = Math.max(now, Math.round(fireAt));

    if (!body?.notification || !body?.subscription) {
      return jsonResponse(
        { ok: false, error: 'notification and subscription are required' },
        400,
      );
    }

    const existing = [
      ...this.sql.exec('SELECT tag FROM schedules WHERE tag = ?', tag),
    ];
    const totalRows = [
      ...this.sql.exec('SELECT COUNT(*) AS c FROM schedules'),
    ][0]?.c ?? 0;
    if (existing.length === 0 && totalRows >= MAX_PENDING_SCHEDULES) {
      return jsonResponse(
        { ok: false, error: 'Too many pending schedules' },
        429,
      );
    }

    const ttl = Number.isFinite(Number(body.ttl))
      ? Math.max(0, Math.min(86400, Math.round(Number(body.ttl))))
      : 3600;
    const urgency =
      typeof body.urgency === 'string' ? body.urgency.slice(0, 16) : 'high';
    const repeatIntervalMs =
      Number.isFinite(Number(body.repeatIntervalMs)) &&
      Number(body.repeatIntervalMs) >= 60_000 &&
      Number(body.repeatIntervalMs) <= MAX_HORIZON_MS
        ? Math.round(Number(body.repeatIntervalMs))
        : null;

    this.sql.exec(
      `INSERT INTO schedules (tag, fire_at, payload, subscription, ttl, urgency, attempts, repeat_interval_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(tag) DO UPDATE SET
         fire_at = excluded.fire_at,
         payload = excluded.payload,
         subscription = excluded.subscription,
         ttl = excluded.ttl,
         urgency = excluded.urgency,
         attempts = 0,
         repeat_interval_ms = excluded.repeat_interval_ms,
         created_at = excluded.created_at`,
      tag,
      fireAt,
      JSON.stringify(body.notification),
      JSON.stringify(body.subscription),
      ttl,
      urgency,
      repeatIntervalMs,
      now,
    );

    await this.ensureAlarm();
    const pending =
      [...this.sql.exec('SELECT COUNT(*) AS c FROM schedules')][0]?.c ?? 0;

    return jsonResponse({
      ok: true,
      id: tag,
      fireAt,
      replaced: existing.length > 0,
      pending,
    });
  }

  async handleCancel(body) {
    if (body?.all === true) {
      const count =
        [...this.sql.exec('SELECT COUNT(*) AS c FROM schedules')][0]?.c ?? 0;
      this.sql.exec('DELETE FROM schedules');
      await this.state.storage.deleteAlarm();
      return jsonResponse({ ok: true, cancelled: count, pending: 0 });
    }

    if (typeof body?.endpoint === 'string' && body.endpoint) {
      const rows = [
        ...this.sql.exec('SELECT tag, subscription FROM schedules'),
      ];
      let cancelled = 0;
      for (const row of rows) {
        try {
          const sub = JSON.parse(row.subscription);
          if (sub?.endpoint === body.endpoint) {
            this.sql.exec('DELETE FROM schedules WHERE tag = ?', row.tag);
            cancelled += 1;
          }
        } catch {
          // ignore malformed rows
        }
      }
      await this.ensureAlarm();
      const pending =
        [...this.sql.exec('SELECT COUNT(*) AS c FROM schedules')][0]?.c ?? 0;
      return jsonResponse({ ok: true, cancelled, pending });
    }

    const tag = String(body?.tag ?? '');
    if (!TAG_PATTERN.test(tag)) {
      return jsonResponse({ ok: false, error: 'Invalid tag' }, 400);
    }
    let cancelled = 0;
    const exactCount =
      [...this.sql.exec('SELECT COUNT(*) AS c FROM schedules WHERE tag = ?', tag)][0]?.c ?? 0;
    this.sql.exec('DELETE FROM schedules WHERE tag = ?', tag);
    cancelled += Number(exactCount) || 0;

    if (typeof body?.tagPrefix === 'string' && TAG_PATTERN.test(body.tagPrefix.replace(/__$/, ''))) {
      const prefixRows = [...this.sql.exec('SELECT tag FROM schedules')];
      for (const r of prefixRows) {
        if (typeof r.tag === 'string' && r.tag.startsWith(body.tagPrefix)) {
          this.sql.exec('DELETE FROM schedules WHERE tag = ?', r.tag);
          cancelled += 1;
        }
      }
    }
    await this.ensureAlarm();
    const pending =
      [...this.sql.exec('SELECT COUNT(*) AS c FROM schedules')][0]?.c ?? 0;
    return jsonResponse({ ok: true, cancelled, pending });
  }

  async handleStatus() {
    const rows = [
      ...this.sql.exec(
        'SELECT tag, fire_at, attempts, created_at FROM schedules ORDER BY fire_at ASC LIMIT 100',
      ),
    ].map((row) => ({
      tag: row.tag,
      fire_at: Number(row.fire_at),
      attempts: Number(row.attempts),
      created_at: Number(row.created_at),
    }));
    const alarm = await this.state.storage.getAlarm();
    return jsonResponse({ ok: true, alarm, count: rows.length, schedules: rows });
  }

  async ensureAlarm() {
    const next = [
      ...this.sql.exec('SELECT MIN(fire_at) AS next_fire FROM schedules'),
    ][0]?.next_fire;
    if (next === null || next === undefined) {
      await this.state.storage.deleteAlarm();
      return;
    }
    const target = Math.max(Number(next), Date.now() + 50);
    await this.state.storage.setAlarm(target);
  }

  async alarm() {
    const now = Date.now();
    const rows = [
      ...this.sql.exec(
        `SELECT tag, fire_at, payload, subscription, ttl, urgency, attempts, repeat_interval_ms, created_at
         FROM schedules WHERE fire_at <= ? ORDER BY fire_at ASC LIMIT ?`,
        now,
        MAX_DUE_PER_ALARM,
      ),
    ];

    for (const row of rows) {
      let result;
      try {
        result = await sendWebPush(
          this.env,
          JSON.parse(row.subscription),
          JSON.parse(row.payload),
          { ttl: Number(row.ttl), urgency: row.urgency || 'high' },
        );
      } catch (err) {
        result = {
          ok: false,
          status: 0,
          expired: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }

      const attempts = Number(row.attempts) || 0;
      const repeatIntervalMs = Number(row.repeat_interval_ms) || 0;
      const afterSendNow = Date.now();

      // Guard with created_at so a concurrent reschedule for the same tag is never deleted
      if (result.ok && repeatIntervalMs >= 60_000) {
        // 周期提醒（如每日盲盒）：触发成功后自动滚到下一个周期，避免断一天不开 App 永久失声
        let nextFireAt = Number(row.fire_at) + repeatIntervalMs;
        while (nextFireAt <= afterSendNow) {
          nextFireAt += repeatIntervalMs;
        }
        this.sql.exec(
          'UPDATE schedules SET attempts = 0, fire_at = ? WHERE tag = ? AND created_at = ?',
          nextFireAt,
          row.tag,
          row.created_at,
        );
      } else if (result.ok || result.expired || attempts + 1 >= MAX_ATTEMPTS) {
        this.sql.exec(
          'DELETE FROM schedules WHERE tag = ? AND created_at = ?',
          row.tag,
          row.created_at,
        );
      } else {
        // 每次重试现算 Date.now()，防止前面慢请求耗时 >5s 导致退避时间落在过去
        this.sql.exec(
          'UPDATE schedules SET attempts = attempts + 1, fire_at = ? WHERE tag = ? AND created_at = ?',
          afterSendNow + RETRY_DELAY_MS,
          row.tag,
          row.created_at,
        );
      }
    }

    await this.ensureAlarm();
  }
}

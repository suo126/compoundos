import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { replayOutboxItems } = await import('../src/lib/offline-outbox.ts');
const { computeNextDailyFireTimestamp } = await import('../src/lib/push-client.ts');

test('replayOutboxItems sends Idempotency-Key in FIFO order and stops on transient network failure', async () => {
  const items = [
    {
      id: '1',
      idempotencyKey: 'idem-aaa',
      url: '/api/checkout',
      method: 'POST',
      body: { mode: 'quick_loot', title: 'Card 1' },
      label: 'Card 1',
      createdAt: 1000,
      attempts: 0,
    },
    {
      id: '2',
      idempotencyKey: 'idem-bbb',
      url: '/api/checkout',
      method: 'POST',
      body: { mode: 'quick_loot', title: 'Card 2' },
      label: 'Card 2',
      createdAt: 2000,
      attempts: 0,
    },
    {
      id: '3',
      idempotencyKey: 'idem-ccc',
      url: '/api/checkout',
      method: 'POST',
      body: { mode: 'quick_loot', title: 'Card 3' },
      label: 'Card 3',
      createdAt: 3000,
      attempts: 0,
    },
  ];

  const succeeded = [];
  const dropped = [];
  const retried = [];
  const seenKeys = [];

  const mockFetch = async (_url, init) => {
    const key = init.headers['Idempotency-Key'];
    seenKeys.push(key);
    if (key === 'idem-aaa') return new Response('{"ok":true}', { status: 200 });
    if (key === 'idem-bbb') return new Response('{"ok":false}', { status: 400 });
    throw new Error('offline');
  };

  const summary = await replayOutboxItems(items, mockFetch, {
    onSuccess: async (it) => {
      succeeded.push(it.id);
    },
    onDropPermanent: async (it) => {
      dropped.push(it.id);
    },
    onRetryLater: async (it, err) => {
      retried.push({ id: it.id, err });
    },
  });

  assert.deepEqual(seenKeys, ['idem-aaa', 'idem-bbb', 'idem-ccc']);
  assert.deepEqual(succeeded, ['1']);
  assert.deepEqual(dropped, ['2']);
  assert.equal(retried.length, 1);
  assert.equal(retried[0].id, '3');
  assert.equal(summary.replayed, 1);
  assert.equal(summary.remaining, 1);
});

test('computeNextDailyFireTimestamp rolls past times to tomorrow and keeps future times today', () => {
  const morning = new Date(2026, 11, 26, 9, 0, 0, 0).getTime();
  const sameDayEvening = computeNextDailyFireTimestamp('20:30', morning);
  const d1 = new Date(sameDayEvening);
  assert.equal(d1.getDate(), 26);
  assert.equal(d1.getHours(), 20);
  assert.equal(d1.getMinutes(), 30);

  const lateNight = new Date(2026, 11, 26, 21, 0, 0, 0).getTime();
  const nextDayEvening = computeNextDailyFireTimestamp('20:30', lateNight);
  const d2 = new Date(nextDayEvening);
  assert.equal(d2.getDate(), 27);
  assert.equal(d2.getHours(), 20);
  assert.equal(d2.getMinutes(), 30);
});

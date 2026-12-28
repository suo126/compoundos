import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  listOfflineOutbox,
  listQuarantinedOutbox,
  replayOutboxItems,
} = await import('../src/lib/offline-outbox.ts');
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

test('P0-05: listOfflineOutbox & listQuarantinedOutbox survive [null] / corrupt localStorage and auto-clean dirty keys', async () => {
  const origWindow = globalThis.window;
  const store = new Map([
    ['compoundos_offline_outbox_v1', '[null, {"id": 123}, "bad"]'],
    ['compoundos_offline_outbox_failed_v1', '[null]'],
  ]);
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };

  try {
    const outbox = await listOfflineOutbox();
    assert.deepEqual(outbox, []);
    assert.equal(
      store.has('compoundos_offline_outbox_v1'),
      false,
      'Corrupted [null] outbox key should be automatically cleaned',
    );

    const quarantined = listQuarantinedOutbox();
    assert.deepEqual(quarantined, []);
    assert.equal(
      store.has('compoundos_offline_outbox_failed_v1'),
      false,
      'Corrupted [null] quarantine key should be automatically cleaned',
    );

    // Mixed valid + null entry keeps valid entry and strips null
    store.set(
      'compoundos_offline_outbox_v1',
      JSON.stringify([
        null,
        {
          id: 'valid-1',
          idempotencyKey: 'key-1',
          url: '/api/checkout',
          method: 'POST',
          body: { title: 'Keep me' },
          label: 'Keep me',
          createdAt: 1000,
          attempts: 0,
        },
      ]),
    );
    const mixed = await listOfflineOutbox();
    assert.equal(mixed.length, 1);
    assert.equal(mixed[0].id, 'valid-1');
    assert.equal(JSON.parse(store.get('compoundos_offline_outbox_v1')).length, 1);
  } finally {
    if (origWindow === undefined) delete globalThis.window;
    else globalThis.window = origWindow;
  }
});

import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  computeFsrsSchedule,
  computeRetrievability,
  migrateLegacyStageToFsrs,
} = await import('../src/lib/fsrs.ts');

test('computeRetrievability hits ~0.90 when elapsed == stability and decays smoothly', () => {
  const atStability = computeRetrievability(10, 10);
  assert.ok(atStability >= 0.89 && atStability <= 0.91, `expected ~0.90, got ${atStability}`);
  assert.equal(computeRetrievability(0, 10), 1);
  assert.ok(computeRetrievability(30, 10) < atStability);
});

test('computeFsrsSchedule scales long-term mastery past 30d up to 180d and rewards overdue recalls', () => {
  const s4 = migrateLegacyStageToFsrs(4, '2026-12-01');
  const nextMastery = computeFsrsSchedule({
    rating: 'remembered',
    currentStage: 4,
    today: '2026-12-31',
    prevState: s4,
  });
  assert.equal(nextMastery.newStage, 5);
  assert.ok(nextMastery.intervalDays > 30 && nextMastery.intervalDays <= 180);

  // Overdue successful recall gets larger stability boost than on-time recall
  const onTime = computeFsrsSchedule({
    rating: 'remembered',
    currentStage: 4,
    today: '2026-12-31', // 30 days elapsed
    prevState: s4,
  });
  const overdue = computeFsrsSchedule({
    rating: 'remembered',
    currentStage: 4,
    today: '2027-01-30', // 60 days elapsed (2x overdue)
    prevState: s4,
  });
  assert.ok(overdue.state.stability_days > onTime.state.stability_days);
});

test('computeFsrsSchedule increases difficulty & lapses on forgot and stays conservative on hard', () => {
  const initial = migrateLegacyStageToFsrs(2, '2026-12-10');
  const lapsed = computeFsrsSchedule({
    rating: 'forgot',
    currentStage: 2,
    today: '2026-12-20',
    prevState: initial,
  });
  assert.equal(lapsed.newStage, 0);
  assert.equal(lapsed.intervalDays, 1);
  assert.equal(lapsed.state.lapses, 1);
  assert.ok(lapsed.state.difficulty > initial.difficulty);

  const hard = computeFsrsSchedule({
    rating: 'hard',
    currentStage: 2,
    today: '2026-12-20',
    prevState: initial,
  });
  assert.equal(hard.newStage, 2);
  assert.ok(hard.state.difficulty > initial.difficulty);
  assert.ok(hard.intervalDays >= 7 && hard.intervalDays <= 12);
});

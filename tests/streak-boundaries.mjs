import assert from 'node:assert/strict';
import { updateDailyStreak } from '../server/rooms.mjs';

function profile(lastActivityDate, currentStreak = 0, highestStreak = 0) {
  return { lastActivityDate, currentStreak, highestStreak };
}

function verify(name, input, instant, expected) {
  updateDailyStreak(input, new Date(instant));
  assert.deepEqual(
    { lastActivityDate: input.lastActivityDate, currentStreak: input.currentStreak, highestStreak: input.highestStreak },
    expected,
    name
  );
  console.log(`✓ ${name}`);
}

verify('first UTC activity starts a streak', profile(undefined), '2026-11-29T23:59:59.999Z', {
  lastActivityDate: '2026-11-29', currentStreak: 1, highestStreak: 1,
});
verify('activity across UTC midnight continues the streak', profile('2026-11-29', 4, 4), '2026-11-30T00:00:00.001Z', {
  lastActivityDate: '2026-11-30', currentStreak: 5, highestStreak: 5,
});
verify('duplicate same-day activity is idempotent', profile('2026-11-30', 5, 5), '2026-11-30T23:59:59.999Z', {
  lastActivityDate: '2026-11-30', currentStreak: 5, highestStreak: 5,
});
verify('a missed UTC day resets the current streak only', profile('2026-11-28', 7, 9), '2026-11-30T12:00:00.000Z', {
  lastActivityDate: '2026-11-30', currentStreak: 1, highestStreak: 9,
});
verify('timezone offsets use the single intended UTC calendar', profile('2026-03-08', 2, 2), '2026-03-09T00:30:00.000Z', {
  lastActivityDate: '2026-03-09', currentStreak: 3, highestStreak: 3,
});
console.log('Streak boundary tests passed: 5 checks.');

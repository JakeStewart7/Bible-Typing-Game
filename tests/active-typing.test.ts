import { ActiveTypingTracker, TYPING_IDLE_THRESHOLD_MS } from '../src/game/active-typing.ts';
import { equal, test } from './harness.ts';

test('active typing excludes idle gaps and counts pauses on resume', () => {
  const tracker = new ActiveTypingTracker();
  tracker.recordInput(1000);
  tracker.recordInput(1500);
  equal(tracker.snapshot(2000), {
    activeMs: 1000,
    pauses: 0,
    idle: false
  });
  equal(tracker.snapshot(1500 + TYPING_IDLE_THRESHOLD_MS + 1), {
    activeMs: 500,
    pauses: 1,
    idle: true
  });
  tracker.recordInput(5000);
  tracker.recordInput(5400);
  equal(tracker.snapshot(5400), {
    activeMs: 900,
    pauses: 1,
    idle: false
  });
});

test('active typing can suspend for chapter loading without counting a pause', () => {
  const tracker = new ActiveTypingTracker();
  tracker.recordInput(1000);
  tracker.recordInput(1200);
  tracker.suspend();
  tracker.recordInput(10_000);
  equal(tracker.snapshot(10_000), {
    activeMs: 200,
    pauses: 0,
    idle: false
  });
});

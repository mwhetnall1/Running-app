'use strict';
/* Cycling goal: riding time against a target. Progress only, so it must never touch plans or predictions. */
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js'), C = require('../js/checks.js');
const T = '2026-06-24';                                                    // a Wednesday
let id = 0; const ride = (date, min, o) => ({ id: 'r' + id++, sport: 'bike', type: 'easy', date, dur: min * 60, dist: 0, rpe: 3, ...o });
const goal = o => ({ week: 120, since: '2026-06-01', ...o });

test('this week counts every ride from Monday to today, and nothing else', () => {
  const acts = [ride('2026-06-21', 90), ride('2026-06-22', 40), ride('2026-06-24', 30), ride('2026-06-25', 60), ride('2026-06-23', 50, { sport: 'run', dist: 9000 })];
  const p = E.rideProgress(acts, goal(), T); assert.equal(p.now, 70); assert.equal(p.left, 50);
  assert.equal(p.weeks.length, 12); assert.equal(p.weeks.at(-1).start, '2026-06-22'); assert.equal(p.weeks.at(-1).min, 70); assert.equal(p.weeks.at(-2).min, 90);
});
test('a target is reached to the minute shown, not to the second', () => {
  assert.equal(E.rideProgress([ride(T, 119.6)], goal(), T).left, 0); assert.ok(E.rideProgress([ride(T, 119.4)], goal(), T).left > 0);
});
test('only finished, full weeks since the target was set are judged', () => {
  const acts = [ride('2026-06-03', 130), ride('2026-06-10', 100), ride('2026-06-17', 120), ride('2026-06-23', 200)];
  const a = E.rideProgress(acts, goal(), T); assert.deepEqual([a.met, a.judged], [2, 3]);
  const b = E.rideProgress(acts, goal({ since: '2026-06-03' }), T); assert.deepEqual([b.met, b.judged], [1, 2]);   // set midweek: that week is not judged
  assert.equal(E.rideProgress(acts, goal({ since: T }), T).judged, 0);
});
test('the longest ride counts single rides from the day it was set up to its date', () => {
  const g = goal({ long: 180, longSince: '2026-06-10', by: '2026-06-20' }), at = acts => E.rideProgress(acts, g, T).long;
  assert.equal(at([]).best, 0); assert.equal(at([ride('2026-06-09', 200)]).done, false); assert.equal(at([ride('2026-06-22', 200)]).done, false);
  assert.equal(at([ride('2026-06-12', 100), ride('2026-06-12', 100)]).best, 100);
  const l = at([ride('2026-06-15', 181)]); assert.ok(l.done && l.late); assert.equal(l.date, '2026-06-15');
  assert.equal(E.rideProgress([], goal(), T).long, null);
});
test('a big jump is flagged, a small one is not', () => {
  assert.ok(E.rideJump(180, 60)); assert.ok(E.rideJump(60, 0)); assert.ok(!E.rideJump(45, 0)); assert.ok(!E.rideJump(200, 150)); assert.ok(!E.rideJump(90, 40));
});
test('a saved goal is checked, and profiles without one are still fine', () => {
  assert.equal(C.profile({}), ''); assert.equal(C.profile({ ride: goal() }), ''); assert.equal(C.profile({ ride: goal({ long: 180, longSince: T, by: '2026-09-01' }) }), '');
  for (const bad of [[], 5, {}, goal({ week: 0 }), goal({ week: '120' }), goal({ week: 9999 }), goal({ since: 'x' }), goal({ long: -1 }), goal({ by: '2026-02-31' })]) assert.notEqual(C.profile({ ride: bad }), '', JSON.stringify(bad));
  assert.deepEqual(C.backup(JSON.stringify({ docs: { profile: { ride: goal() } } })).docs.profile.ride, goal());
});
test('rides and a cycling goal leave running and rowing estimates alone', () => {
  const run = [ride('2026-06-10', 25, { sport: 'run', type: 'race', dist: 5000, rpe: 10 })], look = (acts, profile) => { const l = E.outlook({ acts, profile, today: T, entered: 0 }); return JSON.stringify([l.fit, l.week, l.paces, l.splits]); };
  assert.equal(look([...run, ride('2026-06-20', 60, { type: 'race', dist: 40000, rpe: 10 })], { ride: goal() }), look(run, {}));
});

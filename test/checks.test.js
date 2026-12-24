'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js'), H = require('../js/health.js'), C = require('../js/checks.js'), I = require('../js/importers.js');
const T = '2026-06-22', act = (o = {}) => ({ id: 'x1', at: 1, sport: 'run', date: T, type: 'easy', dist: 8000, dur: 2700, ...o });
const plan = goal => ({ goal, date: '2026-09-20', target: null, days: [1, 3, 5, 6], longDay: 6, cross: '', vol: 30, style: 'balanced', created: T, ...E.buildPlan({ goal, date: '2026-09-20', days: [1, 3, 5, 6], longDay: 6, vol: 30, longest: 10, today: T, cross: 'bike' }) });
const inj = { id: 'h1', kind: 'injury', what: 'knee', nature: 'soft', side: '', name: '', notes: '', start: T, cleared: false, checks: [{ date: T, during: 3, morning: 2, worse: false, flag: false }] };
const file = docs => JSON.stringify({ app: 'lane-one', version: 1, docs });

test('every plan the engine makes passes, in every goal, style and length', () => {
  for (const goal of Object.keys(E.GOALS)) for (const style of ['balanced', 'polarised', 'threshold']) for (const wk of [1, 2, 6, 14, 30]) for (const days of [[1, 6], [0, 2, 4, 6], [0, 1, 2, 3, 4, 5, 6]]) for (const vol of [0, 30, 90]) for (const cross of ['', 'bike'])
    assert.equal(C.plan({ goal, date: E.addDays(T, wk * 7), target: null, days, longDay: 6, cross, vol, ...E.buildPlan({ goal, style, date: E.addDays(T, wk * 7), days, longDay: 6, vol, longest: 0, cross, today: T }) }), '');
});
test('good records pass and each kind of damage is named', () => {
  assert.equal(C.activity(act()), ''); assert.equal(C.health(inj), ''); assert.equal(C.profile({}), ''); assert.equal(C.plan(plan('half')), '');
  for (const bad of [{ dur: 0 }, { dur: -5 }, { dur: '2700' }, { dur: null }, { dist: -1 }, { dist: 'far' }, { date: '2026-02-30' }, { date: null }, { sport: 'golf' }, { type: undefined }, { hr: -3 }, { hr: {} }, { notes: 5 }, { rpe: 'x' }, { id: undefined }, { src: 1 }]) assert.ok(C.activity(act(bad)), JSON.stringify(bad));
  for (const bad of [{ kind: 'x' }, { kind: 'constructor' }, { what: 'toString' }, { start: 'soon' }, { end: '2020-01-01' }, { checks: {} }, { checks: [null] }, { checks: [{ date: T, during: 50 }] }, { nature: 'x' }]) assert.ok(C.health({ ...inj, ...bad }), JSON.stringify(bad));
  for (const bad of [[], 'x', { age: -4 }, { maxHr: '188' }, { units: 'leagues' }, { bench: { run: { dist: 5000 } } }]) assert.ok(C.profile(bad), JSON.stringify(bad));
  const p = plan('half');
  for (const bad of [{ goal: 'x' }, { goal: 'toString' }, { date: 1 }, { target: -1 }, { days: null }, { weeks: [] }, { weeks: [{}] }, { sessions: null }, { sessions: [] }]) assert.ok(C.plan({ ...p, ...bad }), JSON.stringify(bad));
  for (const bad of [{ steps: [] }, { steps: undefined }, { steps: [{ z: 'easy', label: 'x' }] }, { date: 'x' }, { title: 4 }, { dur: -1 }, { sport: null }]) assert.match(C.plan({ ...p, sessions: [p.sessions[0], { ...p.sessions[1], ...bad }] }), /^session 2 of 2 /);
});
test('a backup is accepted whole, or rejected with the reason', () => {
  const good = { plan: plan('row2k'), profile: { age: 40 }, 'a-x1': act(), 'h-h1': inj, tour: { version: 1 } };
  assert.deepEqual(C.backup(file(good)), { docs: good, fast: [] });
  const why = (docs, re) => assert.throws(() => C.backup(file({ ...good, ...docs })), re);
  why({ 'a-x1': act({ dur: -1 }) }, /Run on 22 Jun 2026: its time is missing, zero or negative/); why({ 'a-x2': act() }, /ID does not match/); why({ plan: null }, /Plan: it is not a plan/);
  why({ plan: { ...good.plan, target: 200 } }, /faster than the world record/); why({ profile: { bench: { run: { dist: 5000, dur: 300 } } } }, /faster than the world record/);
  assert.throws(() => C.backup('{"docs":'), /damaged or incomplete/); assert.throws(() => C.backup('[]'), /not a Tuned backup/); assert.throws(() => C.backup('{"docs":{}}'), /empty/); assert.throws(() => C.backup('null'), /not a Tuned/);
  const r = C.backup(file({ ...good, 'a-x2': act({ id: 'x2', dist: 50000 }) })); assert.equal(r.fast.length, 1); assert.ok(!r.docs['a-x2'] && r.docs['a-x1']);
});
test('world-record limits in every sport, and targets that are too slow', () => {
  for (const [s, d, t] of [['run', 5000, 750], ['run', 100, 9.4], ['run', 42195, 7100], ['row', 2000, 310], ['swim', 100, 44], ['bike', 40000, 2400], ['other', 40000, 2400]]) assert.ok(C.tooFast(s, d, t), s + d);
  for (const [s, d, t] of [['run', 5000, 756], ['run', 400, 43.1], ['run', 42195, 7236], ['row', 2000, 335.8], ['row', 500, 70.5], ['swim', 100, 47], ['bike', 40000, 2700], ['other', 0, 3600], ['run', 1000, 300]]) assert.ok(!C.tooFast(s, d, t), s + d);
  assert.ok(C.tooSlow('run', 5000, 25 * 3600)); assert.ok(!C.tooSlow('run', 5000, 3600)); assert.ok(!C.tooSlow('run', 42195, 8 * 3600)); assert.ok(C.tooSlow('row', 2000, 1800)); assert.ok(!C.tooSlow('row', 2000, 720));
});
test('an edited import is still recognised', () => {
  const orig = { sport: 'run', date: '2026-06-03', start: 1e12, dist: 8000, dur: 2500 }, edited = { ...orig, sport: 'other', date: '2026-06-05', dist: 5000, dur: 4000, src: orig };
  assert.ok(I.isDuplicate(orig, edited)); assert.ok(!I.isDuplicate({ ...orig, start: 1e12 + 9e6 }, edited));
  const { start, ...noStart } = orig; assert.ok(I.isDuplicate(noStart, { ...edited, start: undefined, src: noStart })); assert.ok(I.isDuplicate(noStart, edited));
});

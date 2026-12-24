'use strict';
/* Tune-up races, strength sessions and interval repeats. */
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js'), C = require('../js/checks.js');
const T = '2026-06-22', DEM = ['hard', 'threshold', 'steady', 'long', 'race'];
const each = fn => { for (const goal of Object.keys(E.GOALS)) for (const days of [[1, 5], [1, 3, 6], [1, 3, 5, 6], [0, 1, 3, 4, 6], [0, 1, 2, 3, 4, 5, 6]]) for (const style of ['balanced', 'polarised', 'threshold']) for (const k of [0, 0.5, 1.5]) {
  const run = E.GOALS[goal].sport === 'run', o = { goal, style, days, longDay: 6, date: '2026-10-11', vol: k * (run ? 40 : 220), longest: k * (run ? 14 : 60) };
  fn({ ...o, created: T, target: null, cross: '', ...E.buildPlan({ ...o, today: T }) }, `${goal} ${days} ${style} ${k}`, run);
} };
test('a tune-up race takes its day, keeps the days around it easy, and taking it out restores the plan exactly', () => each((p, id, run) => {
  for (const [dist, name, after] of E.TUNES[run ? 'run' : 'row']) for (const date of ['2026-08-02', '2026-08-12', '2026-09-05']) {
    assert.equal(E.tuneProblem(p, date, dist, T), '', id + name);
    const q = E.addTune(p, date, dist), t = q.sessions.find(s => s.tune); assert.equal(C.plan(q), '', id); assert.equal(q.sessions.filter(s => s.date === date).length, 1);
    for (const s of q.sessions) if (!s.tune && !s.race && s.date >= E.addDays(date, -2) && s.date <= E.addDays(date, after)) assert.ok(!DEM.includes(s.kind) && s.dur > 0, `${id} ${name} ${s.date} ${s.title}`);
    for (const s of p.sessions) if (s.date < E.addDays(date, -2) || s.date > E.addDays(date, after)) assert.ok(q.sessions.includes(s), id);
    const back = E.removeTune(q, t.id, T); assert.deepEqual([...back.sessions].sort((a, b) => a.id < b.id ? -1 : 1), [...p.sessions].sort((a, b) => a.id < b.id ? -1 : 1), id);
  }
  assert.match(E.tuneProblem(p, '2026-10-08', E.TUNES[run ? 'run' : 'row'][0][0], T), /Leave at least 7 days/); assert.match(E.tuneProblem(p, T, 5000, T), /tomorrow/);
  const one = E.addTune(p, '2026-08-02', 5000); assert.match(E.tuneProblem(one, '2026-08-05', 5000, T), /within a week/); assert.match(E.tuneProblem(one, '2026-08-02', 5000, T), /that day/);
}));
test('strength never sits before a hard, long or race day, in the last week, or more often than asked', () => each((p, id) => {
  for (const strength of [1, 2]) for (const tune of [0, 1]) {
    const base = tune ? E.addTune(p, '2026-08-09', E.GOALS[p.goal].sport === 'run' ? 10000 : 2000) : p, q = E.placeStrength({ ...base, strength }, T), st = q.sessions.filter(s => s.strength); assert.equal(C.plan(q), '', id);
    for (const s of st) {
      const next = q.sessions.filter(x => !x.strength && x.date === E.addDays(s.date, 1)), same = q.sessions.filter(x => !x.strength && x.date === s.date);
      assert.ok(!next.some(x => DEM.includes(x.kind)) && !same.some(x => ['long', 'race'].includes(x.kind)), `${id} ${s.date}`); assert.ok(E.diffDays(s.date, p.date) > 7 && p.days.includes(E.dow(s.date)));
    }
    for (const w of p.weeks) { const n = st.filter(s => E.monday(s.date) === w.start); assert.ok(n.length <= strength); if (n.length === 2) assert.ok(E.diffDays(n[0].date, n[1].date) >= 2); }
    assert.ok(st.length > (p.days.length > 2 ? p.weeks.length * 0.5 : -1), `${id} ${st.length}`);
    assert.deepEqual(E.placeStrength(q, T).sessions, q.sessions, 'placing again changes nothing'); assert.equal(E.placeStrength({ ...q, strength: 0 }, T).sessions.length, base.sessions.length);
  }
}));
test('strength is only matched by a strength entry, and a tune-up race by a race of its length', () => {
  const p = { goal: 'run10k', date: '2026-10-11', days: [1, 3, 5, 6], ...E.buildPlan({ goal: 'run10k', date: '2026-10-11', days: [1, 3, 5, 6], longDay: 6, vol: 30, longest: 10, today: T }) }, q = E.placeStrength({ ...p, strength: 1 }, T), s = q.sessions.find(x => x.strength), a = { id: 'a', sport: 'other', date: s.date, type: 'easy', dist: 0, dur: 1500 };
  assert.ok(!E.matchPlan(q.sessions, [a])[s.id]); assert.ok(E.matchPlan(q.sessions, [{ ...a, notes: 'Gym' }])[s.id]); assert.ok(E.matchPlan(q.sessions, [{ ...a, planId: s.id }])[s.id]);
  const r = E.addTune(p, '2026-08-02', 5000), t = r.sessions.find(x => x.tune), run = { id: 'b', sport: 'run', date: t.date, type: 'race', rpe: 10, dist: 5000, dur: 1400 };
  assert.ok(E.matchPlan(r.sessions, [run])[t.id]); assert.ok(!E.matchPlan(r.sessions, [{ ...run, dist: 8000, dur: 2400, type: 'easy' }])[t.id]);
});
test('repeats: average, evenness, drift and target', () => {
  const s = (vals, target) => E.repStats({ d: 1000, vals, target });
  assert.equal(s([225, 226, 224, 225]).even, 'Very even'); assert.equal(s([225, 226, 224, 225]).avg, 225); assert.equal(s([210, 240, 215, 250]).even, 'Uneven');
  assert.match(s([220, 228, 236]).trend, /slowed/); assert.match(s([236, 228, 220]).trend, /faster/); assert.equal(s([0, 0]), null); assert.equal(s([225, 0, 225]).n, 2);
  assert.equal(s([225], [220, 230]).against.word, 'on'); assert.equal(s([210], [220, 230]).against.word, 'faster'); assert.equal(s([240], [220, 230]).against.by, 10); assert.equal(s([225]).against, null);
});

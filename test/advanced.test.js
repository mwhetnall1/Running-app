'use strict';
/* Options for experienced athletes, session swaps and edits. */
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js'), C = require('../js/checks.js');
const T = '2026-06-22', full = p => p.weeks.filter(w => !w.cut && !['taper', 'race'].includes(w.phase)).slice(1);
const mk = o => { const x = { longDay: 6, date: '2026-10-25', style: 'balanced', ...o }; return { ...x, created: T, target: null, cross: '', ...E.buildPlan({ ...x, today: T }) }; };
const D6 = [0, 1, 2, 3, 5, 6], D7 = [0, 1, 2, 3, 4, 5, 6];
test('a strong athlete keeps their volume outside lighter weeks and the taper', () => {
  for (const [goal, days, vol, longest, fit] of [['run5k', D6, 90, 20, 65], ['run10k', D6, 95, 24, 62], ['marathon', D6, 120, 32, 65], ['marathon', D7, 120, 32, 65]]) for (const style of ['balanced', 'polarised', 'threshold']) {
    const p = mk({ goal, days, vol, longest, fit, style }), run = p.sessions.filter(s => s.sport === 'run' && !s.race);
    for (const w of full(p)) assert.ok(w.vol >= vol * 0.92, `${goal} ${style} week ${w.n}: ${w.vol} of ${vol}`);
    assert.ok(full(p).reduce((t, w) => t + w.vol, 0) / full(p).length >= vol * 0.97, goal + style);
    for (const s of run) { const past = Math.max(longest, ...run.filter(x => x.date < s.date && x.date >= E.addDays(s.date, -30)).map(x => x.dist / 1000)); assert.ok(s.dist / 1000 <= past * 1.1 + 0.6, `${goal} ${s.title} ${s.dist}`); }
  }
});
test('own ceilings are respected, growth stays gradual, and second sessions land only on chosen days', () => {
  for (const goal of Object.keys(E.GOALS)) for (const days of [[1, 3, 5, 6], D6, D7]) for (const style of ['balanced', 'polarised', 'threshold']) {
    const run = E.GOALS[goal].sport === 'run', vol = run ? 60 : 300, o = { goal, days, style, vol, longest: run ? 20 : 70, peakVol: vol * 1.3, maxLong: run ? 22 : 75, doubles: [1, 3] }, p = mk(o), id = `${goal} ${days} ${style}`;
    assert.equal(C.plan(p), '', id); let last = vol;
    for (const w of p.weeks) { assert.ok(w.vol <= vol * 1.3 * 1.06 + 2, `${id} ${w.vol}`); if (!w.cut && !['taper', 'race'].includes(w.phase)) { assert.ok(w.vol <= Math.max(last, vol) * 1.16 + 2, `${id} wk ${w.n} ${last} ${w.vol}`); last = w.vol; } }
    for (const s of p.sessions) { if (s.kind === 'long') assert.ok((run ? s.dist / 1000 : s.dur / 60) <= o.maxLong + 0.01, id); if (s.second) { assert.ok([1, 3].includes(E.dow(s.date)) && s.kind === 'easy', id); assert.equal(p.sessions.filter(x => x.date === s.date).length, 2); } }
    const dem = p.sessions.filter(s => ['hard', 'threshold', 'steady', 'long'].includes(s.kind)).map(s => s.date); for (let i = 1; i < dem.length; i++) assert.ok(E.diffDays(dem[i - 1], dem[i]) >= 2, id);
  }
});
test('marathon long runs vary once at their longest, and the last one before the taper is full length', () => {
  const p = mk({ goal: 'marathon', days: D7, vol: 90, longest: 32, fit: 60 }), l = full(p).map(w => p.sessions.find(s => s.wk === w.n && s.kind === 'long').dist / 1000);
  assert.ok(l.filter(x => x >= 31).length <= l.length / 2, l.join()); assert.equal(l.at(-1), 32); for (let i = 2; i < l.length; i++) assert.ok(!(l[i] >= 31 && l[i - 1] >= 31 && l[i - 2] >= 31), l.join());
});
test('swaps are the same type and stay inside the safe length; edited steps get the right type', () => {
  for (const goal of Object.keys(E.GOALS)) { const run = E.GOALS[goal].sport === 'run', p = mk({ goal, days: [1, 3, 5, 6], vol: run ? 40 : 220, longest: run ? 14 : 60 });
    for (const s of p.sessions.filter(s => ['hard', 'threshold', 'steady'].includes(s.kind) && !s.test).slice(0, 8)) { const l = E.swaps(s, { goal, vol: run ? 40 : 220, fit: null, longest: run ? 14 : 60 }); if (!run) assert.ok(l.length, s.title); for (const q of l) { assert.equal(q.kind, s.kind); assert.notEqual(q.title, s.title); assert.ok(q.dur > 0 && q.steps.length >= 3); assert.equal(C.plan({ ...p, sessions: [{ ...s, ...q }] }), ''); } } }
  assert.equal(E.kindOf([{ z: 'easy' }, { z: 'interval' }], 'run10k'), 'hard'); assert.equal(E.kindOf([{ z: 'easy' }, { z: 'race' }], 'marathon'), 'steady'); assert.equal(E.kindOf([{ z: 'easy' }], 'half', true), 'long'); assert.equal(E.kindOf([{ z: 'ut2' }], 'row2k'), 'easy');
});
test('own heart-rate zones come first', () => { assert.deepEqual(E.hrRange({ age: 40, zones: { hr: { easy: [120, 140] } } }, 'easy'), [120, 140]); assert.ok(E.hrRange({ age: 40, zones: { hr: { easy: [120, 140] } } }, 'hard')[0] > 150); });

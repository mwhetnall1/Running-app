'use strict';
/* Weekly check-in: three made-up people, and limits that must hold for every plan. */
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js');
const T = '2026-06-22', fine = { sleep: 0, sore: 0, mood: 0 }, base = { sport: 'run', done: 4, due: 4, easyRpe: 3, ...fine, eased: false, next: 'normal', recent: 40, planned: 40 };
const ask = x => E.weekAdvice({ ...base, ...x }).change;
test('one who does everything, one who misses half, one who finds easy runs hard', () => {
  assert.equal(ask({}), 'progress'); assert.equal(ask({ done: 2 }), 'ease');
  assert.equal(ask({ easyRpe: 6 }), 'keep'); assert.equal(ask({ easyRpe: 6, sleep: 2 }), 'ease'); assert.equal(ask({ easyRpe: 6, sleep: 1 }), 'keep');
});
test('it never adds on top of growth already planned, a lighter week, a taper, or a health problem', () => {
  assert.equal(ask({ planned: 42.5 }), 'keep'); for (const next of ['lighter', 'taper']) { assert.equal(ask({ next }), 'keep'); assert.equal(ask({ next, done: 1, sleep: 2, sore: 2 }), 'keep'); }
  assert.equal(ask({ eased: true }), 'keep'); assert.equal(ask({ sore: 1 }), 'keep'); assert.equal(ask({ done: 1, due: 1 }), 'keep');
  for (const x of [{}, { done: 2 }, { sleep: 2, mood: 2 }, { sleep: 2 }]) assert.match(E.weekAdvice({ ...base, ...x }).why, /^[A-Z].*\.$/);
});
test('changes stay inside the weekly and long-session limits, touch only that week, and keep sessions valid', () => {
  for (const goal of Object.keys(E.GOALS)) for (const style of ['balanced', 'polarised', 'threshold']) for (const days of [[1, 5], [1, 3, 6], [0, 1, 3, 5, 6], [0, 1, 2, 3, 4, 5, 6]]) for (const k of [0, 0.4, 1, 2]) {
    const sport = E.GOALS[goal].sport, run = sport === 'run', vol = k * (run ? 45 : 240), p = E.buildPlan({ goal, style, date: '2026-10-11', days, longDay: 6, vol, longest: vol / 3, today: T }), size = s => run ? s.dist / 1000 : s.dur / 60;
    for (const wk of [2, 6, 9]) {
      const from = E.addDays(T, 7 * wk), to = E.addDays(from, 6), inn = l => l.filter(s => s.date >= from && s.date <= to && s.sport === sport && !s.race), sum = l => inn(l).reduce((t, s) => t + size(s), 0), planned = sum(p.sessions), id = `${goal} ${style} ${days} ${k} ${wk}`;
      const recent = planned * 1.02, longest = Math.max(...inn(p.sessions).map(size));
      for (const change of ['ease', 'progress', 'keep']) {
        const out = E.adjustWeek(p.sessions, from, to, change, { sport, recent, longest });
        out.forEach((s, i) => { const o = p.sessions[i]; if (s === o) return; assert.ok(s.date >= from && s.date <= to, id); assert.equal(s.adj, change); assert.ok(size(s) > 0 && s.dur > 0 && s.steps.every(x => (x.d || x.t) > 0 && (!x.n || x.n >= 2)), id + s.title); assert.equal(s.kind, o.kind); if (change === 'progress') assert.ok(size(s) <= E.nextLongest(longest, sport) + 1e-6, id); });
        if (change === 'progress') assert.ok(sum(out) <= Math.max(planned, E.weekLimit(recent, sport)) + 1e-6 && sum(out) >= planned, `${id} ${planned} ${sum(out)}`);
        if (change === 'ease') assert.ok(sum(out) <= planned && sum(out) > planned * 0.55, `${id} ${planned} ${sum(out)}`);
        assert.deepEqual(E.adjustWeek(out, from, to, change, { sport, recent, longest }).map(size), change === 'progress' ? E.adjustWeek(out, from, to, change, { sport, recent, longest }).map(size) : out.map(size));
      }
    }
  }
});

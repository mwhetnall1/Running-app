'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js');
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ''} got ${a}, expected ${b} +/- ${tol}`);

test('VDOT 50 matches the published Daniels tables', () => {
  near(E.vdot(5000, 19 * 60 + 57), 50, 0.2);
  near(E.timeForVdot(50, 10000), 41 * 60 + 21, 6);
  near(E.timeForVdot(50, 21097.5), 91 * 60 + 35, 12);
  near(E.timeForVdot(50, 42195), 3 * 3600 + 10 * 60 + 49, 25);
  const p = E.runPaces(50, 80);
  near(p.threshold, 255, 2); near(p.interval, 235, 2); near(p.rep, 217, 3);
  assert.ok(p.easy[0] > p.easy[1] && p.easy[1] > p.marathon);
});
test('marathon prediction is more cautious on low mileage', () => {
  assert.ok(E.predictRun(45, 42195, 30) > E.predictRun(45, 42195, 80) * 1.08);
  assert.equal(E.predictRun(45, 10000, 30), E.predictRun(45, 10000, 80));
});
test('rowing matches the Concept2 calculator and Paul\'s law', () => {
  near(E.splitToWatts(120), 202.5, 0.1); near(E.splitToWatts(105), 302.3, 0.2);
  near(E.wattsToSplit(202.5), 120, 0.05);
  near(E.paulSplit(105, 2000, 4000), 110, 1e-9);
  near(E.row2kSplit(5000, E.predictRow(105, 5000)), 105, 1e-9);
});
test('load is 100 for an hour at threshold, by heart rate or RPE', () => {
  const p = { maxHr: 190, restHr: 50 };
  near(E.load({ dur: 3600, hr: 169 }, p), 100, 0.5); near(E.load({ dur: 3600, rpe: 7 }, p), 100, 0.01);
});
test('fitness uses the best effort and flags training-only estimates', () => {
  const t = '2026-06-01', easy = { sport: 'run', date: '2026-05-20', dist: 8000, dur: 2800, type: 'easy' };
  assert.equal(E.estimateFitness([easy], {}, 'run', t).floor, true);
  const f = E.estimateFitness([easy, { sport: 'run', date: '2026-05-25', dist: 5000, dur: 1197, type: 'race' }], {}, 'run', t);
  near(f.value, 50, 0.2); assert.equal(f.floor, false);
  assert.equal(E.estimateFitness([], {}, 'run', t), null);
});

/* Every goal x day pattern x start volume x length must obey the training rules. */
test('all generated plans obey the safety rules', () => {
  const patterns = [[1, 6], [1, 3, 6], [1, 3, 5, 6], [0, 2, 3, 5, 6], [0, 1, 2, 4, 5, 6], [0, 1, 2, 3, 4, 5, 6]];
  let n = 0;
  for (const goal of Object.keys(E.GOALS)) for (const days of patterns) for (const level of [0, 0.4, 1]) for (const len of [7, 24, 45, 87, 130, 250]) for (const today of ['2026-03-02', '2026-03-05', '2026-03-08']) for (const fit of [28, 52]) {
    const g = E.GOALS[goal], run = g.sport === 'run', vol = g.cap * level * 0.8;
    const longest = vol / days.length * 1.3, date = E.addDays(today, len);
    const plan = E.buildPlan({ goal, date, days, longDay: 6, vol, longest, fit: run ? fit : fit === 28 ? 130 : 100, today, cross: days.length > 4 ? 'bike' : '' });
    const id = `${goal} days=${days} vol=${vol} len=${len} from ${today}`; n++;
    const race = plan.sessions.filter(s => s.race);
    assert.equal(race.length, 1); assert.equal(race[0].date, date);
    const seen = new Set();
    const amount = s => run ? s.dist / 1000 : s.dur / 60;
    const start = Math.max(longest, Math.max(vol, (run ? 3 : 25) * days.length) / days.length);
    const hist = [{ date: today, x: start }];
    for (const s of plan.sessions) {
      assert.ok(s.date >= today && s.date <= date, id);
      assert.ok(!seen.has(s.date), 'one session a day ' + id); seen.add(s.date);
      assert.ok(s.race || days.includes(E.dow(s.date)), id);
      assert.ok(s.dur >= 0 && Number.isFinite(s.dur) && s.steps.every(x => (x.d || x.t) > 0), id + JSON.stringify(s));
      const left = E.diffDays(s.date, date);
      if (!s.race && left <= 2) assert.equal(s.kind, 'easy', id);
      if (s.kind === 'long') {
        const prev = Math.max(...hist.filter(h => E.diffDays(h.date, s.date) <= 30).map(h => h.x), 0);
        if (prev) assert.ok(amount(s) <= Math.max(prev * (run ? 1.1 : 1.15), run ? 3 : 25) + 0.01, `long jump ${prev}->${amount(s)} ${id}`);
        if (run) assert.ok(amount(s) <= g.long + 0.01, id);
        assert.ok(left > 6, id); hist.push({ date: s.date, x: amount(s) });
      }
    }
    // hard and long days never adjacent
    const h = plan.sessions.filter(s => ['hard', 'threshold', 'steady', 'long'].includes(s.kind)).map(s => s.date);
    for (let i = 1; i < h.length; i++) assert.ok(E.diffDays(h[i - 1], h[i]) >= 2, `adjacent hard days ${h[i - 1]} ${h[i]} ${id}`);
  }
  assert.ok(n > 1000);
});
test('a 16-week marathon plan has a sensible shape', () => {
  const p = E.buildPlan({ goal: 'marathon', date: '2026-10-18', days: [1, 2, 4, 5, 6], longDay: 6, vol: 40, longest: 16, fit: 45, today: '2026-06-22' });
  const v = p.weeks.map(w => w.vol), peak = Math.max(...v), long = Math.max(...p.sessions.filter(s => s.kind === 'long').map(s => s.dist));
  assert.ok(peak >= 55 && peak <= 80, 'peak ' + v); assert.ok(long >= 27000 && long <= 32000, 'long ' + long);
  const taper = p.weeks.filter(w => w.phase === 'taper').map(w => w.vol);
  assert.equal(taper.length, 2); assert.ok(taper[1] <= peak * 0.65, 'taper ' + taper);
  assert.ok(p.sessions.some(s => s.test));
});
test('hard running stays near or below 25% of time on full plans', () => {
  for (const goal of Object.keys(E.GOALS)) {
    const run = E.GOALS[goal].sport === 'run';
    const p = E.buildPlan({ goal, date: '2026-09-20', days: [0, 1, 3, 4, 6], longDay: 6, vol: run ? 40 : 240, longest: run ? 14 : 60, fit: run ? 45 : 110, today: '2026-06-22' });
    const easyZ = new Set(['easy', 'ut2', 'xeasy']); let hard = 0, all = 0;
    for (const s of p.sessions) if (!s.race) for (const x of s.steps) {
      const t = (x.n || 1) * (x.t || x.d * (run ? 0.27 : 0.24)); all += t; if (!easyZ.has(x.z)) hard += t;
    }
    assert.ok(hard / all < 0.25, `${goal} ${hard / all}`);
  }
});
test('goal check and matching', () => {
  const race = (sport, dist, dur) => E.outlook({ acts: [{ sport, date: '2026-05-25', dist, dur, type: 'race' }], today: '2026-06-01' });
  const run = race('run', 5000, E.timeForVdot(50, 5000)), row = race('row', 2000, 420), level = (g, t, l) => E.goalCheck(g, t, l, 10).level;
  assert.equal(level('run5k', 1140, run), 'warn'); assert.equal(level('run5k', 1180, run), 'ok'); assert.equal(level('run5k', 900, run), 'bad');
  assert.equal(level('row2k', 415, row), 'ok');
  const s = [{ id: 'a', date: '2026-01-01', sport: 'run' }, { id: 'b', date: '2026-01-02', sport: 'run' }];
  const m = E.matchPlan(s, [{ id: 1, date: '2026-01-02', sport: 'run', dur: 5, planId: 'a' }, { id: 2, date: '2026-01-02', sport: 'run', dur: 5 }]);
  assert.equal(m.a.id, 1); assert.equal(m.b.id, 2);
});

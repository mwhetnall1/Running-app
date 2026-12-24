'use strict';
/* The shared calculation: every prediction, range, target pace and verdict. */
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js');
const T = '2026-12-24', ago = n => E.addDays(T, -n), KM = 42195;
const run = (n, dist, dur, type = 'race') => ({ sport: 'run', date: ago(n), dist, dur, type, ...(type === 'workout' ? { rpe: 9 } : {}) });   // a nearly all-out workout sets a floor
const look = (acts, o = {}) => E.outlook({ acts, today: T, ...o });
const five = (acts, o) => look(acts, o).predict('run', 5000).now;
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ''} got ${a}, expected ${b} +/- ${tol}`);
const weeks = (n, km) => Array.from({ length: n * 7 }, (_, i) => run(i, km / 7 * 1000, km / 7 * 330, 'easy'));

test('10K in 35:00 on 90 km a week gives a 2:41 to 2:42 marathon, logged or from the profile', () => {
  const bench = { run: { dist: 10000, dur: 2100, date: ago(5) } };
  for (const l of [look([run(5, 10000, 2100)], { entered: 90 }), look([], { profile: { bench }, entered: 90 }), look([run(60, 10000, 2100)], { entered: 90 }), look([run(5, 10000, 2100), ...weeks(8, 90)], { entered: 20 })]) {
    const s = l.predict('run', KM).now; assert.ok(s >= 9660 && s < 9780, String(s));
  }
});
test('weekly distance: the higher of log and form until six weeks are logged, then the log', () => {
  assert.deepEqual(E.weeklyRun([], 0, T), { km: 0, from: 'none', full: false });
  assert.equal(E.weeklyRun([run(3, 10000, 2100)], 90, T).km, 90);
  assert.equal(E.weeklyRun([run(100, 10000, 2100)], 90, T).km, 90, 'one old race is not six weeks of log');
  near(E.weeklyRun(weeks(2, 70), 40, T).km, 70, 0.01); assert.equal(E.weeklyRun(weeks(5, 70), 90, T).km, 90);
  const w = E.weeklyRun(weeks(6, 70), 90, T); near(w.km, 70, 0.01); assert.ok(w.full);
});
test('estimate, marathon zone, race pace and race day agree when there is no target', () => {
  for (const entered of [0, 10, 30, 60, 90]) for (const extra of [[], weeks(3, 20), weeks(8, 35)]) {
    const l = look([run(5, 10000, 2400), ...extra], { entered }), p = l.predict('run', KM);
    near(l.racePace('marathon', null), p.now / KM * 1000, 1e-9); near(l.paces.marathon, p.now / KM * 1000, 1e-9);
    assert.equal(l.racePace('marathon', p.now), l.racePace('marathon', null));
  }
});
test('the verdict never contradicts the estimate or its range', () => {
  const rows = [{ sport: 'row', date: ago(9), dist: 2000, dur: 430, type: 'test' }];
  for (const goal of Object.keys(E.GOALS)) for (const type of ['race', 'workout']) for (const entered of [0, 30, 90]) for (const wk of [0, 1, 4, 16]) {
    const g = E.GOALS[goal], l = look([run(9, 5000, 1300, type), ...rows.map(r => ({ ...r, type, rpe: 9 }))], { entered }), p = l.predict(g.sport, g.dist);
    for (let k = 0.8; k < 1.1; k += 0.004) {
      const t = p.now * k, c = E.goalCheck(goal, t, l, wk), id = `${goal} ${k} ${wk}: ${c.text}`;
      if (t >= p.now) assert.match(c.text, /already/, id);
      if (t < p.now * 0.997) assert.doesNotMatch(c.text, /already/, id);
      if (t >= p.lo) assert.notEqual(c.level, 'bad', id);
      if (/inside/.test(c.text)) assert.ok(t >= p.lo, id);
      if (/faster than your likely/.test(c.text)) assert.ok(t < p.lo, id);
      if (type === 'workout') assert.notEqual(c.level, 'bad', id);
    }
  }
  assert.equal(E.goalCheck('marathon', null, look([run(9, 5000, 1300)]), 10), null);
});
test('5K of 20:00 in August and 25:00 last week does not predict 20:00', () => {
  for (const day of ['2026-08-01', '2026-08-20', '2026-08-31']) for (const type of ['race', 'workout'])
    assert.ok(five([{ sport: 'run', date: day, dist: 5000, dur: 1200, type, rpe: 9 }, run(7, 5000, 1500)]) > 1480, day + type);
});
test('a slower race lowers the estimate a little more each day', () => {
  const at = d => E.outlook({ acts: [run(100, 5000, 1200), run(60, 5000, 1260)], today: ago(d) }).predict('run', 5000).now;
  assert.equal(Math.round(at(61)), 1200); assert.ok(at(60) > 1205 && at(60) < 1240, String(at(60)));
  for (let d = 59; d >= 0; d--) assert.ok(at(d) >= at(d + 1) - 1e-6 && at(d) - at(d + 1) < 2, `${d}: ${at(d + 1)} to ${at(d)}`);
  near(at(0), 1260, 12);
});
test('repeats of an old time do not outvote a slower recent race', () => {
  const old = Array.from({ length: 8 }, (_, i) => run(60 + i * 5, 5000, 1200 + i));
  near(five([...old, run(3, 5000, 1300)]), five([old[0], run(3, 5000, 1300)]), 2);
});
test('a newer, faster result counts in full, and easy runs never pull the estimate down', () => {
  near(five([run(60, 5000, 1320), run(3, 5000, 1200)]), 1200, 0.5);
  near(five([run(60, 5000, 1200), ...weeks(6, 50)]), 1200, 0.5);
});
test('no result leaves with a jump: a race or training best fades to what is left', () => {
  for (const type of ['race', 'workout']) {
    const base = [{ sport: 'run', date: '2026-08-01', dist: 5000, dur: 1200, type, rpe: 9 }, ...Array.from({ length: 200 }, (_, i) => ({ sport: 'run', date: E.addDays('2026-07-20', i), dist: 8000, dur: 2560, type: 'workout', rpe: 9 }))];
    let last = null;                                                     // 20:00 to about 26:00 over 30 days is 12 s a day on average, a little more at the end
    for (let d = E.addDays('2026-08-01', 1); d < '2026-12-20'; d = E.addDays(d, 1)) {
      const v = E.outlook({ acts: base.filter(a => a.date <= d), today: d }).predict('run', 5000).now;
      if (last !== null) assert.ok(v - last >= -1e-6 && v - last < 17, `${type} ${d}: ${last} to ${v}`); last = v;
    }
    near(last, E.timeForVdot(E.vdot(8000, 2560), 5000), 0.5);
  }
});
test('best times in the profile need a date and expire', () => {
  const b = date => look([], { profile: { bench: { run: { dist: 5000, dur: 1200, date } } } }).fit.run;
  assert.equal(b(undefined), null); assert.equal(b(ago(120)), null); assert.equal(b(ago(-1)), null); near(b(ago(20)).value, E.vdot(5000, 1200), 1e-9);
  const bench = { run: { dist: 5000, dur: 1500, date: ago(7) } }, log = [run(60, 5000, 1200), run(7, 5000, 1500)];
  near(five(log, { profile: { bench } }), five(log), 1e-6, 'the same race in both places counts once');
});
test('a marathon predicts itself, whatever the mileage', () => {
  for (const entered of [0, 30, 90]) near(look([run(0, KM, 12600)], { entered }).predict('run', KM).now, 12600, 1);
});

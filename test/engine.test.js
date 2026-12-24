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
test('only races, time trials and nearly all-out workouts estimate fitness', () => {
  const t = '2026-06-01', a = (type, rpe, x) => ({ sport: 'run', date: '2026-05-20', dist: 3000, dur: 1500, type, rpe, ...x });
  for (const x of [a('easy', 3), a('long', 4), a('easy'), a('workout', 7), a('workout', 9, { planId: 'p' }), { ...a('easy', 3), sport: 'row', dist: 4000, dur: 1200 }]) assert.equal(E.estimateFitness([x], {}, x.sport, t), null, JSON.stringify(x));
  assert.equal(E.estimateFitness([a('workout', 9)], {}, 'run', t).floor, true);
  const f = E.estimateFitness([a('easy', 3, { dur: 700 }), { sport: 'run', date: '2026-05-25', dist: 5000, dur: 1197, type: 'race' }], {}, 'run', t);
  near(f.value, 50, 0.2); assert.equal(f.floor, false);
  assert.equal(E.estimateFitness([], { bench: { run: { dist: 5000, dur: 1197, date: '2026-05-20' } } }, 'run', t).floor, false);
  assert.equal(E.estimateFitness([], {}, 'run', t), null);
});
test('easy pace comes from the person\'s own easy sessions', () => {
  const t = '2026-06-01', a = (dur, x) => ({ sport: 'run', date: '2026-05-20', dist: 3000, dur, type: 'easy', rpe: 3, ...x });
  near(E.usualEasy([a(1500)], 'run', t), 500, 1e-9); near(E.usualEasy([a(1500), a(1560), a(900, { rpe: 9 }), a(900, { type: 'race' })], 'run', t), 510, 1e-9);
  near(E.usualEasy([{ ...a(1200), sport: 'row', dist: 4000 }], 'row', t), 150, 1e-9);
  assert.equal(E.usualEasy([], 'run', t), null); assert.equal(E.usualEasy([a(1500, { date: '2026-01-01' })], 'run', t), null);
  const p = E.runPaces(E.sizingFit(null, 500, 'run'), 10).easy; assert.ok(p[0] > 500 && p[1] < 500, 'sizing brackets the easy pace');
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
    const start = Math.max(longest || vol / days.length, run ? 3 : 25);
    const hist = [{ date: today, x: start }];
    for (const s of plan.sessions) {
      assert.ok(s.date >= today && s.date <= date, id);
      assert.ok(!seen.has(s.date), 'one session a day ' + id); seen.add(s.date);
      assert.ok(s.race || days.includes(E.dow(s.date)), id);
      assert.ok(s.dur >= 0 && Number.isFinite(s.dur) && s.steps.every(x => (x.d || x.t) > 0), id + JSON.stringify(s));
      const left = E.diffDays(s.date, date);
      if (!s.race && left <= 2) assert.equal(s.kind, 'easy', id);
      if (!s.race && s.sport === g.sport) {                              // every session, hard ones too, keeps to the rule the warnings use
        const prev = Math.max(...hist.filter(h => E.diffDays(h.date, s.date) <= 30).map(h => h.x), 0);
        if (prev) assert.ok(amount(s) <= E.nextLongest(prev, g.sport) + 0.01, `jump ${prev}->${amount(s)} ${s.title} ${s.date} ${id}`);
      }
      if (s.kind === 'long') {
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

/* A beginner: four days a week, ten weeks out. */
const T = '2026-06-22', plan = x => ({ goal: 'run10k', date: E.addDays(T, 76), days: [1, 3, 5, 6], longDay: 6, vol: 3, longest: 3, today: T, ...x });
const longs = p => p.weeks.filter(w => w.phase !== 'taper' && w.phase !== 'race').map(w => { const s = p.sessions.find(s => s.wk === w.n && s.kind === 'long'); return s.dist / 1000 || s.dur / 60; });
test('short long sessions grow every full week, with lighter weeks and the taper kept', () => {
  assert.deepEqual(longs(E.buildPlan(plan())), [3.5, 4, 4.5, 3.5, 5, 5.5, 6, 4.5, 6.5]);
  assert.deepEqual(longs(E.buildPlan(plan({ vol: 0, longest: 0 }))).slice(0, 5), [3, 3.5, 4, 3, 4.5]);
  assert.deepEqual(longs(E.buildPlan(plan({ goal: 'row2k', vol: 30, longest: 15 }))).slice(0, 5), [25, 30, 35, 25, 40]);
  for (const goal of Object.keys(E.GOALS)) for (const days of [[1, 6], [1, 3, 6], [1, 3, 5, 6], [0, 1, 2, 3, 4, 5, 6]]) for (const k of [0, 0.5, 1]) {
    const run = E.GOALS[goal].sport === 'run', longest = k * (run ? 4 : 30), p = E.buildPlan(plan({ goal, days, longest, vol: longest * 1.5 })), l = longs(p);
    for (let i = 1; i < 3; i++) assert.ok(l[i] > l[i - 1] || l[i] >= (run ? 5 : 35), `${goal} ${days} ${longest}: ${l}`);
    assert.ok(l[3] < l[2] && l[4] > l[2] - 0.01, `${goal} ${days} ${longest}: ${l}`);
  }
});
test('the weekly-volume limit does not cut a short long session below what was already done', () => {
  assert.ok(longs(E.buildPlan(plan({ vol: 12, longest: 5 })))[0] >= 5);
});
test('a goal the long session cannot safely reach is reported, with what would work', () => {
  const half = plan({ goal: 'half', date: E.addDays(T, 97) }), c = E.longCheck(half);
  assert.deepEqual([c.peak, c.need, c.shorter], [7.5, 14, 'run10k']); assert.ok(c.later > half.date);
  assert.equal(E.longCheck({ ...half, date: c.later }), null); assert.equal(E.longCheck({ ...half, goal: c.shorter }), null);
  assert.equal(E.longCheck(plan({ goal: 'run5k' })), null);
  assert.equal(E.longCheck(plan({ goal: 'marathon', date: E.addDays(T, 118), vol: 40, longest: 16, fit: 45, days: [1, 2, 4, 5, 6] })), null);
  assert.equal(E.longCheck(plan({ date: E.addDays(T, 3) })), null);      // buildPlan explains this one
  assert.ok(E.longCheck(plan({ goal: 'row5k', vol: 0, longest: 0, date: E.addDays(T, 21) })).later);
});
test('a followed plan never warns against itself; one that was not followed does', () => {
  const warn = (p, acts, today) => E.advice({ plan: p, acts, profile: {}, today }).filter(n => /big jump/.test(n.text));
  const before = { id: 'b', sport: 'run', date: E.addDays(T, -1), dist: 3000, dur: 1500, type: 'easy', rpe: 3 };
  for (const goal of ['run5k', 'run10k', 'half', 'marathon']) for (const style of ['balanced', 'polarised', 'threshold']) for (const days of [[1, 6], [1, 3, 6], [1, 3, 5, 6], [0, 1, 2, 4, 5, 6]]) {
    const o = plan({ goal, style, days }), p = { ...E.buildPlan(o), goal };
    for (let i = 0; i < 76; i++) {
      const today = E.addDays(T, i), done = p.sessions.filter(s => s.date < today).map(s => ({ id: s.id, planId: s.id, sport: 'run', date: s.date, dist: s.dist, dur: s.dur, rpe: 3, type: 'easy' }));
      assert.deepEqual(warn(p, [before, ...done], today), [], `${goal} ${style} ${days} day ${i}`);
    }
    if (days.length > 2) assert.ok(warn(p, [{ ...before, date: E.addDays(T, 20) }], E.addDays(T, 35)).length, `${goal} ${style} ${days} not followed`);
  }
});
test('a beginner\'s first hard session is no longer than their long run', () => {
  for (const goal of Object.keys(E.GOALS)) for (const style of ['balanced', 'polarised', 'threshold']) for (const longest of [0, 1]) {
    const run = E.GOALS[goal].sport === 'run', p = E.buildPlan(plan({ goal, style, vol: longest * (run ? 3 : 25), longest: longest * (run ? 3 : 25) }));
    const s = p.sessions.find(s => ['hard', 'threshold', 'steady'].includes(s.kind)), size = run ? s.dist / 1000 : s.dur / 60;
    assert.ok(size <= (run ? 4 : 35), `${goal} ${style}: ${s.title} ${size}`); assert.ok(s.steps[1].n >= 2 && s.steps[0].z === (run ? 'easy' : 'ut2'));
  }
});
test('an unlikely target offers a realistic and an ambitious time that hold up when used', () => {
  const day = '2026-06-01', look = (sport, dist, dur) => E.outlook({ acts: [{ sport, date: day, dist, dur, type: 'race' }], today: day, entered: 30 });
  const row = E.goalCheck('row2k', 450, look('row', 2000, 520), 11);
  assert.equal(row.level, 'bad'); near(row.options.realistic, 510.7, 0.2); near(row.options.ambitious, 501.9, 0.4);
  for (const goal of Object.keys(E.GOALS)) for (const weeks of [1, 3, 11, 18]) for (const l of E.GOALS[goal].sport === 'run' ? [look('run', 5000, 1920), look('run', 5000, 1197)] : [look('row', 2000, 520), look('row', 2000, 400)]) {
    const last = t => E.goalCheck(goal, t, l, weeks), o = last(E.GOALS[goal].dist * 0.13).options;
    assert.match(last(o.realistic).text, /^Realistic|already/); assert.match(last(o.ambitious).text, /^Ambitious|^Realistic/); assert.ok(o.ambitious <= o.realistic);
  }
  assert.equal(E.goalCheck('run5k', 1180, look('run', 5000, 1197), 10).options, undefined);
});
test('only plans stuck on a flat, short long session are offered a rebuild', () => {
  const p = { goal: 'run10k', ...E.buildPlan(plan()) }, flat = { ...p, sessions: p.sessions.map(s => s.kind === 'long' ? { ...s, dist: 3000 } : s) };
  assert.equal(E.stuckLong(flat, T), 3); assert.equal(E.stuckLong(flat, p.sessions[p.sessions.length - 1].date), 0);
  for (const goal of Object.keys(E.GOALS)) for (const k of [0, 1, 4]) { const run = E.GOALS[goal].sport === 'run', q = { goal, ...E.buildPlan(plan({ goal, vol: k * (run ? 10 : 60), longest: k * (run ? 4 : 20) })) }; for (let i = 0; i < 60; i += 7) assert.equal(E.stuckLong(q, E.addDays(T, i)), 0, `${goal} ${k} ${i}`); }
});
test('gains level off: 25:00 to 18:20 is unlikely however long the plan, and more weeks never make a target less likely', () => {
  const day = '2026-06-01', l = E.outlook({ acts: [{ sport: 'run', date: day, dist: 5000, dur: 1500, type: 'race' }], today: day }), rank = { ok: 0, warn: 1, bad: 2 };
  for (const w of [8, 20, 45, 52]) assert.equal(E.goalCheck('run5k', 1100, l, w).level, 'bad');
  for (let t = 1300; t < 1500; t += 10) for (let w = 1; w < 52; w++) assert.ok(rank[E.goalCheck('run5k', t, l, w + 1).level] <= rank[E.goalCheck('run5k', t, l, w).level], `${t} ${w}`);
  assert.match(E.gainNote('run5k', 12), /judgement/);
});
test('a target with no recent result is flagged, and its pace is never prescribed', () => {
  const l = E.outlook({ acts: [], today: '2026-06-01' });
  for (const g of Object.keys(E.GOALS)) { const c = E.goalCheck(g, E.GOALS[g].dist * 0.18, l, 8); assert.equal(c.level, 'warn'); assert.ok(c.unproven); assert.equal(l.racePace(g, E.GOALS[g].dist * 0.18), null); }
});
test('threshold work counts as moderate and intervals as hard, planned or not', () => {
  const w = rpe => ({ type: 'workout', rpe, dur: 3600 });
  assert.deepEqual(E.intensity(w(7), 'threshold'), [0.6, 0.4, 0]); assert.deepEqual(E.intensity(w(9), 'steady'), [0.6, 0.4, 0]); assert.deepEqual(E.intensity(w(6), 'hard'), [0.6, 0, 0.4]);
  assert.deepEqual(E.intensity(w(7)), [0.6, 0.4, 0]); assert.deepEqual(E.intensity(w(8)), [0.6, 0, 0.4]); assert.deepEqual(E.intensity({ type: 'race', rpe: 10 }), [0.3, 0, 0.7]); assert.deepEqual(E.intensity({ type: 'easy' }), [1, 0, 0]);
  assert.ok(E.balance('threshold', [82, 18, 0]).ok); assert.ok(!E.balance('polarised', [82, 18, 0]).ok); assert.ok(E.balance('polarised', [82, 0, 18]).ok); assert.ok(!E.balance('balanced', [60, 40, 0]).ok);
});
test('import suggestions come from the name, then the pace', () => {
  const a = (notes, x) => ({ sport: 'run', type: 'easy', dist: 5000, dur: 1500, notes, ...x });
  for (const [n, t] of [['Parkrun race', 'race'], ['Cambridge park run', 'race'], ['Head of the river regatta', 'race'], ['Pre-race shakeout', 'easy'], ['Race pace intervals', 'workout'], ['Race week jog', 'easy'], ['5K time trial', 'test'], ['Tempo Tuesday', 'workout'], ['Morning Run', 'easy'], ['Grace and Tracey', 'easy'], ['', 'easy']]) assert.equal(E.guessType(a(n), 300), t, n);
  assert.equal(E.guessType(a('Lunch run', { dur: 1200 }), 300), 'workout'); assert.equal(E.guessType(a('Lunch run', { dur: 1200 }), null), 'easy'); assert.equal(E.guessType({ sport: 'bike', type: 'easy', dist: 30000, dur: 3000 }, 300), 'easy');
  assert.equal(E.usualEasy([{ ...a('x'), date: '2026-06-01', review: true }], 'run', '2026-06-02'), null);
});

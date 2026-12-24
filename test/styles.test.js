'use strict';
/* Training styles: every goal and style, 2 to 7 days, low to high volume, 2 to 30 weeks out. */
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const E = require('../js/engine.js'), H = require('../js/health.js');
const DAYS = [[1, 6], [0, 2], [1, 3, 6], [0, 1, 2], [1, 3, 5, 6], [0, 1, 2, 4], [0, 1, 3, 4, 6], [0, 2, 3, 5, 6], [0, 1, 2, 4, 5, 6], [0, 1, 2, 3, 4, 5, 6]];
const NEW = ['polarised', 'threshold'], HARD = ['hard', 'threshold', 'steady'];
const cases = [];
for (const goal of Object.keys(E.GOALS)) for (const days of DAYS) for (const level of [0, 0.2, 0.5, 1]) for (const wk of [2, 3, 5, 8, 12, 18, 24, 30]) {
  const j = cases.length, g = E.GOALS[goal], run = g.sport === 'run', vol = g.cap * level, today = E.addDays('2026-06-22', j % 7);
  cases.push({ goal, days, vol, today, date: E.addDays(today, wk * 7 + j % 5), longDay: days[days.length - 1], longest: vol / days.length * 1.3, fit: run ? [28, 40, 55][j % 3] : [135, 115, 98][j % 3], cross: ['', 'bike', run ? 'row' : 'run'][j % 3] });
}
const name = (o, st) => `${o.goal} ${st} days=${o.days} vol=${o.vol} ${o.today} to ${o.date}`;
const each = fn => { for (const o of cases) { const base = E.buildPlan(o); for (const st of NEW) fn(E.buildPlan({ ...o, style: st }), base, o, st, name(o, st)); } };
const early = w => w.phase !== 'taper' && w.phase !== 'race';

const twoDay = o => o.days.length === 2;
const starter = o => o.vol < (E.GOALS[o.goal].sport === 'run' ? 12 : 60);
/* Ids differ in every plan by design, so compare with the numbering used when the fingerprint below was taken. */
const plain = p => JSON.stringify({ ...p, sessions: p.sessions.map((s, i) => ({ ...s, id: s.race ? `race-${s.date}` : `${s.date}-${i}` })) });
/* Runners and rowers with enough behind them that no session was ever beyond the safe limit, and whose first long day is still to come.
   Marathon plans are left out: they now vary the longest run on purpose. So are the 6k and 10k rows, which that engine did not have. */
const settled = o => { if (['marathon', 'row6k', 'row10k'].includes(o.goal)) return false; const level = o.vol / E.GOALS[o.goal].cap; return !twoDay(o) && (level === 1 || level === 0.5 && o.days.length <= 4) && E.diffDays(o.today, o.date) < 19 * 7 && E.addDays(E.monday(o.today), o.longDay) >= o.today; };
test('established plans are unchanged: same output as the engine before styles and the beginner fixes', () => {
  const h = crypto.createHash('sha256'); let n = 0;
  for (const o of cases) { const p = plain(E.buildPlan(o)); if (settled(o)) { h.update(p); n++; } for (const style of ['balanced', 'nonsense', 'constructor', null]) assert.equal(plain(E.buildPlan({ ...o, style })), p); }
  assert.equal(n, 312); assert.equal(h.digest('hex'), 'b3fa1ad4efec9c2a4ca7730af1f20117cf27719159832ecc018a515bdcbb7d12');
});
test('every session has a length, and hard and long days are never back to back', () => each((p, base, o, st, id) => {
  for (const s of p.sessions) assert.ok(s.race || (s.dur > 0 && s.steps.length && s.steps.every(x => (x.d || x.t) > 0 && (!x.n || x.n >= 2))), id + s.title);
  const h = p.sessions.filter(s => [...HARD, 'long'].includes(s.kind)).map(s => s.date);
  for (let i = 1; i < h.length; i++) assert.ok(E.diffDays(h[i - 1], h[i]) >= 2, `${id} ${h[i - 1]} ${h[i]}`);
}));
test('long sessions, time trials, taper and race week match Balanced', () => each((p, base, o, st, id) => {
  const pick = q => q.sessions.filter(s => s.kind === 'long' || s.test || !early(q.weeks.find(w => w.n === s.wk))).map(({ id: _, ...s }) => s);
  assert.deepEqual(pick(p), pick(base), id); assert.deepEqual(p.weeks.map(w => [w.start, w.phase, w.cut]), base.weeks.map(w => [w.start, w.phase, w.cut]));
}));
test('hard days: two at most, and one for polarised on fewer than five days', () => each((p, base, o, st, id) => {
  for (const w of p.weeks.filter(early)) {
    const n = p.sessions.filter(s => s.wk === w.n && (HARD.includes(s.kind) || s.title === 'Long run with race pace')).length;
    assert.ok(n <= (st === 'polarised' && o.days.length < 5 ? 1 : 2), `${id} week ${w.n}: ${n}`);
  }
}));
test('running weeks stay within 2 km of Balanced; the only exceptions are lighter 4-day polarised weeks', () => {
  let weeks = 0, out = 0;
  each((p, base, o, st, id) => {
    if (E.GOALS[o.goal].sport !== 'run') return;
    const km = (q, w) => q.sessions.filter(s => s.wk === w.n && s.sport === 'run' && !s.race).reduce((t, s) => t + s.dist / 1000, 0);
    for (const w of p.weeks) { const d = km(p, w) - km(base, w); weeks++; if (Math.abs(d) > 2 + 1e-6) { out++; assert.ok(d < 0 && st === 'polarised' && o.days.length === 4, `${id} week ${w.n} ${d}`); } }
  });
  assert.ok(out / weeks < 0.02, `${out} of ${weeks}`);
});
test('each style uses its own sessions, and race pace stays near the race', () => {
  const mk = (goal, style) => E.buildPlan({ goal, style, date: '2026-09-20', days: [0, 1, 3, 4, 6], longDay: 6, vol: goal.startsWith('row') ? 240 : 40, longest: goal.startsWith('row') ? 60 : 14, fit: goal.startsWith('row') ? 110 : 45, today: '2026-06-22' });
  for (const goal of Object.keys(E.GOALS)) for (const st of NEW) {
    const p = mk(goal, st), t = new Set(p.sessions.filter(s => HARD.includes(s.kind)).map(s => s.title)), late = p.sessions.filter(s => E.diffDays(s.date, '2026-09-20') <= 28 && !s.race);
    assert.ok(late.some(s => s.steps.some(x => x.z === 'race')), goal + st);
    if (goal.startsWith('row')) assert.ok(st === 'polarised' ? t.has('1000 m intervals') && t.has('One-minute sprints') : t.has('Threshold pieces') && !t.has('One-minute sprints'), goal + st + [...t]);
    else assert.ok(st === 'polarised' ? t.has('VO2max intervals') && !t.has('Threshold intervals') : t.has('Long controlled intervals') && t.has('Short controlled intervals') && !t.has('VO2max intervals'), goal + st + [...t]);
  }
  const P = E.runPaces(45, 40), sub = mk('run10k', 'threshold').sessions.filter(s => s.steps.some(x => x.z === 'subthreshold'));
  assert.ok(P.subthreshold[0] > P.subthreshold[1] && P.subthreshold[1] > P.threshold && P.steady[1] > P.subthreshold[0]);
  for (const s of sub) { assert.equal(s.kind, 'threshold'); assert.equal(s.steps[1].r, 60); assert.ok([180, 360, 480].includes(s.steps[1].t)); }
});
test('injuries, illness and conditions ease every style', () => {
  const T = '2026-06-22', inj = (what, during, nature) => ({ kind: 'injury', what, nature, start: '2026-06-15', checks: [{ date: T, during, morning: 0 }] });
  for (const goal of Object.keys(E.GOALS)) for (const style of ['balanced', ...NEW]) for (const days of [[1, 3, 5, 6], [0, 1, 3, 4, 6]]) {
    const row = goal.startsWith('row'), raw = E.buildPlan({ goal, style, date: '2026-09-20', days, longDay: 6, vol: row ? 240 : 40, longest: row ? 60 : 14, fit: row ? 110 : 45, today: T }).sessions;
    for (const what of Object.keys(H.AREAS)) for (const pain of [2, 5, 8]) for (const nature of ['soft', 'bone']) {
      const rec = [inj(what, pain, nature)];
      H.adaptPlan(raw, rec, T).forEach((s, i) => {
        if (s.date > E.addDays(T, 6)) return s.hold ? assert.equal(nature, 'bone') : assert.equal(s, raw[i]);
        const { lv } = H.levels(rec, T, s.date); if (s.rest) return;
        assert.ok(lv[s.sport] < 2 && s.dur > 0 && s.steps.length);
        if (lv[s.sport] === 1) { assert.equal(s.kind, 'easy'); assert.ok(s.dur <= raw[i].dur, `${goal} ${style} ${s.title}`); assert.ok(s.steps.every(x => ['easy', 'ut2', 'xeasy'].includes(x.z))); }
      });
    }
    assert.ok(H.adaptPlan(raw, [{ kind: 'illness', what: 'body', start: '2026-06-20' }], T).filter(s => s.date <= '2026-06-28').every(s => s.rest));
    const heart = { kind: 'condition', what: 'heart', start: '2026-01-01' };
    assert.ok(H.adaptPlan(raw, [heart], T).every(s => s.race || s.steps.every(x => ['easy', 'ut2', 'xeasy'].includes(x.z)))); assert.deepEqual(H.adaptPlan(raw, [{ ...heart, cleared: true }], T), raw);
  }
});
test('new starters get seven days without a hard session, whichever day they start', () => {
  let n = 0;
  for (const goal of Object.keys(E.GOALS)) for (const days of DAYS) for (let d = 0; d < 7; d++) for (const style of ['balanced', ...NEW]) for (const len of [40, 87]) {
    const today = E.addDays('2026-06-22', d), id = `${goal} ${style} ${days} from ${today}`;
    const p = E.buildPlan({ goal, days, longDay: days[days.length - 1], vol: 0, longest: 0, today, date: E.addDays(today, len), style });
    const hard = p.sessions.filter(s => HARD.includes(s.kind)).map(s => E.diffDays(today, s.date));
    assert.ok(hard[0] >= 7, `${id}: day ${hard[0]}`); assert.ok(hard[0] <= (days.length === 2 ? 28 : 21), `${id}: first hard on day ${hard[0]}`); n++;
  }
  assert.ok(n > 1000);
});
test('two days a week: a hard session every other week, using both kinds, plus race pace in the taper', () => {
  for (const o of cases.filter(twoDay)) for (const style of ['balanced', ...NEW]) {
    const p = E.buildPlan({ ...o, style }), id = name(o, style), n = w => p.sessions.filter(s => s.wk === w.n && (HARD.includes(s.kind) || /strides/.test(s.title))).length;
    for (const w of p.weeks.filter(early)) assert.ok(n(w) <= (w.n % 2 ? 0 : 1), `${id} week ${w.n}`);
    if (!starter(o)) for (const w of p.weeks.filter(w => early(w) && w.n % 2 === 0)) assert.equal(n(w), 1, `${id} week ${w.n}`);
    if (p.weeks.length >= 23) {   // both themes reach full weeks, not only lighter ones
      const full = p.sessions.filter(s => HARD.includes(s.kind) && early(p.weeks[s.wk - 1]) && !p.weeks[s.wk - 1].cut).map(s => s.title);
      assert.ok(new Set(full).size >= 2, `${id}: ${full}`);
    }
    for (const w of p.weeks.filter(w => w.phase === 'taper')) { const full = p.sessions.filter(s => s.wk === w.n && E.diffDays(s.date, o.date) > 6); if (full.length === 2 && !starter(o)) assert.ok(full.some(s => s.steps.some(x => x.z === 'race')), id + ' taper'); }
  }
});

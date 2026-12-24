'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js'), H = require('../js/health.js');
const T = '2026-06-22';
const inj = (what, during, more = {}, check = {}) => ({ kind: 'injury', what, nature: 'soft', start: '2026-06-15', checks: [{ date: T, during, morning: 0, ...check }], ...more });
const plan = goal => E.buildPlan({ goal, date: '2026-09-20', days: [0, 1, 3, 4, 6], longDay: 6, vol: goal[0] === 'r' && goal[1] === 'o' ? 240 : 40, longest: 14, fit: goal.startsWith('row') ? 110 : 45, today: T }).sessions;

test('pain bands and escalation', () => {
  assert.deepEqual([0, 3, 4, 5, 6, 10].map(p => H.injuryLevel(inj('knee', p))), [0, 0, 1, 1, 2, 2]);
  assert.equal(H.injuryLevel(inj('knee', 2, {}, { morning: 6 })), 2);
  assert.equal(H.injuryLevel(inj('knee', 4, {}, { worse: true })), 2);
  assert.equal(H.injuryLevel(inj('knee', 1, {}, { flag: true })), 2);
  assert.equal(H.injuryLevel(inj('shin', 0, { nature: 'bone' })), 2);
  assert.equal(H.injuryLevel(inj('shin', 1, { nature: 'bone', cleared: true })), 2);
  assert.equal(H.injuryLevel(inj('shin', 0, { nature: 'bone', cleared: true })), 0);
});
test('every plan honours every injury for the next seven days; after that only an uncleared stress fracture still holds sessions', () => {
  for (const goal of ['marathon', 'run5k', 'row2k']) { const raw = plan(goal);
    for (const what of Object.keys(H.AREAS)) for (const pain of [2, 5, 8]) for (const nature of ['soft', 'bone']) {
      const rec = [inj(what, pain, { nature })], out = H.adaptPlan(raw, rec, T);
      out.forEach((s, i) => {
        const { lv } = H.levels(rec, T, s.date);
        if (s.date > E.addDays(T, 6)) {
          if (nature === 'bone' && lv[raw[i].sport] === 2 && !s.race) return assert.ok(s.rest && s.hold && s.title === 'On hold until cleared' && !s.steps.length);
          return assert.equal(s, raw[i]);
        }
        if (s.rest) return;
        assert.ok(lv[s.sport] < 2, `${goal} ${what} ${pain}: ${s.title}`);
        if (lv[s.sport] === 1) { assert.equal(s.kind, 'easy'); assert.ok(s.dur <= raw[i].dur); }
        assert.ok(s.dur > 0 && s.steps.length);
      });
    }
  }
});
test('illness rests everything, then eases back for three days', () => {
  const ill = { kind: 'illness', what: 'body', start: '2026-06-20' }, raw = plan('run10k');
  assert.ok(H.adaptPlan(raw, [ill], T).filter(s => s.date <= '2026-06-28').every(s => s.rest));
  const back = H.levels([{ ...ill, end: '2026-06-21' }], T, '2026-06-24').lv; assert.equal(back.run, 1);
  assert.equal(H.levels([{ ...ill, end: '2026-06-21' }], T, '2026-06-25').lv.run, 0);
});
test('conditions needing clearance keep the whole plan easy until cleared, and races are never rewritten', () => {
  const raw = plan('run10k'), c = { kind: 'condition', what: 'heart', start: '2026-01-01' };
  const out = H.adaptPlan(raw, [c], T);
  assert.ok(out.every(s => s.race || s.kind === 'easy' || s.kind === 'long')); assert.equal(out.at(-1), raw.at(-1));
  assert.ok(out.every(s => s.race || s.steps.every(x => x.z === 'easy')));
  assert.deepEqual(H.adaptPlan(raw, [{ ...c, cleared: true }], T), raw);
  assert.ok(H.hrUnreliable([c], T)); assert.ok(!H.hrUnreliable([{ ...c, what: 'asthma' }], T));
});
const DEM = ['hard', 'threshold', 'steady', 'long', 'race'];
test('after an injury, training returns in steps: short and easy, normal easy, then hard, and never hard on the day of recovery', () => {
  for (const goal of ['marathon', 'run5k', 'row2k']) for (const what of ['knee', 'back', 'body']) for (const pain of [4, 5, 7, 10]) for (const days of [0, 3, 10, 30]) {
    const raw = plan(goal), r = inj(what, pain, { start: E.addDays(T, -days), end: days ? E.addDays(T, -1) : T, closed: true }), out = H.adaptPlan(raw, [r], T), b = H.comeback(r, T), id = `${goal} ${what} ${pain} ${days}`;
    assert.ok(b.easyFrom > T && b.hardFrom > b.easyFrom, id);
    out.forEach((s, i) => {
      if (s.race || !(H.levels([r], T, T).back[raw[i].sport])) return;
      if (s.date < b.hardFrom) { assert.ok(s.kind === 'easy' || s.sport !== raw[i].sport, id + s.date + s.title); assert.ok(s.dur <= raw[i].dur * 1.06 + 300, id); if (s.date < b.easyFrom && raw[i].dur > 2400) assert.ok(s.dur < raw[i].dur, id); }
      else assert.equal(s, raw[i], id);
    });
    assert.equal(H.returning([r], b.hardFrom).length, 0); assert.equal(H.returning([r], T)[0].step, 1);
  }
});
test('a longer or worse injury takes longer to come back from, and a mild one that changed nothing needs no steps', () => {
  const len = (pain, days) => { const b = H.comeback(inj('knee', pain, { start: E.addDays(T, -days), end: T, closed: true }), T); return b ? E.diffDays(b.from, b.hardFrom) : 0; };
  assert.equal(len(3, 20), 0); assert.ok(len(4, 2) < len(4, 20) && len(4, 2) < len(8, 2) && len(8, 200) <= 36);
});
test('a check-in that turns good still builds back in steps, and a bad one stops the comeback', () => {
  const r = inj('knee', 7, { start: E.addDays(T, -8) }); r.checks = [{ date: E.addDays(T, -8), during: 7, morning: 6 }, { date: T, during: 1, morning: 0 }];
  assert.equal(H.returning([r], T)[0].step, 1); assert.ok(H.comeback(r, T).hardFrom > E.addDays(T, 5));
  assert.equal(H.returning([{ ...r, checks: [...r.checks.slice(0, 1), { date: T, during: 7, morning: 0 }] }], T).length, 0);
});
test('an uncleared stress fracture leaves no impact session anywhere, whatever the pain; once cleared, running returns over four weeks or more', () => {
  for (const what of ['shin', 'foot', 'hip', 'knee']) {
    const raw = plan('marathon'), r = inj(what, 0, { nature: 'bone' }), out = H.adaptPlan(raw, [r], T);
    assert.ok(out.every(s => s.race || s.rest || !['run', 'other'].includes(s.sport)), what);
    const c = { ...r, cleared: true, clearedOn: T }, b = H.comeback(c, T); assert.ok(E.diffDays(T, b.hardFrom) >= 28);
    assert.ok(H.adaptPlan(raw, [c], T).every(s => s.race || s.date >= b.hardFrom || s.kind === 'easy'));
  }
});
test('an injury long recovered no longer changes the plan', () => {
  const raw = plan('half'); assert.deepEqual(H.adaptPlan(raw, [inj('knee', 9, { start: '2026-04-01', end: '2026-04-20', closed: true, checks: [{ date: '2026-04-02', during: 9, morning: 0 }] })], T), raw);
  assert.ok(H.wasOff([inj('knee', 9, { end: '2026-06-21' })], '2026-06-18', T));
});
test('recovering on the first day closes the entry at once', () => {
  assert.equal(H.levels([inj('knee', 9, { start: T, end: T, closed: true })], T, T).lv.run, 1);
  assert.equal(H.levels([{ kind: 'illness', what: 'body', start: T, end: T, closed: true }], T, T).lv.run, 1);
  assert.equal(H.title({ kind: 'injury', what: 'calf', side: 'Left' }), 'Left Achilles or calf'); assert.equal(H.lower('UT1 steady blocks'), 'UT1 steady blocks'); assert.equal(H.lower('Long run'), 'long run');
});

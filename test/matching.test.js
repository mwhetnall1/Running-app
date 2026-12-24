const test = require('node:test'), assert = require('node:assert');
const E = require('../js/engine.js'), H = require('../js/health.js');
const T = '2026-06-03';                                                    // a Wednesday
const build = (goal, x) => E.buildPlan({ goal, date: '2026-09-06', days: [0, 1, 2, 3, 4, 5, 6], longDay: 6, vol: goal.startsWith('row') ? 200 : 35, longest: goal.startsWith('row') ? 50 : 10, fit: goal.startsWith('row') ? 112 : 45, today: T, ...x });
const act = (s, x) => ({ id: 'x', date: s.date, sport: s.sport, type: 'easy', dist: s.dist, dur: s.dur, ...x });
const HARD = ['steady', 'threshold', 'hard'];

test('ids are unique within a plan and never shared between plans', () => {
  const seen = new Set(); let n = 0;
  for (let i = 0; i < 20; i++) for (const g in E.GOALS) for (const s of build(g).sessions) { seen.add(s.id); n++; }
  assert.equal(seen.size, n);
});
test('a run logged for a 10K plan does not complete a row after switching to a 2k row goal', () => {
  const run = build('run10k').sessions.find(s => s.date === T), row = build('row2k'), today = row.sessions.find(s => s.date === T);
  assert.equal(today.sport, 'row');
  assert.deepEqual(E.matchPlan(row.sessions, [act(run, { rpe: 3, planId: run.id })]), {});
  // the same with ids from older versions, where both sessions were called this
  const old = [{ ...today, id: `${T}-0` }];
  assert.deepEqual(E.matchPlan(old, [act(run, { planId: `${T}-0` })]), {});
});
test('older saved plans keep their links, and repeated ids are separated', () => {
  const s = [{ id: '2026-06-01-0', date: '2026-06-01', sport: 'run', kind: 'easy', dist: 5000, dur: 1800 }, { id: '2026-06-02-1', date: '2026-06-02', sport: 'run', kind: 'hard', dist: 8000, dur: 2600 }];
  const m = E.matchPlan(s, [{ id: 'l', date: '2026-06-03', sport: 'run', type: 'easy', rpe: 3, dist: 3000, dur: 1000, planId: '2026-06-02-1' }]);
  assert.equal(m['2026-06-02-1'].id, 'l');                                 // an explicit link holds, however different or late
  const p = { sessions: s }; assert.equal(E.distinctIds(p), p);
  assert.deepEqual(E.distinctIds({ sessions: [s[0], s[0], s[0], s[1]] }).sessions.map(x => x.id), ['2026-06-01-0', '2026-06-01-0~2', '2026-06-01-0~3', '2026-06-02-1']);
});
test('doing the session as planned always counts; a clearly different one does not', () => {
  for (const goal in E.GOALS) for (const s of build(goal).sessions) {
    const type = s.race ? 'race' : s.test ? 'test' : HARD.includes(s.kind) ? 'workout' : s.kind, main = s.test && s.steps.find(x => x.z === 'max').d;
    assert.ok(!E.differs(s, act(s, { type, rpe: s.race || s.test ? 10 : HARD.includes(s.kind) ? 6 : 3, dist: main || s.dist, dur: s.dur || 1500 })), `${goal} ${s.title}`);
    if (!s.race) assert.ok(!E.differs(s, act(s)), `import, ${goal} ${s.title}`);
    if (HARD.includes(s.kind)) {
      const short = act(s, { dist: s.dist && s.dist / 2, dur: s.dur / 2 });
      assert.ok(E.differs(s, { ...short, rpe: 3 }) && E.differs(s, short), `${goal} ${s.title}`);
      assert.deepEqual(E.matchPlan([s], [short]), {});
      assert.equal(E.matchPlan([s], [{ ...short, planId: s.id }])[s.id].id, 'x');
    }
  }
});
test('unplanned activities are never matched by day', () => {
  const s = build('run10k').sessions[0];
  assert.deepEqual(E.matchPlan([s], [act(s, { unplanned: true })]), {});
});
test('another sport counts only when offered for an injury, that day and afterwards', () => {
  const s = build('run10k').sessions.find(x => x.date === T), bike = act(s, { sport: 'bike', dist: 0, dur: s.dur * 0.85 });
  const knee = { id: 'k', kind: 'injury', what: 'knee', nature: 'soft', start: '2026-06-02', checks: [{ date: '2026-06-02', during: 8, morning: 8 }] };
  const m = (rec, now, a) => E.matchPlan(H.withOffers([s], rec, now), [a])[s.id];
  const alt = H.adaptSession(s, [knee], T).sport; assert.notEqual(alt, 'run');
  const a = { ...bike, sport: alt }, wrong = { ...bike, sport: 'other', planId: s.id };
  assert.ok(!m([], T, { ...a, planId: s.id }));
  assert.ok(!m([knee], T, wrong));
  assert.ok(m([knee], T, a));
  const healed = { ...knee, end: '2026-06-08', closed: true, checks: [...knee.checks, { date: '2026-06-07', during: 0, morning: 0 }] };
  assert.ok(m([healed], '2026-06-10', a));                                 // still done once recovered
  assert.ok(m([], '2026-06-10', { ...a, planId: s.id, planAlt: true }));   // and if the health entry is deleted
  const slot = H.withOffers([s], [knee], T)[0];                            // a session done before the injury keeps its own name
  assert.equal(E.doneAs(slot, act(s, { rpe: 7, type: 'workout' })).title, s.title); assert.equal(E.doneAs(slot, a).sport, alt);
  assert.ok(!m([{ ...knee, start: '2026-06-04', checks: [{ date: '2026-06-04', during: 8, morning: 8 }] }], '2026-06-10', a));
});

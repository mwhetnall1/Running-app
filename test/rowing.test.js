'use strict';
/* Rowing: the longer goals, the water, and what a result out there may and may not change. */
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js'), C = require('../js/checks.js');
const T = '2026-06-22', mk = o => ({ today: T, date: E.addDays(T, 75), days: [0, 1, 3, 4, 5], longDay: 5, vol: 220, longest: 60, fit: E.row2kSplit(2000, 440), cross: '', ...o });
test('6k and 10k goals peak with their own race-pace session, at a lower rate than a 2k', () => {
  for (const [goal, d] of [['row6k', 2000], ['row10k', 3000]]) for (const style of ['balanced', 'polarised', 'threshold']) {
    const p = E.buildPlan(mk({ goal, style })), own = p.sessions.filter(s => s.steps.some(x => x.z === 'race' && x.d === d));
    assert.ok(own.length >= 2, goal + style); assert.equal(p.sessions.at(-1).dist, E.GOALS[goal].dist);
    for (const s of own) { assert.equal(E.kindOf(s.steps, goal), 'threshold'); assert.ok(E.swaps(s, { goal, vol: 220, fit: null, longest: 60 }).length); }
  }
  const low = x => +E.strokeRate('race', x).split('-')[0]; assert.ok(low('row10k') < low('row6k') && low('row6k') < low('row2k')); assert.equal(E.strokeRate('ut2', 'row10k'), '18-20');
});
test('watts and splits agree with Concept2: 2:00 is 203 W, 1:50 is 263 W', () => { assert.equal(Math.round(E.splitToWatts(120)), 203); assert.equal(Math.round(E.splitToWatts(110)), 263); assert.ok(Math.abs(E.wattsToSplit(E.splitToWatts(113.4)) - 113.4) < 1e-9); });
test('on the water: same sessions, distances become time, tests stay on the erg', () => {
  for (const goal of ['row2k', 'row5k', 'row6k', 'row10k']) {
    const a = E.buildPlan(mk({ goal, date: E.addDays(T, 130) })), b = E.buildPlan(mk({ goal, date: E.addDays(T, 130), water: true })), bare = p => p.sessions.map(({ id, water, why, ...s }) => s);
    assert.deepEqual(bare(a), bare(b)); assert.ok(b.sessions.every(s => s.test ? !s.water : s.water === true)); assert.ok(b.sessions.some(s => s.test)); assert.ok(!a.sessions.some(s => 'water' in s));
    for (const s of b.sessions.filter(s => !s.race)) for (const x of E.onWater(s.steps)) assert.ok(!x.d && x.t >= 20 && x.t <= 7200);
    assert.equal(C.plan({ goal, date: E.addDays(T, 130), days: [0, 1, 3, 4, 5], water: true, ...b }), '');
  }
  assert.deepEqual(E.onWater([{ n: 4, d: 1000, r: 270, z: 'tr' }, { n: 6, d: 500, z: 'race' }, { t: 600, z: 'ut2' }, { d: 250, z: 'an' }]).map(x => x.t), [240, 120, 600, 60]);
  assert.ok(!E.buildPlan({ ...mk({ goal: 'run10k', vol: 40, longest: 12, fit: 45 }), water: true }).sessions.some(s => s.water));
});
test('a result on the water changes neither the erg estimate nor the usual easy split', () => {
  const erg = { id: 'a', sport: 'row', date: '2026-06-01', type: 'test', dist: 2000, dur: 440, rpe: 10 }, boat = { id: 'b', sport: 'row', date: '2026-06-20', type: 'race', dist: 2000, dur: 390, rpe: 10, water: true }, easy = { id: 'c', sport: 'row', date: '2026-06-21', type: 'easy', dist: 6000, dur: 2400, rpe: 3, water: true };
  assert.deepEqual(E.estimateFitness([erg, boat, easy], {}, 'row', T), E.estimateFitness([erg], {}, 'row', T)); assert.equal(E.estimateFitness([boat], {}, 'row', T), null); assert.equal(E.usualEasy([easy], 'row', T), null);
});
test('rowing details are checked, and only a row on the water may have no distance', () => {
  const a = { id: 'a', sport: 'row', date: '2026-06-01', type: 'easy', dist: 6000, dur: 1500 };
  assert.equal(C.activity({ ...a, spm: 19, drag: 125 }), ''); assert.equal(C.activity({ ...a, dist: undefined, water: true }), ''); assert.ok(C.activity({ ...a, dist: undefined }));
  for (const bad of [{ spm: 200 }, { spm: '20' }, { drag: 5 }, { water: 'yes' }]) assert.ok(C.activity({ ...a, ...bad }), JSON.stringify(bad));
});

'use strict';
/* A plan set up in advance, to start on a later day. */
const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../js/engine.js'), C = require('../js/checks.js');
const T = '2026-06-22', mk = (goal, wait) => { const start = E.addDays(T, wait), o = { goal, date: E.addDays(start, 84), days: [0, 1, 3, 5, 6], longDay: 6, vol: goal === 'row2k' ? 200 : 35, longest: goal === 'row2k' ? 50 : 12, style: 'balanced' }; return { ...o, created: T, start, target: null, cross: '', ...E.buildPlan({ ...o, today: start }) }; };
test('nothing is planned before the start, whatever day it falls on', () => {
  for (const goal of ['run10k', 'row2k']) for (let wait = 1; wait <= 21; wait++) {
    const p = mk(goal, wait), s = E.placeStrength({ ...p, strength: 2 }, T);
    assert.ok(s.sessions.some(x => x.strength), `${goal} ${wait}`);
    assert.ok(s.sessions.every(x => x.date >= p.start), `${goal} ${wait}`);
    assert.equal(p.weeks[0].start, E.monday(p.start)); assert.equal(p.weeks[0].n, 1);
    assert.equal(C.plan(p), '');
  }
});
test('a tune-up race waits for the plan to start', () => {
  const p = mk('run10k', 14);
  assert.match(E.tuneProblem(p, E.addDays(T, 10), 5000, T), /before your plan starts/);
  assert.equal(E.tuneProblem(p, E.addDays(T, 40), 5000, T), '');
});
test('the first day is the start until it has passed', () => {
  assert.equal(E.firstDay({ start: E.addDays(T, 3) }, T), E.addDays(T, 3));
  for (const p of [null, {}, { start: T }, { start: E.addDays(T, -3) }]) assert.equal(E.firstDay(p, T), T);
});
test('a wrong start date is refused', () => {
  const p = mk('run10k', 5);
  for (const start of ['soon', 7, p.date]) assert.match(C.plan({ ...p, start }), /start date/);
  const { start, ...old } = p; assert.equal(C.plan(old), '');
});

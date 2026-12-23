'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const I = require('../js/importers.js');
test('Strava CSV: quoted commas, duplicate Distance column, sport names', () => {
  const csv = 'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Average Heart Rate,Moving Time,Distance\n' +
    '1,"Jun 3, 2026, 12:00:00 PM","Lunch, ""easy""",Run,1900,6.01,142,1850,6010.5\n2,"Jun 4, 2026, 12:00:00 PM",Erg,Rowing,1300,5.00,,1200,5000\n';
  const a = I.parseFile('activities.csv', csv);
  assert.deepEqual(a[0], { sport: 'run', date: '2026-06-03', dist: 6011, dur: 1850, hr: 142, notes: 'Lunch, "easy"' });
  assert.equal(a[1].sport, 'row'); assert.equal(a[1].dist, 5000);
  assert.ok(I.isDuplicate(a[0], { ...a[0], dur: 1860 })); assert.ok(!I.isDuplicate(a[0], a[1]));
  assert.throws(() => I.parseFile('x.csv', 'a,b\n1,2'));
});

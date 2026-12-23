'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const I = require('../js/importers.js');
test('Strava CSV: quoted commas, duplicate Distance column, sport names', () => {
  const csv = 'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Average Heart Rate,Moving Time,Distance\n' +
    '1,"Jun 3, 2026, 12:00:00 PM","Lunch, ""easy""",Run,1900,6.01,142,1850,6010.5\n2,"Jun 4, 2026, 12:00:00 PM",Erg,Rowing,1300,5.00,,1200,5000\n';
  const a = I.parseFile('activities.csv', csv);
  assert.deepEqual(a[0], { sport: 'run', date: '2026-06-03', start: Date.UTC(2026, 5, 3, 12), dist: 6011, dur: 1850, hr: 142, notes: 'Lunch, "easy"' });
  assert.equal(a[1].sport, 'row'); assert.equal(a[1].dist, 5000);
  assert.ok(I.isDuplicate(a[0], { ...a[0], dur: 1860 })); assert.ok(!I.isDuplicate(a[0], a[1]));
  assert.throws(() => I.parseFile('x.csv', 'a,b\n1,2'));
});

const APPLE = `<?xml version="1.0"?><!DOCTYPE HealthData [<!ELEMENT Workout ((MetadataEntry|WorkoutEvent)*)>]>
<HealthData locale="en_GB"><Me HKCharacteristicTypeIdentifierDateOfBirth="1990-01-01"/>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Watch" unit="count/min" startDate="2026-06-01 00:00:00 +0100" value="50"/>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Watch" unit="count/min" startDate="2026-06-02 00:00:00 +0100" value="54"/>
<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30.5" durationUnit="min" sourceName="Sam&#39;s Watch" startDate="2026-06-03 00:12:00 +0100" endDate="2026-06-03 00:43:00 +0100">
 <WorkoutEvent type="HKWorkoutEventTypeSegment"/><WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" average="148.6" unit="count/min"/>
 <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="3.1" unit="mi"/></Workout>
<Workout workoutActivityType="HKWorkoutActivityTypeRowing" duration="20" durationUnit="min" totalDistance="4.8" totalDistanceUnit="km" startDate="2026-06-04 07:00:00 +0100"/>
<Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" duration="40" durationUnit="min" startDate="2026-06-05 07:00:00 +0100"/></HealthData>`;
test('Apple Health: old and new formats, at any chunk size', () => {
  for (const size of [7, 64, 999, 1e6]) {
    const s = I.appleScanner(); for (let i = 0; i < APPLE.length; i += size) s.push(APPLE.slice(i, i + size));
    const r = s.result(), [run, row, gym] = I.clean(r.list);
    assert.equal(r.list.length, 3); assert.equal(r.restHr, 52); assert.ok(r.age >= 36);
    assert.deepEqual(run, { sport: 'run', date: '2026-06-03', start: Date.UTC(2026, 5, 2, 23, 12), dist: 4989, dur: 1830, hr: 149 });
    assert.equal(row.sport, 'row'); assert.equal(row.dist, 4800); assert.equal(gym.sport, 'other'); assert.equal(gym.notes, 'Traditional Strength Training');
  }
});
test('duplicates by start time, or by similarity when typed by hand', () => {
  const w = { sport: 'run', date: '2026-06-03', start: 1e12, dist: 8000, dur: 2500 };
  assert.ok(I.isDuplicate({ ...w, start: 1e12 + 60000, dur: 2900 }, w)); assert.ok(!I.isDuplicate({ ...w, start: 1e12 + 9e6 }, w));
  assert.ok(I.isDuplicate(w, { sport: 'run', date: '2026-06-03', dist: 8200, dur: 2600 }));
});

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

const PAGE = rows => 'Dashboard\nTraining\nMy Activities\nKeywords\nSport\tDate\tTitle\tTime\tDistance\tElevation\n' + rows + '\n1-20 of 312\n© 2026 Strava';
test('pasted Strava page: messy cells, sports and units', () => {
  const p = I.parseStravaPage(PAGE([
    'Run\tWed, 6/3/2026\tMorning Run\t45:12\t8.02 km\t35 m\t41\tEdit\tDelete\tShare', 'Rowing\nTue, 6/2/2026\nErg 5k\n20:05\n5,000 m\n0 m\nShare',
    'Ride\tMon, 6/1/2026\tCommute\t1:02:03\t15.5 mi\t300 ft', 'Weight Training\tSun, 5/31/2026\tGym\t40:00\t\t', 'Swim\tSat, 5/30/2026\tRide home, not a ride\t30:00\t1,500 m\t'].join('\n')), '2026-06-04');
  assert.deepEqual(p.map(a => [a.sport, a.date, a.dist, a.dur, a.notes]), [['run', '2026-06-03', 8020, 2712, 'Morning Run'], ['row', '2026-06-02', 5000, 1205, 'Erg 5k'], ['bike', '2026-06-01', 24945, 3723, 'Commute'], ['other', '2026-05-31', 0, 2400, 'Gym'], ['swim', '2026-05-30', 1500, 1800, 'Ride home, not a ride']]);
});
test('pasted Strava page: day and month order comes from weekdays, then neighbours, then locale', () => {
  const d = (rows, dmy) => I.parseStravaPage(rows.map(x => `Run\t${x}\tRun\t30:00\t5,5 km`).join('\n'), '2026-12-24', dmy).map(a => a.date);
  assert.deepEqual(d(['Wed, 03/06/2026']), ['2026-06-03']); assert.deepEqual(d(['Wed, 6/3/2026'], true), ['2026-06-03']);
  assert.deepEqual(d(['23/06/2026', '03/06/2026']), ['2026-06-23', '2026-06-03']);
  assert.deepEqual(d(['03/06/2026'], true), ['2026-06-03']); assert.deepEqual(d(['03/06/2026'], false), ['2026-03-06']);
  assert.deepEqual(d(['Today', 'Yesterday', 'Jun 3, 2026', '3 June 2026']), ['2026-12-24', '2026-12-23', '2026-06-03', '2026-06-03']);
  assert.equal(I.parseStravaPage('Run\t3/6/2026\tx\t30:00\t5,5 km', '2026-12-24')[0].dist, 5500);
  assert.deepEqual(I.parseStravaPage('hello\nMay 1:20 nothing here', '2026-12-24'), []);
});

test('workouts sent by an iPhone Shortcut', () => {
  const now = Date.parse('2026-06-03T09:00:00Z'), one = t => I.parseShared(t, now)[0];
  const full = one('Outdoor Run | 2026-06-03T07:12:00+01:00 | 45:12 | 8.02 km | 148.4 count/min');
  assert.deepEqual(full, { sure: true, a: { sport: 'run', date: '2026-06-03', dist: 8020, dur: 2712, notes: 'Outdoor Run', start: Date.parse('2026-06-03T06:12:00Z'), hr: 148 } });
  const dur = t => one(`Running||${t}|8 km|`);
  for (const t of ['0:45:12', '45 min 12 sec', '45 minutes, 12 seconds', '45m 12s', '2,712 s', '45.2 min', '45,2 min', '2712.0 seconds', '45:12.31']) { assert.equal(dur(t).a.dur, 2712, t); assert.equal(dur(t).sure, true, t); }
  assert.deepEqual([dur('2712').a.dur, dur('2712').sure, dur('45.2').a.dur], [2712, false, 2712]);
  const dist = t => one(`Running||45:00|${t}|`);
  assert.deepEqual(['8,02 km', '8,020 m', '5 mi', '5 miles', '8.02 kilometres', '8020', '8.02'].map(t => dist(t).a.dist), [8020, 8020, 8047, 8047, 8020, 8020, 8020]);
  assert.deepEqual([dist('5 miles').sure, dist('8.02').sure, dist('').sure, dist('80 km').sure], [true, false, false, false]);
  assert.equal(one('Running').sure, false); assert.equal(one('Running').a.date, '2026-06-03');
  assert.equal(one('Yoga||30:00||').sure, true);
  assert.equal(one('Running|3 Jun 2026 at 07:12|45:00|8 km|').sure, false);
  assert.equal(one('Running|2026-06-03T07:12:00+0100|45:00|8 km|').a.start, Date.parse('2026-06-03T06:12:00Z'));
  assert.equal(I.parseShared('Running||45:00|8 km|\n\nCycling||60:00|25 km|', now).length, 2);
});

test('Shortcut without extra apps: start and end times', () => {
  const now = Date.parse('2026-06-03T09:00:00Z'), one = t => I.parseShared(t, now)[0], S = '2026-06-03T07:12:00+01:00', at = m => `2026-06-03T0${7 + Math.floor((12 + m) / 60)}:${String((12 + m) % 60).padStart(2, '0')}:00+01:00`;
  assert.deepEqual(one(`Running | ${S}\n | ${at(45)} | 8.0212345678 km | 148.37`), { sure: true, a: { sport: 'run', date: '2026-06-03', dist: 8021, dur: 2700, notes: 'Running', start: Date.parse(S), hr: 148 } });
  assert.equal(one(`Running | ${S} | ${at(45)} | 16 km | 148`).sure, false);                       // counted twice
  assert.equal(one(`Running | ${S} | ${at(100)} | 5 km | 148`).sure, false);                       // start left over from earlier
  const stale = one(`Running | 2026-06-02T07:00:00+01:00 | ${at(45)} | 9 km | `); assert.deepEqual([stale.sure, stale.a.dur, stale.a.date, stale.a.start], [false, 0, '2026-06-03', undefined]);
  const bike = one(`Cycling | ${S} | ${at(60)} | 0.4 km | 130`); assert.deepEqual([bike.sure, bike.a.dist, bike.a.dur], [false, 0, 3600]);
  assert.equal(one(`Yoga | ${S} | ${at(30)} | 0.1 km | 90`).sure, true); assert.equal(one(`Walking | ${S} | ${at(30)} | 2.5 km | 90`).a.dist, 2500);
  assert.equal(one(`Running | ${S} | ${at(45)} | km | `).sure, false); assert.equal(one(` | ${at(45)} | 5 km | `).sure, false);
});

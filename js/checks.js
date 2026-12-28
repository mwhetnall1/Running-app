/* Checks on data before it is used: pure functions only. Each returns '' when all is well, otherwise the reason in plain words.
   doc() judges the shape of a saved record, so nothing it accepts can stop the app from opening.
   tooFast() and tooSlow() judge whether a result is humanly possible. */
(function (root) {
'use strict';
const E = root.Engine || require('./engine.js'), H = root.Health || require('./health.js');
const SPORTS = ['run', 'row', 'bike', 'swim', 'other'], TYPES = ['easy', 'long', 'workout', 'race', 'test'], PHASES = ['base', 'build', 'peak', 'taper', 'race'];
const KINDS = ['easy', 'long', 'steady', 'threshold', 'hard', 'race', 'rest'];
const ZONES = ['easy', 'steady', 'subthreshold', 'threshold', 'interval', 'rep', 'hill', 'race', 'max', 'xeasy', 'ut2', 'ut1', 'at', 'tr', 'an'];

/* ---------- is it possible? ----------
   [metres, seconds] of the fastest performances, rounded in the athlete's favour. Between two distances the speed is
   interpolated; outside them the nearest speed holds. Running and swimming follow the men's world records. Rowing takes
   whichever is quicker, an erg or an eight in still water. Cycling follows track and time-trial records, without a long descent.
   "Other" has no record of its own, so it shares the cycling limit. */
const BEST = {
  run: [[100, 9.58], [200, 19.19], [400, 43.03], [800, 100.9], [1500, 206], [3000, 437], [5000, 755], [10000, 1571], [21097.5, 3400], [42195, 7150], [100000, 21900]],
  row: [[100, 12.4], [500, 70], [2000, 318], [5000, 850], [10000, 1790], [21097.5, 4000], [42195, 8400]],
  swim: [[50, 19.9], [100, 44.8], [200, 98.6], [400, 212], [800, 440], [1500, 846], [5000, 3000], [10000, 6200]],
  bike: [[200, 8.8], [1000, 55], [4000, 218], [56800, 3600], [160000, 10700]]
};
BEST.other = BEST.bike;
function topSpeed(sport, dist) {
  const b = BEST[sport] || BEST.other, v = b.map(([d, t]) => d / t), i = b.findIndex(x => x[0] >= dist);
  if (i < 0) return v[v.length - 1];
  if (!i) return v[0];
  const f = Math.log(dist / b[i - 1][0]) / Math.log(b[i][0] / b[i - 1][0]);
  return v[i - 1] + (v[i] - v[i - 1]) * f;
}
const tooFast = (sport, dist, dur) => dist > 0 && dur > 0 && dist / dur > topSpeed(sport, dist) * 1.0001;
/* A race result or target slower than this is a typing slip: 15:00 per km running (a stroll), 4:00 per 500 m rowing. */
const tooSlow = (sport, dist, dur) => dur / dist > (sport === 'row' ? 0.48 : 0.9);

/* ---------- is it well formed? ---------- */
const obj = x => !!x && typeof x === 'object' && !Array.isArray(x), num = x => typeof x === 'number' && Number.isFinite(x), none = x => x === undefined || x === null;
const day = d => typeof d === 'string' && /^(19|20)\d\d-\d\d-\d\d$/.test(d) && E.addDays(d, 0) === d;
const text = x => none(x) || typeof x === 'string', flag = x => none(x) || typeof x === 'boolean';
const within = (x, lo, hi) => num(x) && x >= lo && x <= hi, maybe = (x, lo, hi) => none(x) || within(x, lo, hi);
const whole = (x, lo, hi) => within(x, lo, hi) && Number.isInteger(x);
/* First reason that applies. Each rule is [is it fine?, what to say if not]; later rules may rely on earlier ones, so they are functions. */
const first = (...rules) => { for (const [ok, why] of rules) if (!ok()) return why; return ''; };
const LONGEST = 172800, FAR = 5e6;

const activity = a => first(
  [() => obj(a), 'it is not an activity'],
  [() => typeof a.id === 'string' && /^[\w-]+$/.test(a.id), 'its ID is missing or wrong'],
  [() => day(a.date), 'its date is missing or wrong'],
  [() => SPORTS.includes(a.sport), 'its sport is not one Tuned knows'],
  [() => TYPES.includes(a.type), 'its type is not one Tuned knows'],
  [() => num(a.dur) && a.dur > 0, 'its time is missing, zero or negative'],
  [() => a.dur <= LONGEST, 'its time is over 48 hours'],
  [() => within(a.dist, 0, FAR) || none(a.dist) && a.sport !== 'run' && (a.sport !== 'row' || a.water), 'its distance is not a sensible number'],
  [() => maybe(a.hr, 20, 260), 'its heart rate is not a sensible number'],
  [() => maybe(a.rpe, 1, 10), 'its effort is not from 1 to 10'],
  [() => flag(a.review), 'its review mark is wrong'],
  [() => flag(a.water) && maybe(a.spm, 10, 60) && maybe(a.drag, 50, 250), 'its rowing details are wrong'],
  [() => none(a.reps) || obj(a.reps) && (within(a.reps.d, 50, FAR) || within(a.reps.t, 5, LONGEST)) && Array.isArray(a.reps.vals) && a.reps.vals.length > 0 && a.reps.vals.length <= 60 && a.reps.vals.every(v => within(v, 0, LONGEST)) && a.reps.vals.some(v => v > 0) && (none(a.reps.target) || Array.isArray(a.reps.target) && a.reps.target.length === 2 && a.reps.target.every(num)), 'its repeats are wrong'],
  [() => (none(a.route) || typeof a.route === 'string' && a.route.length <= 60) && flag(a.fair), 'its cycling route is wrong'],
  [() => text(a.notes) && text(a.planId), 'its notes or plan link are not text'],
  [() => (none(a.at) || num(a.at)) && (none(a.start) || num(a.start)), 'its start time is wrong'],
  [() => none(a.src) || obj(a.src) && day(a.src.date) && SPORTS.includes(a.src.sport) && within(a.src.dur, 0, LONGEST) && maybe(a.src.dist, 0, FAR) && (none(a.src.start) || num(a.src.start)), 'its original import details are wrong']);

const WHAT = { injury: H.AREAS, illness: H.ILLNESS, condition: H.CONDITIONS };
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
const health = r => first(
  [() => obj(r), 'it is not a health entry'],
  [() => typeof r.id === 'string' && /^[\w-]+$/.test(r.id), 'its ID is missing or wrong'],
  [() => has(WHAT, r.kind), 'it is not an injury, illness or condition'],
  [() => has(WHAT[r.kind], r.what), 'it names something Tuned does not know'],
  [() => day(r.start), 'its start date is missing or wrong'],
  [() => none(r.end) || day(r.end) && r.end >= r.start, 'its end date is wrong'],
  [() => none(r.nature) || has(H.NATURES, r.nature), 'its injury type is not one Tuned knows'],
  [() => text(r.name) && text(r.side) && text(r.notes) && flag(r.cleared) && flag(r.closed) && (none(r.clearedOn) || day(r.clearedOn)), 'its details are not in the right form'],
  [() => none(r.checks) || Array.isArray(r.checks) && r.checks.every(c => obj(c) && day(c.date) && maybe(c.during, 0, 10) && maybe(c.morning, 0, 10) && flag(c.worse) && flag(c.flag)), 'one of its check-ins is wrong']);

const result = b => none(b) || obj(b) && num(b.dist) && b.dist > 0 && num(b.dur) && b.dur > 0 && (none(b.date) || day(b.date));
const span = (z, lo, hi) => none(z) || obj(z) && Object.values(z).every(r => Array.isArray(r) && r.length === 2 && r.every(v => within(v, lo, hi)));
const profile = p => first(
  [() => obj(p), 'it is not a profile'],
  [() => none(p.units) || p.units === 'km' || p.units === 'mi', 'its units are not km or miles'],
  [() => maybe(p.age, 10, 100), 'its age is not between 10 and 100'],
  [() => maybe(p.maxHr, 120, 230), 'its maximum heart rate is not between 120 and 230'],
  [() => maybe(p.restHr, 20, 119), 'its resting heart rate is not a sensible number'],
  [() => none(p.bench) || obj(p.bench) && result(p.bench.run) && result(p.bench.row), 'one of its recent results is wrong'],
  [() => none(p.zones) || obj(p.zones) && span(p.zones.run, 60, 1500) && span(p.zones.row, 50, 400) && span(p.zones.hr, 40, 230), 'one of its own zones is wrong'],
  [() => none(p.ride) || obj(p.ride) && within(p.ride.week, 10, 2400) && day(p.ride.since) && maybe(p.ride.long, 10, 1440) && (none(p.ride.by) || day(p.ride.by)) && (none(p.ride.longSince) || day(p.ride.longSince)), 'its cycling goal is wrong'],
  [() => none(p.library) || Array.isArray(p.library) && p.library.length <= 60 && p.library.every(x => obj(x) && typeof x.id === 'string' && typeof x.title === 'string' && !!x.title && (x.sport === 'run' || x.sport === 'row') && Array.isArray(x.steps) && x.steps.length > 0 && x.steps.every(step)), 'one of its saved sessions is wrong']);

const step = x => obj(x) && ZONES.includes(x.z) && typeof x.label === 'string' && (num(x.d) && x.d > 0 || num(x.t) && x.t > 0) && maybe(x.d, 0, FAR) && maybe(x.t, 0, LONGEST) && (none(x.n) || whole(x.n, 1, 100)) && maybe(x.r, 0, 7200);
const session = s => first(
  [() => obj(s), 'is not a session'],
  [() => typeof s.id === 'string' && !!s.id, 'has no ID'],
  [() => day(s.date), 'has a missing or wrong date'],
  [() => SPORTS.includes(s.sport), 'has a sport Tuned does not know'],
  [() => typeof s.title === 'string' && !!s.title && typeof s.why === 'string', 'has no title or explanation'],
  [() => KINDS.includes(s.kind), 'has a type Tuned does not know'],
  [() => within(s.dur, 0, LONGEST) && maybe(s.dist, 0, FAR) && (s.dur > 0 || !!s.race), 'has a missing, zero or negative length'],
  [() => Array.isArray(s.steps) && s.steps.length > 0 && s.steps.every(step), 'has a wrong or missing step'],
  [() => !s.test || s.steps.some(x => x.z === 'max' && x.d > 0), 'is a test without a distance'],
  [() => !s.race || s.dist > 0, 'is a race without a distance'],
  [() => none(s.from) || day(s.from), 'was moved from a wrong date'],
  [() => none(s.goal) || has(E.GOALS, s.goal), 'belongs to a goal Tuned does not know'],
  [() => flag(s.tune) && flag(s.strength) && flag(s.second) && flag(s.edited) && flag(s.water), 'has a wrong kind'],
  [() => !s.tune || s.dist > 0, 'is a race without a distance'],
  [() => none(s.orig) || obj(s.orig) && typeof s.orig.title === 'string' && KINDS.includes(s.orig.kind) && num(s.orig.dur) && maybe(s.orig.dist, 0, FAR) && Array.isArray(s.orig.steps) && s.orig.steps.length > 0 && s.orig.steps.every(step), 'has a wrong record of what it was'],
  [() => none(s.off) || Array.isArray(s.off) && s.off.every(x => obj(x) && !x.off && !session(x)), 'has a wrong record of what it replaced'],
  [() => none(s.adj) || s.adj === 'ease' || s.adj === 'progress', 'has a wrong weekly change'],
  [() => flag(s.skip) && flag(s.race) && flag(s.test), 'has a wrong setting']);
function plan(p) {
  const why = first(
    [() => obj(p), 'it is not a plan'],
    [() => has(E.GOALS, p.goal), 'its goal is not one Tuned knows'],
    [() => day(p.date), 'its race date is missing or wrong'],
    [() => none(p.target) || num(p.target) && p.target > 0, 'its target time is not a positive number'],
    [() => Array.isArray(p.days) && p.days.length > 1 && p.days.every(d => whole(d, 0, 6)), 'its training days are missing or wrong'],
    [() => none(p.longDay) || whole(p.longDay, 0, 6), 'its long day is wrong'],
    [() => none(p.cross) || p.cross === '' || SPORTS.includes(p.cross), 'its cross-training sport is wrong'],
    [() => none(p.vol) || num(p.vol) && p.vol >= 0, 'its weekly amount is wrong'],
    [() => none(p.created) || day(p.created), 'the date it was made is wrong'],
    [() => none(p.start) || day(p.start) && p.start < p.date, 'its start date is wrong'],
    [() => text(p.style), 'its style is wrong'],
    [() => flag(p.water), 'its rowing setting is wrong'],
    [() => maybe(p.peakVol, 1, 3000) && maybe(p.maxLong, 1, 600) && (none(p.doubles) || Array.isArray(p.doubles) && p.doubles.every(d => whole(d, 0, 6))), 'one of its advanced settings is wrong'],
    [() => none(p.strength) || whole(p.strength, 0, 2), 'its strength setting is wrong'],
    [() => none(p.checkins) || Array.isArray(p.checkins) && p.checkins.every(c => obj(c) && day(c.week) && ['sleep', 'sore', 'mood'].every(k => whole(c[k], 0, 2)) && text(c.change)), 'one of its weekly check-ins is wrong'],
    [() => Array.isArray(p.weeks) && p.weeks.length > 0 && p.weeks.every(w => obj(w) && num(w.n) && day(w.start) && PHASES.includes(w.phase) && flag(w.cut) && (none(w.goal) || has(E.GOALS, w.goal))), 'its weeks are missing or wrong'],
    [() => Array.isArray(p.sessions) && p.sessions.length > 0, 'its sessions are missing']);
  if (why) return why;
  for (let i = 0; i < p.sessions.length; i++) { const s = session(p.sessions[i]); if (s) return `session ${i + 1} of ${p.sessions.length} ${s}`; }
  return '';
}

const KNOWN = id => id === 'profile' || id === 'plan' || id === 'tour' || /^[ah]-/.test(id);
function doc(id, x) {
  if (id === 'plan') return plan(x);
  if (id === 'profile') return profile(x);
  if (id === 'tour') return obj(x) ? '' : 'it is not a record';
  const why = (id[0] === 'a' ? activity : health)(x);
  return why || (x.id === id.slice(2) ? '' : 'its ID does not match');
}
/* What to call a record that may be damaged. */
const showDay = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
function nameOf(id, x) {
  if (id === 'plan') return 'Plan'; if (id === 'profile') return 'Profile'; if (id === 'tour') return 'Tour record';
  const act = id[0] === 'a', d = obj(x) && (act ? x.date : x.start), word = act ? { run: 'Run', row: 'Row', bike: 'Ride', swim: 'Swim' }[obj(x) && x.sport] || 'Activity' : 'Health entry';
  return day(d) ? `${word} on ${showDay(d)}` : `${word} with no usable date`;
}
/* Read a whole backup before any of it is used. Throws with the reason, or returns {docs, fast}, where `fast` lists
   activities quicker than any world record: they are left out, while anything malformed rejects the file. */
function backup(raw) {
  let file; try { file = JSON.parse(raw); } catch (e) { throw new Error('The file is damaged or incomplete, so it cannot be read.'); }
  if (!obj(file) || !obj(file.docs)) throw new Error('This is not a Tuned backup.');
  const ids = Object.keys(file.docs).filter(KNOWN), wrong = ids.map(id => [id, doc(id, file.docs[id])]).filter(x => x[1]), docs = {}, fast = [];
  if (!ids.length) throw new Error('This backup is empty.');
  if (wrong.length) throw new Error(wrong.slice(0, 3).map(([id, why]) => `${nameOf(id, file.docs[id])}: ${why}.`).join(' ') + (wrong.length > 3 ? ` ${wrong.length - 3} more ${wrong.length === 4 ? 'record is' : 'records are'} also wrong.` : ''));
  const p = file.docs.plan, bench = (file.docs.profile || {}).bench || {};
  if (p && p.target && tooFast(E.GOALS[p.goal].sport, E.GOALS[p.goal].dist, p.target)) throw new Error('Plan: its target time is faster than the world record.');
  for (const s of ['run', 'row']) if (bench[s] && tooFast(s, bench[s].dist, bench[s].dur)) throw new Error(`Profile: its recent ${s === 'run' ? 'running' : 'rowing'} result is faster than the world record.`);
  for (const id of ids) { const x = file.docs[id]; if (id[0] === 'a' && tooFast(x.sport, x.dist, x.dur)) fast.push(nameOf(id, x)); else docs[id] = x; }
  if (!Object.keys(docs).length) throw new Error('Every activity in it is faster than the world record.');
  return { docs, fast };
}

const api = { topSpeed, tooFast, tooSlow, activity, health, profile, plan, doc, known: KNOWN, nameOf, backup };
root.Checks = api;
if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

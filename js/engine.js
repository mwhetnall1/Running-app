/* Training engine: pure functions only, no page or storage access, so it can be tested in Node.
   Distances are metres, durations seconds and dates 'YYYY-MM-DD' unless a name says otherwise. */
(function (root) {
'use strict';

/* ---------- small helpers ---------- */
const DAY = 86400000;
const toMs = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const addDays = (d, n) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);      // b - a
const dow = d => (new Date(toMs(d)).getUTCDay() + 6) % 7;              // Monday = 0
const monday = d => addDays(d, -dow(d));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const roundTo = (x, step) => Math.round(x / step) * step;

/* ---------- running: Daniels & Gilbert oxygen-cost and duration curves ---------- */
const vo2AtSpeed = v => -4.60 + 0.182258 * v + 0.000104 * v * v;       // v in m/min
const speedAtVo2 = o => (-0.182258 + Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * (o + 4.60))) / (2 * 0.000104);
const fractionAtTime = min => 0.8 + 0.1894393 * Math.exp(-0.012778 * min) + 0.2989558 * Math.exp(-0.1932605 * min);

function vdot(dist, sec) {
  if (!(dist > 0) || !(sec > 0)) return null;
  const min = sec / 60;
  return vo2AtSpeed(dist / min) / fractionAtTime(min);
}
/* Race time for a VDOT: vdot() falls steadily as time grows, so bisect. */
function timeForVdot(vd, dist) {
  let lo = dist / 1000 * 120, hi = dist / 1000 * 1200;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vdot(dist, mid) > vd) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
/* Shorter-race equivalents are too fast for most recreational marathoners (Vickers & Vertosick 2016).
   This correction is our own rule of thumb: +10% at 25 km/week or less, fading to 0 at 80 km/week. */
const marathonPenalty = weekKm => 0.10 * clamp((80 - (weekKm || 0)) / 55, 0, 1);
const slowdown = (dist, weekKm) => dist > 40000 ? 1 + marathonPenalty(weekKm) : 1;
function predictRun(vd, dist, weekKm) {
  return timeForVdot(vd, dist) * slowdown(dist, weekKm);
}
/* Training paces in sec/km. Ranges are [slow, fast]. */
function runPaces(vd, weekKm) {
  const at = f => 60000 / speedAtVo2(vd * f);
  const race = d => predictRun(vd, d, weekKm) / d * 1000;
  return {
    easy: [at(0.62), at(0.72)], long: [at(0.62), at(0.72)], steady: [at(0.75), at(0.80)],
    marathon: race(42195), half: race(21097.5), subthreshold: [at(0.82), at(0.86)], threshold: at(0.88), tenk: race(10000),
    interval: at(0.975), fivek: race(5000), rep: race(1609.34)
  };
}

/* ---------- rowing: Concept2 power curve and Paul's law ---------- */
const splitToWatts = split => 2.80 / (split / 500) ** 3;
const wattsToSplit = w => 500 * Math.cbrt(2.80 / w);
/* Paul's law: about 5 s/500 m slower for each doubling of distance. */
const paulSplit = (split, from, to) => split + 5 * Math.log2(to / from);
const row2kSplit = (dist, sec) => paulSplit(sec / dist * 500, dist, 2000);
const predictRow = (split2k, dist) => paulSplit(split2k, 2000, dist) * dist / 500;
/* Splits in sec/500 m as shares of 2k power, with stroke-rate guides. */
function rowSplits(split2k) {
  const w = splitToWatts(split2k), at = f => wattsToSplit(w * f);
  return {
    ut2: [at(0.50), at(0.60)], ut1: [at(0.62), at(0.72)], at: [at(0.76), at(0.85)],
    tr: [at(0.90), at(1.0)], race: split2k, an: [at(1.08), at(1.25)]
  };
}
const ROW_RATE = { ut2: '18-20', ut1: '20-22', at: '24-26', tr: '26-30', race: '30-34', an: '32-36' }, RACE_RATE = { row2k: '30-34', row5k: '26-30', row6k: '26-30', row10k: '24-28' };
const strokeRate = (z, goal) => z === 'race' && RACE_RATE[goal] || ROW_RATE[z];
/* On the water: distance pieces become the time they take at about 2:00 per 500 m, because boat, wind and stream change speed. */
const onWater = steps => steps.map(({ d, ...x }) => d ? { ...x, t: d < 400 ? Math.max(30, Math.round(d * 0.24 / 15) * 15) : Math.round(d * 0.24 / 60) * 60 } : x);

/* ---------- heart rate ---------- */
const maxHr = p => p.maxHr || (p.age ? Math.round(208 - 0.7 * p.age) : null);   // Tanaka 2001
/* Zone name -> share of heart-rate reserve (Karvonen), or of max HR if resting HR is unknown. */
const HR_BANDS = {
  easy: [0.58, 0.72, 0.65, 0.78], steady: [0.72, 0.82, 0.78, 0.86], threshold: [0.82, 0.90, 0.86, 0.92], hard: [0.90, 1, 0.92, 1]
};
function hrRange(p, band) {
  const own = p.zones && p.zones.hr && p.zones.hr[band]; if (own) return own;   // the person's own zones come first
  const mx = maxHr(p), b = HR_BANDS[band];
  if (!mx || !b) return null;
  if (p.restHr) return [0, 1].map(i => Math.round(p.restHr + b[i] * (mx - p.restHr)));
  return [2, 3].map(i => Math.round(b[i] * mx));
}

/* ---------- training load ----------
   100 points = one hour at threshold. Average heart rate gives a Banister TRIMP; without it
   we use session RPE x minutes (Foster), scaled so that an hour at RPE 7 is also 100. */
const trimpRate = r => r * 0.64 * Math.exp(1.92 * r);
function load(a, p) {
  const min = a.dur / 60, mx = maxHr(p || {});
  if (a.hr && mx && !p.noHr) {                                           // noHr: a condition or medicine makes heart rate misleading
    const rest = (p && p.restHr) || 60;
    const r = clamp((a.hr - rest) / (mx - rest), 0, 1);
    return min * trimpRate(r) / (60 * trimpRate(0.85)) * 100;
  }
  return min * (a.rpe || 4) / 420 * 100;
}
/* Daily fitness (42-day) and fatigue (7-day) exponentially weighted averages. */
function loadSeries(acts, p, today) {
  if (!acts.length) return [];
  const by = {};
  let first = today;
  for (const a of acts) {
    if (a.date > today) continue;
    by[a.date] = (by[a.date] || 0) + load(a, p);
    if (a.date < first) first = a.date;
  }
  const out = [];
  let fit = 0, fat = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const x = by[d] || 0;
    fit += (x - fit) * (1 - Math.exp(-1 / 42));
    fat += (x - fat) * (1 - Math.exp(-1 / 7));
    out.push({ date: d, load: x, fitness: fit, fatigue: fat, form: fit - fat });
  }
  return out;
}

/* ---------- current fitness from the log ---------- */
const isMax = a => a.type === 'race' || a.type === 'test';
/* A nearly all-out workout (9 or 10 of 10) shows you are at least that fit. Planned sessions do not count: their
   average includes warm-ups and recoveries. Easy and long sessions say nothing about how fast you could race. */
const isHardEffort = a => a.type === 'workout' && a.rpe >= 9 && !a.planId;
const WINDOW = 120, FADE = 30;                                            // days a result counts for, and days over which it bows out
/* Efforts are ranked best first, and each can claim a share of the estimate, from 0 to 1:
   - a real effort proves you were at least that fit, so one nothing contradicts claims all of it;
   - a slower race or test on a later day contradicts it. The two then split the estimate by recency, so the older one loses ground daily;
   - over its last 30 days in the window every claim fades to nothing, so no result leaves with a jump.
   The best effort takes its claim, and each lower one only what it claims beyond that, so repeats of an old time do not add up.
   Races and tests are trusted; hard workouts only set a floor. With neither there is no estimate, and training is guided by effort.
   entered: weekly km from the goal form. */
function estimateFitness(acts, profile, sport, today, entered) {
  const run = sport === 'run', c = [], lo = run ? 1500 : 500, hi = run ? 43000 : 22000;
  const add = a => {
    const age = a.date ? diffDays(a.date, today) : -1;                    // a result without a date cannot be placed, so it is not used
    if (!(age >= 0 && age < WINDOW) || !(a.dist >= lo && a.dist <= hi) || !(a.dur > 0)) return;
    // undo the low-mileage slowdown in a marathon, so that a marathon predicts itself
    const v = run ? vdot(a.dist, a.dur / slowdown(a.dist, a.dist > 40000 ? weeklyRun(acts, entered, a.date).km : 0)) : -row2kSplit(a.dist, a.dur);
    if (run && (v < 12 || v > 88)) return;                               // GPS or typing error
    c.push({ v, max: isMax(a), date: a.date, dist: a.dist, dur: a.dur, w: 1 - age / WINDOW, fade: Math.min(1, (WINDOW - age) / FADE) });
  };
  for (const a of acts) if (a.sport === sport && !a.water && (isMax(a) || isHardEffort(a))) add(a);   // boat speed says nothing certain about erg speed
  const b = profile && profile.bench && profile.bench[sport];
  if (b && b.date && !acts.some(a => a.sport === sport && isMax(a) && a.date === b.date && Math.abs(a.dist / b.dist - 1) < 0.02)) add({ ...b, type: 'race' });
  if (!c.length) return null;
  c.sort((x, y) => y.v - x.v);
  const maxes = c.filter(x => x.max), used = [];
  let taken = 0;
  for (const x of c) {
    const against = maxes.reduce((t, m) => t + (m.date > x.date && m.v < x.v ? m.w : 0), 0), claim = x.fade * x.w / (x.w + against);
    if (claim > taken) { used.push({ v: x.v, max: x.max, date: x.date, dist: x.dist, dur: x.dur, share: claim - taken }); taken = claim; }
  }
  for (const u of used) u.share /= taken;
  const v = used.reduce((t, u) => t + u.v * u.share, 0);
  used.sort((x, y) => y.share - x.share);
  return { value: run ? v : -v, floor: !maxes.length, from: used[0], used };
}
/* The person's own easy pace (sec/km) or split (sec/500 m): the middle of their last few easy and long sessions. */
function usualEasy(acts, sport, today) {
  const per = sport === 'run' ? 1000 : 500, from = addDays(today, -60);
  const l = acts.filter(a => a.sport === sport && (a.type === 'easy' || a.type === 'long') && !(a.rpe > 4) && !a.review && !a.water && a.date > from && a.date <= today && a.dist >= 1000 && a.dur > 0)
    .sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 7).map(a => a.dur / a.dist * per).sort((a, b) => a - b);
  return l.length ? (l[(l.length - 1) >> 1] + l[l.length >> 1]) / 2 : null;
}
/* Fitness for sizing a plan, never shown: a real result if there is one, otherwise a cautious guess from easy pace. */
function sizingFit(fit, easy, sport) {
  if (fit) return fit.value;
  if (!easy) return null;
  return sport === 'run' ? clamp(vo2AtSpeed(60000 / easy) / 0.67, 20, 60) : clamp(wattsToSplit(splitToWatts(easy) / 0.55), 90, 170);
}
/* ---------- how hard the training was ----------
   Shares of an activity's time that count as easy, moderate and hard. A workout's warm-up, rests and cool-down are easy, so only part
   of it counts. kind: the planned session it completed, if any. Threshold and steady work is moderate; intervals and races are hard.
   A workout outside the plan is judged by how it felt. The shares are a rule of thumb. */
function intensity(a, kind) {
  const rpe = a.rpe || (a.type === 'workout' ? 7 : 4), mid = ['threshold', 'steady'].includes(kind), high = kind === 'hard';
  if (a.type === 'race' || a.type === 'test') return [0.3, 0, 0.7];
  if (mid || high || a.type === 'workout') return high || !mid && rpe >= 8 ? [0.6, 0, 0.4] : [0.6, 0.4, 0];
  return rpe >= 7 ? [0.2, 0, 0.8] : rpe >= 5 ? [0.2, 0.8, 0] : [1, 0, 0];
}
/* One line of advice on the balance, as {ok, text}, for the training style the person chose. pct: [easy, moderate, hard]. */
function balance(style, [easy, mid, hard]) {
  if (easy < 75) return { ok: false, text: 'Aim for about 80% easy. Too much harder work adds fatigue without much extra gain.' };
  if (style === 'polarised' && mid > hard && mid > 5) return { ok: false, text: 'Polarised training keeps the middle small. Make easy days easier and hard days properly hard.' };
  if (style === 'threshold' && hard > mid && hard > 8) return { ok: false, text: 'Threshold training is mostly controlled work. Ease your hard sessions back until you could do a little more.' };
  return { ok: true, text: { polarised: 'A good polarised balance: mostly easy, with the rest properly hard.', threshold: 'A good threshold balance: mostly easy, with the rest controlled.' }[style] || 'Endurance athletes typically keep about 80% easy.' };
}
/* ---------- what an imported activity probably was ----------
   From its name first, then from its pace beside the person's easy pace. Only ever a suggestion, for them to confirm. */
const guessType = (a, easy) => {
  const n = a.notes || '', per = a.sport === 'run' ? 1000 : a.sport === 'row' ? 500 : 0, pace = per && a.dist && a.dur ? a.dur / a.dist * per : 0;
  if (/\b(pre|post)[- ]?race\b|\brace[- ](pace|prep|week|split)/i.test(n)) return /pace|split/i.test(n) ? 'workout' : a.type;
  if (/\b(time[- ]trial|tt|2k test|5k test|fitness test)\b/i.test(n)) return 'test';
  if (/\b(race|raced|racing|park ?run|regatta|championships?)\b/i.test(n)) return 'race';
  if (/\b(intervals?|tempo|threshold|fartlek|reps|repeats|speed ?work|vo2 ?max|hill (reps|repeats|sprints))\b/i.test(n)) return 'workout';
  return easy && pace && a.dist >= 1500 && pace < easy * 0.87 ? 'workout' : a.type;
};
/* Average weekly volume over the last four complete-ish weeks: km for running, minutes for rowing. */
function weeklyVolume(acts, sport, today, weeks) {
  const n = weeks || 4, from = addDays(today, -7 * n);
  const s = acts.filter(a => a.sport === sport && a.date > from && a.date <= today);
  const sum = s.reduce((t, a) => t + (sport === 'run' ? a.dist / 1000 : a.dur / 60), 0);
  return sum / n;
}
/* Weekly running distance behind marathon estimates, in km. With six weeks of log it is the six-week average. Until then the log
   is incomplete, so it is the higher of the average so far and the distance entered in the goal form.
   Six weeks of log: the first run is six weeks back, and six different weeks of the result window have a run, so one old race is not enough. */
function weeklyRun(acts, entered, today) {
  const dates = acts.filter(a => a.sport === 'run' && a.date <= today).map(a => a.date), typed = entered > 0 ? entered : 0;
  if (!dates.length) return { km: typed, from: typed ? 'entered' : 'none', full: false };
  const days = diffDays(dates.reduce((x, d) => d < x ? d : x), today) + 1, n = Math.min(6, Math.ceil(days / 7));
  const full = days >= 42 && new Set(dates.filter(d => d > addDays(today, -WINDOW)).map(monday)).size >= 6, km = weeklyVolume(acts, 'run', today, n);
  return full || km >= typed && km > 0 ? { km, from: 'log', full } : { km: typed, from: typed ? 'entered' : 'none', full };
}
const longestRecent = (acts, sport, today) => Math.max(0, ...acts
  .filter(a => a.sport === sport && a.date > addDays(today, -30) && a.date <= today)
  .map(a => sport === 'run' ? a.dist / 1000 : a.dur / 60));

/* ---------- how far a session may go ----------
   The one rule for both the plan and its warnings: at most 10% beyond the longest of the last 30 days (Frandsen et al. 2025),
   or 15% for rowing, which has no impact. On short sessions that is too little to notice, so they may grow by one small step. */
const GROW = { run: { min: 3, step: 0.5, pct: 1.10, short: 5 }, row: { min: 25, step: 5, pct: 1.15, short: 35 } };   // km, minutes
const nextLongest = (longest, sport) => { const w = GROW[sport]; return Math.max(w.min, longest + w.step, longest * w.pct); };

/* ---------- goals ----------
   cap: weekly volume the plan builds towards per training day; long: longest session; need: the shortest peak long session
   that prepares you for the race (a rule of thumb).
   Units are km for running and minutes for rowing. */
const GOALS = {
  run5k:    { sport: 'run', name: '5K', dist: 5000, weeks: 8, minWeeks: 5, perDay: 10, cap: 55, long: 14, need: 5, longMin: 90, taper: [0.75] },
  run10k:   { sport: 'run', name: '10K', dist: 10000, weeks: 10, minWeeks: 6, perDay: 11, cap: 65, long: 18, need: 6, longMin: 105, taper: [0.70] },
  half:     { sport: 'run', name: 'Half marathon', dist: 21097.5, weeks: 12, minWeeks: 8, perDay: 12.5, cap: 75, long: 21, need: 14, longMin: 135, taper: [0.60, 0.80] },
  marathon: { sport: 'run', name: 'Marathon', dist: 42195, weeks: 18, minWeeks: 12, perDay: 15, cap: 95, long: 32, need: 24, longMin: 180, taper: [0.55, 0.75] },
  row2k:    { sport: 'row', name: '2k row', dist: 2000, weeks: 10, minWeeks: 5, perDay: 60, cap: 360, long: 80, need: 40, longMin: 80, taper: [0.60] },
  row5k:    { sport: 'row', name: '5k row', dist: 5000, weeks: 10, minWeeks: 5, perDay: 62, cap: 380, long: 90, need: 45, longMin: 90, taper: [0.65] },
  row6k:    { sport: 'row', name: '6k row', dist: 6000, weeks: 10, minWeeks: 5, perDay: 62, cap: 380, long: 90, need: 45, longMin: 90, taper: [0.65] },
  row10k:   { sport: 'row', name: '10k row', dist: 10000, weeks: 12, minWeeks: 6, perDay: 65, cap: 400, long: 100, need: 60, longMin: 100, taper: [0.65] }
};

/* ---------- the one calculation behind every prediction and target pace ----------
   Screens ask this for times, ranges, paces and verdicts, and never work them out themselves.
   entered: weekly km from the goal form, or 0. */
function outlook(o) {
  const { acts, profile, today, entered } = o, week = weeklyRun(acts, entered, today);
  const fit = { run: estimateFitness(acts, profile, 'run', today, entered), row: estimateFitness(acts, profile, 'row', today) };
  /* Predicted time today, with its likely range. Two parts, combined as independent errors:
     - race-to-race variation: about 2% for road races and 3% for halves and marathons (Hopkins & Hewson 2001: 1.2-1.9% and 2.6-4.2%
       in faster runners, more in slower ones), and 1% for a 2k row (Smith & Hopkins 2012);
     - predicting from another distance: 1% per doubling, which is a judgement, but 6% in all for a marathon predicted from a shorter
       race (Vickers & Vertosick 2016: root mean square error about 15 minutes).
     That is one standard deviation, so about two results in three should fall inside. */
  const predict = (sport, dist) => {
    const f = fit[sport], run = sport === 'run'; if (!f) return null;
    const now = run ? predictRun(f.value, dist, week.km) : predictRow(f.value, dist), race = !run ? 0.01 : dist > 15000 ? 0.03 : 0.02;
    const sd = Math.sqrt(f.used.reduce((t, u) => t + u.share * (run && dist > 40000 && u.dist < 40000 ? 0.06 ** 2 : race ** 2 + (0.01 * Math.log2(dist / u.dist)) ** 2), 0));
    const step = !run ? 1 : now < 3600 ? 5 : now < 9000 ? 30 : 60;
    return { now, pace: now / dist * (run ? 1000 : 500), lo: Math.floor(now * (1 - sd) / step) * step, hi: Math.ceil(now * (1 + sd) / step) * step };
  };
  return {
    fit, week, predict,
    paces: fit.run && runPaces(fit.run.value, week.km), splits: fit.row && rowSplits(fit.row.value),
    /* Rehearse goal pace only when it is within reach; otherwise rehearse just beyond current race pace. With no result to judge
       the goal by there is no race pace at all, and those sessions go by effort. */
    racePace(goalKey, target) {
      const g = GOALS[goalKey], run = g.sport === 'run', now = predict(g.sport, g.dist), goal = target ? target / g.dist * (run ? 1000 : 500) : null;
      return !now ? null : goal ? Math.max(goal, now.pace * (run ? 0.96 : 0.97)) : now.pace;
    }
  };
}

/* ---------- goal check ---------- */
/* Improvement that counts as realistic, and as ambitious: share of race time for running, of power for rowing. RATE is the gain in the
   first week. Gains then level off: gainWeeks() is how many such weeks a block of training is worth, never more than TAU however long.
   That runners gain less as they get fitter is well known; the rates and the 16-week constant are our own judgement.
   An unlikely target comes with the fastest times inside each limit, rounded so that they stay inside it. */
const TAU = 16, gainWeeks = w => TAU * (1 - Math.exp(-Math.max(w, 1) / TAU));
/* What the check assumes, in words. */
function gainNote(goalKey, weeks) {
  const sport = GOALS[goalKey].sport, [a, b] = RATE[sport].map(r => (r * gainWeeks(weeks) * 100).toFixed(1).replace('.0', '')), w = Math.max(1, weeks);
  return `Tuned assumes gains slow down over time: in ${w} ${w === 1 ? 'week' : 'weeks'}, about ${a}% ${sport === 'run' ? 'faster' : 'more power'} counts as realistic and ${b}% as ambitious. That is a judgement, not a measured limit, and newer athletes can gain more.`;
}
const RATE = { run: [0.0035, 0.007], row: [0.007, 0.014] };
function reachable(goalKey, look, weeks) {
  const g = GOALS[goalKey], w = gainWeeks(weeks), now = look.predict(g.sport, g.dist).now;
  const [realistic, ambitious] = RATE[g.sport].map(r => {
    if (g.sport === 'run') return Math.ceil(now * (1 - r * w) / 5) * 5;
    return Math.ceil(wattsToSplit(splitToWatts(now / g.dist * 500) * (1 + r * w)) * g.dist / 500 * 10) / 10;
  });
  return { sport: g.sport, realistic, ambitious };
}
/* Warnings about the plan itself. vol: weekly km or minutes the plan starts from. */
function setupNotes(goalKey, weeks, vol) {
  const g = GOALS[goalKey], out = [];
  if (weeks < g.minWeeks) out.push({ level: 'warn', text: `${weeks} ${weeks === 1 ? 'week' : 'weeks'} is short for this goal. ${g.minWeeks}+ gives time to adapt, so treat this block as sharpening.` });
  if (goalKey === 'marathon' && vol < 25) out.push({ level: 'warn', text: 'Marathon plans are safest from a base of 25 km a week or more. Consider a half marathon first, or a later race.' });
  if (goalKey === 'half' && vol < 12) out.push({ level: 'warn', text: 'You are starting from low mileage. Finishing comfortably is a better first aim than a time.' });
  return out;
}
/* The single verdict on a target, shown by both the goal form and the estimate card. It reads the same estimate and range as the
   card, so a target inside today's range is never called unlikely, and an estimate that is only a minimum never rules one out. */
function goalCheck(goalKey, target, look, weeks) {
  const g = GOALS[goalKey], run = g.sport === 'run', est = look.predict(g.sport, g.dist);
  if (!target) return null;
  if (!est) return { level: 'warn', unproven: true, text: 'This target cannot be checked yet, because there is no recent race or time trial to compare it with. Until you log one, race-pace sessions go by effort instead of this time.' };
  const gap = est.now - target, share = gap / est.now;
  if (share <= (run ? 0.002 : 0.0015)) return { level: 'ok', text: `Your recent results already point to this time.${share < -0.005 ? ' You could aim higher.' : ''}` };
  const watts = t => splitToWatts(t / g.dist * 500), need = run ? share : watts(target) / watts(est.now) - 1, rate = need / gainWeeks(weeks);
  const s = Math.round(gap), by = gap < 60 ? (run ? s : gap.toFixed(1)) + ' s' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
  const size = `${by} faster than your middle estimate${run ? ` (${(need * 100).toFixed(1)}%)` : `, or ${(need * 100).toFixed(0)}% more power (${Math.round(watts(est.now))} to ${Math.round(watts(target))} W)`}, with ${weeks < 1 ? 'less than a week' : weeks === 1 ? '1 week' : weeks + ' weeks'} of training to go.`;
  const inside = target >= est.lo, where = inside ? 'It is inside your likely range today.' : 'It is faster than your likely range today.';
  if (rate <= RATE[g.sport][0]) return { level: 'ok', text: `Realistic: ${size} ${where}` };
  if (look.fit[g.sport].floor) return { level: 'warn', text: `Hard to judge: ${size} That estimate comes from hard workouts only, so you may be faster. Log a race or time trial to check.` };
  if (inside || rate <= RATE[g.sport][1]) return { level: 'warn', text: `Ambitious: ${size} ${where}` };
  return { level: 'bad', text: `Unlikely: ${size} ${where} Pick a nearer target or a later date.`, options: reachable(goalKey, look, weeks) };
}

/* ---------- session building ----------
   A step is {n, d (metres) | t (seconds), z (zone), r (recovery seconds), label}.
   Zones resolve to live paces at display time, so the plan speeds up as you do. */
const est = {                                                            // sec/km used only for sizing
  run: (paces, z) => { const p = paces[z]; return p ? (Array.isArray(p) ? (p[0] + p[1]) / 2 : p) : paces.easy[0]; }
};
function sizeRun(steps, paces) {
  let m = 0, s = 0;
  for (const st of steps) {
    const n = st.n || 1, pace = est.run(paces, st.z), jog = paces.easy[0] * 1.1;
    const d = st.d || st.t / pace * 1000, t = st.t || st.d / 1000 * pace;
    const rest = (st.r || 0) * n;
    m += n * d + (st.r ? rest / jog * 1000 : 0);
    s += n * t + rest;
  }
  return { dist: Math.round(m), dur: Math.round(s) };
}
const sizeRow = steps => ({ dur: steps.reduce((s, x) => s + (x.n || 1) * ((x.t || x.d * 0.24) + (x.r || 0)), 0) });

function runQuality(kind, V, paces, goalPaceZone, prog) {
  const wu = V < 25 ? 1500 : 2000, cd = V < 25 ? 1000 : 1500;
  const wrap = main => [{ d: wu, z: 'easy', label: 'Warm up' }, ...main, { d: cd, z: 'easy', label: 'Cool down' }];
  const vol = (share, lo, hi) => clamp(V * share * (0.85 + 0.15 * prog), lo, hi);     // km of hard running
  switch (kind) {
    case 'hills': {
      const n = clamp(Math.round(V / 6), 5, 10);
      return { title: 'Hill repeats', kind: 'hard', why: 'Short climbs build leg strength and stride power with less impact than flat sprints.',
        steps: wrap([{ n, t: 60, z: 'hill', r: 120, label: 'Uphill, strong and tall' }]) };
    }
    case 'strides':
      return { title: 'Easy run with strides', kind: 'easy', why: 'Relaxed fast running sharpens form without adding fatigue.',
        steps: [{ d: Math.max(3000, roundTo(V * 0.18, 0.5) * 1000), z: 'easy', label: 'Easy' }, { n: 6, t: 20, z: 'rep', r: 70, label: 'Fast but relaxed' }] };
    case 'tempo': {
      const min = clamp(vol(0.10, 1.5, 12) * paces.threshold / 60, 12, 42);
      const rep = min >= 30 ? 10 : min >= 18 ? 6 : 4, n = Math.max(2, Math.round(min / rep));
      return { title: 'Threshold intervals', kind: 'threshold', why: 'Raises the pace you can hold for about an hour, the strongest lever from 10K upwards.',
        steps: wrap([{ n, t: rep * 60, z: 'threshold', r: rep >= 10 ? 120 : 75, label: 'Comfortably hard' }]) };
    }
    case 'subLong': case 'subShort': {                                    // sized like 'tempo', at the slower pace
      const min = clamp(vol(0.10, 1.5, 12) * est.run(paces, 'subthreshold') / 60, 12, 42);
      const rep = kind === 'subShort' ? 3 : min >= 24 ? 8 : 6, n = Math.max(2, Math.round(min / rep));
      return { title: kind === 'subShort' ? 'Short controlled intervals' : 'Long controlled intervals', kind: 'threshold', why: 'Steady work just below threshold. Finish feeling you could do more.',
        steps: wrap([{ n, t: rep * 60, z: 'subthreshold', r: 60, label: 'Controlled, not all-out' }]) };
    }
    case 'vo2': {
      const rep = paces.interval > 330 ? 600 : paces.interval > 270 ? 800 : 1000;    // keeps reps near 3-5 min
      const n = clamp(Math.round(vol(0.08, 2.4, 8) * 1000 / rep), 4, 8);
      return { title: 'VO2max intervals', kind: 'hard', why: 'Three to five minute repeats near maximal oxygen uptake raise your aerobic ceiling.',
        steps: wrap([{ n, d: rep, z: 'interval', r: Math.round(rep / 1000 * paces.interval * 0.7 / 15) * 15, label: 'Hard, even effort' }]) };
    }
    case 'reps': {
      const n = clamp(Math.round(vol(0.05, 1.6, 4) * 1000 / 400), 4, 10);
      return { title: '400 m repetitions', kind: 'hard', why: 'Mile-pace running with full recovery improves speed and running economy.',
        steps: wrap([{ n, d: 400, z: 'rep', r: 150, label: 'Fast and smooth' }]) };
    }
    case 'race5k': {
      const n = clamp(Math.round(vol(0.08, 3, 5)), 3, 5);
      return { title: '5K-pace intervals', kind: 'hard', why: 'Rehearses the exact effort of race day.', steps: wrap([{ n, d: 1000, z: goalPaceZone, r: 120, label: 'Race pace' }]) };
    }
    case 'race10k': {
      const n = clamp(Math.round(vol(0.12, 4, 8) / 2), 2, 4);
      return { title: '10K-pace intervals', kind: 'threshold', why: 'Longer blocks at race pace teach you to settle in and hold it.', steps: wrap([{ n, d: 2000, z: goalPaceZone, r: 120, label: 'Race pace' }]) };
    }
    case 'raceHalf': {
      const n = clamp(Math.round(vol(0.16, 5, 12) / 3), 2, 4);
      return { title: 'Half-marathon-pace blocks', kind: 'threshold', why: 'Builds confidence and fuel economy at race pace.', steps: wrap([{ n, d: 3000, z: goalPaceZone, r: 90, label: 'Race pace' }]) };
    }
    case 'raceMar': {
      const n = clamp(Math.round(vol(0.18, 6, 12) / 3), 2, 4);
      return { title: 'Marathon-pace blocks', kind: 'steady', why: 'Makes marathon pace feel familiar and trains fat use at that speed.', steps: wrap([{ n, d: 3000, z: goalPaceZone, r: 60, label: 'Race pace' }]) };
    }
    case 'test': {
      const d = V < 20 ? 3000 : 5000;
      return { title: `${d / 1000}K time trial`, kind: 'hard', test: true, why: 'Log it as a test and every pace in your plan updates.', steps: wrap([{ d, z: 'max', label: 'Even, all-out effort' }]) };
    }
  }
}
/* Keep a session inside a limit (km or minutes): fewer repeats, then less warm-up and cool-down, then shorter repeats. */
function fitSession(q, limit, run) {
  const [first, main, cool] = q.steps, k = run ? 'd' : 't';
  const over = () => (run ? sizeRun(q.steps, run).dist / 1000 : sizeRow(q.steps).dur / 60) > limit + 1e-9;
  const trim = (x, key, by, min) => { while (x && x[key] && over() && x[key] - by >= min) x[key] -= by; };
  trim(main, 'n', 1, 3);
  trim(first, k, run ? 500 : 60, run ? 1000 : 300); trim(cool, k, run ? 500 : 60, run ? 500 : 180);
  trim(main, 'n', 1, 2);
  if (q.test && run) for (const d of [3000, 2000]) if (over() && main.d > d) { main.d = d; q.title = `${d / 1000}K time trial`; }
  const u = main.d ? 'd' : 't', by = main.d ? 100 : 30, min = main.d ? 300 : 60;
  while (main.n && over() && main[u] > min) {
    const to = Math.max(min, Math.floor(main[u] * 0.8 / by) * by);
    main.r = Math.max(45, roundTo(main.r * to / main[u], 15)); main[u] = to;
  }
  if (main.d) q.title = q.title.replace(/^\d+(?= m )/, main.d);
  return q;
}
function rowQuality(kind, V, prog, goalPaceZone) {
  const wrap = main => [{ t: 600, z: 'ut2', label: 'Warm up' }, ...main, { t: 300, z: 'ut2', label: 'Cool down' }];
  switch (kind) {
    case 'ut1': return { title: 'UT1 steady blocks', kind: 'steady', why: 'Firm aerobic work that builds stroke power at a low rate.', steps: wrap([{ n: V < 150 ? 2 : 3, t: 720 + Math.round(prog * 3) * 60, z: 'ut1', r: 120, label: 'Firm, controlled' }]) };
    case 'at': return { title: 'Threshold pieces', kind: 'threshold', why: 'Raises the power you can sustain before lactate builds up.', steps: wrap([{ n: V < 150 ? 2 : 3, t: 480 + Math.round(prog * 4) * 60, z: 'at', r: 180, label: 'Comfortably hard' }]) };
    case 'tr': return { title: '1000 m intervals', kind: 'hard', why: 'A 2k is roughly 80% aerobic. These repeats raise your maximal oxygen uptake.', steps: wrap([{ n: V < 150 ? 3 : prog > 0.5 ? 5 : 4, d: 1000, z: 'tr', r: 270, label: 'Hard, hold your split' }]) };
    case 'race2k': return { title: '500 m race-pace intervals', kind: 'hard', why: 'Locks in your target split and stroke rate.', steps: wrap([{ n: V < 150 ? 5 : prog > 0.5 ? 8 : 6, d: 500, z: goalPaceZone, r: 150, label: 'Race split' }]) };
    case 'race5k': return { title: '5k-pace intervals', kind: 'threshold', why: 'Rehearses race split in manageable blocks.', steps: wrap([{ n: V < 150 ? 3 : 4, d: 1500, z: goalPaceZone, r: 180, label: 'Race split' }]) };
    case 'race6k': return { title: '6k-pace intervals', kind: 'threshold', why: 'Rehearses race split in manageable blocks.', steps: wrap([{ n: V < 150 ? 2 : prog > 0.5 ? 4 : 3, d: 2000, z: goalPaceZone, r: 180, label: 'Race split' }]) };
    case 'race10k': return { title: '10k-pace intervals', kind: 'threshold', why: 'Long pieces at race split, with short rests, teach you to hold it when tired.', steps: wrap([{ n: V < 150 ? 2 : 3, d: V < 150 ? 2500 : 3000, z: goalPaceZone, r: 150, label: 'Race split' }]) };
    case 'an': return { title: 'One-minute sprints', kind: 'hard', why: 'Develops the anaerobic power behind your start and final 300 m.', steps: wrap([{ n: V < 150 ? 6 : 8, t: 60, z: 'an', r: 120, label: 'Powerful, clean strokes' }]) };
    // offered as swaps only
    case 'atShort': return { title: 'Short threshold pieces', kind: 'threshold', why: 'The same effort in smaller blocks, so your technique holds together.', steps: wrap([{ n: V < 150 ? 4 : 6, t: 300, z: 'at', r: 90, label: 'Comfortably hard' }]) };
    case 'trShort': return { title: '750 m intervals', kind: 'hard', why: 'Slightly shorter than 1000s, with less rest, for the same aerobic stress.', steps: wrap([{ n: V < 150 ? 4 : 6, d: 750, z: 'tr', r: 180, label: 'Hard, hold your split' }]) };
    case 'ut1Long': return { title: 'Long UT1 pieces', kind: 'steady', why: 'Fewer, longer blocks of firm work at a low rate.', steps: wrap([{ n: 2, t: V < 150 ? 900 : 1200, z: 'ut1', r: 120, label: 'Firm, controlled' }]) };
    case 'test': return { title: '2k test', kind: 'hard', test: true, why: 'Log it as a test and every split in your plan updates.', steps: wrap([{ d: 2000, z: 'max', label: 'All-out, even splits' }]) };
  }
}
const MENU = {                                                           // [first hard session, second], by phase
  run5k:    { base: [['hills', 'strides'], ['tempo']], build: [['vo2'], ['tempo', 'reps']], peak: [['race5k'], ['reps', 'tempo']] },
  run10k:   { base: [['hills', 'strides'], ['tempo']], build: [['tempo'], ['vo2']], peak: [['race10k'], ['vo2', 'tempo']] },
  half:     { base: [['tempo'], ['hills', 'strides']], build: [['tempo'], ['vo2']], peak: [['tempo'], ['raceHalf', 'vo2']] },
  marathon: { base: [['tempo'], ['hills', 'strides']], build: [['tempo'], ['vo2', 'raceMar']], peak: [['tempo'], ['raceMar']] },
  row2k:    { base: [['ut1'], ['at']], build: [['at'], ['tr']], peak: [['race2k'], ['tr', 'an']] },
  row5k:    { base: [['ut1'], ['at']], build: [['at'], ['tr']], peak: [['race5k'], ['at', 'tr']] },
  row6k:    { base: [['ut1'], ['at']], build: [['at'], ['tr']], peak: [['race6k'], ['at', 'tr']] },
  row10k:   { base: [['ut1'], ['at']], build: [['at'], ['ut1', 'tr']], peak: [['race10k'], ['at']] }
};

/* Other training styles: which hard sessions fill the same slots. 'balanced' is MENU above.
   Every peak menu needs a race-pace session, because the taper looks for one. */
const SUB = { base: [['subLong'], ['subShort']], build: [['subLong'], ['subShort']] };
const STYLE_MENU = {
  polarised: {
    run5k:    { base: [['hills'], ['vo2']], build: [['vo2'], ['reps']], peak: [['race5k'], ['vo2', 'reps']] },
    run10k:   { base: [['hills'], ['vo2']], build: [['vo2'], ['hills', 'reps']], peak: [['race10k'], ['vo2']] },
    half:     { base: [['hills'], ['vo2']], build: [['vo2'], ['hills']], peak: [['raceHalf'], ['vo2']] },
    marathon: { base: [['hills'], ['vo2']], build: [['vo2'], ['hills']], peak: [['raceMar'], ['vo2']] },
    row2k:    { base: [['tr'], ['an']], build: [['tr'], ['an']], peak: [['race2k'], ['tr']] },
    row5k:    { base: [['tr'], ['an']], build: [['tr'], ['an']], peak: [['race5k'], ['tr']] },
    row6k:    { base: [['tr'], ['an']], build: [['tr'], ['an']], peak: [['race6k'], ['tr']] },
    row10k:   { base: [['tr'], ['an']], build: [['tr'], ['an']], peak: [['race10k'], ['tr']] }
  },
  threshold: {
    run5k:    { ...SUB, peak: [['race5k'], ['subShort']] },
    run10k:   { ...SUB, peak: [['race10k'], ['subShort']] },
    half:     { ...SUB, peak: [['raceHalf'], ['subLong']] },
    marathon: { ...SUB, peak: [['raceMar'], ['subLong']] },
    row2k:    { base: [['at'], ['ut1']], build: [['at'], ['ut1']], peak: [['race2k'], ['at']] },
    row5k:    { base: [['at'], ['ut1']], build: [['at'], ['ut1']], peak: [['race5k'], ['at']] },
    row6k:    { base: [['at'], ['ut1']], build: [['at'], ['ut1']], peak: [['race6k'], ['at']] },
    row10k:   { base: [['at'], ['ut1']], build: [['at'], ['ut1']], peak: [['race10k'], ['at']] }
  }
};
const styleOf = x => x === 'polarised' || x === 'threshold' ? x : 'balanced';

/* Choose hard days so that hard and long days are never back to back (weeks wrap round). */
function pickHardDays(days, longDay, want) {
  if (!want) return [];
  const gap = (a, b) => { const g = Math.abs(a - b); return Math.min(g, 7 - g); };
  const free = days.filter(d => d !== longDay);
  let best = null;
  const consider = set => {
    let g = 7;
    const all = [...set, longDay];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) g = Math.min(g, gap(all[i], all[j]));
    if (g >= 2 && (!best || g > best.g)) best = { g, set };
  };
  if (want >= 2) for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) consider([free[i], free[j]]);
  if (!best) for (const d of free) consider([d]);
  return best ? best.set : [];
}

/* Keep a styled running week within 2 km of the Balanced one: fewer repeats first (never below 3), then easy
   distance inside its usual limits, then the Balanced session itself. */
const VOLUME_GAP = 2;
function fitVolume(make, km, asIs) {
  let best = null;
  const off = w => Math.abs(w.km - km), ok = w => { if (!best || off(w) < off(best) - 1e-9) best = w; return off(w) <= VOLUME_GAP + 1e-9; };
  const n = make(asIs).quality.length;
  for (const plain of [[], [1], [0], [0, 1]]) {
    if (plain.some(k => k >= n)) continue;
    const trim = [0, 0]; let w = make({ trim, plain, ease: 0 });
    while (!ok(w) && w.km > km) {
      const size = k => { const m = w.quality[k].q.steps[1]; return m.n > 3 && !plain.includes(k) ? m.n : 0; };
      const k = [0, 1].filter(k => k < n && size(k)).sort((a, b) => size(b) - size(a))[0];
      if (k === undefined) break;
      trim[k]++; w = make({ trim: [...trim], plain, ease: 0 });
    }
    if (ok(w)) return w;
    const dir = w.km > km ? -0.5 : 0.5;
    for (let e = dir; Math.abs(e) <= 16; e += dir) { const x = make({ trim, plain, ease: e }); if (ok(x)) return x; if ((x.km - km) * dir > 0) break; }
  }
  return best;
}

/* A fresh prefix for every plan built, so a session's id is never used again after a rebuild or a change of goal.
   Plans saved before this used '<date>-<number>', which was reused. They keep those ids and still work. */
function planKey() {
  const c = root.crypto, r = c && c.getRandomValues ? [...c.getRandomValues(new Uint32Array(3))] : [0, 0, 0].map(() => Math.random() * 2 ** 32 >>> 0);
  return `p${Date.now().toString(36)}${r.map(x => x.toString(36).padStart(7, '0')).join('')}`;
}
/* Older plans could hold the same id twice: a session moved, done and kept, then its id given out again. The first one keeps it. */
function distinctIds(plan) {
  const seen = new Set(), all = new Set(plan.sessions.map(s => s.id));
  if (all.size === plan.sessions.length) return plan;
  return { ...plan, sessions: plan.sessions.map(s => {
    let id = s.id;
    if (seen.has(id)) { let n = 2; while (all.has(id = `${s.id}~${n}`)) n++; all.add(id); }
    seen.add(id); return id === s.id ? s : { ...s, id };
  }) };
}
const longCap = (g, paces) => paces ? Math.min(g.long, g.longMin * 60 / paces.long[0]) : g.long;

/* ---------- plan ----------
   o: {goal, date, days:[0-6], longDay, vol, longest, fit, cross (sport or ''), today, style ('balanced' if missing),
   and for experienced athletes, each optional: peakVol and maxLong (their own ceilings), doubles (days with a second, easy session)} */
function buildPlan(o) {
  const g = GOALS[o.goal], run = g.sport === 'run', today = o.today, style = styleOf(o.style);
  const total = diffDays(today, o.date);
  if (total < 7) throw new Error('Pick a race date at least a week away.');
  if (total > 371) throw new Error('Pick a race date within a year. For something further off, train for a shorter goal first.');
  const days = [...new Set(o.days)].sort((a, b) => a - b), nDays = days.length;
  if (nDays < 2) throw new Error('Choose at least two training days.');
  const longDay = days.includes(o.longDay) ? o.longDay : days[nDays - 1];
  const fit = o.fit || (run ? 32 : 135);                                 // cautious default, for sizing only
  const paces = run ? runPaces(fit, o.vol) : null;
  const start = monday(today);
  const newStarter = (o.vol || 0) < (run ? 12 : 60);
  const nWeeks = Math.floor(diffDays(start, o.date) / 7) + 1;

  // Volume: grow about 7% a week (10% while small) from where you are, never forced past the cap for your training days.
  const floor = run ? 3 * nDays : 25 * nDays;
  const v0 = Math.max(o.vol || 0, floor);
  const cap = Math.max(v0, o.peakVol || Math.min(g.cap, g.perDay * nDays));
  // Someone already past what this goal usually needs keeps their volume: easy days, and the long one, may then run longer
  const strong = (o.vol || 0) > g.cap || !!o.peakVol || !!o.maxLong || !!(o.doubles && o.doubles.length), doubles = (o.doubles || []).filter(d => days.includes(d) && d !== longDay);
  const weeksOut = i => Math.max(0, Math.ceil(diffDays(addDays(start, i * 7 + 6), o.date) / 7));
  const nTaper = g.taper.length, nTrain = Array.from({ length: nWeeks }, (_, i) => i).filter(i => weeksOut(i) > nTaper).length;
  const grow = GROW[g.sport], fresh = Math.max(o.longest || 0, (o.vol || 0) / nDays) < grow.min;   // fresh: has not yet done the shortest long session
  let recent = Math.max(o.longest || v0 / nDays, grow.min), started = false;
  const longs = [recent, recent, recent, recent];
  const maxLong = o.maxLong || (strong ? Math.max(longCap(g, paces), Math.min(o.longest || 0, v0 * 0.25)) : longCap(g, paces));
  const share = nDays <= 3 ? 0.55 : o.goal === 'marathon' ? 0.42 : 0.35;

  const sessions = [], weeks = [], key = planKey();
  let level = v0, sinceCut = 0, cuts = 0, peak = v0, turns = 0, tops = 0;
  const add = (date, wk, s) => {
    const size = s.sport && s.sport !== g.sport ? { dur: s.dur } : run ? sizeRun(s.steps, paces) : sizeRow(s.steps);
    sessions.push({ id: `${key}-${sessions.length}`, date, wk, sport: g.sport, ...s, ...size });
  };
  const easySteps = amt => run ? [{ d: roundTo(amt, 0.5) * 1000, z: 'easy', label: 'Easy, able to chat' }]
    : [{ t: roundTo(amt, 5) * 60, z: 'ut2', label: 'Steady, able to chat' }];

  for (let i = 0; i < nWeeks; i++) {
    const wkStart = addDays(start, i * 7), out = weeksOut(i), prog = nTrain > 1 ? clamp(i / (nTrain - 1), 0, 1) : 1;
    let phase, V, cut = false;
    if (out <= nTaper) {
      phase = out === 0 ? 'race' : 'taper';
      V = peak * (out === 0 ? g.taper[0] * 0.8 : g.taper[out - 1]);
    } else {
      phase = prog < 0.35 ? 'base' : prog < 0.7 ? 'build' : 'peak';
      if (nTrain < 5 && phase === 'base') phase = 'build';
      if (sinceCut === 3 && out > nTaper + 1) { cut = true; sinceCut = 0; cuts++; V = level * 0.75; }
      else { if (i > 0) level = Math.min(cap, level * (run && level < 30 ? 1.10 : 1.07)); sinceCut++; V = level; peak = Math.max(peak, V); }
    }
    const taper = phase === 'taper' || phase === 'race';

    // Long session
    recent = Math.max(...longs.slice(-4));
    const limit = fresh && !started ? grow.min : nextLongest(recent, g.sport);
    // The share of weekly volume holds the long session back only once it is past the short stage
    let L = Math.min(maxLong, limit, Math.max(V * share, V / nDays * 1.15, Math.min(limit, grow.short)));
    if (cut) L = Math.min(L, recent * 0.8);
    // Marathon: once the longest run is reached, vary it instead of repeating it. The last full week before the taper stays long
    else if (o.goal === 'marathon' && !taper && L >= maxLong * 0.97) { if (out > nTaper + 1) L *= [1, 0.75, 0.88][tops % 3]; tops++; }
    if (taper) L = Math.min(L, recent * (out === 2 ? 0.7 : 0.5));
    L = Math.max(grow.min, run ? Math.floor(L * 2 + 1e-6) / 2 : Math.floor(L / 5 + 1e-6) * 5);

    // Hard sessions
    let want = nDays >= 5 && V >= (run ? 28 : 200) ? 2 : nDays >= 4 && phase !== 'base' && V >= (run ? 30 : 180) ? 2 : nDays >= 3 ? 1 : (i % 2);
    // Every other peak week the long run carries race pace, so it counts as a hard session
    const paceLong = !taper && !cut && phase === 'peak' && (o.goal === 'marathon' || o.goal === 'half') && L >= 13 && i % 2 === 0;
    if (cut || paceLong || phase === 'taper') want = Math.min(want, 1);
    if (nDays < 3 && phase === 'taper') want = 1;                         // two days a week: a hard session every other week, plus race pace in the taper
    const zone = 'race', test = cut && cuts % 2 === 1 && out > 3;
    const phaseKey = taper ? 'peak' : phase, qV = taper || cut ? V * 0.8 : V;

    /* One week in a given style. fix: {trim: [repeats to drop], plain: [slots using the Balanced session], ease: km added to each easy run} */
    const compose = (st, want, fix, crossOk) => {
      const list = [], add = (date, wk, s) => list.push([date, wk, s]);
      const hard = pickHardDays(days.filter(d => !newStarter || diffDays(today, addDays(wkStart, d)) >= 7), longDay, want);   // new starters settle in for seven days first
      const quality = hard.map((d, k) => {
        let pick;
        const menu = (st === 'balanced' || fix.plain.includes(k) ? MENU : STYLE_MENU[st])[o.goal][phaseKey];
        if (test && k === 0) pick = 'test';
        else if (taper) pick = [...menu[0], ...menu[1]].find(x => x.startsWith('race'));
        else {
          const turn = nDays < 3 ? turns : i, slot = hard.length === 1 ? turn % 2 : k;   // one hard day: alternate the two themes
          const opts = menu[slot]; pick = opts[Math.floor(turn / 2) % opts.length];
        }
        const q = run ? runQuality(pick, qV, paces, zone, prog) : rowQuality(pick, qV, prog, zone);
        if (fix.trim[k]) q.steps[1].n -= fix.trim[k];
        return { d, q: fitSession(q, nextLongest(recent, g.sport), paces) };
      });

      // Easy days share what is left
      const used = L + quality.reduce((s, x) => s + (run ? sizeRun(x.q.steps, paces).dist / 1000 : sizeRow(x.q.steps).dur / 60), 0);
      const easyDays = days.filter(d => d !== longDay && !hard.includes(d));
      const minE = run ? 3 : 25;
      const afterLong = (longDay + 1) % 7, maxE = Math.max(minE, strong ? Math.min(Math.max(L, recent) * 0.9, run ? 20 : 90) : Math.min(L * 0.8, run ? 16 : 75));
      const second = doubles.length && !taper ? clamp(Math.round(V * 0.07 / (run ? 0.5 : 5)) * (run ? 0.5 : 5), run ? 4 : 25, run ? 10 : 45) : 0, seconds = second * doubles.length;
      const weight = strong ? easyDays.reduce((t, d) => t + (d === afterLong ? 0.8 : 1), 0) : easyDays.length;   // the day after the long session is shorter
      const each = easyDays.length ? clamp(clamp((V - used - seconds) / weight, minE, maxE) + fix.ease, minE, maxE) : 0;
      // What easy days cannot hold goes into longer warm-ups and cool-downs, up to 3 km (or 10 minutes) a hard session
      if (strong && !taper) {
        const by = run ? 500 : 60, key = run ? 'd' : 't'; let left = (V - used - seconds - each * weight) * (run ? 1000 : 60);
        for (let i = 0; i < (run ? 3 : 5); i++) for (const x of quality) for (const st of [x.q.steps[0], x.q.steps[x.q.steps.length - 1]]) if (left >= by && st[key]) { st[key] += by; left -= by; }
      }
      // Cross-training replaces the easy day furthest from the long session
      const crossDay = crossOk && o.cross && easyDays.length > 1 && !taper ? easyDays.find(d => d !== afterLong) : null;

      for (const d of days) {
        const date = addDays(wkStart, d), left = diffDays(date, o.date);
        if (date < today || left <= 0) continue;
        const phaseWk = i + 1;
        if (left <= 6) {                                                   // final six days: rest, one short sharpener
          if (left === 1) {
            if (nDays >= 5) add(date, phaseWk, fitSession({ title: 'Shakeout', kind: 'easy', why: 'Keeps you loose. Skip it if you would rather rest.', steps: run ? [{ d: 3000, z: 'easy', label: 'Very easy' }, { n: 3, t: 20, z: 'rep', r: 70, label: 'Relaxed strides' }] : [{ t: 900, z: 'ut2', label: 'Very easy' }, { n: 3, t: 20, z: 'race', r: 70, label: 'Relaxed bursts' }] }, nextLongest(recent, g.sport), paces));
            continue;
          }
          const inWindow = days.map(x => [x, x + 7, x - 7]).flat().map(x => diffDays(addDays(wkStart, x), o.date)).filter(l => l >= 3 && l <= 5 && diffDays(today, addDays(o.date, -l)) >= 0);
          const sharp = inWindow.includes(4) ? 4 : inWindow.includes(5) ? 5 : 3;
          if (left === sharp) add(date, phaseWk, fitSession({ title: 'Race sharpener', kind: 'threshold', why: 'A short touch of race pace keeps the feel. The fitness is already banked.', steps: run ? [{ d: 2000, z: 'easy', label: 'Warm up' }, { n: g.dist > 15000 ? 2 : 3, d: g.dist > 15000 ? 1500 : 800, z: 'race', r: 120, label: 'Race pace' }, { d: 1000, z: 'easy', label: 'Cool down' }] : [{ t: 720, z: 'ut2', label: 'Warm up' }, { n: 3, d: 500, z: 'race', r: 240, label: 'Race split' }, { t: 300, z: 'ut2', label: 'Cool down' }] }, nextLongest(recent, g.sport), paces));
          else add(date, phaseWk, { title: run ? 'Easy run' : 'Easy row', kind: 'easy', why: 'Short and gentle, to arrive fresh.', steps: easySteps(run ? clamp(each * 0.7, 3, 7) : clamp(each * 0.7, 20, 40)) });
          continue;
        }
        const q = quality.find(x => x.d === d);
        if (d === longDay) {
          let steps = easySteps(L), title = run ? 'Long run' : 'Long steady row', kind = 'long';
          let why = run ? 'Builds the endurance everything else rests on. Keep it slow enough to talk.' : 'Low-rate distance work. This makes up most of a strong 2k programme.';
          if (paceLong) {
            const m = roundTo(L * (o.goal === 'marathon' ? 0.38 : 0.28), 1);
            steps = [{ d: (L - m - 1) * 1000, z: 'easy', label: 'Easy' }, { d: m * 1000, z: 'race', label: 'Race pace' }, { d: 1000, z: 'easy', label: 'Cool down' }];
            title = 'Long run with race pace'; why = 'Race pace on tired legs. Practise your race-day fuelling too.';
          } else if (run && L * paces.long[0] > 5400) why += ' Over 90 minutes, take on 30 to 60 g of carbohydrate an hour.';
          add(date, phaseWk, { title, kind, why, steps });
        } else if (q) add(date, phaseWk, q.q);
        else if (d === crossDay) {
          const dur = clamp(run ? each * paces.easy[0] : each * 60, 1500, 4500);
          add(date, phaseWk, { sport: o.cross, title: 'Cross-training', kind: 'easy', dur: roundTo(dur, 300), why: run ? 'Aerobic work with no running impact.' : 'Aerobic work that rests your back and forearms.', steps: [{ t: roundTo(dur, 300), z: 'xeasy', label: 'Easy, able to chat' }] });
        } else {
          const amt = d === afterLong ? Math.max(minE, each * 0.8) : each;
          add(date, phaseWk, { title: run ? (d === afterLong ? 'Recovery run' : 'Easy run') : 'UT2 steady row', kind: 'easy', why: 'Easy volume grows your aerobic base while you recover. Slower is fine.', steps: easySteps(amt) });
        }
        if (second && doubles.includes(d)) add(date, phaseWk, { title: run ? 'Second easy run' : 'Second easy row', kind: 'easy', second: true, why: 'Splits the day\u2019s easy work in two. Leave at least four hours between sessions, and drop this one first if you are tired.', steps: easySteps(second) });
      }
      return { list, quality, cross: crossDay != null, easy: easyDays.length > 0, km: run ? list.reduce((t, [, , s]) => t + (s.sport ? 0 : sizeRun(s.steps, paces).dist / 1000), 0) : 0 };
    };
    const asIs = { trim: [], plain: [], ease: 0 }, base = compose('balanced', want, asIs, true);
    let week = base;
    if (style !== 'balanced' && !taper) {
      // Polarised on few days: one hard day, and a race-pace long run is that day
      const w = style === 'polarised' && nDays < 5 ? Math.min(want, paceLong ? 0 : 1) : want;
      week = run ? fitVolume(fix => compose(style, w, fix, base.cross), base.km, asIs) : compose(style, w, asIs, base.cross);
    }
    for (const x of week.list) add(...x);
    if (week.quality.length && !test) turns++;                                            // two days a week: themes alternate by session, as lighter weeks would always get the same one
    if (!taper && addDays(wkStart, longDay) >= today) { longs.push(L); started = true; }   // a long day already gone by was never run
    if (addDays(wkStart, 6) >= today) weeks.push({ n: i + 1, start: wkStart, phase, cut });
  }
  sessions.push({ id: `${key}-race`, date: o.date, wk: nWeeks, sport: g.sport, title: `${g.name} race day`, kind: 'race', dist: g.dist, dur: 0, race: true, why: 'Start a touch slower than goal pace, settle, then finish strong.', steps: [{ d: g.dist, z: 'race', label: 'Goal pace' }] });
  // Volume per week as it actually came out
  for (const w of weeks) {
    const ss = sessions.filter(s => s.wk === w.n && s.sport === g.sport && !s.race);
    w.vol = Math.round(ss.reduce((t, s) => t + (run ? s.dist / 1000 : s.dur / 60), 0));
  }
  // Tests stay on the erg, where one result can be compared with the next
  if (o.water && !run) for (const s of sessions) if (s.sport === 'row') { if (s.test) s.why = 'Do this one on the erg if you can, so wind and stream do not affect it. Log it as a test and every split updates.'; else s.water = true; }
  return { weeks, sessions };
}

/* ---------- tune-up races ----------
   A smaller race inside a plan: `tune: true`, not `race`, which is the goal itself. The two days before it and a few after it stay easy.
   Days after, and how far it must be from the goal race, are coaching convention. A session that changed keeps what it was in `orig`,
   so taking the race out puts everything back. */
const TUNES = {
  run: [[5000, '5K', 2, 7], [10000, '10K', 3, 14], [21097.5, 'Half marathon', 7, 21]],   // metres, name, easy days after, least days before the goal
  row: [[2000, '2k', 2, 7], [5000, '5k', 3, 10], [6000, '6k', 3, 10]]
};
const DEMAND = ['hard', 'threshold', 'steady', 'long', 'race'];
const tuneInfo = (sport, dist) => { const t = (TUNES[sport] || []).find(x => x[0] === dist); return t && { dist, name: t[1], after: t[2], before: t[3] }; };
/* The first day a plan can hold a session: today, or later for one set up in advance. */
const firstDay = (plan, today) => plan && plan.start > today ? plan.start : today;
/* Why this race cannot be added, or ''. */
function tuneProblem(plan, date, dist, today) {
  const g = GOALS[plan.goal], t = tuneInfo(g.sport, dist);
  if (!t) return 'Choose a distance.';
  if (!date) return 'Choose a date.';
  if (date <= today) return 'Choose a date from tomorrow.';
  if (date < firstDay(plan, today)) return 'That is before your plan starts.';
  if (diffDays(date, plan.date) < t.before) return `Leave at least ${t.before} days between a ${t.name} and your ${g.name}, so you arrive fresh.`;
  if (plan.sessions.some(s => s.tune && s.date !== date && Math.abs(diffDays(s.date, date)) <= 6)) return 'You already have a tune-up race within a week of that.';
  if (plan.sessions.some(s => s.tune && s.date === date)) return 'You already have a tune-up race that day.';
  return '';
}
function addTune(plan, date, dist, done) {                                 // done(session): already logged, so leave it alone
  const g = GOALS[plan.goal], run = g.sport === 'run', t = tuneInfo(g.sport, dist), id = `${planKey()}-tune`, from = addDays(date, -2), to = addDays(date, t.after), off = [];
  const near = plan.weeks.find(w => date >= w.start && date <= addDays(w.start, 6)), rest = [];
  for (const s of plan.sessions) {
    if (s.race || s.goal || done && done(s) || s.date < from || s.date > to || s.strength && s.date !== date) { rest.push(s); continue; }
    if (s.date === date) { off.push(s); continue; }                        // the race takes that day
    if (!DEMAND.includes(s.kind) || s.orig || s.skip) { rest.push(s); continue; }
    const f = s.kind === 'long' ? 0.5 : 0.7, d = run ? Math.max(3000, Math.round(s.dist * f / 500) * 500) : 0, dur = run ? Math.round(s.dur * d / s.dist * 1.05) : Math.max(1200, Math.round(s.dur * f / 300) * 300);
    const { title, kind, why, steps, dist: was, dur: long, test } = s, orig = { by: id, title, kind, why, steps, dur: long, ...(was !== undefined ? { dist: was } : {}), ...(test ? { test } : {}) };
    const x = { ...s, title: run ? 'Easy run' : 'UT2 steady row', kind: 'easy', why: s.date < date ? 'Kept easy so you race fresh.' : 'Kept easy while you recover from your race.', steps: [run ? { d, z: 'easy', label: 'Easy, able to chat' } : { t: dur, z: 'ut2', label: 'Steady, able to chat' }], dur, orig, ...(run ? { dist: d } : {}) };
    delete x.test; delete x.adj; rest.push(x);
  }
  rest.push({ id, date, wk: near ? near.n : 1, sport: g.sport, title: `Tune-up ${t.name}`, kind: 'race', tune: true, dist, dur: Math.round(dist * (run ? 0.33 : 0.24)), why: 'A race before the race: practise your warm-up, pacing and nerves.' + (plan.water && !run ? '' : ' The result updates your estimate.'), steps: [{ d: dist, z: 'max', label: 'Race it, evenly paced' }], off, ...(plan.water && !run ? { water: true } : {}) });
  return { ...plan, sessions: rest.sort(byDate) };
}
function removeTune(plan, id, today) {
  const t = plan.sessions.find(s => s.id === id && s.tune); if (!t) return plan;
  const back = plan.sessions.filter(s => s !== t).map(s => { if (!s.orig || s.orig.by !== id) return s; const { by, ...was } = s.orig, { orig, ...now } = s; return { ...now, ...was }; });
  return { ...plan, sessions: [...back, ...(t.off || []).filter(s => s.date >= today)].sort(byDate) };
}
const extra = s => s.strength ? 2 : s.second ? 1 : 0, byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : extra(a) - extra(b);

/* ---------- strength ----------
   One or two short optional sessions a week, on days the person trains, never the day before a hard, long or race day, never in the last week
   before the goal, nor in the two days before a tune-up race. Sessions still in a good place stay put, so moves and skips survive. */
const strengthOk = (plan, date) => {
  const next = addDays(date, 1), live = plan.sessions.filter(s => !s.strength && !s.skip && !s.rest);
  return diffDays(date, plan.date) > 7 && !live.some(s => s.date === next && DEMAND.includes(s.kind) || s.date === date && ['long', 'race'].includes(s.kind) || s.tune && s.date > date && diffDays(date, s.date) <= 2);
};
function placeStrength(plan, now, done) {
  const today = firstDay(plan, now);
  const want = plan.strength || 0, keep = plan.sessions.filter(s => !s.strength || s.date < today || done && done(s)), had = plan.sessions.filter(s => !keep.includes(s)), key = planKey(), out = [];
  const base = { ...plan, sessions: keep };
  for (const w of plan.weeks) {
    if (w.goal || addDays(w.start, 6) < today || !want) continue;
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(w.start, i)), inWeek = l => l.filter(s => s.strength && s.date >= w.start && s.date <= days[6]);
    const mine = [...inWeek(keep)]; for (const s of inWeek(had)) if (mine.length < want && strengthOk(base, s.date)) { mine.push(s); out.push(s); }
    const rank = d => { const on = base.sessions.filter(s => s.date === d && !s.rest); return on.some(s => ['hard', 'threshold', 'steady'].includes(s.kind)) ? 1 : 0; };   // an easy day first, otherwise after a hard session
    const free = days.filter(d => d >= today && plan.days.includes(dow(d)) && strengthOk(base, d)).sort((a, b) => rank(a) - rank(b));
    for (const d of free) if (mine.length < want && !mine.some(s => Math.abs(diffDays(s.date, d)) < 2)) {
      const s = { id: `${key}-st${out.length}`, date: d, wk: w.n, sport: 'other', strength: true, title: 'Strength', kind: 'easy', dur: 1500, why: 'Short, regular strength work supports your main sport. It is optional, so drop it before you drop sleep.', steps: [{ t: 1500, z: 'xeasy', label: 'Controlled, two or three reps left in hand' }] };
      mine.push(s); out.push(s);
    }
  }
  return { ...plan, sessions: [...keep, ...out].sort(byDate) };
}
/* Two alternating sessions per sport: [exercise, sets and reps, how]. Bodyweight or light weights, no gym needed. */
const MOVES = {
  run: [[['Split squat', '3 × 8 each leg', 'Slow down, strong up'], ['Single-leg calf raise', '3 × 12 each leg', 'Full height, slow lower'], ['Single-leg bridge', '2 × 10 each leg', 'Hips level'], ['Side plank', '2 × 30 s each side', 'Straight line, keep breathing']],
    [['Step-up', '3 × 8 each leg', 'Knee-high step, no push from the back foot'], ['Bent-knee calf raise', '3 × 12', 'Works the lower calf'], ['Single-leg deadlift', '3 × 8 each leg', 'Hinge at the hip, back flat'], ['Dead bug', '2 × 8 each side', 'Lower back stays down']]],
  row: [[['Goblet squat', '3 × 8', 'Chest up, full depth you can control'], ['One-arm row', '3 × 10 each arm', 'Pull to the hip'], ['Hip hinge or deadlift', '3 × 8', 'Back flat, push the floor away'], ['Front plank', '3 × 30 s', 'Ribs down']],
    [['Split squat', '3 × 8 each leg', 'Slow down, strong up'], ['Press-up', '3 × 8 to 12', 'Balances all the pulling'], ['Hip bridge', '3 × 12', 'Pause at the top'], ['Side plank', '2 × 30 s each side', 'Protects your back late in a piece']]]
};
const movesFor = (sport, date) => MOVES[sport][Math.floor(toMs(date) / DAY / 7 * 2) % 2];

/* ---------- interval repeats ----------
   reps: {d: metres each, or t: seconds each; vals: one number per repeat; target: [fast, slow] or null}. For distance repeats a value is the
   time taken; for timed repeats it is the pace (sec/km) or split (sec/500 m). */
function repStats(r) {
  const v = r.vals.filter(x => x > 0); if (!v.length) return null;
  const avg = v.reduce((a, b) => a + b, 0) / v.length, fast = Math.min(...v), slow = Math.max(...v), sd = Math.sqrt(v.reduce((t, x) => t + (x - avg) ** 2, 0) / v.length) / avg;
  const drift = v.length > 2 ? (v[v.length - 1] - v[0]) / avg : 0;
  return { n: v.length, avg, fast, slow, even: v.length < 2 ? '' : sd <= 0.012 ? 'Very even' : sd <= 0.03 ? 'Fairly even' : 'Uneven', trend: drift > 0.02 ? 'You slowed towards the end, so start the next one a little easier.' : drift < -0.02 ? 'You got faster as you went, a sign of good control.' : '',
    against: !r.target ? null : avg < r.target[0] * 0.99 ? { by: r.target[0] - avg, word: 'faster' } : avg > r.target[1] * 1.01 ? { by: avg - r.target[1], word: 'slower' } : { by: 0, word: 'on' } };
}

/* ---------- changing one session ---------- */
/* What a set of steps amounts to, from its hardest part. */
const KIND_OF = { interval: 'hard', rep: 'hard', hill: 'hard', max: 'hard', tr: 'hard', an: 'hard', threshold: 'threshold', subthreshold: 'threshold', at: 'threshold', steady: 'steady', ut1: 'steady' };
const RACE_KIND = { run5k: 'hard', run10k: 'threshold', half: 'threshold', marathon: 'steady', row2k: 'hard', row5k: 'threshold', row6k: 'threshold', row10k: 'threshold' };
function kindOf(steps, goal, long) {
  const k = steps.map(x => x.z === 'race' ? RACE_KIND[goal] : KIND_OF[x.z]).filter(Boolean);
  return ['hard', 'threshold', 'steady'].find(x => k.includes(x)) || (long ? 'long' : 'easy');
}
const sizeSteps = (sport, steps, fit, vol) => sport === 'run' ? sizeRun(steps, runPaces(fit || 32, vol || 0)) : sizeRow(steps);
/* Other sessions of the same type and about the same size. o: {goal, vol, fit, longest} */
function swaps(s, o) {
  const run = s.sport === 'run', paces = run ? runPaces(o.fit || 32, o.vol) : null, kinds = run ? ['hills', 'tempo', 'subLong', 'subShort', 'vo2', 'reps', 'race5k', 'race10k', 'raceHalf', 'raceMar'] : ['ut1', 'ut1Long', 'at', 'atShort', 'tr', 'trShort', 'race2k', 'race5k', 'race6k', 'race10k', 'an'];
  const own = { run5k: 'race5k', run10k: 'race10k', half: 'raceHalf', marathon: 'raceMar', row2k: 'race2k', row5k: 'race5k', row6k: 'race6k', row10k: 'race10k' }[o.goal], V = Math.max(o.vol, run ? 12 : 60);
  return kinds.filter(k => !k.startsWith('race') || k === own).map(k => fitSession(run ? runQuality(k, V, paces, 'race', 0.5) : rowQuality(k, V, 0.5, 'race'), Math.max(nextLongest(o.longest, s.sport), run ? s.dist / 1000 : s.dur / 60), paces))
    .filter(q => q.kind === s.kind && q.title !== s.title).map(q => ({ ...q, ...sizeSteps(s.sport, q.steps, o.fit, o.vol) }));
}

/* ---------- weekly check-in ----------
   One suggestion for the coming week: keep, ease or progress, with the reason in a sentence. The cut-offs are our own judgement.
   o: {sport, done, due: sessions finished and due this past week, easyRpe: average effort of easy sessions or null,
       sleep, sore, mood: 0 good, 1 so-so, 2 poor, eased: the health log is easing this sport, next: 'normal', 'lighter' or 'taper',
       recent: most done in one of the last four weeks, planned: the coming week as planned (km or minutes)} */
const weekLimit = (recent, sport) => recent * (sport === 'run' && recent < 30 ? 1.10 : 1.07);
function weekAdvice(o) {
  const run = o.sport === 'run', poor = [[o.sleep, 'poor sleep'], [o.sore, 'soreness'], [o.mood, 'low motivation']].filter(x => x[0] === 2).map(x => x[1]);
  if (o.easyRpe >= 5) poor.push(`easy ${run ? 'runs' : 'rows'} that felt hard`);
  const list = poor.length > 1 ? `${poor.slice(0, -1).join(', ')} and ${poor[poor.length - 1]}` : poor[0], rate = o.due ? o.done / o.due : 1;
  const out = (change, why) => ({ change, why });
  if (o.eased) return out('keep', 'Your health log is already easing your sessions, so nothing more needs to change.');
  const tired = poor.length >= 2, behind = o.due >= 2 && rate <= 0.5;
  if (tired || behind) {
    if (o.next !== 'normal') return out('keep', `Next week is already ${o.next === 'taper' ? 'a taper week' : 'lighter'}, which is what you need${tired ? ` after ${list}` : ''}.`);
    return out('ease', tired ? `You reported ${list}, so a shorter week should help you absorb the training.` : `You finished ${o.done} of ${o.due} sessions, so a shorter week is easier to complete in full than catching up.`);
  }
  if (rate >= 0.9 && o.due >= 2 && !poor.length && o.sleep === 0 && o.sore === 0 && o.mood === 0 && !(o.easyRpe > 4)) {
    if (o.next !== 'normal') return out('keep', `You had a strong week. Next week is ${o.next === 'taper' ? 'a taper week' : 'planned to be lighter'}, and that is when the work pays off.`);
    if (weekLimit(o.recent, o.sport) - o.planned < (run ? 1 : 10)) return out('keep', 'You had a strong week, and next week already grows as much as is sensible.');
    return out('progress', `You finished ${o.done === o.due ? 'every session' : 'nearly everything'} and feel fresh, so there is room for a little more easy ${run ? 'distance' : 'rowing'}.`);
  }
  return out('keep', poor.length ? `One thing to watch: ${list}. The plan as it stands is still right, so see how the week goes.` : rate < 0.9 ? `You finished ${o.done} of ${o.due} sessions, close enough to carry on as planned.` : 'The week went to plan, so carry on.');
}
/* Apply a suggestion to the sessions between `from` and `to`. Only easy distance changes, plus one repeat fewer in a hard session when easing.
   Progressing never takes the week past weekLimit or any session past nextLongest. ctx: {sport, recent, longest}. Units: km or minutes. */
function adjustWeek(sessions, from, to, change, ctx) {
  const run = ctx.sport === 'run', unit = run ? 1000 : 60, key = run ? 'd' : 't', step = run ? 0.5 : 5, least = run ? 2 : 15, size = s => run ? s.dist / 1000 : s.dur / 60;
  const mine = s => s.date >= from && s.date <= to && s.sport === ctx.sport && !s.race && !s.tune && !s.orig && !s.rest && !s.skip && !s.test && !s.adj;
  const easyStep = s => s.steps.findIndex(x => !x.n && (x.z === 'easy' || x.z === 'ut2') && x[key]);
  const grown = (s, by) => {                                               // `by` km or minutes on the main easy step
    const k = easyStep(s); if (k < 0 || !by) return s;
    const add = Math.max(by * unit, least * unit - s.steps[k][key]); if (by < 0 && add >= 0) return s;
    const steps = s.steps.map((x, i) => i === k ? { ...x, [key]: x[key] + add } : x);
    return { ...s, steps, adj: change, ...(run ? { dist: s.dist + add, dur: Math.round(s.dur * (s.dist + add) / s.dist) } : { dur: s.dur + add }) };
  };
  if (change === 'ease') return sessions.map(s => {
    if (!mine(s)) return s;
    if (s.kind === 'easy' || s.kind === 'long') return grown(s, -Math.max(step, Math.round(size(s) * 0.2 / step) * step));
    const k = s.steps.findIndex(x => x.n > 2); if (k < 0) return s;
    const x = s.steps[k], cut = run ? (x.d || 0) + (x.d ? 0 : x.t * s.dist / s.dur) : 0, t = (x.t || x.d * (run ? s.dur / s.dist : 0.24)) + (x.r || 0);
    return { ...s, adj: change, steps: s.steps.map((y, i) => i === k ? { ...y, n: y.n - 1 } : y), ...(run ? { dist: Math.round(s.dist - cut) } : {}), dur: Math.round(s.dur - t) };
  });
  if (change !== 'progress') return sessions;
  const week = sessions.filter(s => s.date >= from && s.date <= to && s.sport === ctx.sport && !s.race && !s.skip && !s.rest);
  let room = Math.floor((weekLimit(ctx.recent, ctx.sport) - week.reduce((t, s) => t + size(s), 0)) / step + 1e-6) * step;
  const top = nextLongest(ctx.longest, ctx.sport), long = Math.max(0, ...week.filter(s => s.kind === 'long').map(size)), more = new Map();
  const open = week.filter(s => mine(s) && (s.kind === 'easy' || s.kind === 'long') && easyStep(s) >= 0);
  for (let moved = true; moved && room >= step;) {
    moved = false;
    for (const s of open) {
      const was = more.get(s.id) || 0, now = size(s) + was + step, share = size(s) * 0.15 + step;   // spread it: no session grows by more than about 15%
      if (room < step || was + step > share || now > top || s.kind === 'easy' && long && now > Math.max(size(s), long * 0.8)) continue;
      more.set(s.id, was + step); room -= step; moved = true;
    }
  }
  return sessions.map(s => more.has(s.id) ? grown(s, more.get(s.id)) : s);
}

/* Can the long session safely get far enough before race day? Null if so. Otherwise how far it gets, how far it should,
   and what would work: the first later date and the longest shorter race, if any. Units are km or minutes. */
function longCheck(o) {
  const peak = x => {
    try { return Math.max(x.longest || 0, ...buildPlan({ ...x, style: 'balanced' }).sessions.filter(s => s.kind === 'long').map(s => GOALS[x.goal].sport === 'run' ? s.dist / 1000 : s.dur / 60)); }
    catch (e) { return null; }                                           // buildPlan's own message covers this
  };
  const g = GOALS[o.goal], paces = g.sport === 'run' ? runPaces(o.fit || 32, o.vol) : null;
  const need = k => Math.min(GOALS[k].need, Math.floor(longCap(GOALS[k], paces))), got = peak(o);
  if (got === null || got >= need(o.goal)) return null;
  let later = null;
  for (let d = addDays(o.date, 7); diffDays(o.today, d) <= 371 && !later; d = addDays(d, 7)) if (peak({ ...o, date: d }) >= need(o.goal)) later = d;
  const shorter = Object.keys(GOALS).filter(k => GOALS[k].sport === g.sport && GOALS[k].dist < g.dist).reverse().find(k => peak({ ...o, goal: k }) >= need(k)) || null;
  return { peak: got, need: need(o.goal), later, shorter };
}

/* Plans saved before short long sessions could grow stay flat for good. Returns the size they are stuck at (km or minutes), or 0. */
function stuckLong(plan, today) {
  const g = GOALS[plan.goal], full = plan.weeks.filter(w => !w.cut && w.phase !== 'taper' && w.phase !== 'race').map(w => w.start);
  const l = plan.sessions.filter(s => s.kind === 'long' && s.sport === g.sport && s.date >= today && full.includes(monday(s.date))).sort((a, b) => a.date < b.date ? -1 : 1).map(s => g.sport === 'run' ? s.dist / 1000 : s.dur / 60);
  return l.length > 1 && Math.max(...l) < GROW[g.sport].short && l[l.length - 1] <= l[0] ? l[0] : 0;
}

/* ---------- plan against log ---------- */
/* A session may carry `as`: the version the health log turned it into, perhaps in another sport (see Health.withOffers).
   An activity may carry planId (the session it completes), planAlt (that session offered this other sport when it was logged)
   and unplanned (the person said it was not a planned session). */
const offers = (s, a) => a.sport === s.sport || !!(s.as && !s.as.rest && a.sport === s.as.sport) || !!(a.planAlt && a.planId === s.id);
/* Is this clearly not the session? Judged on size, and on effort where the person gave one: imports have no effort and a guessed type. */
function unlike(s, a) {
  const all = a.type === 'race' || a.type === 'test', hard = ['steady', 'threshold', 'hard', 'race'].includes(s.kind);
  if (a.rpe && hard && (a.type === 'easy' || a.type === 'long') && a.rpe <= 4) return true;
  if (a.rpe && !hard && s.kind && (all || a.type === 'workout' && a.rpe >= 6)) return true;
  if (s.race || s.tune) return !(Math.abs((a.dist || 0) / s.dist - 1) <= 0.1);
  const main = s.test && all && s.steps.find(x => x.z === 'max');          // a test is logged without its warm-up
  if (main && Math.abs((a.dist || 0) / main.d - 1) <= 0.1) return false;
  const size = s.sport === 'run' && s.dist && a.dist ? a.dist / s.dist : s.dur ? a.dur / s.dur : 1;
  return size < (a.rpe && hard && a.type === 'workout' ? 0.4 : 2 / 3) || size > 1.5;   // hard sessions are often logged without warm-up and rests
}
const differs = (s, a) => [s, s.as].filter(v => v && !v.rest && v.sport === a.sport).every(v => unlike(v, a));
/* The version of a completed session the person actually did: as planned, or the one the health log offered. */
const doneAs = (s, a) => s.as && !s.as.rest && a.sport === s.as.sport && (a.sport !== s.sport || (unlike(s, a) && !unlike(s.as, a))) ? s.as : s;
/* Pair each logged activity with at most one planned session: explicit link first, then same day and sport unless it clearly differs.
   A link never counts in a sport the session did not offer. */
function matchPlan(sessions, acts) {
  const out = {}, used = new Set(), byId = new Map(sessions.map(s => [s.id, s]));
  for (const a of acts) { const s = a.planId && byId.get(a.planId); if (s && offers(s, a)) { used.add(a.id); out[s.id] ||= a; } }
  for (const s of sessions) {
    if (out[s.id]) continue;
    const a = acts.filter(x => !used.has(x.id) && !x.unplanned && x.date === s.date && offers(s, x) && !differs(s, x) && (!s.strength || /strength|weights|gym|core/i.test(x.notes || ''))).sort((x, y) => y.dur - x.dur)[0];
    if (a) { out[s.id] = a; used.add(a.id); }
  }
  return out;
}
/* Coaching notes from the last two weeks. */
function advice(o) {
  const { plan, acts, profile, today } = o, notes = [], off = o.off || (() => false);   // off(date): injured or ill that day
  const recent = acts.filter(a => a.date > addDays(today, -14) && a.date <= today);
  if (plan) {
    const m = o.m || matchPlan(plan.sessions, acts), g = GOALS[plan.goal];
    const due = plan.sessions.filter(s => s.date < today && s.date >= addDays(today, -14) && s.date >= (plan.created || '') && !s.race && !s.skip && !s.strength && !off(s.date));   // a rebuilt plan starts with a clean slate
    const done = due.filter(s => m[s.id]);
    if (due.length >= 4 && done.length / due.length < 0.6) notes.push({ level: 'warn', rebuild: true, text: `You completed ${done.length} of ${due.length} planned sessions in the last two weeks. Rebuild the plan from your real training rather than cramming the missed ones.` });
    const easy = due.filter(s => s.kind === 'easy' || s.kind === 'long').map(s => m[s.id]).filter(a => a && a.rpe);
    if (easy.length >= 3 && easy.reduce((t, a) => t + a.rpe, 0) / easy.length >= 5.5) notes.push({ level: 'warn', text: 'Your easy sessions are feeling hard. Slow them down until you can talk in full sentences.' });
    if (g.sport === 'run') {
      // Judge the plan by its own rule, and only once real training has fallen behind it
      const runs = plan.sessions.filter(s => s.sport === 'run' && !s.race && !s.rest), longest = longestRecent(acts, 'run', today);
      const planned = Math.max(0, ...runs.filter(s => s.date < today && s.date > addDays(today, -30)).map(s => s.dist / 1000));
      if (longest > 0 && longest < planned * 0.9) {
        let reach = longest, big = null;
        for (const s of runs.filter(s => s.date >= today && s.date <= addDays(today, 7) && !s.skip && !m[s.id]).sort((a, b) => a.date < b.date ? -1 : 1)) {
          if (s.dist / 1000 > nextLongest(reach, 'run') + 0.1) { big = s; break; }
          reach = Math.max(reach, s.dist / 1000);                        // done in order, each run prepares you for the next
        }
        if (big) notes.push({ level: 'warn', rebuild: true, text: `You have run less than planned, so the coming ${(big.dist / 1000).toFixed(1)} km run is a big jump from your longest of the last 30 days (${longest.toFixed(1)} km). Shorten it, or rebuild the plan.` });
      }
    }
  }
  const series = loadSeries(acts, profile || {}, today), last = series[series.length - 1];
  if (last && series.length > 42 && last.fitness > 15 && last.form < -0.45 * last.fitness - 5) notes.push({ level: 'warn', text: 'Fatigue is well ahead of fitness. Take an extra easy day or two and check your sleep.' });
  if (recent.some(a => a.type === 'race')) notes.push({ level: 'ok', text: 'You raced recently. Keep the next few days easy before returning to hard work.' });
  return notes;
}

/* ---------- cycling goal: progress only, no plan and no predictions ----------
   Speed on a bike follows wind, hills and drafting, so targets are riding time. goal, all in minutes:
   {week, since: when that weekly target was set, long and by: an optional longest ride and its date, longSince: when that was set}.
   Every ride in the log counts, planned or not. Weeks are judged only once they are over, and only full weeks since the target was set. */
function rideProgress(acts, goal, today, n) {
  const rides = acts.filter(a => a.sport === 'bike' && a.date <= today), m0 = monday(today);
  const total = (from, to) => rides.reduce((s, a) => a.date >= from && a.date <= to ? s + a.dur / 60 : s, 0);
  const weeks = Array.from({ length: n || 12 }, (_, i, k = addDays(m0, (i - (n || 12) + 1) * 7)) => ({ start: k, min: total(k, addDays(k, 6)) }));
  const first = goal.since === monday(goal.since) ? goal.since : addDays(monday(goal.since), 7); let judged = 0, met = 0;
  for (let k = first; k < m0; k = addDays(k, 7)) { judged++; if (reached(total(k, addDays(k, 6)), goal.week)) met++; }
  const best = rides.filter(a => a.date >= (goal.longSince || goal.since) && (!goal.by || a.date <= goal.by)).reduce((b, a) => !b || a.dur > b.dur ? a : b, null);
  const now = total(m0, today);
  return { now, left: reached(now, goal.week) ? 0 : goal.week - now, weeks, judged, met, usual: weeklyVolume(acts, 'bike', today, 4),
    long: goal.long ? { best: best ? best.dur / 60 : 0, date: best && best.date, done: !!best && reached(best.dur / 60, goal.long), late: !!goal.by && goal.by < today } : null };
}
const reached = (min, target) => Math.round(min) >= target;                // a ride shown as 60 min has done 60 min
/* Far above what the person rides now: half as much again and at least an hour more. The cut-off is a judgement, for a reminder only. */
const rideJump = (target, usual) => target > usual * 1.5 && target - usual >= 60;

/* ---------- cycling pace: the same hard ride, repeated ----------
   Average speed on ordinary rides says little, so only tests are compared: a named route of 10 to 41 km (10- and 25-mile time trials fit),
   ridden hard, and marked `fair`: light wind, same bike, no drafting. The first is practice and the second is the baseline.
   MARGIN: in recreational cyclists, times had to change by about 4% after one practice to be more than normal variation (Borg 2018, in a
   laboratory); repeats outdoors in light wind varied by 1.4%, which works out much the same (Tan 2005). 5% allows for weather: a judgement.
   One test past the margin is only `maybe`; two in a row settle it. In simulated riders with no real change and 2.2% variation, that cut wrong
   verdicts at some point in six tests from about 3 in 10 to 1 in 16. */
const PACE = { min: 9950, max: 41000, margin: 0.05, same: 0.03 };
const routeKey = r => String(r || '').trim().replace(/\s+/g, ' ').toLowerCase();
const paceTest = a => a.sport === 'bike' && ['test', 'race'].includes(a.type) && !!routeKey(a.route) && a.dist >= PACE.min && a.dist <= PACE.max && a.dur > 0;
/* Routes, latest ridden first. Times are compared, as in the studies; speeds use one distance per route, so GPS drift does not count as a gain. */
function ridePace(acts, today) {
  const by = new Map();
  acts.filter(a => paceTest(a) && a.date <= today).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.at || 0) - (b.at || 0)).forEach(a => { const k = routeKey(a.route); if (!by.has(k)) by.set(k, []); by.get(k).push(a); });
  return [...by.values()].map(l => {
    const near = (a, d) => Math.abs(a.dist / d - 1) <= PACE.same + 1e-9, fair = l.filter(a => a.fair), votes = d => fair.filter(a => near(a, d)).length;
    const dist = (fair.length ? fair.reduce((b, a) => votes(a.dist) > votes(b.dist) ? a : b) : l[0]).dist, ok = a => !!a.fair && near(a, dist),   // the distance most tests agree on, so one typing slip cannot rule out the rest
      good = l.filter(ok), base = good[1] || null, last = good[good.length - 1] || null;
    const side = a => { const c = (base.dur - a.dur) / base.dur; return c >= PACE.margin - 1e-9 ? 'faster' : c <= 1e-9 - PACE.margin ? 'slower' : 'same'; };
    const way = base && good.length > 2 ? side(last) : null, sure = way === 'same' || good.length > 3 && side(good[good.length - 2]) === way;
    return { name: l[l.length - 1].route.trim(), dist, tries: l.map(a => ({ a, kmh: dist / a.dur * 3.6, as: !a.fair ? 'conditions' : !ok(a) ? 'distance' : a === good[0] ? 'practice' : a === base ? 'baseline' : 'counted' })),
      need: Math.max(0, 3 - good.length), base, last, verdict: way, sure: !!way && sure };
  }).sort((a, b) => a.tries[a.tries.length - 1].a.date < b.tries[b.tries.length - 1].a.date ? 1 : -1);
}

const api = { PACE, routeKey, ridePace, rideProgress, rideJump, firstDay, strokeRate, onWater, kindOf, sizeSteps, swaps, TUNES, tuneInfo, tuneProblem, addTune, removeTune, strengthOk, placeStrength, movesFor, repStats, weekLimit, weekAdvice, adjustWeek, intensity, balance, guessType, addDays, diffDays, dow, monday, clamp, vdot, timeForVdot, predictRun, runPaces, splitToWatts, wattsToSplit, row2kSplit, predictRow, paulSplit, rowSplits, ROW_RATE, maxHr, hrRange, load, loadSeries, isMax, estimateFitness, weeklyVolume, weeklyRun, longestRecent, outlook, GOALS, setupNotes, goalCheck, gainNote, pickHardDays, styleOf, buildPlan, matchPlan, advice, distinctIds, offers, differs, doneAs, usualEasy, sizingFit, nextLongest, longCheck, stuckLong };
root.Engine = api;
if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

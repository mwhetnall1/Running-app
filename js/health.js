/* Injuries, illness and health conditions: pure functions that decide how careful each sport needs to be,
   and adjust planned sessions to match. This guides training load. It does not diagnose.

   Levels per sport: 0 train as planned, 1 easy and shorter, 2 stop.
   Pain bands (0-3, 4-5, 6+) follow the traffic-light version of the pain-monitoring model used in
   Silbernagel et al. 2007. Published versions differ, so the bands are a convention, not a clearance test. */
(function (root) {
'use strict';
const E = root.Engine || require('./engine.js');
const SPORTS = ['run', 'row', 'bike', 'swim', 'other'];

/* main: sports that load the area directly. some: sports that load it less. */
const AREAS = {
  foot: { name: 'Foot or ankle', main: ['run', 'other'], some: ['row'] },
  calf: { name: 'Achilles or calf', main: ['run', 'other'], some: ['row', 'bike'] },
  shin: { name: 'Shin', main: ['run', 'other'], some: ['row'] },
  knee: { name: 'Knee', main: ['run', 'other'], some: ['row', 'bike'] },
  hamstring: { name: 'Hamstring', main: ['run', 'other'], some: ['row', 'bike'] },
  thigh: { name: 'Front of thigh', main: ['run', 'other'], some: ['row', 'bike'] },
  hip: { name: 'Hip or groin', main: ['run', 'other'], some: ['row', 'bike', 'swim'] },
  back: { name: 'Back', main: ['row', 'run'], some: ['bike', 'other', 'swim'] },
  ribs: { name: 'Ribs', main: ['row', 'swim'], some: ['run', 'other'] },
  shoulder: { name: 'Shoulder', main: ['swim', 'row'], some: ['bike'] },
  wrist: { name: 'Wrist or forearm', main: ['row'], some: ['bike', 'swim'] },
  body: { name: 'Somewhere else', main: SPORTS, some: [] }
};
const NATURES = { soft: 'Muscle, tendon or joint', bone: 'Stress fracture, suspected or confirmed', unsure: 'Not sure' };
const ILLNESS = { head: 'Cold: runny nose or mild sore throat only', body: 'Fever, chest symptoms, stomach upset or body aches' };
/* clear: hard training waits for a clinician's go-ahead. noHr: heart-rate zones are unreliable, so use effort. */
const CONDITIONS = {
  heart: { name: 'Heart condition', clear: true, noHr: true, tip: 'Agree your training limits with your cardiology team.' },
  hrmeds: { name: 'Medicine that lowers heart rate, such as a beta blocker', noHr: true, tip: 'Heart rate stays low on these medicines, so zones would mislead you. Targets use effort and pace.' },
  bp: { name: 'High blood pressure', tip: 'Regular easy training usually helps. If it is not well controlled, check before doing hard sessions.' },
  asthma: { name: 'Asthma', tip: 'Warm up for 10 to 15 minutes, carry your reliever inhaler, and take extra care in cold, dry or high-pollen air.' },
  diabetes: { name: 'Diabetes', tip: 'Check glucose before, during and after longer sessions, and carry fast-acting carbohydrate. Lows can come hours later.' },
  epilepsy: { name: 'Epilepsy', tip: 'Train with someone who knows what to do, and avoid swimming alone.' },
  anaemia: { name: 'Low iron or anaemia', tip: 'Sessions can feel harder than the pace suggests. Go by effort until your levels recover.' },
  pregnant: { name: 'Pregnancy', clear: true, noHr: true, tip: 'Use the talk test instead of pace, stay cool and hydrated, and follow your midwife or doctor\'s advice.' },
  postnatal: { name: 'Recently gave birth', clear: true, tip: 'Build back gradually. A pelvic health physiotherapist can check you are ready for impact.' },
  arthritis: { name: 'Arthritis', tip: 'Regular movement helps most people. Log a flare as an injury so your plan eases off.' },
  other: { name: 'Something else', tip: 'Keep your clinician\'s advice in the notes.' }
};

const isActive = (r, today) => r.start <= today && !r.closed && !(r.end && r.end < today);   // closed: recovered, even if it began today
const lastCheck = r => [...(r.checks || [])].sort((a, b) => a.date < b.date ? -1 : 1).pop() || { during: 0, morning: 0 };
/* 0 green, 1 amber, 2 red */
function injuryLevel(r, c = lastCheck(r)) {
  const pain = Math.max(c.during || 0, c.morning || 0);
  if (r.nature === 'bone' && (!r.cleared || pain > 0)) return 2;         // bone stress needs clearance, then no pain
  if (c.flag) return 2;
  const l = pain >= 6 ? 2 : pain >= 4 ? 1 : 0;
  return c.worse ? Math.min(2, l + 1) : l;
}
/* ---------- coming back from an injury ----------
   Once an injury that eased or stopped training settles, sessions return in steps: 1 short and easy, 2 normal easy, then hard work.
   The order (distance before speed, symptoms deciding) follows return-to-running reviews (George et al. 2024 for tibial bone stress).
   How long each step lasts is our own judgement: a quarter, then half, of the time affected, longer if pain was bad enough to stop.
   `from` is the day it was reported better, so the first hard session can never land on the day someone marks themselves recovered. */
function comeback(r, today) {
  if (r.kind !== 'injury') return null;
  const bone = r.nature === 'bone', open = isActive(r, today), checks = [...(r.checks || [])].filter(c => c.date <= today).sort((a, b) => a.date < b.date ? -1 : 1);
  if (open && injuryLevel(r, checks[checks.length - 1] || lastCheck(r))) return null;   // still being eased or rested
  const bad = checks.map(c => [c.date, bone ? 2 : injuryLevel(r, c)]).filter(x => x[1]), worst = Math.max(0, ...bad.map(x => x[1]));
  if (!worst) return null;
  const lastBad = bad[bad.length - 1][0], better = checks.find(c => c.date > lastBad), last = better ? better.date : lastBad, ends = [last, !open && r.end || '', bone && r.clearedOn || ''].filter(d => d && d <= today).sort(), from = ends[ends.length - 1];
  const days = Math.max(1, E.diffDays(r.start < bad[0][0] ? r.start : bad[0][0], from) + 1), lim = (x, lo, hi) => Math.min(hi, Math.max(lo, Math.round(x)));
  const short = lim(days / 4, bone ? 14 : worst === 2 ? 2 : 1, 14), easy = lim(days / 2, bone ? 14 : worst === 2 ? 4 : 2, 21);
  return { r, worst, from, easyFrom: E.addDays(from, short + 1), hardFrom: E.addDays(from, short + easy + 1) };
}
const stepOn = (b, date) => !b || date < b.from || date >= b.hardFrom ? 0 : date < b.easyFrom ? 1 : 2;
/* Injuries someone is on the way back from today, with the step they are at. */
const returning = (records, today) => records.map(r => comeback(r, today)).filter(b => stepOn(b, today)).map(b => ({ ...b, step: stepOn(b, today) }));
/* A stress fracture, suspected or confirmed, that no clinician has cleared yet. It holds the sports it affects for as long as it is open. */
const onHold = (records, today) => records.filter(r => r.kind === 'injury' && r.nature === 'bone' && !r.cleared && isActive(r, today));
/* How careful each sport must be on `date`, judged from what we know `today`. Injuries and illness
   only shape the next seven days, because they get re-assessed. Conditions and uncleared stress fractures apply throughout,
   and a comeback until its last step. `back` holds the comeback step (1 or 2) per sport, `hold` the sports a stress fracture stops. */
function levels(records, today, date) {
  const lv = {}, temp = {}, back = {}, hold = {}, up = (s, l, t) => { if (l > lv[s]) { lv[s] = l; temp[s] = t; } else if (l && l === lv[s] && t) temp[s] = true; };
  SPORTS.forEach(s => { lv[s] = 0; temp[s] = false; });
  const soon = date >= today && date <= E.addDays(today, 6);
  for (const r of records) {
    const on = isActive(r, today);
    if (r.kind === 'condition') { const c = CONDITIONS[r.what]; if (on && c && c.clear && !r.cleared) SPORTS.forEach(s => up(s, 1, false)); }
    else if (r.kind === 'injury' && !(on && injuryLevel(r))) {
      const b = comeback(r, today), k = stepOn(b, date), a = AREAS[r.what] || AREAS.body;
      if (k) [...a.main, ...(b.worst === 2 ? a.some : [])].forEach(s => { up(s, 1, k === 1); back[s] = Math.min(back[s] || 3, k); });
    } else if (r.kind === 'injury' && r.nature === 'bone' && !r.cleared) {
      const a = AREAS[r.what] || AREAS.body; [...a.main, ...a.some].forEach(s => { up(s, 2, true); hold[s] = true; });
    } else if (!soon) continue;
    else if (r.kind === 'illness') {
      if (on) SPORTS.forEach(s => up(s, r.what === 'body' ? 2 : 1, true));
      else if (r.what === 'body' && r.end && date <= E.addDays(r.end, 3)) SPORTS.forEach(s => up(s, 1, true));
    } else if (r.kind === 'injury' && on) {
      const l = injuryLevel(r), a = AREAS[r.what] || AREAS.body;
      a.main.forEach(s => up(s, l, true));
      a.some.forEach(s => up(s, l === 2 ? (r.nature === 'bone' ? 2 : 1) : 0, true));
    }
  }
  return { lv, temp, back, hold };
}
const hrUnreliable = (records, today) => records.some(r => r.kind === 'condition' && isActive(r, today) && CONDITIONS[r.what] && CONDITIONS[r.what].noHr);

const step = (x, to) => Math.max(to, Math.round(x / to) * to);
function adaptSession(s, records, today) {
  if (s.race || s.date < today || s.skip) return s;
  const { lv, temp, back, hold } = levels(records, today, s.date), l = lv[s.sport];
  if (!l) return s;
  if (s.strength) return back[s.sport] === 2 ? s : { ...s, was: s.title, title: 'No strength today', kind: 'rest', rest: true, dur: 0, steps: [], why: 'Left out while your health log says to ease off.' };
  const base = { ...s, was: s.title, test: false };
  if (hold[s.sport] && s.date > E.addDays(today, 6)) return { ...base, title: 'On hold until cleared', kind: 'rest', rest: true, hold: true, dist: 0, dur: 0, steps: [], why: 'A suspected stress fracture needs a clinician to clear it first. This session comes back once they do.' };
  if (l === 1) {
    // a long session returns later than an easy one, so a comeback never opens with it at full length
    const step1 = back[s.sport] === 1, k = back[s.sport], soft = s.kind === 'easy' || s.kind === 'long', f = k && s.kind === 'long' ? (step1 ? 0.5 : 0.8) : temp[s.sport] ? (soft ? 0.7 : 0.6) : (soft ? 1 : 0.8);
    const why = k ? `Step ${k} of 3 back from injury: ${step1 ? 'short and easy' : 'normal easy training'}. Stop if pain returns, and check in.` : 'Eased off to match your health log.';
    if (soft && f === 1 && s.steps.every(x => ['easy', 'ut2', 'xeasy'].includes(x.z))) return s;
    if (s.sport === 'run' && s.dist) {
      const d = step(s.dist * f, 500);
      return { ...base, title: 'Easy run', kind: 'easy', dist: d, dur: Math.round(s.dur * d / s.dist * 1.05), why, steps: [{ d, z: 'easy', label: 'Easy, able to chat' }] };
    }
    const t = step(s.dur * f, 300);
    return { ...base, title: s.sport === 'row' ? 'Easy row' : 'Easy session', kind: 'easy', dur: t, why, steps: [{ t, z: s.sport === 'row' ? 'ut2' : 'xeasy', label: 'Easy, able to chat' }] };
  }
  const alt = ['bike', 'swim', 'row', 'run'].filter(x => x !== s.sport && lv[x] < 2).sort((a, b) => lv[a] - lv[b])[0];
  if (!alt) return { ...base, title: 'Rest', kind: 'rest', rest: true, dist: 0, dur: 0, steps: [], why: 'Recovery comes first. Training resumes when your health log says you are ready.' };
  const t = Math.min(3600, step(s.dur * (lv[alt] ? 0.6 : 0.85), 300));
  return { ...base, sport: alt, title: { bike: 'Easy cycle', swim: 'Easy swim', row: 'Easy row', run: 'Easy run' }[alt] + ' instead', kind: 'easy', dist: 0, dur: t, why: 'Keeps your fitness while the sore area recovers. Any pain-free option works. Stop if it hurts.', steps: [{ t, z: 'xeasy', label: 'Easy, pain-free' }] };
}
const adaptPlan = (sessions, records, today) => records.length ? sessions.map(s => adaptSession(s, records, today)) : sessions;
/* The health log as it stood on a past day: later check-ins and recoveries are undone. */
const asOf = (records, d) => records.filter(r => r.start <= d).map(r => {
  const x = { ...r }; if (r.end >= d) { delete x.end; delete x.closed; }
  if (r.checks) x.checks = r.checks.filter(c => c.date <= d);
  return x;
}).filter(r => r.kind !== 'injury' || (r.checks || []).length);
/* Saved sessions, each with `as`: what the person was, or is, actually offered that day. Used to match activities, never saved. */
const withOffers = (sessions, records, today) => !records.length ? sessions : sessions.map(s => {
  const past = s.date < today, as = adaptSession(s, past ? asOf(records, s.date) : records, past ? s.date : today);
  return as === s ? s : { ...s, as };
});
/* Was the person injured or ill on this day? Missed sessions then are not counted against them. */
const wasOff = (records, date, today) => records.some(r => r.kind !== 'condition' && r.start <= date && date <= (r.end || today));

/* Plain guidance for one record. */
function guidance(r, today) {
  if (r.kind === 'condition') {
    const c = CONDITIONS[r.what] || CONDITIONS.other;
    return { level: c.clear && !r.cleared ? 1 : 0, text: c.clear && !r.cleared ? `Your plan stays easy until a clinician clears you for hard training. ${c.tip}` : c.tip };
  }
  if (r.kind === 'illness') return r.what === 'body'
    ? { level: 2, text: 'Rest until the fever and chest or stomach symptoms have gone, then expect a few easy days. See a doctor if you get chest pain, breathlessness or palpitations.' }
    : { level: 1, text: 'Easy sessions only. Stop and rest if symptoms move to your chest or you get a fever.' };
  const l = injuryLevel(r), c = lastCheck(r), first = (r.checks || [])[0], days = E.diffDays(r.start, today);
  const pain = Math.max(c.during || 0, c.morning || 0), was = first ? Math.max(first.during || 0, first.morning || 0) : pain;
  let text;
  if (r.nature === 'bone') text = !r.cleared ? 'Stop impact training and see a doctor or physiotherapist promptly. Running on a stress fracture can turn it into a full break.' : l === 2 ? 'Any pain means stop and go back to your clinician.' : 'Return gradually and stay pain-free throughout.';
  else if (c.flag) text = 'Swelling, limping, or pain at rest or at night needs a professional assessment before you train on it.';
  else if (l === 2) text = 'Stop the sports that load this area for now. Use a pain-free alternative and get it assessed if it does not settle within a few days.';
  else if (l === 1) text = 'Easy and shorter only. Pain should stay at 5 or below, and be back to normal the next morning.';
  else text = 'Fine to train as planned. Keep checking in, since the next morning tells you more than the session does.';
  if (r.nature !== 'bone' && !c.flag && days >= 14 && pain >= was && pain > 2) text += ' It has not improved in two weeks, so see a physiotherapist.';
  return { level: l, text };
}
/* Lower-case the first letter, but leave Achilles, UT1, VO2max and 5K alone. */
const lower = s => /^(Achilles|[A-Z][A-Z0-9])/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
const nameOf = r => r.name || (r.kind === 'injury' ? (r.side ? r.side + ' ' : '') + lower((AREAS[r.what] || AREAS.body).name) : r.kind === 'illness' ? (r.what === 'body' ? 'Illness' : 'Cold') : (CONDITIONS[r.what] || CONDITIONS.other).name);
const title = r => { const n = nameOf(r); return n.charAt(0).toUpperCase() + n.slice(1); };

const api = { comeback, returning, onHold, AREAS, NATURES, ILLNESS, CONDITIONS, isActive, lastCheck, injuryLevel, levels, hrUnreliable, adaptSession, adaptPlan, withOffers, wasOff, guidance, title, lower };
root.Health = api;
if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

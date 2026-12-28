/* Interface. Views are rebuilt from Store on every change; forms live in the dialog, which re-renders never touch. */
(function () {
'use strict';
const E = Engine, H = Health, $ = (s, el) => (el || document).querySelector(s), $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MI = 1609.344;
const SPORTS = { run: 'Run', row: 'Row', bike: 'Cycle', swim: 'Swim', other: 'Other' };
const TYPES = { easy: 'Easy', long: 'Long', workout: 'Workout', race: 'Race', test: 'Time trial' };
const PHASES = { base: 'Base', build: 'Build', peak: 'Peak', taper: 'Taper', race: 'Race week' };
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const RPE = ['', 'Barely moving', 'Very easy', 'Easy, full sentences', 'Comfortable', 'Steady, short sentences', 'Working', 'Hard, a few words', 'Very hard', 'Nearly all-out', 'All-out'];

/* ---------- formatting ---------- */
const miles = () => Store.profile.units === 'mi';
const unit = () => miles() ? 'mi' : 'km';
const hms = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60); };
const mins = s => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + m % 60 + ' min' : ''}` : m + ' min'; };
const split = s => { s = Math.round(s * 10) / 10; return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0'); };
const watts = s => `${Math.round(E.splitToWatts(s))} W`;                   // power on the erg for a split
const wattsRange = a => Array.isArray(a) ? `${Math.round(E.splitToWatts(Math.max(...a)))}–${Math.round(E.splitToWatts(Math.min(...a)))} W` : watts(a);
const power = a => a.sport === 'row' && !a.water && a.dist && a.dur ? watts(a.dur / a.dist * 500) : '';
const pace = s => hms(miles() ? s * MI / 1000 : s);
const long = m => { const v = miles() ? m / MI : m / 1000; return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + unit(); };
const fmtDist = (sport, m) => !m ? '' : sport === 'row' || sport === 'swim' ? Math.round(m).toLocaleString('en') + ' m' : long(m);
const date = (d, o) => new Date(d + 'T12:00').toLocaleDateString('en-GB', o || { day: 'numeric', month: 'short' });
function rate(a) {
  if (!a.dist || !a.dur) return '';
  if (a.sport === 'run') return pace(a.dur / a.dist * 1000) + ' /' + unit();
  if (a.sport === 'row') return split(a.dur / a.dist * 500) + ' /500 m';
  if (a.sport === 'swim') return hms(a.dur / a.dist * 100) + ' /100 m';
  return ((miles() ? a.dist / MI : a.dist / 1000) / (a.dur / 3600)).toFixed(1) + (miles() ? ' mph' : ' km/h');
}
const dot = s => `<i class="dot" style="background:var(--${s in SPORTS ? s : 'other'})"></i>`;

/* ---------- derived facts ---------- */
let F = {};
/* The engine says "pace" for both sports; rowers talk about splits. Only what is shown changes, never the saved plan. */
const sizing = (sport, fit) => E.sizingFit(fit, F.easy[sport], sport);   // for the size of sessions only, never shown as a target
const splitWord = x => x.replace(/\b(goal|race) pace/gi, '$1 split').replace(/-pace\b/g, '-split');
const waterWord = x => splitWord(x).replace(/\b(goal|race) split/gi, '$1 effort').replace(/-split\b/g, '-effort').replace(/target split and stroke rate/, 'race effort and stroke rate').replace(/hold your split/, 'hold your rate');
/* On-water sessions go by time, rate and effort. The saved plan keeps the original steps, so switching back to the erg loses nothing. */
const wet = s => !!s.water && !s.race && !s.tune && !s.test;
const sportWords = s => s.sport !== 'row' ? s : s.water && s.race ? { ...s, why: waterWord(s.why), steps: s.steps.map(k => ({ ...k, label: waterWord(k.label) })) } : wet(s) ? { ...s, title: waterWord(s.title).replace(/^(\d+) m /, (_, d) => `${E.onWater([{ d: +d }])[0].t / 60 | 0}-minute `), why: waterWord(s.why), steps: E.onWater(s.steps).map(k => ({ ...k, label: waterWord(k.label) })) } : { ...s, title: splitWord(s.title), why: splitWord(s.why), steps: s.steps.map(k => ({ ...k, label: splitWord(k.label) })) };
/* Weekly distance from the goal form. A rowing goal holds minutes instead, which say nothing about running. */
const enteredKm = p => p && E.GOALS[p.goal].sport === 'run' ? p.vol || 0 : 0;
/* The person's own paces and splits replace the worked-out ones, zone by zone. Race pace still comes from results and the target. */
function ownZones(look, z) {
  const put = (base, own) => own && Object.keys(own).length ? { ...base, ...own } : base; if (!z) return look;
  return { ...look, paces: put(look.paces, z.run && { ...z.run, ...(z.run.easy ? { long: z.run.easy } : {}) }), splits: put(look.splits, z.row) };
}
const isOwn = (sport, z) => !!(F.profile.zones && F.profile.zones[sport] && F.profile.zones[sport][z]);
function facts() {
  const t = today(), acts = Store.acts, profile = Store.profile, health = Store.health, saved = Store.plan;
  // F.plan has sessions eased to match the health log; Store.plan keeps the originals and is the one to edit
  const plan = saved && { ...saved, sessions: H.adaptPlan(saved.sessions.map(sportWords), health, t) };
  const hp = H.hrUnreliable(health, t) ? { ...profile, age: null, maxHr: null, noHr: true, zones: { ...profile.zones, hr: null } } : profile;
  const easy = { run: E.usualEasy(acts, 'run', t), row: E.usualEasy(acts, 'row', t) };
  const look = ownZones(E.outlook({ acts, profile, today: t, entered: enteredKm(saved) }), profile.zones);
  const slots = saved ? H.withOffers(saved.sessions, health, t) : [], m = E.matchPlan(slots, acts);   // slots: saved sessions with what the health log offered instead
  if (plan) {                                                              // an injury logged later must not rename what is already done
    const slot = new Map(slots.map(s => [s.id, s]));
    plan.sessions = plan.sessions.map(s => m[s.id] ? { ...sportWords(E.doneAs(slot.get(s.id), m[s.id])), as: undefined, was: undefined } : s);
  }
  F = { t, acts, profile, hp, health, plan, look, fit: look.fit, easy, slots, m };
}

/* ---------- linking activities to sessions ---------- */
const sessionOf = a => { const id = Object.keys(F.m).find(k => F.m[k].id === a.id); return id && F.plan.sessions.find(x => x.id === id); };
const unlinked = ({ planId, planAlt, unplanned, ...a }) => a;
const linked = (a, slot) => ({ ...unlinked(a), planId: slot.id, ...(a.sport !== slot.sport ? { planAlt: true } : {}) });
const isOpen = (s, m) => !m[s.id] && !(s.as && s.as.rest);
/* That day's session in the same sport, still waiting for an activity. */
const openSlot = (a, m) => F.slots.find(s => s.date === a.date && !s.skip && isOpen(s, m) && E.offers(s, a));
/* Up to a week either side, nearest first. Future sessions are left out: move one to today to do it early. */
const linkable = a => sessionOf(a) ? [] : F.slots.filter(s => s.date <= F.t && Math.abs(E.diffDays(s.date, a.date)) <= 7 && isOpen(s, F.m) && E.offers(s, a)).sort((x, y) => Math.abs(E.diffDays(x.date, a.date)) - Math.abs(E.diffDays(y.date, a.date)));
function linkTo(id, to) {
  const a = F.acts.find(x => x.id === id), slot = F.slots.find(x => x.id === to); if (!a || !slot || !E.offers(slot, a)) return;
  Store.set('a-' + id, linked(a, slot));
  return () => Store.set('a-' + id, a);
}
/* Keep the matches found for new imports, and say how many are left beside a session they clearly differ from. */
function linkNew(add, ids) {
  if (!F.plan || add.plan) return '';
  const all = [...F.acts.map(x => add['a-' + x.id] || x), ...ids.map(id => add['a-' + id])], m = E.matchPlan(F.slots, all), mine = new Set(ids);
  for (const s of F.slots) if (m[s.id] && mine.has(m[s.id].id)) add['a-' + m[s.id].id] = linked(m[s.id], s);
  const left = ids.map(id => add['a-' + id]).filter(a => !a.planId && openSlot(a, m)).length;
  return !left ? '' : ids.length === 1 ? ' It does not look like that day\'s session. Open it in the log to link it.' : ` ${left} ${left === 1 ? 'does' : 'do'} not look like that day's session. Open ${left === 1 ? 'it' : 'them'} in the log to link ${left === 1 ? 'it' : 'them'}.`;
}
const actLine = a => [fmtDist(a.sport, a.dist), mins(a.dur)].filter(Boolean).join(', ');
/* The activity is already saved, unlinked, so closing this loses nothing. */
function askPlanned(id, to, msg) {
  const a = F.acts.find(x => x.id === id), s = F.plan.sessions.find(x => x.id === to);
  show(`<div class="body"><h2 id="dlg-title">Was this your planned session?</h2><p class="soft">Your activity is saved. It looks different from the plan.</p>
    <div class="keys3" style="margin-top:16px"><div class="key"><b>${esc(actTitle(a))}</b><span>You logged ${actLine(a)}</span></div><div class="key"><b>${esc(s.title)}</b><span>Planned ${amount(s)}${s.date === a.date ? '' : ` on ${date(s.date)}`}</span></div></div>
    <div class="actions"><button class="main" data-link="${esc(id)}" data-to="${esc(to)}">Yes, mark it done</button><button data-extra="${esc(id)}">No, it was extra</button></div></div>`);
  dlg.addEventListener('close', () => toast(msg), { once: true });
}
function linkCard(id) {
  const a = F.acts.find(x => x.id === id); if (!a) return;
  show(`<div class="body"><h2 id="dlg-title">Link to a planned session</h2><p class="soft">${esc(actTitle(a))}, ${actLine(a)}, ${date(a.date)}</p><ul class="list">${linkable(a).map(x => F.plan.sessions.find(s => s.id === x.id)).map(s => `<li><button class="item" data-link="${esc(id)}" data-to="${esc(s.id)}"><span>${WEEK[E.dow(s.date)]}<small>${date(s.date)}</small></span><span><b>${esc(s.title)}</b><small>${tag(s)}</small></span><span class="amt">${amount(s)}</span></button></li>`).join('')}</ul><div class="actions"><button data-act="close">Cancel</button></div></div>`);
}
/* One step's target in parts: pace or split, stroke rate, heart rate, effort. Without a proper result there is no target pace:
   easy work goes by feel, beside the pace the person usually runs or rows it at. */
const RACE_RPE = { run5k: '9', run10k: '8', half: '7', marathon: '6', row2k: '9', row5k: '8', row6k: '8', row10k: '8' }, WATER = { ut2: 'Able to chat', ut1: 'Firm, controlled', at: 'Comfortably hard', tr: 'Hard, short words', race: 'Race effort', an: 'Sprint' };
function aim(z, sport, goalKey, old, water) {                                     // old: kept from an earlier goal, so today's target time is not its target
  const p = F.hp, f = F.fit[sport], hr = b => { const r = E.hrRange(p, b); return r ? `${r[0]}–${r[1]}` : ''; };
  const easy = F.easy[sport], talk = (z === 'easy' || z === 'ut2') && !f && !isOwn(sport, z) ? { feel: 'Able to chat', usual: easy ? sport === 'run' ? `${pace(easy)} /${unit()}` : `${split(easy)} /500 m, ${watts(easy)}` : '' } : {};
  const rng = (a, fmt) => Array.isArray(a) ? `${fmt(a[1])}–${fmt(a[0])}` : fmt(a);
  if (z === 'max') return { word: 'All-out', rpe: '9–10' };
  if (z === 'xeasy') return { rpe: '3' };
  if (sport === 'run') {
    const P = F.look.paces, u = '/' + unit();
    if (z === 'hill') return { rpe: '8', tail: 'walk or jog down' };
    if (z === 'race') { const r = F.look.racePace(goalKey, !old && F.plan && F.plan.target); return r ? { v: pace(r), u } : { word: 'Goal effort', rpe: RACE_RPE[goalKey] }; }
    return { ...talk, v: P && P[z] ? rng(P[z], pace) : '', u, hr: z === 'easy' ? hr('easy') : z === 'threshold' || z === 'subthreshold' ? hr('threshold') : '', rpe: { easy: '3', steady: '5', subthreshold: '6', threshold: '7', interval: '8–9', rep: '8' }[z] };
  }
  const S = F.look.splits, u = '/500 m', rate = String(E.strokeRate(z, goalKey)).replace('-', '–'), rpe = z === 'race' ? RACE_RPE[goalKey] : { ut2: '3', ut1: '5', at: '7', tr: '8', an: '9' }[z];
  if (water) return { feel: WATER[z], rate, rpe };
  if (z === 'race') { const s = F.look.racePace(goalKey, !old && F.plan && F.plan.target); return s ? { v: split(s), u, w: watts(s), rate } : { word: 'Goal effort', rate, rpe: RACE_RPE[goalKey] }; }
  return { ...talk, v: S && S[z] ? rng(S[z], split) : '', w: S && S[z] ? wattsRange(S[z]) : '', u, rate, rpe };
}
function target(z, sport, goalKey, old, water) {
  const a = aim(z, sport, goalKey, old, water);
  return [a.v ? `${a.v} ${a.u}` : a.word, a.v && a.w, a.rate && `rate ${a.rate}`, a.hr && a.hr + ' bpm', !a.v && a.rpe && 'RPE ' + a.rpe, a.usual && `usually ${a.usual}`, a.tail].filter(Boolean).join(', ');
}
function stepText(s, sport, goal, water) {
  const n = s.n ? s.n + ' × ' : '', amt = s.d ? (sport === 'run' && s.d >= 1000 && !(s.n && s.d < 1600) ? long(s.d) : s.d + ' m') : s.t < 120 ? s.t + ' s' : mins(s.t);
  return `<li><span><b>${n}${amt}</b> ${esc(s.label)}${s.r ? `<br><small>${s.r < 120 ? s.r + ' s' : hms(s.r) + ' min'} easy between</small>` : ''}</span><span>${target(s.z, sport, goal || F.plan && F.plan.goal, goal, water).replace(/, /g, '<br>')}</span></li>`;
}
const steps = s => s.strength ? `<ul class="steps">${E.movesFor(E.GOALS[s.goal || F.plan.goal].sport, s.date).map(([n, sets, how]) => `<li><span><b>${n}</b> ${how}</span><span>${sets}</span></li>`).join('')}</ul>` : `<ul class="steps">${s.steps.map(x => stepText(x, s.sport, s.goal, s.water)).join('')}</ul>`;
const amount = s => s.rest ? 'Rest' : s.sport === 'run' && s.dist ? long(s.dist) : s.race ? fmtDist(s.sport, s.dist) : mins(s.dur);
const planUnit = goal => E.GOALS[goal || F.plan.goal].sport === 'run' ? s => (s.dist || 0) : s => (s.dur || 0);
function weekVolumes() {
  const p = F.plan;
  return p.weeks.map(w => {                                               // a week kept from an earlier goal counts in that goal's sport and unit
    const g = E.GOALS[w.goal || p.goal], val = planUnit(w.goal), text = v => g.sport === 'run' ? long(v) : mins(v), end = E.addDays(w.start, 6), inW = x => x.date >= w.start && x.date <= end && x.sport === g.sport;
    return { ...w, end, text, plan: p.sessions.filter(s => inW(s) && !s.race && !s.tune && !s.skip).reduce((t, s) => t + val(s), 0), done: F.acts.filter(inW).filter(a => a.date <= F.t && a.type !== 'race').reduce((t, a) => t + val(a), 0) };
  });
}
const volText = v => E.GOALS[F.plan.goal].sport === 'run' ? long(v) : mins(v);
const statusOf = s => F.m[s.id] ? 'done' : s.skip ? 'skipped' : s.date < F.t ? (H.wasOff(F.health, s.date, F.t) ? 'paused' : 'missed') : s.date === F.t ? 'today' : 'ahead';

/* ---------- shared pieces ---------- */
const ICON = {
  run: '<path d="M3 17v-6.5l3.5 1L10 7l2.6 3.2c1.3 1.6 3.3 2.4 5.4 2.8 2 .4 3 1.4 3 3v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM12 13l1.5-1.5M9.5 11.5L11 10"/>',
  row: '<path d="M2 13h20c-1.8 3.4-5 5-10 5S3.8 16.4 2 13zM17 4L9.5 18M9.5 18L8 21"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7h-7M14 6h2l-1 3M8.5 7h3"/>',
  swim: '<circle cx="17" cy="8" r="2"/><path d="M4 13l5-5 5 5M3 17c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1"/>',
  other: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  alert: '<path d="M12 4l9 16H3zM12 10v4M12 17h.01"/>', check: '<path d="M4 12.5l5 5L20 6.5"/>', next: '<path d="M9 5l7 7-7 7"/>', flag: '<path d="M6 21V4h12l-3 4 3 4H6"/>', info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>', ease: '<path d="M4 8l8 5 8-5M4 14l8 5 8-5"/>', stop: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>', moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5 7.5 7.5 0 1 0 19 14.5z"/>'
};
const icon = (n, small) => `<svg class="ic${small ? ' s' : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n] || ICON.other}</svg>`;
/* Large number, small unit */
const fig = t => esc(t).replace(/\s*(\/500 m|\/100 m|[^\d:.,–\s]+)/g, '<small>$1</small>');
const KINDS = { easy: 'Easy', long: 'Long', steady: 'Steady', threshold: 'Threshold', hard: 'Hard', race: 'Race', rest: 'Rest' };
/* Workout type: the same colour and word for running and rowing. Other sports are neutral and named. */
function typeOf(s) {
  if (s.rest) return { c: 'cross', name: 'Rest' };
  if (s.strength) return { c: 'cross', name: 'Strength' };
  if (F.plan && s.sport !== E.GOALS[s.goal || F.plan.goal].sport) return { c: 'cross', name: SPORTS[s.sport] };
  return { c: s.kind in KINDS ? s.kind : 'cross', name: s.test ? 'Test' : KINDS[s.kind] || 'Other' };
}
const tag = s => { const k = typeOf(s); return `<span class="tag" style="--c:var(--${k.c})">${k.name}</span>`; };
const shortAmt = s => s.rest ? '' : s.sport === 'run' && s.dist ? long(s.dist).replace('.0', '') : s.race ? fmtDist(s.sport, s.dist) : mins(s.dur).replace(/ h (\d+) min/, 'h $1');
const DM = { weekday: 'short', day: 'numeric', month: 'short' };
const day = (d, o) => date(d, o || { weekday: 'long' });
const DEMANDING = ['hard', 'threshold', 'steady', 'long', 'race'];
/* Would this session sit on or beside another demanding one? Judged on the saved plan, before any easing. */
function clash(id, to) {
  const all = Store.plan.sessions, s = all.find(x => x.id === id), hard = x => DEMANDING.includes(x.kind) && !x.skip;
  if (!hard({ ...s, skip: false })) return null;
  return all.filter(x => x.id !== id && hard(x) && Math.abs(E.diffDays(x.date, to)) <= 1).sort((a, b) => Math.abs(E.diffDays(a.date, to)) - Math.abs(E.diffDays(b.date, to)))[0] || null;
}
const clashText = (c0, to) => { const c = sportWords(c0); return c.date === to ? `That is the same day as your ${H.lower(c.title)}.` : `That is next to your ${H.lower(c.title)} on ${day(c.date)}, with no easy day between.`; };
const canMove = s => !F.m[s.id] && !s.race && !s.tune;
const done = s => !!F.m[s.id];
/* Strength follows the rest of the plan: put it back in order whenever the hard days change. */
const settled = plan => plan.strength || plan.sessions.some(s => s.strength) ? E.placeStrength(plan, F.t, done) : plan;
const firstDay = p => E.firstDay(p, F.t), notYet = p => !!p && p.start > F.t;   // notYet: set up in advance, and not begun
const trainWeeks = p => Math.max(0, Math.floor(E.diffDays(firstDay(p), p.date) / 7));
const onDay = d => day(d, E.diffDays(F.t, d) > 6 ? DM : undefined);          // a weekday alone is only clear within the week
const canLand = to => to >= firstDay(F.plan) && to < F.plan.date;
function moveSession(id, to) {
  const s = Store.plan.sessions.find(x => x.id === id);
  if (!s || !canMove(s)) return 'Completed sessions and races stay where they are.';
  if (!to || !canLand(to)) return `Choose a day from ${notYet(F.plan) ? 'the start of your plan' : 'today'} up to the day before your race.`;
  if (to === s.date) return 'Pick a different day first.';
  if (s.strength && !E.strengthOk(Store.plan, to)) return 'Strength does not go there: it stays off long and race days, the day before a hard one, and the last week before your race.';
  const c = clash(id, to), same = !c && F.plan.sessions.find(x => x.id !== id && x.date === to && !x.skip && !x.rest);
  const from = s.from || s.date;
  const was = Store.plan; changeSession(id, { date: to, skip: false, from: from === to ? undefined : from }); if (!s.strength && Store.plan.strength) Store.set('plan', settled(Store.plan));
  toast(`Moved to ${E.diffDays(F.t, to) < 7 ? day(to) : date(to)}.${c ? ' ' + clashText(c, to) : same ? ` You also have ${H.lower(same.title)} that day.` : ''}`, () => Store.set('plan', was));
}

function sessionItem(s, showDay) {
  const st = statusOf(s), a = F.m[s.id];
  const label = { done: 'Done', skipped: 'Skipped', missed: s.strength ? 'Optional' : 'Not logged', paused: 'Injured or ill', today: 'Today', ahead: '' }[st] || (s.was ? 'Eased' : '');
  return `<li class="${st === 'today' ? 'today' : ''}"><button class="item" data-session="${esc(s.id)}" ${canMove(s) ? `data-drag="${esc(s.id)}"` : ''}><span>${showDay ? WEEK[E.dow(s.date)] : ''}<small>${date(s.date)}</small></span><span><b>${esc(s.title)}</b><small>${tag(s)}${s.was ? `, ${H.lower(easedFrom(s))}` : ''}</small></span><span class="amt">${s.rest ? '' : a && a.dist && s.sport === 'run' ? long(a.dist) : amount(s)}<small class="${st}">${label}</small></span></button></li>`;
}
const easedFrom = s => s.was === s.title ? 'Shortened' : `Eased from ${esc(H.lower(s.was))}`;
/* The step the session is about: its repeats, its hard part, or simply its first step. */
const coreStep = s => s.steps.find(k => k.n) || s.steps.find(k => k.z === 'max' || k.z === 'race') || s.steps[0];
const stepAmt = (x, sport) => x.d ? (x.d >= 1600 && sport === 'run' ? long(x.d) : x.d + ' m') : x.t < 120 ? x.t + ' s' : mins(x.t);
/* Plain words for the training terms a session or table uses. */
const GLOSS = [[/\bUT2\b/, 'UT2 is easy, steady rowing. You should be able to chat.'], [/\bUT1\b/, 'UT1 is firmer steady rowing. You can manage short sentences.'],
  [/threshold/i, 'Threshold is the hardest effort you could hold for about an hour. It feels comfortably hard.'], [/VO2max/, 'VO2max is the most oxygen your body can use. These repeats feel very hard, with only a few words possible.']];
const gloss = s => GLOSS.filter(([re]) => re.test(`${s.title} ${typeOf(s).name}`)).map(([, text]) => `<p class="gloss">${text}</p>`).join('');
const ZONE_HELP = { 'UT2, steady': 'Easy, able to chat', 'UT1, firm': 'Short sentences', 'Sub-threshold': 'Just below threshold', Threshold: 'Comfortably hard, for up to an hour', 'VO2max': 'Very hard, a few minutes at a time', 'VO2max intervals': 'Very hard, 3 to 5 minutes at a time', Repetitions: 'Fast and short, with full rests' };
const noteHtml = n => `<div class="note ${n.level}"><b>${{ ok: 'Good', warn: 'Watch', bad: 'Rethink' }[n.level]}</b><span>${esc(n.text)}</span>${n.rebuild ? '<button data-act="goal">Rebuild plan</button>' : ''}${n.options ? `<div class="row">${[['realistic', 'Realistic'], ['ambitious', 'Ambitious']].map(([k, name]) => `<button type="button" data-target="${n.options[k]}">${name}: use ${goalTime(n.options, n.options[k])}</button>`).join('')}</div>` : ''}</div>`;
/* The results behind an estimate, largest share first. */
const effort = (sport, u) => `${fmtDist(sport, u.dist).replace('.0 ', ' ')} in ${hms(u.dur)} on ${date(u.date)}`;
const basis = (sport, f) => { const l = f.used.filter((u, i) => !i || u.share >= 0.1).slice(0, 3).map(u => effort(sport, u)); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}, with newer results counting for more` : l[0]; };
const mileageNote = () => { const w = F.look.week; return w.km >= 0.5 ? `The marathon allows for ${w.from === 'entered' ? 'the' : 'your'} ${long(w.km * 1000)} a week${w.from === 'entered' ? ' you entered with your goal' : ''}, because low mileage slows the last 10 km.` : `The marathon assumes low mileage, which slows the last 10 km, ${w.full ? 'because your log shows little recent running' : 'until you log some runs or enter a weekly distance with your goal'}.`; };
/* A best time saved before dates were asked for cannot be used until it has one. */
const undated = sport => { const b = F.profile.bench && F.profile.bench[sport]; return b && b.dur && !b.date ? ' The best time in your profile needs a date before it can count.' : ''; };
const noResult = sport => `To get an estimate, race or do an all-out ${sport === 'run' ? '3 to 5 km run' : '2k row'} when you feel ready, and log it as a race or time trial.`;
const span = r => `${hms(r.lo)}–${hms(r.hi)}`;
const goalTime = (g, s) => g.sport === 'row' ? split(s) : hms(s);

/* ---------- home ---------- */
const openWeeks = new Set();
function viewHome() {
  const { plan, acts } = F;
  if (!plan && !acts.length && !F.profile.ride) return Store.status === 'Connecting' && performance.now() < 8000 ? `<div class="wrap home solo"><div class="card now" aria-busy="true"><p class="soft">Loading your training</p></div></div>` : welcome();
  const back = away(), main = `${back ? backCard(back) : todayCard()}${checkInCard()}${healthStrip()}${plan && plan.date < F.t ? '' : Tour.checklist()}${weekCard()}`, ride = rideCard();
  if (!plan) return `<div class="wrap home solo"><div class="stack">${main}${ride}${onlyHere()}<section class="card" ${acts.length ? '' : 'hidden'}><h2>Recent</h2><ul class="list">${acts.slice(0, 5).map(actItem).join('')}</ul></section></div></div>`;
  return `<div class="wrap home"><div class="stack">${main}${onlyHere()}</div><div class="stack side" id="plan">${planCard()}${estimateCard()}${ride}</div><div class="stack lower">${weeksCard()}</div></div>`;
}
function welcome() {
  const go = (act, text) => `<li><button data-act="${act}">${text}${icon('next', 1)}</button></li>`;
  return `<div class="wrap home solo"><div class="stack"><section class="card now"><h1>Train for your next best</h1><p style="margin-top:8px">Pick a race and a date for a weekly plan with targets from your own results. Or track your cycling.</p>
    <div class="keys3" style="margin-top:20px"><div class="key"><b>5K to marathon</b><span>Running</span></div><div class="key"><b>2k and 5k</b><span>Rowing</span></div><div class="key"><b>Hours a week</b><span>Cycling</span></div></div>
    <div class="go two"><button class="main" data-act="goal">Set a goal</button>${Tour.loaded() ? '<button data-act="tour">Take a 1-minute tour</button>' : ''}</div></section>
    ${onlyHere()}<section class="card" style="padding-block:4px"><ul class="nav-list">${go('log', 'Log an activity')}${go('import', 'Import past workouts')}${go('example', 'Explore an example')}${Account.on && !Account.email ? `<li><button data-act="account">Sign in to your account${icon('next', 1)}</button></li>` : ''}</ul></section></div></div>`;
}
/* Near the start, tell people whose log lives only in this browser. */
function onlyHere() {
  const place = Store.place, a = F.acts;
  if (Store.isSample || !['browser', 'none'].includes(place) || a.length && E.diffDays(a[a.length - 1].date, F.t) >= 42) return '';
  if (place === 'none') return '<p class="soft about">This browser is blocking storage, so what you enter will be lost when you close the page.</p>';
  return `<div class="soft about"><p>Your data is saved only in this browser, on this device. Clearing browser data or changing device loses it. ${a.length || F.plan ? '</p><button class="link" data-act="export">Back up</button>' : 'Once you have started, use Back up under Log, More.</p>'}${Account.on ? ' <button class="link" data-account="create">Sync it with a free account</button>' : ''}</div>`;
}
/* A week or more with nothing logged and sessions gone by: what a gentle restart would use. Null if not away, unwell, or too close to the race. */
function away() {
  const { plan, acts, t } = F; if (!plan || E.diffDays(t, plan.date) < 7 || F.health.some(r => r.kind !== 'condition' && H.isActive(r, t)) || plan.sessions.some(s => s.tune && s.date === t)) return null;   // a race today comes first
  const last = [acts[0] ? acts[0].date : '', plan.created || plan.weeks[0].start, plan.start || ''].sort().pop(), gap = E.diffDays(last, t), sport = E.GOALS[plan.goal].sport;
  if (gap < 7 || !Store.plan.sessions.some(s => s.date >= last && s.date < t && !s.skip && !F.m[s.id])) return null;
  // Less than before the break: 80% after a week or two, 65% up to four weeks, then half. A rule of thumb
  const vol = (E.weeklyVolume(acts, sport, last, 4) || plan.vol || 0) * (gap < 14 ? 0.8 : gap < 28 ? 0.65 : 0.5);
  return { gap, vol, longest: E.longestRecent(acts, sport, t) };
}
function backCard(b) {
  const p = Store.plan, lack = shortfall({ ...p, ...b, g: E.GOALS[p.goal], fit: F.fit[E.GOALS[p.goal].sport] });
  return `<section class="card now" aria-label="Welcome back"><h1>Welcome back</h1><p style="margin-top:8px">It has been ${b.gap} days. There is nothing to catch up on: your plan can restart gently from today.</p>${lack ? noteHtml({ level: 'warn', text: lack }) : ''}
    <div class="go"><button class="main" data-act="pickup">Pick up from here</button></div><button class="link" data-act="log" style="margin-top:8px">Been training? Log it first</button></section>`;
}
function pickUp() {
  const b = away(), p = Store.plan; if (!b) return;
  const sport = E.GOALS[p.goal].sport; let made;
  try { made = makePlan({ ...p, vol: b.vol, longest: b.longest, fit: sizing(sport, F.fit[sport]) }, p); } catch (x) { return toast(x.message); }
  putPlan(made, 'Your plan now restarts from today'); scrollTo(0, 0);
}
/* 1. What am I doing today? */
function todayCard() {
  const { plan, t } = F, card = (meta, body, go, ic) => `<section class="card now" aria-label="Today"><div class="meta"><span>${date(t, { weekday: 'long', day: 'numeric', month: 'long' })}</span>${meta}</div>${body}${go ? `<div class="go">${go}</div>` : ''}</section>`;
  const logBtn = '<button class="main" data-act="log">Log activity</button>', h = (text, ic) => `<h1>${ic ? icon(ic) : ''}<span>${esc(text)}</span></h1>`;
  if (!plan) return card('', h(F.profile.ride ? 'No race goal yet' : 'No goal yet') + '<p style="margin-top:8px">A race goal turns your log into a weekly plan.</p>', '<button class="main" data-act="goal">Set a goal</button><button data-act="log">Log activity</button>');
  const g = E.GOALS[plan.goal], left = E.diffDays(t, plan.date), all = plan.sessions.filter(x => x.date === t);
  if (left < 0) { const r = plan.sessions.find(x => x.race), a = r && F.m[r.id]; return card('', h(a ? `${g.name} complete` : `${g.name} was on ${date(plan.date)}`, a ? 'check' : 'flag') + (a ? `<span class="fig">${goalTime(g, a.dur)}</span><p>${[rate(a), power(a)].filter(Boolean).join(', ')}${plan.target ? `. ${versus(g, a.dur, plan.target)}` : ''}</p>` : '<p style="margin-top:8px">Log your result, then choose what comes next.</p>') + planSummary(), a ? '<button class="main" data-act="goal">Set next goal</button>' : `${r ? `<button class="main" data-logsession="${esc(r.id)}">Log result</button>` : ''}<button data-act="goal">Set next goal</button>`); }
  const next = plan.sessions.find(x => x.date > t && !x.skip && !x.rest), then = next ? `<p class="set"><span class="soft">Next</span> <b>${esc(next.title)}</b>, ${amount(next)} on ${onDay(next.date)}</p>` : '';
  const s = all.find(x => x.race) || all.find(x => x.tune && !F.m[x.id]) || all.find(x => !F.m[x.id] && !x.skip && !x.rest) || all.find(x => F.m[x.id]) || all[0], more = all.length > 1 ? `<button class="link" data-daycard="${t}">${all.length} sessions today</button>` : '';
  if (s && F.m[s.id]) {
    const a = F.m[s.id];
    return card(`<span class="tick2">${icon('check', 1)}Done</span>${more}`, h(s.race ? `${g.name} complete` : s.title, s.sport) + `<span class="fig">${fig(s.race ? hms(a.dur) : (s.sport === 'run' && fmtDist(a.sport, a.dist)) || mins(a.dur))}</span><div class="keys3">${[[rate(a), a.sport === 'row' ? 'Split' : a.sport === 'run' ? 'Pace' : 'Speed'], [power(a), 'Power'], [a.sport === 'row' && a.dist ? fmtDist('row', a.dist) : a.sport === 'run' ? hms(a.dur) : '', a.sport === 'row' ? 'Distance' : 'Time'], [a.hr ? a.hr + ' bpm' : '', 'Heart rate']].filter(x => x[0]).map(([v, l]) => `<div class="key"><b>${fig(v)}</b><span>${l}</span></div>`).join('')}</div>${s.race ? '' : then}`, s.race ? '<button class="main" data-act="goal">Set next goal</button>' : `<button data-edit="${esc(a.id)}">Edit</button><button data-act="log">Log another</button>`);
  }
  if (!s && notYet(plan)) {
    const n = E.diffDays(t, plan.start);
    return card('', h(n === 1 ? 'Your plan starts tomorrow' : `Your plan starts in ${n} days`) + `<p style="margin-top:8px">It begins on ${date(plan.start, { weekday: 'long', day: 'numeric', month: 'long' })}.${n > 6 ? ' Keep up your usual training until then, because the first week builds on it.' : ''}</p>${then}`, '<button class="main" data-act="log">Log activity</button><button data-act="goal">Change start</button>');
  }
  if (!s || s.skip || s.rest) return card(s && s.skip ? 'Skipped' : '', h('Rest day', 'moon') + `<p style="margin-top:8px">${s && s.rest ? esc(s.why) : s && s.skip ? `You skipped ${esc(H.lower(s.title))}. No need to catch up.` : 'Nothing planned. Recovery is part of the plan.'}</p>${then}`, s && s.skip ? `<button data-session="${esc(s.id)}">Restore session</button><button data-act="log">Log activity</button>` : '<button data-act="log">Log activity</button>');
  const other = '<button class="link else" data-act="log">Log something else</button>';
  const x = s.kind === 'easy' ? s.steps[0] : coreStep(s), k = aim(x.z, s.sport, plan.goal, false, s.water), rep = coreStep(s), isRow = s.sport === 'row';
  const keys = [[k.v ? `${k.v} ${k.u}` : k.word || k.feel, k.feel && !k.v ? 'How it should feel' : isRow ? 'Target split' : 'Target pace'], [k.v && k.w, 'Power'], [k.usual, `Your usual easy ${isRow ? 'split' : 'pace'}`], [k.rate && k.rate + ' spm', 'Stroke rate'], [k.hr && k.hr + ' bpm', 'Heart rate'], [!k.v || (!k.hr && !isRow) ? k.rpe && k.rpe + ' of 10' : '', 'Effort']].filter(v => v[0]);
  const keyHtml = l => `<div class="keys3">${l.map(([v, t]) => `<div class="key"><b>${/\d/.test(v) ? fig(v) : esc(v)}</b><span>${t}</span></div>`).join('')}</div>`;
  if (s.race) return card(`${tag(s)}`, h(g.name + ' day', 'flag') + `<span class="fig">${plan.target ? goalTime(g, plan.target) : fig(fmtDist(g.sport, g.dist))}</span>${keyHtml([[plan.target ? fmtDist(g.sport, g.dist) : '', 'Distance'], ...keys].filter(v => v[0]))}<p class="set">${esc(s.why)}</p>`, `<button class="main" data-logsession="${esc(s.id)}">Log result</button>${other}`);
  const set = rep.n ? `<b>${rep.n} × ${stepAmt(rep, s.sport)}</b> ${esc(H.lower(rep.label))}${rep.r ? `<br><span class="soft">${rep.r < 120 ? rep.r + ' s' : hms(rep.r) + ' min'} easy between</span>` : ''}` : s.steps.length > 1 ? `<b>${stepAmt(rep, s.sport)}</b> ${esc(H.lower(rep.label))}` : esc(s.steps[0].label);
  return card(`${tag(s)}${more}`, h(s.title, s.sport) + `${s.was ? `<p class="was">${easedFrom(s)}</p>` : ''}<span class="fig">${fig(amount(s).replace('.0 ', ' '))}</span>${keyHtml(keys)}<p class="set">${set}</p>${gloss(s)}`, `<button class="main" data-logsession="${esc(s.id)}">Log</button><button data-session="${esc(s.id)}">Details</button>${other}`);
}
const versus = (g, dur, target) => { const d = Math.abs(dur - target), by = d < 60 ? `${g.sport === 'row' ? d.toFixed(1) : Math.round(d)} s` : goalTime(g, d); return d < (g.sport === 'row' ? 0.05 : 0.5) ? 'Exactly on target' : `${by} ${dur < target ? 'inside' : 'outside'} your target of ${goalTime(g, target)}`; };
/* What the finished plan came to. Sessions skipped on purpose, or missed while injured or ill, are not held against anyone. */
function planSummary() {
  const ss = F.plan.sessions.filter(s => !s.race && !s.goal && !s.rest && (!s.strength || F.m[s.id])), done = ss.filter(s => F.m[s.id]), of = ss.filter(s => F.m[s.id] || !s.skip && statusOf(s) !== 'paused');
  if (!done.length) return '';
  const run = E.GOALS[F.plan.goal].sport === 'run', time = done.reduce((n, s) => n + F.m[s.id].dur, 0), dist = done.filter(s => F.m[s.id].sport === 'run').reduce((n, s) => n + (F.m[s.id].dist || 0), 0);
  return `<div class="keys3">${[[`${done.length} <span class="soft">of ${of.length}</span>`, 'Sessions done'], [fig(mins(time)), 'Training time'], ...(run && dist ? [[fig(long(dist)), 'Distance']] : [])].map(([v, l]) => `<div class="key"><b>${v}</b><span>${l}</span></div>`).join('')}</div>`;
}
/* 2. Is anything holding me back? */
function healthStrip() {
  const { plan, t } = F, l = F.health.filter(r => r.kind !== 'condition' && H.isActive(r, t)); let race = '';
  if (plan && plan.date >= t && plan.date <= E.addDays(t, 13)) {            // races are never rewritten, so say it plainly
    const v = H.levels(F.health, t, t).lv[E.GOALS[plan.goal].sport];
    if (v) race = `<section class="alert ${LCLASS[v]}"><h2><span>${icon('alert')}${v === 2 ? 'Rethink your race' : 'Race with care'}</span></h2><p>${v === 2 ? 'Your race is close and your health log says stop. Racing now risks a much longer layoff, so consider deferring.' : 'Your race is close and you are not fully fit. Racing all-out is not advised until you are back to normal.'}</p></section>`;
  }
  const g0 = plan && plan.date >= t && E.GOALS[plan.goal], hold = g0 && H.onHold(F.health, t).filter(r => { const a = H.AREAS[r.what] || H.AREAS.body; return [...a.main, ...a.some].includes(g0.sport); });
  if (hold && hold.length && !race) race = `<section class="alert bad"><h2><span>${icon('alert')}Your race is on hold too</span></h2><p>A suspected stress fracture comes first. ${DOING[g0.sport][0].toUpperCase() + DOING[g0.sport].slice(1)} sessions stay on hold until a clinician clears you, so be ready to defer.</p></section>`;
  return race + H.returning(F.health, t).map(b => `<section class="alert warn"><h2><span>${icon('ease')}Easing back in</span> ${esc(H.title(b.r))}</h2><p>${backText(b)}</p>${H.isActive(b.r, t) ? '' : '<button data-act="health">Open health log</button>'}</section>`).join('') + l.map(r => ({ r, g: H.guidance(r, t) })).sort((a, b) => b.g.level - a.g.level).map(({ r, g }) => `<section class="alert ${LCLASS[g.level]}"><h2><span>${icon(g.level ? 'alert' : 'check')}${LIGHT[g.level]}</span> ${esc(H.title(r))}</h2><p>${esc(g.text)}</p>${r.kind === 'injury' ? `<button data-check="${esc(r.id)}">${H.lastCheck(r).date !== t ? 'Check in today' : 'Update check-in'}</button>` : `<button data-heal="${esc(r.id)}">I am better</button>`}</section>`).join('');
}
const backText = b => `${b.step === 1 ? `Step 1 of 3: short and easy until ${day(E.addDays(b.easyFrom, -1), DM)}. Normal easy training follows, and hard sessions return from ${day(b.hardFrom, DM)}.` : `Step 2 of 3: normal easy training. Hard sessions return from ${day(b.hardFrom, DM)}.`} If pain comes back, log it.`;
/* ---------- weekly check-in: Sunday looks at this week, Monday at the one just gone ---------- */
function weekFacts() {
  const { plan, t, acts } = F, d = E.dow(t); if (!plan || d !== 6 && d !== 0 || E.diffDays(t, plan.date) < 8 || away()) return null;
  const start = d === 6 ? E.monday(t) : E.addDays(E.monday(t), -7), end = E.addDays(start, 6), next = E.addDays(start, 7), g = E.GOALS[plan.goal], sport = g.sport;
  if ((Store.plan.checkins || []).some(c => c.week === start)) return null;
  const due = plan.sessions.filter(s => s.date >= start && s.date <= end && s.date >= (plan.created || '') && !s.race && !s.skip && !s.rest && !s.goal && !s.strength && (F.m[s.id] || s.date < t)), done = due.filter(s => F.m[s.id]);
  if (!due.length) return null;
  const val = a => sport === 'run' ? (a.dist || 0) / 1000 : a.dur / 60, vol = (a, b) => acts.filter(x => x.sport === sport && x.date >= a && x.date <= b).reduce((n, x) => n + val(x), 0);
  const rpe = done.filter(s => s.kind === 'easy' || s.kind === 'long').map(s => F.m[s.id].rpe).filter(Boolean), w = Store.plan.weeks.find(x => x.start === next);
  const planned = Store.plan.sessions.filter(s => s.date >= next && s.date <= E.addDays(next, 6) && s.sport === sport && !s.race && !s.tune && !s.skip).reduce((n, s) => n + val(s), 0);
  const lv = [next, E.addDays(next, 3)].map(x => H.levels(F.health, t, x).lv[sport]);
  return { start, end, next, sport, due: due.length, done: done.length, vol: vol(start, end), easyRpe: rpe.length ? rpe.reduce((a, b) => a + b, 0) / rpe.length : null, eased: Math.max(...lv) > 0, planned,
    next7: !w ? 'normal' : w.phase === 'taper' || w.phase === 'race' ? 'taper' : w.cut ? 'lighter' : 'normal', recent: Math.max(...[0, 1, 2, 3].map(i => vol(E.addDays(start, -7 * i), E.addDays(end, -7 * i)))), longest: E.longestRecent(acts, sport, t) };
}
function checkInCard() {
  const w = weekFacts(); if (!w) return '';
  return `<section class="card" aria-labelledby="wk-in"><h2 id="wk-in">How was your week?</h2><p style="margin-top:8px">You did <b>${w.done} of ${w.due}</b> ${w.due === 1 ? 'session' : 'sessions'}${F.t <= w.end ? ' so far' : ''}, ${w.sport === 'run' ? long(w.vol * 1000) : mins(w.vol * 60)} in all. Three quick taps will tell you whether to change next week.</p><div class="row" style="margin-top:12px"><button data-act="weekin">Check in</button></div></section>`;
}
const FEEL = [['sleep', 'Sleep', ['Good', 'So-so', 'Poor']], ['sore', 'Soreness', ['Fresh', 'A bit sore', 'Very sore']], ['mood', 'Motivation', ['Keen', 'So-so', 'Low']]];
function weekForm() {
  const w = weekFacts(); if (!w) return;
  const p = Store.plan, change = { keep: 'Keep next week as planned', ease: 'Ease next week', progress: 'Do a little more next week' };
  show(`<form id="f-week" novalidate><h2 id="dlg-title">Weekly check-in</h2><p class="soft">${date(w.start)} to ${date(w.end)}: ${w.done} of ${w.due} sessions, ${w.sport === 'run' ? long(w.vol * 1000) : mins(w.vol * 60)}.</p><div class="fields">
    ${FEEL.map(([k, name, l]) => `<fieldset class="full"><legend>${name}</legend><div class="chips">${l.map((x, i) => `<label><input type="radio" id="w-${k}-${i}" name="w-${k}" value="${i}"><span>${x}</span></label>`).join('')}</div></fieldset>`).join('')}</div>
    <div id="w-out" aria-live="polite" style="margin-top:20px"><p class="soft">Tap one answer in each row.</p></div><div class="actions"><button class="main" id="w-go" hidden></button><button type="button" id="w-no" hidden>Leave it as planned</button><button type="button" class="quiet push" data-act="close">Later</button></div></form>`, 'week');
  const picked = () => Object.fromEntries(FEEL.map(([k]) => { const e = $(`input[name=w-${k}]:checked`); return [k, e ? +e.value : null]; }));
  let made = null;
  const upd = () => {
    const a = picked(); if (Object.values(a).includes(null)) return;
    let r = E.weekAdvice({ ...w, ...a, next: w.next7 }), after = E.adjustWeek(p.sessions, w.next, E.addDays(w.next, 6), r.change, w);
    if (r.change === 'progress' && after.every((s, i) => s === p.sessions[i])) r = { change: 'keep', why: 'You had a strong week, and next week already grows as much as is sensible.' };
    const val = s => w.sport === 'run' ? s.dist / 1000 : s.dur / 60, sum = l => l.filter(s => s.date >= w.next && s.date <= E.addDays(w.next, 6) && s.sport === w.sport && !s.race && !s.skip).reduce((n, s) => n + val(s), 0), fmt = v => w.sport === 'run' ? long(v * 1000) : mins(v * 60);
    made = { r, a };
    $('#w-out').innerHTML = `<h3>${change[r.change]}</h3><p style="margin-top:8px">${esc(r.why)}</p>${r.change === 'keep' ? '' : `<p class="soft" style="margin-top:8px">${fmt(sum(p.sessions))} becomes ${fmt(sum(after))}. Nothing changes unless you accept.</p>`}`;
    $('#w-go').hidden = false; $('#w-go').textContent = r.change === 'keep' ? 'Done' : r.change === 'ease' ? 'Ease next week' : 'Add a little'; $('#w-no').hidden = r.change === 'keep';
  };
  dlg.oninput = upd;
  const save = yes => {
    const now = Store.plan, { r, a } = made, took = yes && r.change !== 'keep', after = took && E.adjustWeek(now.sessions, w.next, E.addDays(w.next, 6), r.change, w);
    dlg.close(); Store.set('plan', { ...now, checkins: [...(now.checkins || []).slice(-60), { week: w.start, ...a, change: took ? r.change : 'keep' }], ...(took ? { sessions: after } : {}) });
    toast(took ? r.change === 'ease' ? 'Next week is shorter' : 'A little added to next week' : 'Checked in. Next week stays as planned.', () => Store.set('plan', now));
  };
  $('#f-week').onsubmit = e => { e.preventDefault(); if (made) save(true); };
  $('#w-no').onclick = () => { if (made) save(false); };
}
/* 3. How is my week going? Pale column = planned time, solid = done. */
function weekCard() {
  const { plan, acts, t } = F, m0 = E.monday(t), used = new Set(Object.values(F.m).map(a => a.id)), raceDur = plan && (plan.target || 3600);
  const days = WEEK.map((w, i) => { const d = E.addDays(m0, i); return { d, w, ss: plan ? plan.sessions.filter(s => s.date === d) : [], extra: acts.filter(a => a.date === d && !used.has(a.id)) }; });
  const dur = s => s.race ? raceDur : s.dur || 0, tot = x => x.ss.reduce((n, s) => n + Math.max(dur(s), F.m[s.id] ? F.m[s.id].dur : 0), 0) + x.extra.reduce((n, a) => n + a.dur, 0);
  const top = Math.max(3600, ...days.map(tot)), pc = v => Math.max(5, v / top * 100);
  const cols = days.map(x => {
    const now = x.d === t, rest = plan && x.d <= plan.date && !(x.d < plan.start && x.d >= plan.created), live = x.ss.filter(s => !s.rest), head = `<span class="d">${x.w}</span><span class="n">${+x.d.slice(8)}</span>`;
    if (!live.length && !x.extra.length) return `<li data-day="${x.d}" class="${now ? 'is-today' : ''}"><div class="off" aria-label="${day(x.d)}, ${rest ? 'rest' : 'nothing logged'}">${head}<span class="b"></span><span class="k">${rest ? 'Rest' : '&nbsp;'}</span></div></li>`;
    const bars = live.map(s => { const a = F.m[s.id], st = statusOf(s), p = dur(s), h = Math.max(p, a ? a.dur : 0); return `<i class="${st === 'missed' || st === 'skipped' || st === 'paused' ? 'miss' : ''}" style="--c:var(--${typeOf(s).c});height:${pc(h)}%">${a ? `<u style="height:${Math.min(100, a.dur / h * 100)}%"></u>` : ''}</i>`; }).join('') + x.extra.map(a => `<i style="--c:var(--cross);height:${pc(a.dur)}%"><u style="height:100%"></u></i>`).join('');
    const s = live.find(q => !F.m[q.id]) || live[0], n = live.length + x.extra.length, a = s && F.m[s.id], st = s && statusOf(s), first = x.extra[0];
    const name = n > 1 ? `${n} sessions` : s ? typeOf(s).name : SPORTS[first.sport] || 'Other', amt = n > 1 ? mins(tot(x)).replace(/ h (\d+) min/, 'h $1') : a ? shortAmt({ ...s, race: 0, dist: s.sport === 'run' ? a.dist : 0, dur: a.dur }) : s ? shortAmt(s) : fmtDist(first.sport, first.dist).replace('.0', '') || mins(first.dur);
    const word = { done: 'done', missed: 'not logged', skipped: 'skipped', paused: 'injured or ill', today: 'planned today', ahead: 'planned' }[st] || 'done';
    return `<li data-day="${x.d}" class="${now ? 'is-today' : ''}"><button ${n > 1 ? `data-daycard="${x.d}"` : s ? `data-session="${esc(s.id)}"` : `data-activity="${esc(first.id)}"`} ${s && canMove(s) ? `data-drag="${esc(s.id)}"` : ''} aria-label="${esc(`${day(x.d)}, ${n > 1 ? name : s ? s.title : name}, ${amt}, ${word}`)}">${head}<span class="b">${bars}</span><span class="k">${name === 'Threshold' ? 'Thresh.' : n > 1 ? n + ' items' : name}</span><span class="a">${amt.replace(' min', ' min')}</span><span class="st">${!s || (a && live.every(q => F.m[q.id])) ? icon('check', 1) : st === 'missed' ? s.strength ? '' : 'Not logged' : st === 'skipped' ? 'Skipped' : st === 'paused' ? 'Off' : s.was ? 'Eased' : ''}</span></button></li>`;
  }).join('');
  const w = plan && weekVolumes().find(x => x.start === m0), trained = acts.filter(a => a.date >= m0 && a.date <= t).reduce((n, a) => n + a.dur, 0);
  // a calm prompt for the latest session that slipped by
  const back = away(), miss = plan && plan.date > t && !back ? plan.sessions.filter(s => s.date >= E.addDays(t, -7) && s.date >= (plan.created || '') && !s.rest && !s.race && !s.strength && statusOf(s) === 'missed').reverse() : [];
  const ask = miss.length ? `<div class="ask"><p><b>${esc(miss[0].title)}</b> on ${day(miss[0].date)} was not logged${miss.length > 1 ? `, and ${miss.length - 1} other${miss.length > 2 ? 's' : ''} this past week` : ''}.</p><div class="row"><button data-session="${esc(miss[0].id)}">${E.diffDays(t, plan.date) < 7 ? 'Log it' : 'Move or log'}</button><button data-skip="${esc(miss[0].id)}">Skip it</button>${E.diffDays(t, plan.date) < 7 ? '' : '<button class="quiet" data-act="goal">Rebuild plan</button>'}</div>${E.diffDays(t, plan.date) < 7 ? '<p class="soft" style="margin-top:8px">It is race week. Let it go and stay fresh, rather than making it up.</p>' : ''}</div>` : '';
  const rank = { bad: 0, warn: 1, ok: 2 }, notes = E.advice({ plan, m: F.m, acts, profile: F.hp, today: t, off: d => H.wasOff(F.health, d, t) }).sort((a, b) => rank[a.level] - rank[b.level]).filter(n => !(back && n.rebuild)).map(n => miss.length && E.diffDays(t, plan.date) > 6 ? { ...n, rebuild: false } : n);
  const stuck = plan && plan.date > t && !back && E.stuckLong(Store.plan, t), run = stuck && E.GOALS[plan.goal].sport === 'run';   // offered, never changed for them
  if (stuck) notes.unshift({ level: 'warn', rebuild: !miss.length, text: `Your plan was made before an update that fixes its long ${run ? 'runs' : 'rows'}: they stay at ${run ? long(stuck * 1000) : stuck + ' min'} instead of building up. Rebuild it when you are ready.` });
  // nothing left to rebuild in race week, and nothing to coach once the race has gone by
  const left = plan ? E.diffDays(t, plan.date) : 99, final = left < 7, behind = final && notes.some(n => n.rebuild);
  if (final) { for (let i = notes.length; i--;) if (notes[i].rebuild || left < 0 && plan) notes.splice(i, 1); if (behind && left > 0 && !miss.length) notes.unshift({ level: 'ok', text: 'It is race week, so leave missed sessions behind. Rest does more for you now than extra training.' }); }
  const up = Math.max(1, notes.filter(n => n.level === 'bad').length), rest = notes.slice(up);
  return `<section class="card"><div class="head"><h2>This week</h2><span class="num">${w ? `<b>${volText(w.done)}</b>${w.plan ? ` <span class="soft">of ${volText(w.plan)}</span>` : ''}` : `<b>${mins(trained)}</b>`}</span></div>
    <ol class="strip">${cols}</ol><div class="legend"><span><i class="p"></i>Planned</span><span><i></i>Done</span></div>${ask}
    ${notes.slice(0, up).map(noteHtml).join('')}${rest.length ? `<details class="more"><summary>See ${rest.length} more ${rest.length === 1 ? 'note' : 'notes'}</summary>${rest.map(noteHtml).join('')}</details>` : ''}</section>`;
}
/* 4. Where am I in the plan? */
function planCard() {
  const { plan, t } = F, g = E.GOALS[plan.goal], w = weekVolumes().filter(x => !x.goal), left = E.diffDays(t, plan.date), past = w.filter(x => x.end < t).length, val = planUnit(), n = Math.min(w.length, past + 1);
  const due = plan.sessions.filter(s => s.date <= t && !s.race && !s.tune && !s.skip && !s.goal && s.sport === g.sport).reduce((n, s) => n + val(s), 0), done = w.reduce((n, x) => n + x.done, 0);
  return `<section class="card"><div class="head"><h2>${esc(g.name)}</h2><details class="menu"><summary>Manage plan</summary><div>${left >= 0 && !plan.water ? `<button data-act="target">${plan.target ? 'Change' : 'Add a'} target time</button>` : ''}${left > 6 ? '<button data-act="style">Change style</button>' : ''}${left > 7 ? `<button data-act="tune">Add a tune-up race</button><button data-act="strength">Strength sessions</button>` : ''}<button data-act="goal">${left > 6 ? 'Change goal or rebuild' : left >= 0 ? 'Change goal or date' : 'Set next goal'}</button>${plan.date >= t ? '<button data-act="calendar">Add to calendar</button>' : ''}${F.profile.ride ? '' : '<button data-act="ride">Add a cycling goal</button>'}<button data-act="clearplan">Remove plan</button></div></details></div>
    <span class="fig">${left > 0 ? fig(`${left} ${left === 1 ? 'day' : 'days'}`) : left === 0 ? 'Today' : 'Finished'}</span><p class="soft">${date(plan.date, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</p><p class="soft">${STYLES[E.styleOf(plan.style)].name} style</p>
    <div class="segs" role="img" aria-label="${notYet(plan) ? `Starts ${date(plan.start)}` : `Week ${n} of ${w.length}`}">${w.map(x => `<i class="${x.end < t ? 'past' : x.start <= t ? 'cur' : ''}">${x.start <= t && x.end >= t ? `<u style="width:${Math.round(E.diffDays(x.start, t) / 7 * 100)}%"></u>` : ''}</i>`).join('')}</div>
    <div class="keys3">${notYet(plan) ? `<div class="key"><b>${date(plan.start)}</b><span>Starts</span></div><div class="key"><b>${w.filter(x => x.end >= plan.start).length}</b><span>Weeks</span></div></div>` : `<div class="key"><b>${left < 0 ? w.length : `${n} <span class="soft">of ${w.length}</span>`}</b><span>${left < 0 ? 'Weeks' : 'Week'}</span></div><div class="key"><b>${fig(volText(done))}</b><span>of ${volText(due)} planned${left < 0 ? '' : ' so far'}</span></div></div>`}
    <div class="foot"><button class="link" data-act="plandetail">Season and training zones</button></div></section>`;
}
/* Cycling goal: riding time against a target of one's own. It sits beside the plan and never changes it. */
const minsOf = m => mins(m * 60);
function rideCard() {
  const g = F.profile.ride; if (!g) return '';
  const p = E.rideProgress(F.acts, g, F.t), lv = H.levels(F.health, F.t, F.t).lv.bike, l = p.long, pc = Math.min(100, p.now / g.week * 100);
  const line = p.left ? `${minsOf(p.left)} to go this week` : 'Weekly target reached';
  return `<section class="card" id="ride"><div class="head"><h2 class="ttl">${icon('bike')}Cycling goal</h2><button class="link" data-act="ride">Change</button></div>
    <span class="fig">${fig(minsOf(p.now))}</span><p class="soft">of ${minsOf(g.week)} this week</p>
    <div class="meter" role="img" aria-label="${Math.round(pc)}% of this week's target"><i style="width:${pc}%"></i></div><p>${line}</p>
    ${lv ? noteHtml({ level: lv === 2 ? 'bad' : 'warn', text: lv === 2 ? 'Your health log says not to ride for now. The goal can wait.' : 'Your health log says keep rides short and easy for now, even if that misses the target.' }) : ''}
    ${l || p.judged ? `<div class="keys3" style="margin-top:12px">${l ? `<div class="key"><b>${l.best ? fig(minsOf(l.best)) : 'None yet'}</b><span>Longest ride, ${l.done ? 'target reached' : `target ${minsOf(g.long)}${g.by ? `${l.late ? ', was due' : ' by'} ${date(g.by)}` : ''}`}</span></div>` : ''}${p.judged ? `<div class="key"><b>${p.met} <span class="soft">of ${p.judged}</span></b><span>Full weeks on target</span></div>` : ''}</div>` : ''}</section>`;
}
const WHO = 'https://doi.org/10.1136/bjsports-2020-102955';
function rideTrend() {
  const g = F.profile.ride; if (!g) return ''; const src = (url, t) => `<a href="${url}" target="_blank" rel="noopener">${t}</a>`;
  return `<section class="card"><div class="head"><h2 class="ttl">${icon('bike')}Cycling</h2><button class="link" data-act="ride">Change goal</button></div><b class="big">${fig(minsOf(E.weeklyVolume(F.acts, 'bike', F.t, 4)))}</b><p class="soft sub">A week, over the last four</p><svg class="chart" id="c-ride" role="img" aria-label="Cycling hours per week against your target of ${minsOf(g.week)}"></svg><div class="keys"><span><i style="background:var(--bike)"></i>Riding time</span><span><i class="ln"></i>Target</span></div><div id="t-ride"></div>
    <details class="more"><summary>How this works</summary><p>Every ride you log or import counts by its time. Distance and speed do not count here, because wind, hills and drafting change them. Tuned gives no cycling predictions or power zones.</p>
    <p style="margin-top:8px">The World Health Organization advises adults to do 150 to 300 minutes of moderate activity a week, or half that if vigorous, counting all sports together (${src(WHO, 'WHO 2020')}). Your target is your own choice and can be above or below that.</p>
    <p style="margin-top:8px">Setting a goal and recording progress both helped people follow through in pooled trials (${src('https://doi.org/10.1080/17437199.2015.1104258', 'McEwan 2015')}, ${src('https://doi.org/10.1037/bul0000025', 'Harkin 2016')}). They were not studies of cyclists or of this app.</p></details></section>`;
}
/* Cycling pace: one route ridden hard again and again. */
const speed = kmh => miles() ? `${(kmh / 1.609344).toFixed(1)} mph` : `${kmh.toFixed(1)} km/h`;
const VERDICT = { faster: 'Faster than your baseline', slower: 'Slower than your baseline', same: 'No clear change from your baseline' };
function pacePanel() {
  const all = E.ridePace(F.acts, F.t); if (!all.length && !F.profile.ride) return '';
  const lv = H.levels(F.health, F.t, F.t).lv.bike, src = (doi, t) => `<a href="https://doi.org/${doi}" target="_blank" rel="noopener">${t}</a>`, range = miles() ? '6.2 to 25 miles' : '10 to 40 km';
  const about = { practice: 'Practice', baseline: 'Baseline', conditions: 'Not compared: conditions', distance: 'Not compared: distance differs' };
  const block = (r, i) => {
    const now = r.tries.filter(x => x.a === r.last)[0] || r.tries[r.tries.length - 1], pct = !r.verdict ? 0 : (r.base.dur - r.last.dur) / r.base.dur * 100;
    const say = r.verdict ? `${r.sure ? VERDICT[r.verdict] : `Possibly ${r.verdict} than your baseline`}: ${Math.abs(pct) < 0.05 ? 'the same time' : `${Math.abs(pct).toFixed(1)}% ${pct > 0 ? 'less' : 'more'} time`}.${r.verdict === 'same' ? ' Differences under 5% can be weather or an off day.' : r.sure ? '' : ' One more test like this would confirm it.'}` : `${r.need} more ${r.need === 1 ? 'test' : 'tests'} in fair conditions to compare. The first is practice and the second sets your baseline.`;
    const rows = dataTable(['Date', 'Time', 'Speed', 'Used as'], [...r.tries].reverse().map(x => [date(x.a.date), hms(x.a.dur), speed(x.kmh), about[x.as] || 'Compared']));
    return i ? `<details class="more"><summary>${esc(r.name)}</summary><p>${speed(now.kmh)}. ${say}</p>${rows}</details>` : `<b class="big">${fig(speed(now.kmh))}</b><p class="soft sub">${esc(r.name)}, ${long(r.dist)}, ${date(now.a.date)}</p><p style="margin-top:8px">${say}</p>${r.base ? '<svg class="chart" id="c-pace" role="img" aria-label="Speed in each compared test, with the range of normal variation around your baseline"></svg><div class="keys"><span><i class="ln"></i>Your tests</span><span><i style="background:color-mix(in srgb,var(--cross) 30%,var(--panel))"></i>Normal variation</span></div>' : ''}${rows}`;
  };
  return `<section class="card" id="pace"><div class="head"><h2 class="ttl">${icon('bike')}Cycling pace</h2>${lv ? '' : '<button class="link" data-act="pacetest">Log a test</button>'}</div>${all.length ? all.map(block).join('') : `<p>Ride the same route hard every few weeks to see if you are getting faster.</p>`}
    ${lv ? noteHtml({ level: lv === 2 ? 'bad' : 'warn', text: 'Leave hard tests until your health log is clear.' }) : ''}
    <details class="more" ${all.length ? '' : 'open'}><summary>How to do a test</summary><ul class="plain"><li>Pick a loop of ${range} with few stops, or an indoor trainer you always use.</li><li>Go on a dry day with light wind, rested, at about the same time of day.</li><li>Use the same bike, tyre pressure and clothing. Ride alone, not behind others.</li><li>Warm up, then ride as fast as you can hold to the end, within the traffic rules. Log only that part.</li></ul><p class="soft" style="margin-top:8px">Skip it if you are ill, injured or have a heart condition, unless a clinician has cleared hard exercise.</p></details>
    <details class="more"><summary>Why this way</summary><p>Everyday average speed changes with wind, hills, traffic and drafting. Repeating one route in similar conditions removes much of that. Eight trained cyclists who repeated a flat 36 km outdoors, in very light wind, varied by 1.4% (<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC3887331/" target="_blank" rel="noopener">Tan 2005</a>).</p><p style="margin-top:8px">Recreational cyclists in a laboratory needed about a 4% change in time, after one practice, before it stood out from normal variation (${src('10.1016/j.jsams.2018.01.004', 'Borg 2018')}). Both studies were small and in men. Tuned uses 5% to allow for weather, and two tests in a row, which is our judgement. Smaller real gains can go unmarked.</p></details></section>`;
}
/* 5. Am I on course for my target? */
function estimateCard() {
  const { plan, t } = F, g = E.GOALS[plan.goal], f = F.fit[g.sport], run = g.sport === 'run', weeks = trainWeeks(plan);
  if (plan.date < t) return '';
  if (plan.water) return `<section class="card"><h2>Race by rate and effort</h2><p style="margin-top:8px">Boat, wind and stream change your speed, so Tuned does not predict on-water times.${f ? ` For comparison, your erg fitness points to ${goalTime(g, F.look.predict(g.sport, g.dist).now)} for ${fmtDist('row', g.dist)}.` : ' An erg result would show how your fitness is changing.'}</p></section>`;
  if (!f) return `<section class="card"><h2>Race estimate</h2>${plan.target ? `<div class="vs"><div><b>${goalTime(g, plan.target)}</b><span>Target</span></div></div>${noteHtml(E.goalCheck(plan.goal, plan.target, F.look, weeks))}` : ''}<p style="margin-top:8px">${noResult(g.sport)}${undated(g.sport)}</p></section>`;
  const est = F.look.predict(g.sport, g.dist), now = est.now, check = E.goalCheck(plan.goal, plan.target, F.look, weeks);
  return `<section class="card"><h2>Race estimate</h2><div class="est"><b>${span(est)}</b><span>${f.floor ? 'Likely range today, or faster' : 'Likely range if you raced today'}</span></div>
    <div class="keys3"><div class="key"><b>${goalTime(g, now)}</b><span>Middle estimate</span></div>${run ? '' : `<div class="key"><b>${fig(`${split(now / g.dist * 500)} /500 m`)}</b><span>${watts(now / g.dist * 500)}</span></div>`}${plan.target ? `<div class="key"><b>${goalTime(g, plan.target)}</b><span>Target</span></div>` : ''}</div>
    ${check ? noteHtml(check) : ''}
    <details class="more"><summary>See more</summary>${plan.target ? `<p style="margin-top:12px">${E.gainNote(plan.goal, weeks)}</p>` : ''}<p style="margin-top:12px">About two results in three should land in the range. It covers normal variation between races${Math.abs(f.from.dist / g.dist - 1) > 0.05 ? `, plus the uncertainty of predicting from ${fmtDist(g.sport, f.from.dist).replace('.0 ', ' ')}` : ''}. Weather, hills and pacing can still put you outside it.</p><p style="margin-top:12px">Based on ${basis(g.sport, f)}. ${run ? `That is a VDOT of ${f.value.toFixed(1)}, a score for running fitness that lets results at different distances be compared.${plan.goal === 'marathon' ? ' ' + mileageNote() : ''}` : `That is about ${Math.round(E.splitToWatts(f.value))} W for 2k. Your split is expected to slow by about 5 seconds per 500 m each time the distance doubles.`}</p>${f.floor ? noteHtml({ level: 'warn', text: `Your ${run ? 'paces' : 'splits'} come from hard workouts only, so they may be too gentle. A race or time trial will set them properly.` }) : ''}</details></section>`;
}
/* 6. What does the whole plan look like? */
function weeksCard() {
  const { plan, t } = F;
  return `<section class="card weeks"><h2>All weeks</h2>${weekVolumes().map(x => {
    const cur = t >= x.start && t <= x.end, ss = plan.sessions.filter(s => s.date >= x.start && s.date <= x.end), n = ss.filter(s => F.m[s.id]).length, of = ss.filter(s => !s.skip && !s.strength || F.m[s.id]).length, over = x.end < t, full = over && n === of && n;
    return `<details class="wk" id="wk-${x.start}" ${cur || openWeeks.has(x.start) ? 'open' : ''}><summary><span class="t">Week ${x.n}<span class="${cur ? 'now-t' : ''}">${cur ? 'This week' : `${x.goal ? `${E.GOALS[x.goal].name} plan` : PHASES[x.phase]}${x.cut ? ', lighter' : ''}`}</span></span><span class="v ${full ? 'ok' : ''}">${full ? icon('check', 1) + 'All done' : over ? of ? `${n} of ${of} done` : 'Skipped' : x.done && cur ? `${x.text(x.done)} of ${x.text(x.plan)}` : x.text(x.plan)}</span><span class="ses" role="img" aria-label="${n} of ${of} sessions done">${ss.map(s => `<i class="${statusOf(s)}" style="--c:var(--${typeOf(s).c})"></i>`).join('')}</span></summary><ul class="list">${ss.map(s => sessionItem(s, true)).join('')}</ul></details>`;
  }).join('')}</section>`;
}
function planDetail() {
  const { plan, t } = F, g = E.GOALS[plan.goal], w = weekVolumes().filter(x => !x.goal), mx = Math.max(...w.map(x => Math.max(x.plan, x.done)), 1);
  show(`<div class="body"><h2 id="dlg-title">Season</h2><p class="soft">${g.sport === 'run' ? 'Distance' : 'Rowing time'} each week. Tap a week to open it.</p><div class="season">${w.map(x => {
    const cur = t >= x.start && t <= x.end, top = Math.max(x.plan, x.done);
    return `<button data-week="${x.start}" ${cur ? 'aria-current="true"' : ''} aria-label="Week ${x.n}, ${PHASES[x.phase]}${x.cut ? ', lighter' : ''}: ${volText(x.plan)} planned, ${volText(x.done)} done"><i style="height:${Math.max(top / mx * 100, 2)}%"><u style="height:${top ? x.done / top * 100 : 0}%"></u></i></button>`;
  }).join('')}</div><div class="row between soft" style="margin-top:4px"><small>${date(w[0].start)}</small><small>${date(plan.date)}</small></div><div class="keys"><span><i style="background:var(--ink)"></i>Done</span><span><i style="background:var(--inset);box-shadow:inset 0 0 0 1px var(--edge)"></i>Planned</span></div>
  ${zonesTable(g.sport)}<details class="more"><summary>How this plan works</summary><p>Volume grows gradually, with a lighter week after every three. Hard days are kept apart, and at least three quarters of your time stays easy.</p><p style="margin-top:8px">${g.sport === 'run' ? `Long runs up to ${long(5000).replace('.0', '')} grow by ${miles() ? 'about 0.3 mi' : '0.5 km'} at a time. After that, no run goes more than 10% beyond your longest of the previous 30 days, the change most clearly linked to overuse injury.` : `Long rows grow by 5 minutes at a time, then by up to 15%. Most of your rowing is UT2: easy, at a low stroke rate, able to chat. ${{ balanced: 'Threshold pieces, which are comfortably hard, come next, then 1000s and 500s at race split.', polarised: 'The hard days are 1000s and one-minute sprints, then race split as the race gets closer.', threshold: 'The hard days are threshold pieces (comfortably hard) and UT1 (firm but steady), then race split as the race gets closer.' }[E.styleOf(plan.style)]}`}</p><p style="margin-top:8px">Before race day the volume drops but the speed stays, so you arrive fresh.</p></details>
  <div class="actions"><button data-act="close">Close</button></div></div>`);
}
function dayCard(d) {
  const ss = F.plan ? F.plan.sessions.filter(s => s.date === d) : [], used = new Set(Object.values(F.m).map(a => a.id));
  show(`<div class="body"><h2 id="dlg-title">${date(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h2><ul class="list">${ss.map(s => sessionItem(s)).join('').replace(/ data-drag="[^"]*"/g, '')}${F.acts.filter(a => a.date === d && !used.has(a.id)).map(actItem).join('')}</ul><div class="actions"><button data-act="close">Close</button></div></div>`);
}

function zonesTable(sport) {
  const f = F.fit[sport], own = Object.keys((F.profile.zones || {})[sport] || {}).length > 0, edit = Store.isSample ? '' : `<p style="margin-top:8px"><button class="link" data-act="zones">${own ? 'Change your own zones' : 'Set your own zones'}</button></p>`;
  if (!f && !own) return `<h3 style="margin-top:28px">Your ${sport === 'run' ? 'paces' : 'splits'}</h3><p class="soft" style="margin-top:8px">No target ${sport === 'run' ? 'paces' : 'splits'} yet, so go by effort. Easy means able to chat${F.easy[sport] ? `, which for you is usually about ${sport === 'run' ? `${pace(F.easy.run)} /${unit()}` : `${split(F.easy.row)} /500 m, ${watts(F.easy.row)}`}` : ''}. ${noResult(sport)}${undated(sport)}</p>${edit}`;
  let rows;
  if (sport === 'run') {
    const P = F.look.paces, r = a => !a ? '' : Array.isArray(a) ? `${pace(a[1])}–${pace(a[0])}` : pace(a);
    rows = [['Easy and long', r(P.easy), 'easy'], ['Marathon', r(P.marathon), 'steady'], ...(F.plan && F.plan.style === 'threshold' ? [['Sub-threshold', r(P.subthreshold), 'threshold']] : []), ['Threshold', r(P.threshold), 'threshold'], ['VO2max intervals', r(P.interval), 'hard'], ['Repetitions', r(P.rep), '']];
  } else {
    const S = F.look.splits, r = a => !a ? '' : Array.isArray(a) ? `${split(a[1])}–${split(a[0])}` : split(a);
    rows = [['UT2, steady', r(S.ut2), 'easy', S.ut2], ['UT1, firm', r(S.ut1), 'steady', S.ut1], ['Threshold', r(S.at), 'threshold', S.at], ['VO2max', r(S.tr), 'hard', S.tr], ['2k race', r(S.race), '', S.race]];
  }
  rows = rows.filter(x => x[1]);
  const hr = rows.some(x => E.hrRange(F.hp, x[2]));
  return `<h3 style="margin-top:28px">Your ${sport === 'run' ? 'paces, min/' + unit() : 'splits, per 500 m'}</h3><table><thead><tr><th>Zone</th><th>${sport === 'run' ? 'Pace' : 'Split'}</th>${sport === 'row' ? '<th>Power</th>' : ''}${hr ? '<th>Heart rate</th>' : ''}</tr></thead><tbody>${rows.map(([n, p, b, sp]) => { const h = E.hrRange(F.hp, b); return `<tr><th>${n}${ZONE_HELP[n] ? `<small>${ZONE_HELP[n]}</small>` : ''}</th><td>${p}</td>${sport === 'row' ? `<td>${wattsRange(sp)}</td>` : ''}${hr ? `<td>${h ? h.join('–') : 'n/a'}</td>` : ''}</tr>`; }).join('')}</tbody></table>
  <p class="soft" style="margin-top:8px">${[own && 'Includes zones you set yourself.', f && `${own ? 'The rest come from' : 'From'} ${basis(sport, f)}${f.floor ? '. These are hard workouts, not races, so treat these as a minimum' : ''}.`].filter(Boolean).join(' ')}</p>${edit}`;
}

let filter = '', search = '', shown = 60;
/* The plan's name for a session if there is one, otherwise the kind of session and the sport's own word for it. */
const NOUN = { run: 'run', row: 'row', bike: 'ride', swim: 'swim', other: 'session' };
function actTitle(a) {
  const s = sessionOf(a);
  if (s && s.sport === a.sport && !s.race && s.title !== 'Cross-training') return s.title;
  const w = NOUN[a.sport] || 'session', t = { race: `${cap(w)} race`, test: 'Time trial', workout: `${cap(w)} workout`, long: `Long ${w}`, easy: `Easy ${w}` }[a.type] || cap(w);
  return a.type === 'race' ? ({ run: 'Running race', row: 'Rowing race', bike: 'Cycling race', swim: 'Swimming race' }[a.sport] || 'Race') : t;
}
const cap = w => w[0].toUpperCase() + w.slice(1);
const actKey = a => (fmtDist(a.sport, a.dist) || mins(a.dur)).replace('.0 ', ' ');
function actItem(a) {
  const q = search.toLowerCase(), hit = q && route() === 'log' && (a.notes || '').toLowerCase().indexOf(q), from = hit > 24 ? hit - 20 : 0;
  return `<li><button class="item act" data-activity="${esc(a.id)}"><span class="tile">${icon(a.sport in SPORTS ? a.sport : 'other')}</span><span><b>${esc(actTitle(a))}</b><small>${date(a.date, { weekday: 'short', day: 'numeric', month: 'short' })}</small>${hit !== '' && hit >= 0 && hit !== false ? `<small>${from ? '…' : ''}${esc(a.notes.slice(from, from + 80))}</small>` : ''}</span><span class="amt">${fig(actKey(a))}</span></button></li>`;
}
function activityCard(id) {
  const a = F.acts.find(x => x.id === id); if (!a) return;
  const on = sessionOf(a), r = rate(a), m = /^([\d:.]+)\s*(.*)$/.exec(r || ''), keys = [a.dist && ['Time', hms(a.dur)], r && [a.sport === 'run' ? 'Pace' : a.sport === 'row' ? 'Split' : a.sport === 'bike' ? 'Speed' : 'Pace', m ? `${m[1]} ${m[2]}` : r], power(a) && ['Power', power(a)], a.spm && ['Stroke rate', a.spm + ' spm'], a.drag && ['Drag factor', String(a.drag)], a.route && ['Route', a.route], a.water && ['Where', 'On the water'], a.hr && ['Heart rate', a.hr + ' bpm'], a.rpe && ['Effort', `${a.rpe} of 10`]].filter(Boolean);
  show(`<div class="body"><div class="row soft"><small>${date(a.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</small></div><h2 id="dlg-title" class="ttl">${icon(a.sport in SPORTS ? a.sport : 'other')}${esc(actTitle(a))}</h2>
    <span class="fig">${fig(actKey(a))}</span><div class="keys3">${keys.map(([k, v]) => `<div class="key"><b>${/\d/.test(v) ? fig(v) : esc(v)}</b><span>${k}</span></div>`).join('')}</div>
    ${on ? `<div class="note ok"><b>Planned</b><span>Completes ${esc(H.lower(on.title))} on ${date(on.date)}.</span><button data-unlink="${esc(a.id)}">Unlink</button></div>` : ''}
    ${repsHtml(a)}${a.notes ? `<p class="notes">${esc(a.notes)}</p>` : ''}<div class="actions"><button data-edit="${esc(a.id)}">Edit</button>${linkable(a).length ? `<button data-linkcard="${esc(a.id)}">Link to a session</button>` : ''}<button class="quiet push" data-act="close">Close</button></div></div>`);
}
function logList() {
  const q = search.toLowerCase(), l = F.acts.filter(a => (!filter || a.sport === filter) && (!q || `${a.notes || ''} ${actTitle(a)} ${TYPES[a.type]} ${SPORTS[a.sport]}`.toLowerCase().includes(q)));
  if (!l.length) return '<div class="empty"><h2>Nothing matches</h2><p>Clear the search or pick another sport.</p><div class="row"><button data-act="clearfind">Show all</button></div></div>';
  const months = {};
  l.slice(0, shown).forEach(a => (months[a.date.slice(0, 7)] ||= []).push(a));
  return Object.keys(months).map(m => { const all = l.filter(a => a.date.startsWith(m)); return `<section class="card month"><div class="head"><h2>${date(m + '-01', { month: 'long', year: 'numeric' })}</h2><span class="soft">${all.length} ${all.length === 1 ? 'activity' : 'activities'}, ${mins(all.reduce((t, a) => t + a.dur, 0))}</span></div><ul class="list">${months[m].map(actItem).join('')}</ul></section>`; }).join('') +
    (l.length > shown ? '<button data-act="more">Show more</button>' : '');
}
function viewLog() {
  const used = Object.keys(SPORTS).filter(k => k === filter || F.acts.some(a => a.sport === k)), any = F.acts.length;
  return `<div class="wrap page"><div class="title"><h1>Log</h1>${any ? '<button class="main" data-act="log">Log activity</button>' : ''}<details class="menu"><summary>More</summary><div><button data-act="strava">Sync from Strava</button><button data-act="import">Import files</button><button data-act="shortcut">Apple Watch Shortcut</button><button data-act="export">Back up</button></div></details></div>
  ${any ? `<div class="find">${used.length > 1 ? `<div class="chips" role="group" aria-label="Sport">${['', ...used].map(s => `<label><input type="radio" name="filter" value="${s}" ${filter === s ? 'checked' : ''}><span>${s ? SPORTS[s] : 'All'}</span></label>`).join('')}</div>` : ''}<input id="search" type="search" placeholder="Search" aria-label="Search titles and notes" value="${esc(search)}"></div>
  ${waiting().length ? `<div class="note"><span>${waiting().length === 1 ? '1 import has' : `${waiting().length} imports have`} not been checked yet, so ${waiting().length === 1 ? 'it does' : 'they do'} not count towards your usual easy pace.</span><button data-act="review">Check types</button></div>` : ''}<div id="log-list" class="stack">${logList()}</div>` : `<div class="empty"><h2>No activities yet</h2><p>Log your first session, or bring in your history.</p><div class="row"><button class="main" data-act="log">Log activity</button><button data-act="import">Import files</button><button data-act="strava">Sync from Strava</button></div></div>`}</div>`;
}

/* Race predictions for one sport: the likely range for each distance, opening to the middle estimate and the best logged. */
const RACES = { run: [[5000, '5K'], [10000, '10K'], [21097.5, 'Half marathon'], [42195, 'Marathon']], row: [[2000, '2k'], [5000, '5k'], [6000, '6k'], [10000, '10k']] };
function predictions(sport) {
  const f = F.fit[sport], run = sport === 'run', mine = F.acts.filter(a => a.sport === sport), name = run ? 'Running' : 'Rowing';
  if (!f && !mine.length) return '';
  const head = `<div class="head"><h2 class="ttl">${icon(sport)}${name} races</h2></div>`;
  if (!f) return `<section class="card">${head}<p>${noResult(sport)}${undated(sport)}</p></section>`;
  const best = d => mine.filter(a => !a.water && a.dist >= d * 0.995 && a.dist <= d * 1.04).map(a => ({ s: a.dur / a.dist * d, a })).sort((x, y) => x.s - y.s)[0];
  const time = run ? hms : split, each = (d, s) => run ? pace(s / d * 1000) + ' /' + unit() : split(s / d * 500) + ' /500 m, ' + watts(s / d * 500);
  return `<section class="card">${head}<p class="soft sub">Likely range if you raced today${f.floor ? ', or faster' : ''}</p>${RACES[sport].map(([d, n]) => { const r = F.look.predict(sport, d), b = best(d); return `<details class="wk pred"><summary><span class="t">${n}</span><span class="v">${span(r)}</span></summary><div class="keys3"><div class="key"><b>${time(r.now)}</b><span>Middle estimate</span></div><div class="key"><b>${fig(each(d, r.now))}</b><span>${run ? 'Pace' : 'Split'}</span></div><div class="key"><b>${b ? time(b.s) : 'None yet'}</b><span>Best${b ? `, ${date(b.a.date)}` : ' logged'}</span></div></div></details>`; }).join('')}
    <details class="more"><summary>${run ? 'Paces' : 'Splits'} and how this works</summary><p>About two results in three should land in each range. ${run ? `Your VDOT, a score for running fitness, is ${f.value.toFixed(1)}${f.floor ? ' or better' : ''}. It lets results at different distances be compared. ${mileageNote()}` : `Your 2k power is about ${Math.round(E.splitToWatts(f.value))} W${f.floor ? ' or better' : ''}. Your split is expected to slow by about 5 seconds per 500 m each time the distance doubles.`}</p>${zonesTable(sport)}</details></section>`;
}
const whole = v => String(Math.round(v) || 0).replace('-', '−');
function viewProgress() {
  const { acts, t, plan } = F;
  if (!acts.length) return `<div class="wrap page"><div class="title"><h1>Progress</h1></div><div class="empty"><h2>Your trends will appear here</h2><p>Log or import a few sessions to see fitness, training time and race predictions.</p><div class="row"><button class="main" data-act="log">Log activity</button><button data-act="import">Import files</button></div></div></div>`;
  const from = E.addDays(t, -28), recent = acts.filter(a => a.date > from && a.date <= t), zone = [0, 0, 0];
  recent.forEach(a => { const on = sessionOf(a), z = E.intensity(a, on && on.sport === a.sport ? on.kind : ''); z.forEach((x, i) => { zone[i] += a.dur * x; }); });
  const total = zone.reduce((a, b) => a + b, 0), pct = zone.map(z => Math.round(z / (total || 1) * 100)), bal = E.balance(plan && plan.date >= t ? E.styleOf(plan.style) : 'balanced', pct);
  const S = E.loadSeries(acts, F.hp, t), now = S[S.length - 1], was = S[S.length - 29], fit = Math.round(now.fitness), diff = was ? fit - Math.round(was.fitness) : 0;
  const young = S.length < 42, big = was && Math.abs(diff) >= Math.max(2, was.fitness * 0.05), away = !recent.length, trend = away ? 'Nothing logged lately' : young ? 'Fitness is taking shape' : !big ? 'Fitness is holding steady' : diff > 0 ? 'Fitness is building' : 'Fitness is easing';
  const under = away ? 'Your next session picks the trend back up.' : young ? 'It needs about six weeks of training in your log to settle.' : diff ? `${diff > 0 ? 'Up' : 'Down'} ${Math.abs(diff)} in four weeks` : 'No change in four weeks';
  const sports = plan && E.GOALS[plan.goal].sport === 'row' || !plan && acts[0].sport === 'row' ? ['row', 'run'] : ['run', 'row'];
  const races = sports.map(predictions).filter(Boolean), kc = ['easy', 'steady', 'hard'], kn = ['Easy', 'Moderate', 'Hard'];
  /* A score near zero says nothing in the first weeks, so show what has been done. */
  const start = `<section class="card lead"><h2>${away ? trend : 'Your training so far'}</h2><div class="keys3" style="margin-top:12px"><div class="key"><b>${acts.length}</b><span>${acts.length === 1 ? 'Session' : 'Sessions'} completed</span></div><div class="key"><b>${fig(mins(acts.reduce((n, a) => n + a.dur, 0)))}</b><span>Time completed</span></div></div><p class="soft" style="margin-top:12px">Your fitness trend appears here after about six weeks of training.</p></section>`;
  return `<div class="wrap prog"><div class="title"><h1>Progress</h1></div>
  ${young || fit < 1 ? start : `<section class="card lead"><h2>${trend}</h2><span class="fig">${fit}</span><p class="soft">${under}</p>
    ${S.length > 6 ? `<svg class="chart tall" id="c-fit" role="img" aria-label="${trend}. Fitness ${fit}, fatigue ${Math.round(now.fatigue)}, over the last ${Math.min(26, Math.ceil(S.length / 7))} weeks"></svg><div class="keys"><span><i class="ln"></i>Fitness</span><span><i class="ln two"></i>Fatigue</span></div>` : ''}
    <details class="more"><summary>See more</summary><div class="keys3"><div class="key"><b>${fit}</b><span>Fitness</span></div><div class="key"><b>${Math.round(now.fatigue)}</b><span>Fatigue</span></div><div class="key"><b>${whole(now.form)}</b><span>Form</span></div></div><p style="margin-top:12px">Every sport counts. Fitness is your average daily training load over about 42 days, and fatigue is the same over 7 days. A load of 100 is an hour at threshold, the hardest effort you could hold that long.</p><p style="margin-top:8px">Form shows how fresh you are: fitness minus fatigue. It usually drops below zero in hard weeks and rises when you rest or taper. Fitness easing before a race is expected.</p><div id="t-fit"></div></details></section>`}
  <div class="duo">${races.length === 1 ? '<div class="stack">' : ''}<section class="card"><h2>Training time</h2><b class="big">${fig(mins(recent.reduce((n, a) => n + a.dur, 0) / 4))}</b><p class="soft sub">A week, over the last four</p><svg class="chart" id="c-vol" role="img" aria-label="Training hours per week by sport"></svg><div class="keys" id="k-vol"></div><div id="t-vol"></div></section>
  <section class="card"><h2>How hard you train</h2>${total ? `<b class="big">${pct[0]}%<small>easy</small></b><p class="soft sub">${bal.ok ? 'Good balance over four weeks' : pct[0] < 75 ? 'Aim for about 80% over four weeks' : 'Easy enough, but check the rest'}</p><div class="split" role="img" aria-label="${pct[0]}% easy, ${pct[1]}% moderate, ${pct[2]}% hard">${pct.map((p, i) => p ? `<i style="flex:${p};background:var(--${kc[i]})"></i>` : '').join('')}</div><div class="keys">${kn.map((n, i) => `<span><i style="background:var(--${kc[i]})"></i>${n} ${pct[i]}%</span>`).join('')}</div>
    <details class="more"><summary>See more</summary><p>${bal.text}</p><p style="margin-top:8px">Threshold and steady work counts as moderate, intervals and races as hard. Warm-ups and rests count as easy. Estimated from the session and how hard it felt.</p></details>` : '<p class="soft">Nothing logged in the last four weeks.</p>'}</section>
  ${races.length === 1 ? `</div><div class="stack">${races[0]}${rideTrend()}${pacePanel()}</div>` : rideTrend() + pacePanel() + races.join('')}</div></div>`;
}

/* ---------- charts ---------- */
const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200];
const axis = max => { const st = NICE.find(s => max / s <= 5) || 500; return { st, top: Math.max(st, Math.ceil(max / st) * st) }; };
function frame(max, W, H, u) {
  const { st, top } = axis(max), x0 = 34, y = v => H - 24 - v / top * (H - 40); let g = '';
  for (let v = 0; v <= top; v += st) g += `<line x1="${x0}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${x0 - 8}" y="${y(v) + 4}" text-anchor="end">${v}${u || ''}</text>`;
  return { g, y, x0 };
}
function drawCharts() {
  const a = $('#c-fit'), b = $('#c-vol');
  if (!b) return;
  drawRides(); drawPace(); const t = F.t;
  if (a) { const W = a.clientWidth, H = a.clientHeight, s = E.loadSeries(F.acts, F.hp, t).slice(-182), max = Math.max(...s.map(p => Math.max(p.fitness, p.fatigue)), 1), f = frame(max, W, H);
    const x = i => f.x0 + 4 + (s.length > 1 ? i / (s.length - 1) : 1) * (W - f.x0 - 12), path = k => s.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + f.y(p[k]).toFixed(1)).join('');
    let lab = '', lastX = -99;
    s.forEach((p, i) => { if (p.date.endsWith('-01') && x(i) - lastX > 44 && x(i) < W - 24) { lab += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${date(p.date, { month: 'short' })}</text>`; lastX = x(i); } });
    const line = (k, c) => `<path d="${path(k)}" fill="none" stroke="var(--${c})" stroke-width="${k === 'fitness' ? 2.5 : 1.5}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(s.length - 1)}" cy="${f.y(s[s.length - 1][k])}" r="4" fill="var(--${c})" stroke="var(--panel)" stroke-width="2"/>`;
    a.innerHTML = f.g + lab + line('fatigue', 'cross') + line('fitness', 'ink') + `<line id="cross" y1="10" y2="${H - 24}" stroke="var(--soft)" visibility="hidden"/>`;
    a.onpointermove = e => { const r = a.getBoundingClientRect(), i = E.clamp(Math.round((e.clientX - r.left - f.x0 - 4) / (W - f.x0 - 12) * (s.length - 1)), 0, s.length - 1), p = s[i], c = $('#cross'); c.setAttribute('x1', x(i)); c.setAttribute('x2', x(i)); c.setAttribute('visibility', 'visible'); tip(`${date(p.date)}\nFitness ${p.fitness.toFixed(0)}\nFatigue ${p.fatigue.toFixed(0)}\nForm ${whole(p.form)}`, e.clientX, e.clientY); };
    a.onpointerleave = () => { $('#cross').setAttribute('visibility', 'hidden'); tip(); };
    const wk = s.filter((p, i) => (s.length - 1 - i) % 7 === 0).reverse();
    $('#t-fit').innerHTML = dataTable(['Week to', 'Fitness', 'Fatigue', 'Form'], wk.map(p => [date(p.date), p.fitness.toFixed(0), p.fatigue.toFixed(0), whole(p.form)])); }
  { const H = b.clientHeight, n = b.clientWidth < 420 ? 10 : 12, m0 = E.monday(t), weeks = Array.from({ length: n }, (_, i) => { const st = E.addDays(m0, (i - n + 1) * 7), en = E.addDays(st, 6), o = { st }; for (const k in SPORTS) o[k] = 0; F.acts.forEach(q => { if (q.date >= st && q.date <= en) o[q.sport in SPORTS ? q.sport : 'other'] += q.dur / 3600; }); return o; });
    const tot = w => Object.keys(SPORTS).reduce((s, k) => s + w[k], 0), used = Object.keys(SPORTS).filter(k => weeks.some(w => w[k])), W2 = b.clientWidth, f = frame(Math.max(...weeks.map(tot), 1), W2, H, ' h');
    const slot = (W2 - f.x0 - 4) / n, bw = Math.min(24, slot - 4); let g = '', lx = -99;
    weeks.forEach((w, i) => {
      const cx = f.x0 + 4 + slot * (i + 0.5); let acc = 0; const ks = used.filter(k => w[k]);
      ks.forEach((k, j) => { const y1 = f.y(acc), y0 = f.y(acc + w[k]), h = Math.max(1, y1 - y0 - (j ? 2 : 0)), top = j === ks.length - 1, r = top ? Math.min(4, h) : 0; acc += w[k]; g += `<path fill="var(--${k})" d="M${cx - bw / 2} ${y0 + h}V${y0 + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${y0 + h}z"/>`; });
      if (cx - lx > 62 && cx < W2 - 18) { g += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${date(w.st)}</text>`; lx = cx; }
      g += `<rect x="${cx - slot / 2}" y="0" width="${slot}" height="${H}" fill="transparent" data-tip="${esc(`Week of ${date(w.st)}\n${used.filter(k => w[k]).map(k => `${SPORTS[k]} ${w[k].toFixed(1)} h`).join('\n') || 'No training'}`)}"/>`;
    });
    b.innerHTML = f.g + g;
    $('#k-vol').innerHTML = used.map(k => `<span><i style="background:var(--${k})"></i>${SPORTS[k]}</span>`).join('');
    $('#t-vol').innerHTML = dataTable(['Week of', ...used.map(k => SPORTS[k]), 'Total'], [...weeks].reverse().map(w => [date(w.st), ...used.map(k => w[k].toFixed(1)), tot(w).toFixed(1) + ' h'])); }
}
function drawPace() {
  const b = $('#c-pace'), r = b && E.ridePace(F.acts, F.t)[0]; if (!r || !r.base) return;
  const H = b.clientHeight, W = b.clientWidth, k = miles() ? 1.609344 : 1, of = d => r.dist / d * 3.6 / k, l = r.tries.filter(x => x.as === 'baseline' || x.as === 'counted').slice(-12), m = E.PACE.margin, lo = of(r.base.dur * (1 + m)), hi = of(r.base.dur * (1 - m));
  const v = l.map(x => x.kmh / k), min = Math.min(lo, ...v), max = Math.max(hi, ...v), pad = (max - min) * 0.15, y = x => H - 24 - (x - min + pad) / (max - min + 2 * pad) * (H - 34), x0 = 40, x = i => l.length > 1 ? x0 + 16 + i / (l.length - 1) * (W - x0 - 40) : (W + x0) / 2;
  const lab = [...new Set([0, l.length - 1])].map(i => `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${date(l[i].a.date)}</text>`).join('');
  b.innerHTML = `<rect x="${x0}" y="${y(hi)}" width="${W - x0}" height="${y(lo) - y(hi)}" fill="var(--cross)" opacity=".25"/>${[lo, hi].map(q => `<text x="${x0 - 6}" y="${y(q) + 4}" text-anchor="end">${q.toFixed(1)}</text>`).join('')}${lab}<path d="${v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('')}" fill="none" stroke="var(--ink)" stroke-width="2"/>${v.map((q, i) => `<circle cx="${x(i)}" cy="${y(q)}" r="5" fill="var(--bike)" stroke="var(--panel)" stroke-width="2"/><rect x="${x(i) - 14}" y="0" width="28" height="${H}" fill="transparent" data-tip="${esc(`${date(l[i].a.date)}\n${hms(l[i].a.dur)}\n${speed(l[i].kmh)}`)}"/>`).join('')}`;
}
function drawRides() {
  const b = $('#c-ride'), goal = F.profile.ride; if (!b || !goal) return;
  const H = b.clientHeight, W = b.clientWidth, n = W < 420 ? 10 : 12, w = E.rideProgress(F.acts, goal, F.t, n).weeks, f = frame(Math.max(goal.week, ...w.map(x => x.min)) / 60, W, H, ' h'), slot = (W - f.x0 - 4) / n, bw = Math.min(24, slot - 4); let g = '', lx = -99;
  w.forEach((x, i) => {
    const cx = f.x0 + 4 + slot * (i + 0.5), y = f.y(x.min / 60), h = f.y(0) - y, r = Math.min(4, h);
    if (x.min) g += `<path fill="var(--bike)" d="M${cx - bw / 2} ${y + h}V${y + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${y + h}z"/>`;
    if (cx - lx > 62 && cx < W - 18) { g += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${date(x.start)}</text>`; lx = cx; }
    g += `<rect x="${cx - slot / 2}" y="0" width="${slot}" height="${H}" fill="transparent" data-tip="${esc(`Week of ${date(x.start)}\n${x.min ? minsOf(x.min) : 'No rides'}`)}"/>`;
  });
  b.innerHTML = f.g + g + `<line x1="${f.x0}" x2="${W}" y1="${f.y(goal.week / 60)}" y2="${f.y(goal.week / 60)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="6 4" pointer-events="none"/>`;
  $('#t-ride').innerHTML = dataTable(['Week of', 'Riding time'], [...w].reverse().map(x => [date(x.start), x.min ? minsOf(x.min) : 'None']));
}
const dataTable = (h, rows) => `<details class="more"><summary>Show as a table</summary><div class="scroll"><table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
function tip(text, x, y) {
  const el = $('#tip');
  if (!text) { el.style.display = 'none'; return; }
  el.textContent = text; el.style.display = 'block';
  el.style.left = Math.min(x + 14, innerWidth - el.offsetWidth - 8) + 'px'; el.style.top = Math.max(8, y - el.offsetHeight - 12) + 'px';
}

/* ---------- dialog ---------- */
const dlg = $('#dlg');
let openForm = null;                                                       // {name, arg}: lets an update of the page reopen a half-filled form
function show(html, name, arg) { dlg.oninput = null; dlg.innerHTML = html; openForm = name ? { name, arg } : null; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
dlg.addEventListener('close', () => { if (dlg.open) return; openForm = null; dlg.innerHTML = ''; if (F.t && F.t !== today()) render(); Store.sync(); });
const val = id => { const e = $('#' + id); return e ? e.value.trim() : ''; };
const n = id => { const v = parseFloat(val(id).replace(',', '.')); return Number.isFinite(v) ? v : 0; };
const hmsFields = (p, sec, tenths) => { sec = sec || 0; const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = tenths ? Math.round(sec % 60 * 10) / 10 : Math.round(sec % 60); return `<div class="hms">${[['h', 'Hours', h], ['m', 'Minutes', m], ['s', 'Seconds', s]].map(([k, l, v]) => `<label><input id="${p}-${k}" inputmode="decimal" autocomplete="off" value="${sec ? v : ''}"><span>${l}</span></label>`).join('')}</div>`; };
const readHms = p => n(p + '-h') * 3600 + n(p + '-m') * 60 + n(p + '-s');
/* Boxes that hold something, but not a number above zero. A zero hour, minute or second is fine when another part is filled in. */
const wrongNum = (id, zeroOk) => { const v = val(id), x = parseFloat(v.replace(',', '.')); return !!v && !(zeroOk ? x >= 0 : x > 0); };
const wrongHms = p => ['h', 'm', 's'].some(k => wrongNum(`${p}-${k}`, true)) || ['h', 'm', 's'].some(k => val(`${p}-${k}`)) && !readHms(p);
const field = (id, label, input, hint, cls) => `<label class="f ${cls || ''}" for="${id}">${label}${input}${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
const options = (o, sel) => (Array.isArray(o) ? o : Object.entries(o)).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
// Lists, not objects: JavaScript would reorder numeric keys
const RUN_D = [['1609.344', '1 mile'], ['3000', '3K'], ['5000', '5K'], ['10000', '10K'], ['21097.5', 'Half marathon'], ['42195', 'Marathon']];
const ROW_D = [['500', '500 m row'], ['1000', '1k row'], ['2000', '2k row'], ['5000', '5k row'], ['6000', '6k row'], ['10000', '10k row']];
const TYPE_RPE = { easy: 3, long: 4, workout: 7, race: 10, test: 10 };
const fail = m => { $('#err').textContent = m; $('#err').scrollIntoView({ block: 'nearest' }); };
const dUnit = s => s === 'row' || s === 'swim' ? 'm' : unit();
const toM = (v, s) => dUnit(s) === 'm' ? v : v * (miles() ? MI : 1000);
const fromM = (m, s) => dUnit(s) === 'm' ? Math.round(m) : +(m / (miles() ? MI : 1000)).toFixed(2);

const routes = () => E.ridePace(F.acts, F.t).map(r => r.name);
function logForm(arg) {
  const old = arg && arg.edit && F.acts.find(a => a.id === arg.edit), s = arg && arg.session && F.plan && F.plan.sessions.find(x => x.id === arg.session);
  const pre = arg && arg.pre, a = old || (arg && arg.test ? { sport: 'bike', type: 'test', rpe: 10, route: routes()[0] } : null) || (pre ? { type: 'easy', rpe: 3, ...pre } : s ? { sport: s.sport, date: s.date > F.t ? F.t : s.date, water: s.sport === 'row' && !!s.water, dist: s.test ? s.steps.find(x => x.z === 'max').d : s.sport === 'run' || s.race || s.tune ? s.dist : 0, ...(s.strength ? { dur: s.dur, notes: 'Strength' } : {}), type: s.race || s.tune ? 'race' : s.test ? 'test' : s.kind === 'long' ? 'long' : s.kind === 'easy' ? 'easy' : 'workout', rpe: s.race || s.tune || s.test ? 10 : s.steps.some(x => x.z === 'subthreshold') ? 6 : { easy: 3, long: 4, steady: 6, threshold: 7, hard: 8 }[s.kind] } : { sport: F.acts[0] ? F.acts[0].sport : 'run', date: '', type: 'easy', rpe: 3 });
  show(`<form id="f-log" novalidate><h2 id="dlg-title">${old ? 'Edit activity' : pre ? 'Check this workout' : s ? 'Log: ' + esc(H.lower(s.title)) : 'Log activity'}</h2>${pre ? '<p class="soft">Sent from your iPhone. Some details were missing or had no units, so check them before saving.</p>' : ''}<div class="fields">
    <fieldset class="full"><legend>Sport</legend><div class="chips">${Object.keys(SPORTS).map(k => `<label><input type="radio" id="l-sport-${k}" name="sport" value="${k}" ${k === a.sport ? 'checked' : ''}><span>${icon(k)}${SPORTS[k]}</span></label>`).join('')}</div></fieldset>
    ${field('l-date', 'Date', `<input id="l-date" type="date" value="${a.date || F.t}">`)}
    ${field('l-type', 'Type', `<select id="l-type">${options(TYPES, a.type)}</select>`)}
    ${field('l-dist', `Distance, <span id="l-unit" style="display:contents">${dUnit(a.sport)}</span>`, `<input id="l-dist" inputmode="decimal" autocomplete="off" value="${a.dist ? fromM(a.dist, a.sport) : ''}">`)}
    <fieldset><legend>Time</legend>${hmsFields('l', a.dur, true)}</fieldset>
    <p class="full soft" id="l-out" role="status"></p>
    <div class="full"><label class="f" for="l-rpe"><span>How hard did it feel? <span id="l-rpe-out" style="font-weight:400"></span></span><input id="l-rpe" type="range" min="1" max="10" step="1" value="${a.rpe || 4}"></label></div>
    <div class="full" id="l-reps"></div>
    <div class="full" id="l-row">${tick('l-water', 'On the water', !!a.water)}<details class="more" ${a.spm || a.drag ? 'open' : ''}><summary>Stroke rate and drag factor</summary><div class="fields" style="margin-top:12px">${field('l-spm', 'Average stroke rate', `<input id="l-spm" inputmode="numeric" autocomplete="off" value="${a.spm || ''}">`, 'Optional, strokes a minute')}<div id="l-dragbox">${field('l-drag', 'Drag factor', `<input id="l-drag" inputmode="numeric" autocomplete="off" value="${a.drag || ''}">`, 'Optional, from the erg monitor')}</div></div></details></div>
    <div class="full" id="l-ride">${field('l-route', 'Route name', `<input id="l-route" list="l-routes" maxlength="60" autocomplete="off" value="${esc(a.route || '')}"><datalist id="l-routes">${routes().map(r => `<option value="${esc(r)}"></option>`).join('')}</datalist>`, `Optional. Use the same name each time to compare your pace over ${miles() ? '6.2 to 25 miles' : '10 to 40 km'}.`)}${tick('l-fair', 'Light wind, same bike, not behind other riders', !!a.fair)}</div>
    ${field('l-hr', 'Average heart rate', `<input id="l-hr" inputmode="numeric" autocomplete="off" value="${a.hr || ''}">`, 'Optional, in bpm')}
    <div class="full" id="l-hr-note" role="status"></div>
    ${field('l-notes', 'Notes', `<textarea id="l-notes" rows="2" maxlength="1000">${esc(a.notes)}</textarea>`, 'Optional')}</div>
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save activity</button><button type="button" data-act="close">Cancel</button>${old ? `<button type="button" class="quiet push" data-del="${esc(old.id)}">Delete</button>` : ''}</div></form>`, 'log', arg);
  const sport = () => $('input[name=sport]:checked').value; let unitNow = a.sport;
  /* Each repeat's time (or pace, for timed repeats). Closed until wanted, so a plain run is as quick to log as ever. */
  const step0 = s && ['run', 'row'].includes(s.sport) && s.steps.find(x => x.n > 1 && x.z !== 'hill' && (x.d || x.t >= 60)), was = old && old.reps, each = was ? { d: was.d, t: was.t } : step0 ? { d: step0.d, t: step0.d ? undefined : step0.t } : null;
  let slots = was ? was.vals.length : step0 ? step0.n : 4;
  const repVals = () => $$('#l-reps [data-rep]').map(e => e.value);
  const drawReps = keep => {
    const show = !!each || val('l-type') === 'workout' && ['run', 'row'].includes(sport()), box = $('#l-reps'); if (!show) { box.innerHTML = ''; return; }
    const v = keep || (was ? was.vals.map(x => x ? repText(x, was, a.sport) : '') : []), open = $('#l-reps details') ? $('#l-reps details').open : !!was, timed = each && each.t;
    box.innerHTML = `<details class="more" ${open ? 'open' : ''}><summary>Add each repeat</summary><p class="soft">${timed ? `${sport() === 'row' ? 'Split per 500 m' : `Pace per ${unit()}`} for each ${mins(each.t)}` : each ? `Time for each ${each.d} m` : 'Time for each repeat'}, such as 3:45. Leave any you missed blank.</p>
      ${each ? '' : field('l-rd', 'Each repeat, metres', `<input id="l-rd" inputmode="numeric" autocomplete="off" value="${esc(keep ? drawReps.d || '' : '')}">`)}<div class="reps">${Array.from({ length: slots }, (_, i) => `<label>${i + 1}<input data-rep="${i}" id="l-rep-${i}" inputmode="decimal" autocomplete="off" aria-label="Repeat ${i + 1}" value="${esc(v[i] || '')}"></label>`).join('')}</div><button type="button" class="link" id="l-more">Add another</button><p class="soft" id="l-rep-out" role="status"></p></details>`;
    $('#l-more').onclick = () => { drawReps.d = val('l-rd'); if (slots < 60) slots++; drawReps(repVals()); $(`#l-rep-${slots - 1}`).focus(); };
  };
  /* undefined: none entered. A string: what is wrong. Otherwise the record to save. */
  const readReps = () => {
    const raw = repVals(); if (!raw.some(x => x.trim())) return undefined;
    const d = each ? each.d : Math.round(n('l-rd')), sp = sport(), vals = raw.map(x => x.trim() ? repSec(x) : 0), timed = !!(each && each.t);
    if (!timed && !(d >= 50 && d <= 20000)) return 'Add the distance of each repeat, in metres.';
    const bad = vals.findIndex((x, i) => raw[i].trim() && (!x || Checks.tooFast(sp, timed ? (sp === 'row' ? 500 : miles() ? MI : 1000) : d, x) || x / (timed ? (sp === 'row' ? 500 : miles() ? MI : 1000) : d) > 1.2));
    if (bad >= 0) return `Repeat ${bad + 1} does not look right. Write it as minutes and seconds, such as 3:45.`;
    const per = timed && sp === 'run' && miles() ? 1000 / MI : 1, target = was ? was.target : step0 ? repTarget(step0, sp, s) : null;
    return { ...(timed ? { t: each.t } : { d }), vals: vals.map(x => x * per), ...(target ? { target } : {}) };
  };
  const upd = e => {
    if (e && e.target.name === 'sport') { const v = n('l-dist'); if (v) $('#l-dist').value = fromM(toM(v, unitNow), sport()); unitNow = sport(); $('#l-unit').textContent = dUnit(unitNow); }
    if (e && e.target.id === 'l-type') $('#l-rpe').value = TYPE_RPE[val('l-type')];
    if (!e || e.target.id === 'l-type' || e.target.name === 'sport') { const keep = $('#l-reps [data-rep]') ? repVals() : null; if ($('#l-rd')) drawReps.d = val('l-rd'); drawReps(keep); }
    const reps = $('#l-reps [data-rep]') && readReps(); if ($('#l-rep-out')) $('#l-rep-out').textContent = reps && typeof reps === 'object' ? repSummary(reps, sport()) : '';
    const max = ['race', 'test'].includes(val('l-type')), r = rate({ sport: sport(), dist: toM(n('l-dist'), sport()), dur: readHms('l') }), row = sport() === 'row', water = row && $('#l-water').checked;
    $('#l-ride').hidden = !(max && sport() === 'bike'); $('#l-row').hidden = !row; $('#l-dragbox').hidden = water;
    const w = power({ sport: sport(), water, dist: n('l-dist'), dur: readHms('l') });
    $('#l-out').textContent = [[r, w].filter(Boolean).join(', '), water ? 'Boat speed does not change your erg splits. Leave the distance blank if you do not know it.' : max ? `Enter only the all-out part, without warm-up.${['run', 'row'].includes(sport()) ? ' It sets your training targets.' : ''}` : ''].filter(Boolean).join('. ') || `Add distance and time to see your ${row ? 'split' : 'pace'}.`;
    const top = E.maxHr(F.profile), high = top && n('l-hr') > top ? noteHtml({ level: 'warn', text: `That is above your ${F.profile.maxHr ? '' : 'estimated '}maximum of ${top} bpm. Check it. If it is right, save it and update your maximum in your profile.` }) : '';
    if ($('#l-hr-note').innerHTML !== high) $('#l-hr-note').innerHTML = high;
    $('#l-rpe-out').textContent = `${val('l-rpe')} of 10, ${RPE[val('l-rpe')].toLowerCase()}`;
  };
  dlg.oninput = upd; upd();
  $('#f-log').onsubmit = e => {
    e.preventDefault();
    const sp = sport(), dist = Math.round(toM(n('l-dist'), sp)), dur = readHms('l'), hr = Math.round(n('l-hr')), type = val('l-type'), d = val('l-date');
    if (!d) return fail('Add a date.');
    if (d > today()) return fail('That date is in the future.');
    if (wrongNum('l-dist')) return fail(['run', 'row'].includes(sp) ? 'Distance must be more than zero.' : 'Distance must be more than zero. Leave it blank if you have none.');
    if (wrongHms('l')) return fail('Time must be more than zero, with no negative numbers.');
    if (wrongNum('l-hr')) return fail('Average heart rate must be more than zero. Leave it blank if you have none.');
    if (!(dur >= 10)) return fail('Add how long it took.');
    if (dur > 172800) return fail('That is over 48 hours. Check the time.');
    const water = sp === 'row' && $('#l-water').checked, spm = sp === 'row' ? Math.round(n('l-spm')) : 0, drag = sp === 'row' && !water ? Math.round(n('l-drag')) : 0;
    if (!dist && ['run', 'row'].includes(sp) && !water) return fail('Add the distance, so your targets can be worked out.');
    if (Checks.tooFast(sp, dist, dur)) return fail(`That is faster than world-record pace. Check the distance and time.${sp === 'row' ? ' Distance is in metres, for example 2000.' : ''}`);
    if (sp === 'row' && dist && dur / dist * 500 > (water ? 900 : 400)) return fail('That split does not look right. Distance is in metres, for example 2000.');
    if (hr && (hr < 40 || hr > 230)) return fail('Average heart rate should be between 40 and 230.');
    const rowing = m => { $('#l-row details').open = true; return fail(m); };
    if (sp === 'row' && (wrongNum('l-spm') || spm && (spm < 10 || spm > 60))) return rowing('Stroke rate should be between 10 and 60. Leave it blank if you do not know it.');
    if (sp === 'row' && !water && (wrongNum('l-drag') || drag && (drag < 50 || drag > 250))) return rowing('Drag factor should be between 50 and 250. Leave it blank if you do not know it.');
    const reps = readReps(); if (typeof reps === 'string') { $('#l-reps details').open = true; return fail(reps); }
    const id = old ? old.id : newId(), before = F.fit;
    let rec = { id, at: old ? old.at : Date.now(), sport: sp, date: d, type, dist, dur, rpe: +val('l-rpe'), notes: val('l-notes') };
    if (sp === 'bike' && ['race', 'test'].includes(type) && val('l-route')) {
      const route = val('l-route').replace(/\s+/g, ' ');
      if (type === 'test' && !(dist >= E.PACE.min && dist <= E.PACE.max)) return fail(`Pace tests need a distance of ${miles() ? '6.2 to 25 miles' : '10 to 40 km'}. Change it, or clear the route name.`);
      rec.route = route; if ($('#l-fair').checked) rec.fair = true;
    }
    if (reps) rec.reps = reps; if (water) rec.water = true; if (spm) rec.spm = spm; if (drag) rec.drag = drag;
    if (hr) rec.hr = hr; if (pre && pre.start && pre.date === d) rec.start = pre.start;
    let ask = null; const stays = old && old.date === d && old.sport === sp;
    if (stays) {                                                           // same day and sport: whatever it completes, it still completes
      for (const k of ['planId', 'planAlt', 'unplanned']) if (old[k]) rec[k] = old[k];
      const on = sessionOf(old); if (on) rec = linked(rec, F.slots.find(x => x.id === on.id));
    } else {                                                               // new, or edited to another day or sport: any old link is dropped
      const m = E.matchPlan(F.slots, [...F.acts.filter(x => x.id !== id), rec]), chosen = s && F.slots.find(x => x.id === s.id && E.offers(x, rec)), hit = chosen || F.slots.find(x => m[x.id] && m[x.id].id === id);
      if (chosen && E.differs(chosen, rec)) ask = chosen; else if (hit) rec = linked(rec, hit); else if (!old) ask = openSlot(rec, m);
    }
    // an imported activity remembers how it arrived, so importing it again still finds it. Imports have no effort score until edited
    if (old && old.start) rec.start = old.start;
    const from = old ? old.src || ((old.start || !old.rpe) && old) : pre && pre.start && pre;
    if (from) { rec.src = { sport: from.sport, date: from.date, dist: from.dist || 0, dur: from.dur }; if (from.start) rec.src.start = from.start; }
    if (!ask) dlg.close();
    Store.set('a-' + id, rec);
    const now = F.fit[sp], was = before[sp];
    const better = now && was && now.from.date === d && (sp === 'run' ? now.value > was.value + 0.2 : now.value < was.value - 0.3);
    const msg = better ? `Saved. New best form, so your ${sp === 'run' ? 'paces' : 'splits'} have been updated.` : old ? 'Changes saved' : 'Activity saved';
    if (ask) askPlanned(id, ask.id, msg); else toast(msg);
  };
}
/* "3:45", "3.45" or "345" on a number keypad */
const repSec = x => { x = x.trim(); if (!x.includes(':')) x = x.replace(/[.,](?=\d\d$)/, ':'); if (/^\d{3,4}$/.test(x)) x = x.slice(0, -2) + ':' + x.slice(-2); const m = /^(?:(\d{1,2}):)?(\d{1,2})(?::(\d\d))?(?:[.,](\d))?$/.exec(x); if (!m) return 0; const p = [m[1], m[2], m[3]].filter(v => v !== undefined).map(Number); return p.some((v, i) => i && v > 59) ? 0 : p.reduce((a, b) => a * 60 + b, 0) + (m[4] ? m[4] / 10 : 0); };
const repText = (v, r, sport) => r.t && sport === 'run' && miles() ? hms(v * MI / 1000) : sport === 'row' ? split(v) : hms(v);
const repUnit = (r, sport) => r.t ? sport === 'row' ? ' /500 m' : ' /' + unit() : '';
/* Today's target for a repeat, as [fast, slow] in the same measure as its values. Null when the session goes by effort. */
function repTarget(x, sport, s) {
  if (s.water) return null;                                                // no erg target on the water
  const z = x.z === 'race' ? F.look.racePace(s.goal || F.plan.goal, !s.goal && F.plan.target) : sport === 'run' ? F.look.paces && F.look.paces[x.z] : F.look.splits && F.look.splits[x.z]; if (!z) return null;
  const k = x.d ? x.d / (sport === 'run' ? 1000 : 500) : 1, l = Array.isArray(z) ? [Math.min(...z), Math.max(...z)] : [z, z]; return l.map(v => v * k);
}
function repSummary(r, sport) {
  const q = E.repStats(r); if (!q) return ''; const f = v => repText(v, r, sport), u = repUnit(r, sport), t = r.target;
  return [`Average ${f(q.avg)}${u}${q.n > 1 ? `, from ${f(q.fast)} to ${f(q.slow)}` : ''}.`, q.even && `${q.even}.`, q.trend, q.against && (q.against.word === 'on' ? `On target (${t[0] === t[1] ? f(t[0]) : `${f(t[0])} to ${f(t[1])}`}).` : `${q.against.by < 10 ? q.against.by.toFixed(1) : Math.round(q.against.by)} s ${q.against.word} than target (${t[0] === t[1] ? f(t[0]) : `${f(t[0])} to ${f(t[1])}`}).`)].filter(Boolean).join(' ');
}
const repsHtml = a => { const r = a.reps; if (!r) return ''; const v = r.vals.filter(x => x > 0), top = Math.max(...v), low = Math.min(...v) * 0.9; return `<h3 style="margin-top:20px">${r.vals.length} × ${r.d ? r.d + ' m' : mins(r.t)}</h3><ol class="repbars">${r.vals.map((x, i) => `<li><span>${i + 1}</span><i style="width:${x ? Math.round((x - low) / (top - low || 1) * 100) : 0}%"></i><b>${x ? repText(x, r, a.sport) : 'Missed'}</b></li>`).join('')}</ol><p class="soft" style="margin-top:8px">${esc(repSummary(r, a.sport))}</p>`; };
/* Swapping and editing, tucked away. Not for races, tests, strength, or a session the health log or a race has already changed. */
const canEdit = s => ['run', 'row'].includes(s.sport) && canMove(s) && !s.test && !s.strength && !s.orig && !s.rest && s.date >= F.t;
const mySessions = sport => (F.profile.library || []).filter(x => x.sport === sport);
const planCtx = () => { const p = Store.plan, sport = E.GOALS[p.goal].sport; return { goal: p.goal, vol: Math.max(E.weeklyVolume(F.acts, sport, F.t, 4), p.vol || 0), fit: sizing(sport, F.fit[sport]), longest: E.longestRecent(F.acts, sport, F.t) }; };
function changeHtml(id, open) {
  const s = open && Store.plan.sessions.find(x => x.id === id); if (!s || !canEdit(s) || F.plan.sessions.find(x => x.id === id).was) return '';
  const demanding = DEMANDING.includes(s.kind) && s.kind !== 'long', like = demanding ? E.swaps(s, planCtx()).map(sportWords2(s.sport, s.water)) : [], own = mySessions(s.sport);
  return `<details class="more"><summary>Change this session</summary>${like.length + own.length ? `<div class="row" style="margin-top:12px;align-items:flex-end">${field('s-swap', 'Swap for', `<select id="s-swap">${like.length ? `<optgroup label="Same type">${like.map((q, i) => `<option value="g${i}">${esc(q.title)}, ${amount({ ...q, sport: s.sport })}</option>`).join('')}</optgroup>` : ''}${own.length ? `<optgroup label="My sessions">${own.map(q => `<option value="m${esc(q.id)}">${esc(q.title)}</option>`).join('')}</optgroup>` : ''}</select>`)}<button type="button" data-swap="${esc(id)}">Swap</button></div>` : ''}<p style="margin-top:12px"><button type="button" class="link" data-steps="${esc(id)}">Edit the steps yourself</button></p>${s.sport === 'row' ? `<p><button type="button" class="link" data-water="${esc(id)}">${s.water ? 'Do this on the erg instead' : 'Do this on the water instead'}</button></p>` : ''}</details>`;
}
const sportWords2 = (sport, water) => q => sportWords({ ...q, sport, water });
function switchWater(id) {
  const was = Store.plan, s = was.sessions.find(x => x.id === id); if (!s) return; const to = !s.water;
  dlg.close(); Store.set('plan', { ...was, sessions: was.sessions.map(x => x === s ? { ...x, water: to, edited: true } : x) }); toast(to ? 'Now by time, rate and effort, for the water.' : 'Now by split and power, for the erg.', () => Store.set('plan', was));
}
/* Put new content into a planned session, keeping its place, and say if it now crowds another hard day. */
function putSession(id, q, msg, extra) {
  const was = Store.plan, s = was.sessions.find(x => x.id === id), { test, adj, dist, ...rest } = s, next = { ...rest, title: q.title, kind: q.kind, why: q.why, steps: q.steps, dur: q.dur, ...(s.sport === 'run' ? { dist: q.dist } : {}), edited: true };
  const undo = { plan: was, ...Object.fromEntries(Object.keys(extra || {}).map(k => [k, Store.raw(k)])) };
  Store.setMany({ plan: settled({ ...was, sessions: was.sessions.map(x => x === s ? next : x) }), ...extra });
  const c = clash(id, s.date); toast(msg + (c ? ' ' + clashText(c, s.date) : ''), () => Store.setMany(undo));
}
function swapSession(id) {
  const s = Store.plan.sessions.find(x => x.id === id), v = val('s-swap'), ctx = planCtx(); if (!s || !v) return;
  let q = v[0] === 'g' ? E.swaps(s, ctx)[+v.slice(1)] : mySessions(s.sport).find(x => x.id === v.slice(1)); if (!q) return;
  if (v[0] === 'm') q = { ...q, kind: E.kindOf(q.steps, ctx.goal, s.kind === 'long'), why: 'One of your own sessions.', ...E.sizeSteps(s.sport, q.steps, ctx.fit, ctx.vol) };
  dlg.close(); putSession(id, q, `Swapped for ${H.lower(sportWords2(s.sport, s.water)(q).title)}.`);
}
const STEP_ZONES = { run: { easy: 'Easy', subthreshold: 'Sub-threshold', threshold: 'Threshold', interval: 'VO2max', rep: 'Repetition', race: 'Race pace', hill: 'Uphill, hard' }, row: { ut2: 'UT2, easy', ut1: 'UT1, firm', at: 'Threshold', tr: 'VO2max', race: 'Race split', an: 'Sprint' } };
function stepsForm(id) {
  const s = Store.plan.sessions.find(x => x.id === id); if (!s || !canEdit(s)) return;
  const run = s.sport === 'run', zones = wet(s) ? { ...STEP_ZONES.row, race: 'Race effort' } : STEP_ZONES[s.sport], units = run ? ['km', 'mi', 'm', 'min', 's'].filter(u => u !== (miles() ? 'km' : 'mi')) : wet(s) ? ['min', 's'] : ['m', 'min', 's'], big = run ? unit() : 'm', ctx = planCtx();
  const toRow = x => { const far = x.d && run && x.d >= 1000 && !x.n; return { n: x.n || 1, v: x.d ? far ? +(x.d / (miles() ? MI : 1000)).toFixed(2) : x.d : x.t % 60 || x.t < 120 ? x.t : x.t / 60, u: x.d ? far ? big : 'm' : x.t % 60 || x.t < 120 ? 's' : 'min', z: zones[x.z] ? x.z : run ? 'easy' : 'ut2', r: x.r || '', label: x.label, was: x }; };
  let rows = sportWords(s).steps.map(toRow);
  const readRows = () => $$('#e-steps li').map((li, i) => ({ ...rows[i], n: $('[data-k=n]', li).value, v: $('[data-k=v]', li).value, u: $('[data-k=u]', li).value, z: $('[data-k=z]', li).value, r: $('[data-k=r]', li).value }));
  const num = v => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
  /* A string says what is wrong */
  const build = () => {
    const out = [];
    for (const [i, x] of rows.entries()) {
      const reps = Math.round(num(x.n)) || 1, v = num(x.v), r = Math.round(num(x.r)), at = `Step ${i + 1}: `;
      if (!(v > 0)) return at + 'add how far or how long.'; if (reps < 1 || reps > 50) return at + 'repeats should be from 1 to 50.'; if (r < 0 || r > 1800) return at + 'rest should be from 0 to 1800 seconds.';
      const size = x.u === 'km' ? { d: Math.round(v * 1000) } : x.u === 'mi' ? { d: Math.round(v * MI) } : x.u === 'm' ? { d: Math.round(v) } : { t: Math.round(v * (x.u === 'min' ? 60 : 1)) };
      if (size.d ? size.d < 50 || size.d > 60000 : size.t < 5 || size.t > 21600) return at + 'that length does not look right.';
      const same = x.was && x.was.z === x.z; out.push({ ...(reps > 1 ? { n: reps, r } : r ? { r } : {}), ...size, z: x.z, label: same ? x.label : zones[x.z] });
    }
    return out;
  };
  const cell = (k, label, html) => `<label>${label}${html}</label>`;
  const draw = () => { $('#e-steps').innerHTML = rows.map((x, i) => `<li><b>Step ${i + 1}</b>${rows.length > 1 ? `<button type="button" class="link" data-cut="${i}" aria-label="Remove step ${i + 1}">Remove</button>` : ''}<div class="stepgrid">${cell('n', 'Repeats', `<input data-k="n" inputmode="numeric" autocomplete="off" value="${esc(x.n)}">`)}${cell('v', 'Amount', `<input data-k="v" inputmode="decimal" autocomplete="off" value="${esc(x.v)}">`)}${cell('u', 'Unit', `<select data-k="u">${options(units.map(u => [u, u]), x.u)}</select>`)}${cell('z', 'Effort', `<select data-k="z">${options(zones, x.z)}</select>`)}${cell('r', 'Rest, s', `<input data-k="r" inputmode="numeric" autocomplete="off" value="${esc(x.r)}">`)}</div></li>`).join('');
    $$('#e-steps [data-cut]').forEach(b => { b.onclick = () => { rows = readRows(); rows.splice(+b.dataset.cut, 1); draw(); upd(); }; }); };
  show(`<form id="f-steps" novalidate><h2 id="dlg-title">Edit session</h2><p class="soft">${date(s.date, { weekday: 'long', day: 'numeric', month: 'long' })}. ${run ? 'Paces fill in from your current targets.' : wet(s) ? 'On the water, go by time, rate and effort.' : 'Splits fill in from your current targets.'}</p><div class="fields">${field('e-title', 'Name', `<input id="e-title" maxlength="60" autocomplete="off" value="${esc(sportWords(s).title)}">`, '', 'full')}</div>
    <ol class="stepedit" id="e-steps"></ol><button type="button" class="link" id="e-add">Add a step</button><p id="e-out" role="status" style="margin-top:12px"></p><div id="e-warn"></div>
    ${tick('e-keep', 'Also save it to my sessions', false)}${mySessions(s.sport).length ? `<details class="more"><summary>My sessions</summary><ul class="plain">${mySessions(s.sport).map(q => `<li>${esc(q.title)} <button type="button" class="link" data-dropown="${esc(q.id)}" aria-label="Delete ${esc(q.title)} from my sessions">Delete</button></li>`).join('')}</ul></details>` : ''}
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save session</button><button type="button" data-act="close">Cancel</button></div></form>`, 'steps', id);
  const upd = () => {
    rows = readRows(); const st = build(); if (typeof st === 'string') { $('#e-out').textContent = ''; $('#e-warn').innerHTML = ''; return; }
    const z = E.sizeSteps(s.sport, st, ctx.fit, ctx.vol), kind = E.kindOf(st, ctx.goal, s.kind === 'long'), size = run ? z.dist / 1000 : z.dur / 60, was = run ? s.dist / 1000 : s.dur / 60, limit = Math.max(E.nextLongest(Math.max(ctx.longest, ...Store.plan.sessions.filter(x => x.sport === s.sport && x.date < s.date && x.date > E.addDays(s.date, -30) && !x.race).map(x => run ? x.dist / 1000 : x.dur / 60)), s.sport), was);
    const hard = x => DEMANDING.includes(x.kind) && !x.skip, near = DEMANDING.includes(kind) && Store.plan.sessions.find(x => x.id !== id && hard(x) && Math.abs(E.diffDays(x.date, s.date)) <= 1);
    $('#e-out').textContent = `${run ? `About ${long(z.dist)}, ` : ''}${mins(z.dur)}. Counts as ${H.lower(KINDS[kind])}.`;
    $('#e-warn').innerHTML = (size > limit + 0.1 ? noteHtml({ level: 'warn', text: `That is a big jump from your longest recent ${run ? 'run' : 'row'}. Up to ${run ? long(limit * 1000) : mins(limit * 60)} is safer.` }) : '') + (near ? noteHtml({ level: 'warn', text: clashText(near, s.date) }) : '');
  };
  draw(); upd(); dlg.oninput = upd;
  $('#e-add').onclick = () => { rows = readRows(); if (rows.length < 15) rows.push({ n: 1, v: '', u: run ? big : 'min', z: run ? 'easy' : 'ut2', r: '', label: run ? 'Easy' : 'Easy' }); draw(); upd(); $(`#e-steps li:last-child [data-k=v]`).focus(); };
  $$('[data-dropown]', dlg).forEach(b => { b.onclick = () => { const was = Store.raw('profile'); Store.set('profile', { ...Store.profile, library: (Store.profile.library || []).filter(q => q.id !== b.dataset.dropown) }); b.closest('li').remove(); toast('Deleted from my sessions', () => Store.set('profile', was)); }; });
  $('#f-steps').onsubmit = e => {
    e.preventDefault(); rows = readRows(); const st = build(), title = val('e-title'); if (typeof st === 'string') return fail(st); if (!title) return fail('Give it a name.');
    const keep = $('#e-keep').checked, list = Store.profile.library || []; if (keep && list.length >= 60) return fail('My sessions is full. Delete one first.');
    const q = { title, steps: st, kind: E.kindOf(st, ctx.goal, s.kind === 'long'), why: 'Your own version of this session.', ...E.sizeSteps(s.sport, st, ctx.fit, ctx.vol) };
    dlg.close(); putSession(id, q, keep ? 'Session changed and saved to your list.' : 'Session changed.', keep ? { profile: { ...Store.profile, library: [...list, { id: newId(), title, sport: s.sport, steps: st }] } } : undefined);
  };
}
/* ---------- own zones ---------- */
const OWN = { run: [['easy', 'Easy and long'], ['subthreshold', 'Sub-threshold'], ['threshold', 'Threshold'], ['interval', 'VO2max intervals'], ['rep', 'Repetitions']], row: [['ut2', 'UT2, steady'], ['ut1', 'UT1, firm'], ['at', 'Threshold'], ['tr', 'VO2max'], ['an', 'Sprint']], hr: [['easy', 'Easy'], ['steady', 'Steady'], ['threshold', 'Threshold'], ['hard', 'Hard']] };
function zonesForm() {
  const z = F.profile.zones || {}, row = F.plan ? E.GOALS[F.plan.goal].sport === 'row' : false, two = (l, f) => l ? l[0] === l[1] ? f(l[0]) : `${f(Math.min(...l))}-${f(Math.max(...l))}` : '';
  const auto = { run: F.look.paces, row: F.look.splits }, hint = (sp, k) => { const v = !(z[sp] && z[sp][k]) && auto[sp] && auto[sp][k]; return v ? two(Array.isArray(v) ? v : [v, v], sp === 'run' ? pace : split) : ''; };
  const block = (sp, title, note, f) => `<details class="wk" ${z[sp] && Object.keys(z[sp]).length || sp === (row ? 'row' : 'run') ? 'open' : ''}><summary><b>${title}</b></summary><p class="soft">${note}</p><div class="fields" style="margin-block:12px">${OWN[sp].map(([k, n]) => field(`z-${sp}-${k}`, n, `<input id="z-${sp}-${k}" autocomplete="off" value="${esc(two(z[sp] && z[sp][k], f))}" placeholder="${esc(sp === 'hr' ? (E.hrRange({ ...F.hp, zones: null }, k) || []).join('-') : hint(sp, k))}">`)).join('')}</div></details>`;
  show(`<form id="f-zones" novalidate><h2 id="dlg-title">Your own zones</h2><p class="soft">From a lab test, or because you know better. Anything left blank stays worked out for you, shown in grey.</p>
    ${block('run', 'Running paces', `Minutes per ${unit()}, one pace or a range, such as 5:30-6:10.`, pace)}${block('row', 'Rowing splits or watts', 'Split per 500 m, such as 2:05-2:12, or watts, such as 160-185.', split)}${block('hr', 'Heart rate', 'Beats a minute, such as 125-140.', v => String(Math.round(v)))}
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save zones</button><button type="button" data-act="close">Cancel</button>${Object.keys(z).length ? '<button type="button" class="quiet push" id="z-clear">Clear all</button>' : ''}</div></form>`, 'zones');
  const read = (sp, k, name) => {
    const raw = val(`z-${sp}-${k}`); if (!raw) return null; const parts = raw.split(/\s*(?:-|\u2013|to)\s*/i).filter(Boolean); if (parts.length > 2) throw `${name}: use one value or a range.`;
    const one = x => sp === 'hr' ? parseFloat(x) : sp === 'row' && /^\d{2,3}(\s*w)?$/i.test(x) && +x.replace(/\D/g, '') >= 40 ? E.wattsToSplit(+x.replace(/\D/g, '')) : repSec(x) / (sp === 'run' && miles() ? MI / 1000 : 1), l = parts.map(one);
    const [lo, hi] = { run: [120, 1200], row: [70, 300], hr: [60, 230] }[sp]; if (!l.every(v => v >= lo && v <= hi)) throw `${name}: that does not look right.`;
    const a = Math.min(...l), b = Math.max(...l); return sp === 'hr' ? [a, b].map(Math.round) : [b, a];   // paces and splits are [slow, fast], like the worked-out ones
  };
  $('#f-zones').onsubmit = e => {
    e.preventDefault(); const out = {}; let bad = '';
    try { for (const sp of ['run', 'row', 'hr']) { let last = null; for (const [k, n] of OWN[sp]) { const v = read(sp, k, n); if (!v) continue; (out[sp] ||= {})[k] = v; if (last && (sp === 'hr' ? v[1] < last[1] : v[1] > last[1])) throw `${n} should be harder than the zone above it.`; last = v; } } } catch (x) { if (typeof x !== 'string') throw x; bad = x; }
    if (bad) return fail(bad);
    const was = Store.raw('profile'), next = { ...Store.profile }; if (Object.keys(out).length) next.zones = out; else delete next.zones;
    dlg.close(); Store.set('profile', next); toast('Zones saved', () => Store.set('profile', was));
  };
  if ($('#z-clear')) $('#z-clear').onclick = () => { const was = Store.raw('profile'), { zones, ...next } = Store.profile; dlg.close(); Store.set('profile', next); toast('Back to worked-out zones', () => Store.set('profile', was)); };
}
function sessionCard(id) {
  const s = F.plan.sessions.find(x => x.id === id); if (!s) return;
  const a = F.m[id], near = a ? [] : F.acts.filter(x => x.date === s.date && linkable(x).some(y => y.id === id));
  const open = canMove(s) && F.plan.date > F.t, moves = s.strength && !s.rest ? E.movesFor(E.GOALS[F.plan.goal].sport, s.date) : null;
  show(`<div class="body"><div class="row soft" style="gap:16px;margin-bottom:8px"><small>${date(s.date, { weekday: 'long', day: 'numeric', month: 'long' })}</small>${tag(s)}</div><h2 id="dlg-title">${esc(s.title)}, ${amount(s)}</h2>${moves ? `<ul class="steps">${moves.map(([n, sets, how]) => `<li><span><b>${n}</b><br><small>${how}</small></span><span>${sets}</span></li>`).join('')}</ul><p class="gloss">Optional. Stop two or three reps before you have to, and rest a minute between sets. New to this, or coming back from injury? Start with one set.</p>` : steps(s)}${gloss(s)}
    ${s.orig && !s.was ? `<p class="soft" style="margin-top:8px">Kept easy around your tune-up race. It was ${esc(H.lower(sportWords(s).orig.title))}.</p>` : ''}${s.was ? `<div class="note warn"><b>Eased</b><span>The plan had ${esc(H.lower(s.was))}. ${s.hold ? 'It comes back once a clinician clears you.' : 'It comes back when your health log improves.'}</span><button data-act="health">Open health log</button></div>` : ''}
    ${a ? `<div class="note ok"><b>Done</b><span>${esc([fmtDist(a.sport, a.dist), hms(a.dur), rate(a), power(a)].filter(Boolean).join(', '))}</span></div>` : ''}
    ${near.map(x => `<div class="note"><span>You logged ${esc(H.lower(actTitle(x)))}, ${actLine(x)}, that day. It is not linked.</span><button data-link="${esc(x.id)}" data-to="${esc(id)}">Link it</button></div>`).join('')}
    ${s.adj ? `<p class="soft" style="margin-top:8px">${s.adj === 'ease' ? 'Shortened' : 'Lengthened a little'} after your weekly check-in.</p>` : ''}<details class="more"><summary>Why this session</summary><p>${esc(s.why)}</p></details>${changeHtml(id, open)}
    ${open ? `<div style="margin-top:12px">${field('s-date', 'Move to', `<input id="s-date" type="date" value="${s.date < F.t ? F.t : s.date}" min="${firstDay(F.plan)}" max="${E.addDays(F.plan.date, -1)}">`)}<div id="s-warn" role="status"></div></div>` : ''}<p class="err" id="err" role="alert"></p>
    <div class="actions">${a ? `<button class="main" data-edit="${esc(a.id)}">Edit activity</button>` : s.date <= F.t && !s.rest ? `<button class="main" data-logsession="${esc(id)}">Log</button>` : ''}${open ? `<button data-move="${esc(id)}">Move</button><button data-skip="${esc(id)}">${s.skip ? 'Restore' : 'Skip'}</button>` : ''}${s.tune && !a && s.date > F.t ? `<button data-untune="${esc(id)}">Remove race</button>` : ''}<button data-act="close" class="quiet push">Close</button></div></div>`);
  if (open) { const warn = () => { const to = val('s-date'), c = to && to !== s.date && clash(id, to); $('#s-warn').innerHTML = c ? noteHtml({ level: 'warn', text: clashText(c, to) }) : ''; }; dlg.oninput = warn; warn(); }
}
function changeSession(id, change) {
  const p = Store.plan; Store.set('plan', { ...p, sessions: p.sessions.map(s => s.id === id ? Object.fromEntries(Object.entries({ ...s, ...change }).filter(([, v]) => v !== undefined)) : s).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0) });
}

/* ---------- training style ---------- */
const STYLES = {
  balanced: { name: 'Balanced', text: 'Mostly easy, with some comfortably hard and some faster work.', label: 'Well studied' },
  polarised: { name: 'Polarised', text: 'Easy days very easy, hard days properly hard.', label: 'Well studied' },
  threshold: { name: 'Threshold', text: 'Often comfortably hard (called threshold), but rarely all\u2011out.', label: 'Some evidence' }
};
const stylePicker = now => `<fieldset class="full"><legend>Training style</legend><div class="styles">${Object.entries(STYLES).map(([k, s]) => `<label><input type="radio" id="style-${k}" name="style" value="${k}" ${k === now ? 'checked' : ''}><span class="opt"><b>${s.name}</b><small>${s.label}</small><span>${s.text}</span></span></label>`).join('')}</div>
  <details class="info"><summary aria-label="What the labels mean"><span class="hint">Studies show similar results on average. Pick the one you'll stick to.</span>${icon('info')}</summary><p class="hint">The labels show how much research exists, not which style works best.</p></details></fieldset>`;
const pickedStyle = () => $('input[name=style]:checked').value;
const weekly = (sport, v) => sport === 'run' ? `${Math.round(miles() ? v * 1000 / MI : v)} ${unit()}` : `${Math.round(v)} min`;
/* Suggest Balanced to anyone still building up. A suggestion only: it never blocks. */
const styleNote = (style, sport, vol) => style === 'balanced' || vol >= (sport === 'run' ? 20 : 120) ? '' : noteHtml({ level: 'warn', text: `Balanced is a gentler start until you have built up to ${weekly(sport, sport === 'run' ? 20 : 120)} a week.` });
/* Hard work already done yesterday or today: the first new session after it is kept easy, so hard days never touch. */
function easeSeam(sessions, kept) {
  const hard = new Set([...kept.filter(s => F.m[s.id] && DEMANDING.includes(s.kind)).map(s => s.date), ...F.acts.filter(a => ['workout', 'long', 'race', 'test'].includes(a.type)).map(a => a.date)]);
  return sessions.map(s => {
    if (s.race || !DEMANDING.includes(s.kind) || !(hard.has(s.date) || hard.has(E.addDays(s.date, -1)))) return s;
    const row = s.sport === 'row', f = s.kind === 'long' ? 0.5 : 0.7, d = row ? 0 : Math.max(3000, Math.round(s.dist * f / 500) * 500), dur = row ? Math.max(1200, Math.round(s.dur * f / 300) * 300) : Math.round(s.dur * d / s.dist * 1.05);
    return { ...s, title: row ? 'UT2 steady row' : 'Easy run', kind: 'easy', why: 'Kept easy because you have just done a demanding session.', steps: [row ? { t: dur, z: 'ut2', label: 'Steady, able to chat' } : { d, z: 'easy', label: 'Easy, able to chat' }], ...(row ? {} : { dist: d }), dur };
  });
}
/* Build a plan from the form's answers. Past weeks, and anything done today, always stay: weeks from another goal are marked with it
   and the new goal starts its own count. With a later start (o.start) nothing is planned between today and then. Sessions the person moved or skipped keep that where the new plan has a match;
   `lost` lists the rest, for the caller to show. */
function makePlan(o, p) {
  const from = firstDay(o);
  let { sessions, weeks } = E.buildPlan({ ...o, today: from }), kept = [], lost = [];
  if (p) {
    const s0 = weeks[0].start, same = p.goal === o.goal, was = x => same || x.goal ? x : { ...x, goal: p.goal }, doneToday = p.sessions.filter(s => s.date === F.t && F.m[s.id]);
    if (doneToday.some(s => s.sport === E.GOALS[o.goal].sport)) sessions = sessions.filter(s => s.date !== F.t);
    kept = p.sessions.filter(s => s.date < F.t || doneToday.includes(s)).map(was);
    weeks = [...p.weeks.filter(w => w.start < s0 && (w.start < E.monday(F.t) || kept.some(s => s.date >= w.start && s.date <= E.addDays(w.start, 6)))).map(was), ...weeks]; let n = 0;
    weeks = weeks.map(w => w.goal ? w : { ...w, n: ++n });
  }
  sessions = easeSeam(sessions, kept);
  if (p) ({ sessions, lost } = keepChanges(sessions, p, o));
  if (p && p.date < from) lost.push({ title: `${E.GOALS[p.goal].name} race day`, date: p.date, race: true, why: 'it is before the new plan starts' });
  const plan = { goal: o.goal, date: o.date, target: o.target, days: o.days, longDay: o.longDay, cross: o.cross, vol: o.vol, style: o.style, ...(o.water && E.GOALS[o.goal].sport === 'row' ? { water: true } : {}), ...(o.peakVol ? { peakVol: o.peakVol } : {}), ...(o.maxLong ? { maxLong: o.maxLong } : {}), ...(o.doubles && o.doubles.length ? { doubles: o.doubles } : {}), created: F.t, ...(from > F.t ? { start: from } : {}), sessions: [...kept, ...sessions], weeks, ...(p && p.checkins ? { checkins: p.checkins } : {}), ...(p && p.strength ? { strength: p.strength } : {}) };
  // tune-up races still to come go back in where they fit the new race date
  let next = plan; if (p) for (const t of p.sessions.filter(s => s.tune && s.date > F.t && !F.m[s.id])) {
    const no = t.sport !== E.GOALS[o.goal].sport ? 'the new goal is in another sport' : E.tuneProblem(next, t.date, t.dist, F.t);
    if (no) lost.push({ title: t.title, date: t.date, race: true, why: H.lower(no.replace(/\.$/, '')) }); else next = E.addTune(next, t.date, t.dist, done);
  }
  return { plan: settled(next), lost };
}
/* A move is kept if the new plan has the same kind of session on the original day and the new day is still free of clashes.
   A skip is kept if that day has a session: the day was the problem, whatever is planned on it. */
function keepChanges(sessions, p, o) {
  const lost = [], future = p.sessions.filter(s => !s.race && !F.m[s.id] && s.date >= F.t && !s.strength && !s.tune && (s.skip || s.from || s.edited)), sport = E.GOALS[o.goal].sport, set = (s, x) => { sessions = sessions.map(y => y === s ? { ...y, ...x } : y); };
  for (const s of future) {
    if (s.edited && !s.skip) {                                             // their own version goes back on the same day, if that day still has a session
      const on = sessions.find(x => x.date === s.date && x.sport === s.sport && !x.race && !x.second === !s.second), hard = x => DEMANDING.includes(x.kind) && !x.skip;
      const bad = E.GOALS[p.goal].sport !== sport ? 'the new goal is in another sport' : !on ? 'the new plan has no session that day' : hard(s) && sessions.some(x => x !== on && hard(x) && Math.abs(E.diffDays(x.date, s.date)) <= 1) ? 'it would sit beside another demanding session' : '';
      if (bad) lost.push({ title: s.title, date: s.date, own: true, why: bad }); else { const { test, adj, ...x } = on; sessions = sessions.map(y => y === on ? { ...x, title: s.title, kind: s.kind, why: s.why, steps: s.steps, dur: s.dur, ...(s.dist !== undefined ? { dist: s.dist } : {}), water: s.water, edited: true } : y); }
      continue;
    }
    if (s.skip) { const on = sessions.find(x => x.date === s.date && !x.race && !x.skip); if (on) set(on, { skip: true }); continue; }
    const match = sessions.find(x => x.date === s.from && x.kind === s.kind && x.sport === s.sport && !x.race && !x.from), hard = x => DEMANDING.includes(x.kind) && !x.skip;
    const bad = !match ? E.GOALS[p.goal].sport !== sport ? 'the new goal is in another sport' : 'the new plan has no match for it' : s.date < firstDay(o) ? 'it is before the new plan starts' : s.date >= o.date ? 'it is now after your race' : hard(match) && sessions.some(x => x !== match && hard(x) && Math.abs(E.diffDays(x.date, s.date)) <= 1) ? 'it would sit beside another demanding session' : '';
    if (bad) lost.push({ title: s.title, date: s.date, why: bad }); else set(match, { date: s.date, from: s.from });
  }
  return { sessions: sessions.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0), lost };
}
/* Save a new plan with a way back, and say plainly what could not be carried over. */
function putPlan({ plan, lost }, msg, extra) {
  const undo = { plan: Store.raw('plan'), ...Object.fromEntries(Object.keys(extra || {}).map(k => [k, Store.raw(k)])) }, back = () => { Store.setMany(undo); toast('Undone. Your plan is as it was.'); };
  Store.setMany({ plan, ...extra }); location.hash = '#home'; toast(msg, back, 20000);
  if (!lost.length) return;
  show(`<div class="body"><h2 id="dlg-title">${esc(msg)}</h2><p style="margin-top:8px">These could not be carried into the new plan.</p><ul class="plain">${lost.map(x => `<li><b>${esc(x.title)}</b>, ${x.race || x.own ? 'on' : 'moved to'} ${date(x.date, { weekday: 'short', day: 'numeric', month: 'short' })}: ${x.why}.</li>`).join('')}</ul><div class="actions"><button class="main" data-act="close">Keep the new plan</button><button id="n-undo">Undo</button></div></div>`);
  $('#n-undo').onclick = () => { dlg.close(); back(); };
}
function styleForm() {
  const p = Store.plan; if (!p || p.date <= F.t) return;
  const now = E.styleOf(p.style), g = E.GOALS[p.goal];
  if (E.diffDays(F.t, p.date) < 7) return show(`<div class="body"><h2 id="dlg-title">Change style</h2><p style="margin-top:8px">Your race is less than a week away. The final week is the same in every style, so there is nothing to change.</p><div class="actions"><button data-act="close">Close</button></div></div>`);
  const w = F.look.week, part = g.sport === 'run' && !w.full, logged = part ? w.from === 'log' : E.weeklyVolume(F.acts, g.sport, F.t, 4), vol = part ? w.km : logged || p.vol || 0, f = F.fit[g.sport], cur = p.weeks.filter(w => w.start <= F.t).pop();
  const make = style => makePlan({ ...p, style, vol, longest: E.longestRecent(F.acts, g.sport, F.t), fit: sizing(g.sport, f) }, p);
  const restart = cur && cur.phase !== 'base' && make(now).plan.weeks.some(w => w.start >= E.monday(F.t) && w.phase === 'base');
  show(`<form id="f-style" novalidate><h2 id="dlg-title">Change style</h2><div class="fields">${stylePicker(now)}</div><div id="y-note" aria-live="polite"></div>
    <h3 style="margin-top:24px">If you change</h3><ul class="plain"><li>Past weeks, logged sessions and anything you have done today stay.</li><li>The rest is rebuilt from ${notYet(p) ? `its start on ${date(p.start)}` : 'today'}, using ${!logged ? 'the amount you set' : part ? 'your log so far' : 'your last four weeks'}: about ${weekly(g.sport, vol)} a week.</li>${restart ? '<li>Training goes back to base work before building up again.</li>' : ''}<li>Future sessions you moved or skipped stay that way where they still fit.</li></ul>
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main" id="y-go">Change style</button><button type="button" data-act="close">Cancel</button></div></form>`, 'style');
  const upd = () => { $('#y-go').disabled = pickedStyle() === now; $('#y-note').innerHTML = styleNote(pickedStyle(), g.sport, vol); };
  dlg.oninput = upd; upd();
  $('#f-style').onsubmit = e => {
    e.preventDefault(); const style = pickedStyle(); if (style === now) return;
    let made; try { made = make(style); } catch (x) { return fail(x.message); }
    dlg.close(); putPlan(made, `Changed to ${STYLES[style].name}`);
  };
}

const EXPIRES = 'Newer results count for more. After 120 days a result no longer counts';
/* Will the long session safely get far enough by race day? If not, what falls short and what would work instead. */
/* A strong athlete's volume may not fit in the days they gave. Say so, with what would help. */
function tooLittle(o) {
  if (!(o.vol > o.g.cap) || !o.date || o.days.length < 2) return '';
  let p; try { p = E.buildPlan({ ...o, today: firstDay(o), fit: sizing(o.g.sport, o.fit) }); } catch (e) { return ''; }
  const w = p.weeks.filter(x => !x.cut && x.phase !== 'taper' && x.phase !== 'race').slice(1); if (!w.length) return '';
  const got = w.reduce((t, x) => t + x.vol, 0) / w.length; if (got >= o.vol * 0.95) return '';
  return noteHtml({ level: 'warn', text: `Your days fit about ${weekly(o.g.sport, got)} a week, less than the ${weekly(o.g.sport, o.vol)} you do now. ${o.days.length < 7 ? 'Add a training day, or a' : 'Add a'} second session under Advanced, to keep it up.` });
}
function shortfall(o) {
  if (!o.date || o.days.length < 2) return '';
  const c = E.longCheck({ ...o, today: firstDay(o), fit: sizing(o.g.sport, o.fit) }); if (!c) return '';
  const run = o.g.sport === 'run', amt = v => run ? long(v * 1000).replace('.0 ', ' ') : `${Math.round(v)} min`;
  if (o.maxLong && o.maxLong < c.need) return `Your own limit of ${amt(o.maxLong)} for the longest ${run ? 'run' : 'row'} is below the ${amt(c.need)} this goal needs. Raise it under Advanced, or choose a shorter goal.`;
  const fixes = [c.later && `a date from ${date(c.later, { day: 'numeric', month: 'long', year: 'numeric' })}`, c.shorter && `the ${H.lower(E.GOALS[c.shorter].name)}`].filter(Boolean);
  return `Your longest ${run ? 'run' : 'row'} can safely reach only ${amt(c.peak)} by then, and this goal needs about ${amt(c.need)}. ${fixes.length ? `Choose ${fixes.join(', or ')}.` : 'Add a training day, or build up first.'}`;
}
function goalForm() {
  const p = Store.plan && Store.plan.date > F.t ? Store.plan : null, g0 = p ? p.goal : F.plan ? F.plan.goal : 'run10k', days = p ? p.days : [1, 3, 5, 6];
  show(`<form id="f-goal" novalidate><h2 id="dlg-title">${p ? 'Change or rebuild your plan' : 'Set a goal'}</h2><p class="soft" id="g-keep">You can change all of this later.</p>${F.profile.ride ? '' : '<p class="soft">For cycling, Tuned tracks progress and does not build a plan. <button type="button" class="link" data-act="ride">Set a cycling goal</button></p>'}<div class="fields">
    <fieldset class="full"><legend>Goal</legend><div class="chips">${Object.entries(E.GOALS).map(([k, g]) => `<label><input type="radio" id="g-${k}" name="goal" value="${k}" ${k === g0 ? 'checked' : ''}><span>${g.name}</span></label>`).join('')}</div></fieldset>
    <fieldset class="full" id="g-where"><legend>Where will you row?</legend><div class="chips">${[['erg', 'Erg'], ['water', 'On the water']].map(([k, t]) => `<label><input type="radio" id="g-${k}" name="where" value="${k}" ${(p && p.water ? 'water' : 'erg') === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div><span class="hint" id="g-where-h"></span></fieldset>
    ${field('g-date', 'Race or test date', `<input id="g-date" type="date" value="${p ? p.date : ''}" min="${E.addDays(F.t, 7)}" max="${E.addDays(F.t, 371)}">`, '<span id="g-weeks"></span>')}
    ${field('g-in', 'Start in how many days?', `<input id="g-in" inputmode="numeric" autocomplete="off" value="${notYet(p) ? E.diffDays(F.t, p.start) : 0}">`, '<span id="g-in-h"></span>')}
    <fieldset class="full"><legend>Days you can train</legend><div class="chips">${WEEK.map((d, i) => `<label><input type="checkbox" id="g-day-${i}" name="day" value="${i}" ${days.includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div></fieldset>
    ${field('g-vol', '<span id="g-vol-l"></span>', '<input id="g-vol" inputmode="decimal" autocomplete="off">', '<span id="g-vol-h"></span>')}
    ${field('g-longest', '<span id="g-lg-l"></span>', '<input id="g-longest" inputmode="decimal" autocomplete="off">', 'Used to keep your long sessions safe')}
    <details class="more full" id="g-more"><summary><span>More options<small id="g-more-now"></small></span></summary><div class="fields">
    <fieldset class="full" id="g-target"><legend>Target time</legend>${hmsFields('g', p && p.target, true)}<span class="hint">Optional. Leave blank to train from current fitness.</span></fieldset>
    ${stylePicker(E.styleOf(p && p.style))}
    ${field('g-long', 'Longest session on', `<select id="g-long">${options(Object.fromEntries(WEEK.map((d, i) => [i, d])), String(p ? p.longDay : 6))}</select>`)}
    ${field('g-cross', 'Swap one easy day for', `<select id="g-cross"></select>`)}
    <fieldset class="full" id="g-bench"><legend>A recent best effort</legend><div class="fields" style="margin:0"><div><select id="g-bd" aria-label="Distance of your recent best effort"></select></div>${hmsFields('g-b', 0, true)}${field('g-bdate', 'Date', `<input id="g-bdate" type="date" max="${F.t}">`, EXPIRES)}</div><span class="hint" id="g-bh"></span></fieldset></div></details>
    <details class="more full" id="g-adv"><summary><span>Advanced<small id="g-adv-now"></small></span></summary><p class="soft">For experienced athletes. Leave blank to let Tuned decide.</p><div class="fields">
    ${field('g-peak', '<span id="g-peak-l"></span>', '<input id="g-peak" inputmode="decimal" autocomplete="off">', 'The plan builds towards this gradually')}
    ${field('g-max', '<span id="g-max-l"></span>', '<input id="g-max" inputmode="decimal" autocomplete="off">', 'The plan never goes past it')}
    <fieldset class="full"><legend>Days with a second, easy session</legend><div class="chips">${WEEK.map((d, i) => `<label><input type="checkbox" id="g-two-${i}" name="two" value="${i}" ${p && (p.doubles || []).includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div><span class="hint">Your longest day keeps one session.</span></fieldset></div></details></div>
    <div id="g-gap" aria-live="polite"></div><div id="g-style" aria-live="polite"></div><div id="g-check" aria-live="polite"></div><p class="err" id="err" role="alert"></p><div class="actions"><button class="main">${p ? 'Rebuild plan' : 'Create plan'}</button><button type="button" data-act="close">Cancel</button></div></form>`, 'goal');
  const key = () => $('input[name=goal]:checked').value; let sport = null, goalNow = g0, agreed = false;
  const wait = () => { const v = val('g-in'); return !v ? 0 : /^\d+$/.test(v) && +v <= 364 ? +v : null; };   // null: not a number of days we can use
  const aimed = ['h', 'm', 's'].map(k => val('g-' + k));                    // the saved goal's target: it means nothing for another distance
  const read = () => {
    const goal = key(), g = E.GOALS[goal], run = g.sport === 'run', k = run && miles() ? MI / 1000 : 1, bt = readHms('g-b'), bd = +val('g-bd');
    const prof = bt ? { ...F.profile, bench: { ...(F.profile.bench || {}), [g.sport]: { dist: bd, dur: bt, date: val('g-bdate') } } } : F.profile;
    const vol = n('g-vol') * k, look = E.outlook({ acts: F.acts, profile: prof, today: F.t, entered: run ? vol : 0 });   // what the plan will show once saved
    const water = !run && $('#g-water').checked;
    return { goal, g, date: val('g-date'), start: E.addDays(F.t, wait() || 0), water, target: !water && readHms('g') || null, days: $$('input[name=day]:checked').map(x => +x.value), longDay: +val('g-long'), cross: val('g-cross'), style: pickedStyle(), vol, longest: n('g-longest') * k, peakVol: n('g-peak') * k || undefined, maxLong: n('g-max') * k || undefined, doubles: $$('input[name=two]:checked').map(x => +x.value), prof, bt, bd, look, fit: look.fit[g.sport] };
  };
  /* The shortfall note replaces the general ones about time and starting mileage, which say less. */
  const check = (o, w, ready) => {
    const lack = w > 0 && ready ? shortfall(o) : '';
    $('#g-check').innerHTML = w > 0 ? (lack ? noteHtml({ level: 'bad', text: lack }) : '') + (ready ? tooLittle(o) : '') + [...(lack ? [] : E.setupNotes(o.goal, w, o.vol)), E.goalCheck(o.goal, o.target, o.look, w)].filter(Boolean).map(noteHtml).join('') + (o.target && o.fit ? `<p class="hint" style="margin-top:8px">${E.gainNote(o.goal, w)}</p>` : '') : '';
    return lack;
  };
  const upd = () => {
    const g = E.GOALS[key()], run = g.sport === 'run', water = !run && $('#g-water').checked;
    $('#g-where').hidden = run; $('#g-target').hidden = water; $('#g-where-h').textContent = water ? 'Sessions go by time, stroke rate and effort, because boat, wind and stream change your speed.' : 'You can switch any single session later.';
    if (goalNow !== key()) {
      const put = v => ['h', 'm', 's'].forEach((k, i) => { $('#g-' + k).value = v[i]; }), now = ['h', 'm', 's'].map(k => val('g-' + k));
      if (p && goalNow === g0 && now.join() === aimed.join()) put(['', '', '']); else if (p && key() === g0 && !now.join('')) put(aimed);
      goalNow = key();
    }
    if (sport !== g.sport) {
      sport = g.sport; const k = run && miles() ? 1000 / MI : 1, wk = E.weeklyRun(F.acts, enteredKm(Store.plan), F.t), part = run && !wk.full, v = (part ? wk.km : E.weeklyVolume(F.acts, sport, F.t, 4)) * k, l = E.longestRecent(F.acts, sport, F.t) * k;
      $('#g-vol-l').textContent = run ? `Current weekly distance, ${unit()}` : 'Current weekly rowing, minutes'; $('#g-lg-l').textContent = run ? `Longest run this month, ${unit()}` : 'Longest row this month, minutes';
      $('#g-vol').value = v ? v.toFixed(0) : ''; $('#g-longest').value = l ? l.toFixed(run ? 1 : 0) : ''; $('#g-vol-h').textContent = v && part && wk.from === 'entered' ? 'What you entered before. It counts until your log covers six weeks.' : v ? (part ? 'From your log so far.' : 'From your last four weeks.') + ' Correct it if the log is incomplete.' : 'A typical recent week. Be honest, not hopeful.';
      $('#g-cross').innerHTML = options({ '': 'Nothing', ...(run ? { bike: 'Cycling', row: 'Rowing', swim: 'Swimming' } : { run: 'Running', bike: 'Cycling', swim: 'Swimming' }) }, p && E.GOALS[p.goal].sport === sport ? p.cross : '');
      const own = p && E.GOALS[p.goal].sport === sport ? p : {}, txt = v => v ? String(+(v * k).toFixed(1)) : ''; $('#g-peak').value = txt(own.peakVol); $('#g-max').value = txt(own.maxLong);
      $('#g-peak-l').textContent = run ? `Biggest week, ${unit()}` : 'Biggest week, minutes'; $('#g-max-l').textContent = run ? `Longest run allowed, ${unit()}` : 'Longest row allowed, minutes';
      $('#g-bd').innerHTML = options(run ? RUN_D : ROW_D, run ? '5000' : '2000');
      const f = F.fit[sport]; $('#g-bh').textContent = f ? `Optional. We already have ${effort(sport, f.from)}${f.floor ? ' from a hard workout' : ''}.` : 'From the last few months. If you have none, leave it blank and train by effort.';
    }
    if (p) $('#g-keep').textContent = 'Past weeks and everything you have done stay in place. The rest is rebuilt from the start you choose, and sessions you moved or skipped stay that way where they still fit.';
    const o = read(), w = o.date ? Math.floor(E.diffDays(o.start, o.date) / 7) : null, gap = wait(), mon = E.addDays(E.monday(F.t), 7), full = d => date(d, { weekday: 'long', day: 'numeric', month: 'long' });
    $('#g-date').min = E.addDays(o.start, 7); $('#g-date').max = E.addDays(o.start, 371);
    $('#g-in-h').textContent = gap === null ? 'Enter a whole number of days, up to 364.' : gap ? `Starts ${full(o.start)}.` : `0 starts today. ${E.diffDays(F.t, mon)} starts next Monday, ${date(mon)}.`;
    const drops = p && gap ? p.sessions.filter(s => s.date >= F.t && s.date < o.start && !s.rest && !s.skip && !F.m[s.id]) : [], race = drops.filter(s => s.race || s.tune);
    $('#g-gap').innerHTML = [drops.length && { level: 'warn', text: `${plural(drops.length, 'session', 'sessions')} in your current plan before ${date(o.start)} will be removed${race.length ? `, including ${race.map(s => `${s.title} on ${date(s.date)}`).join(' and ')}` : ''}.` }, gap > 6 && { level: 'ok', text: 'The plan starts from the weekly amount you enter here, so keep that up until it begins. If you do less, rebuild the plan before you start.' }].filter(Boolean).map(noteHtml).join('');
    $('#g-weeks').textContent = w === null ? `${g.weeks} weeks is ideal: around ${date(E.addDays(o.start, g.weeks * 7))}` : w < 1 ? 'Leave at least a week between the start and your race.' : gap ? `${plural(w, 'week', 'weeks')} of training. ${g.weeks} is ideal.` : `${w} weeks away. ${g.weeks} is ideal.`;
    $('#g-more-now').textContent = [STYLES[o.style].name, o.target && `target ${goalTime(g, o.target)}`].filter(Boolean).join(', ');
    $('#g-adv-now').textContent = [o.peakVol && `peak ${weekly(sport, o.peakVol)}`, o.maxLong && `longest ${weekly(sport, o.maxLong)}`, o.doubles.length && `${plural(o.doubles.length, 'double day', 'double days')}`].filter(Boolean).join(', ');
    check(o, w, val('g-vol') || val('g-longest'));
    agreed = false; $('#f-goal button.main').textContent = p ? 'Rebuild plan' : 'Create plan';
    $('#g-style').innerHTML = val('g-vol') ? styleNote(o.style, g.sport, o.vol) : '';
  };
  dlg.oninput = upd; upd();
  const inMore = m => { $('#g-more').open = true; fail(m); };                // the field at fault may be out of sight
  $('#f-goal').onsubmit = e => {
    e.preventDefault();
    const o = read();
    if (!o.date) return fail('Choose a date for your race or test.');
    if (wait() === null) return fail('Enter the days until you start as a whole number from 0 to 364.');
    if (wait() && E.diffDays(F.t, o.date) >= 7 && E.diffDays(o.start, o.date) < 7) return fail('Your plan needs to start at least a week before your race. Start sooner, or choose a later date.');
    if (p && o.date === p.date && E.diffDays(F.t, o.date) < 7) return fail('It is race week, so there is nothing useful left to rebuild. Rest, keep to the short sessions, or choose a later date.');
    if (!o.water && wrongHms('g')) return inMore('Target time must be more than zero, with no negative numbers. Leave it blank if you have none.');
    if (wrongHms('g-b')) return inMore('Your best effort must be more than zero, with no negative numbers. Leave it blank if you have none.');
    if (wrongNum('g-vol', true) || wrongNum('g-longest', true)) return fail('Your weekly amount and longest session cannot be negative.');
    if (o.target && Checks.tooFast(o.g.sport, o.g.dist, o.target)) return inMore('That target is beyond world-record pace. Check hours, minutes and seconds.');
    if (o.target && Checks.tooSlow(o.g.sport, o.g.dist, o.target)) return inMore(`That target is far too slow for ${o.g.name}: ${rate({ sport: o.g.sport, dist: o.g.dist, dur: o.target })}. Check hours, minutes and seconds.`);
    if (o.bt && Checks.tooFast(o.g.sport, o.bd, o.bt)) return inMore('That best effort is too fast to be right. Check hours, minutes and seconds.');
    if (o.bt && Checks.tooSlow(o.g.sport, o.bd, o.bt)) return inMore('That best effort is too slow to be right. Check hours, minutes and seconds.');
    if (o.bt && !val('g-bdate')) return inMore('Add the date of your best effort.');
    if (o.bt && val('g-bdate') > F.t) return inMore('The date of your best effort is in the future.');
    const adv = m => { $('#g-adv').open = true; fail(m); }, w8 = v => weekly(o.g.sport, v);
    if (wrongNum('g-peak', true) || wrongNum('g-max', true)) return adv('Your own limits cannot be negative.');
    if (o.peakVol && o.peakVol < o.vol) return adv(`Your biggest week should be at least what you do now, ${w8(o.vol)}.`);
    if (o.peakVol && o.peakVol > (o.g.sport === 'run' ? 260 : 1500)) return adv(`${w8(o.peakVol)} a week is more than Tuned can plan safely. Check the number.`);
    if (o.maxLong && o.maxLong < (o.g.sport === 'run' ? 3 : 25)) return adv(`The longest session cannot be shorter than ${w8(o.g.sport === 'run' ? 3 : 25)}.`);
    if (o.maxLong && o.maxLong > (o.g.sport === 'run' ? 50 : 240)) return adv(`The longest session can be up to ${w8(o.g.sport === 'run' ? 50 : 240)}.`);
    if (o.doubles.some(d => !o.days.includes(d))) return adv('Choose second sessions only on days you train.');
    if (!agreed && check(o, Math.floor(E.diffDays(o.start, o.date) / 7), true)) {   // never build it without saying so first
      agreed = true; $('#f-goal button.main').textContent = p ? 'Rebuild anyway' : 'Create anyway';
      return fail('This plan would leave you underprepared. Change the date or goal, or go ahead anyway.');
    }
    let made;
    try { made = makePlan({ ...o, fit: sizing(o.g.sport, o.fit) }, p); } catch (x) { return fail(x.message); }
    dlg.close(); putPlan(made, notYet(made.plan) ? `Your plan is ready and starts on ${date(made.plan.start, DM)}` : 'Your plan is ready', o.bt ? { profile: o.prof } : {});
  };
}
/* Take a suggested time: into the goal form if it is open, otherwise straight into the plan. Sessions stay as they are; only race pace follows. */
function useTarget(sec) {
  const k = $('#f-goal') ? 'g' : $('#f-target') ? 't' : '';
  if (k) {
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); $(`#${k}-h`).value = h || ''; $(`#${k}-m`).value = m; $(`#${k}-s`).value = Math.round(sec % 60 * 10) / 10;
    dlg.oninput({ target: {} }); $(`#${k}-check`).tabIndex = -1; $(`#${k}-check`).focus({ preventScroll: true }); return;
  }
  const p = Store.plan; Store.set('plan', { ...p, target: sec }); toast(`Target changed to ${goalTime(E.GOALS[p.goal], sec)}`, () => Store.set('plan', p));
}
/* Just the target time. Sessions stay as they are; only race pace follows. */
function targetForm() {
  const p = Store.plan; if (!p || p.date < F.t || p.water) return; const g = E.GOALS[p.goal], weeks = trainWeeks(p);
  show(`<form id="f-target" novalidate><h2 id="dlg-title">Target time, ${esc(H.lower(g.name))}</h2><p class="soft">Your sessions stay exactly as they are. Only race ${g.sport === 'row' ? 'split' : 'pace'} changes.</p><div class="fields"><fieldset class="full"><legend>Target time</legend>${hmsFields('t', p.target, true)}<span class="hint">Leave blank to train from current fitness.</span></fieldset></div>
    <div id="t-check" aria-live="polite"></div><p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save target</button><button type="button" data-act="close">Cancel</button></div></form>`, 'target');
  const upd = () => { const c = E.goalCheck(p.goal, readHms('t') || null, F.look, weeks); $('#t-check').innerHTML = c ? noteHtml(c) + (c.unproven ? '' : `<p class="hint" style="margin-top:8px">${E.gainNote(p.goal, weeks)}</p>`) : ''; };
  dlg.oninput = upd; upd();
  $('#f-target').onsubmit = e => {
    e.preventDefault(); const sec = readHms('t') || null;
    if (wrongHms('t')) return fail('Target time must be more than zero, with no negative numbers. Leave it blank if you have none.');
    if (sec && Checks.tooFast(g.sport, g.dist, sec)) return fail('That target is beyond world-record pace. Check hours, minutes and seconds.');
    if (sec && Checks.tooSlow(g.sport, g.dist, sec)) return fail('That target is far too slow for this distance. Check hours, minutes and seconds.');
    dlg.close(); Store.set('plan', { ...Store.plan, target: sec }); toast(sec ? `Target set to ${goalTime(g, sec)}` : 'Target removed', () => Store.set('plan', p));
  };
}
/* A smaller race on the way to the goal */
function tuneForm() {
  const p = Store.plan; if (!p || E.diffDays(F.t, p.date) < 8) return; const g = E.GOALS[p.goal], list = E.TUNES[g.sport], mine = p.sessions.filter(s => s.tune && s.date >= F.t);
  show(`<form id="f-tune" novalidate><h2 id="dlg-title">Add a tune-up race</h2><p class="soft">Practise racing on the way to your ${esc(H.lower(g.name))}. The days around it turn easy, and ${p.water ? 'you find out how your training is going' : 'your result updates your estimate'}.</p><div class="fields">
    <fieldset class="full"><legend>Distance</legend><div class="chips">${list.map(([d, n], i) => `<label><input type="radio" id="u-d-${i}" name="u-dist" value="${d}" ${i ? '' : 'checked'}><span>${n}</span></label>`).join('')}</div></fieldset>
    ${field('u-date', 'Date', `<input id="u-date" type="date" min="${notYet(p) ? p.start : E.addDays(F.t, 1)}" max="${E.addDays(p.date, -7)}">`)}</div>
    <div id="u-out" aria-live="polite" style="margin-top:12px"></div>${mine.length ? `<h3 style="margin-top:20px">In your plan</h3><ul class="plain">${mine.map(s => `<li>${esc(s.title)}, ${date(s.date, DM)}</li>`).join('')}</ul>` : ''}
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Add race</button><button type="button" data-act="close">Cancel</button></div></form>`, 'tune');
  const pick = () => ({ date: val('u-date'), dist: +$('input[name=u-dist]:checked').value });
  const upd = () => {
    const { date: d, dist } = pick(), out = $('#u-out'); if (!d) { out.innerHTML = ''; return; }
    const no = E.tuneProblem(Store.plan, d, dist, F.t); if (no) { out.innerHTML = noteHtml({ level: 'warn', text: no }); return; }
    const after = E.addTune(Store.plan, d, dist, done), eased = after.sessions.filter(s => s.orig && !Store.plan.sessions.some(x => x.id === s.id && x.orig)), t = E.tuneInfo(g.sport, dist);
    const run = g.sport === 'run', longest = Math.max(run ? E.longestRecent(F.acts, 'run', F.t) : 1e9, ...Store.plan.sessions.filter(s => s.sport === 'run' && s.date < d && s.date > E.addDays(d, -30) && !s.race).map(s => s.dist / 1000)), far = run && dist / 1000 > E.nextLongest(longest, 'run');
    out.innerHTML = `<p>${eased.length ? `Easier than planned: ${eased.map(s => `${esc(H.lower(sportWords(s).orig.title))} on ${date(s.date, DM)}`).join(', ')}.` : 'The days around it are easy already.'} Hard training resumes after ${t.after} days.</p>${far ? noteHtml({ level: 'warn', text: `This is further than you will have run by then (about ${long(longest * 1000)}). Choose a shorter race, a later date, or treat it as a gentle long run.` }) : ''}`;
  };
  dlg.oninput = upd;
  $('#f-tune').onsubmit = e => {
    e.preventDefault(); const { date: d, dist } = pick(), was = Store.plan, no = E.tuneProblem(was, d, dist, F.t); if (no) return fail(no);
    dlg.close(); Store.set('plan', settled(E.addTune(was, d, dist, done))); toast(`Tune-up ${E.tuneInfo(g.sport, dist).name} added on ${date(d, DM)}`, () => Store.set('plan', was));
  };
}
/* Hours and minutes, kept as minutes. */
const hmFields = (p, m) => `<div class="hms two">${[['h', 'Hours', Math.floor((m || 0) / 60)], ['m', 'Minutes', (m || 0) % 60]].map(([k, l, v]) => `<label><input id="${p}-${k}" inputmode="numeric" autocomplete="off" value="${m ? v : ''}"><span>${l}</span></label>`).join('')}</div>`;
function rideForm() {
  const g = F.profile.ride || {}, usual = Math.round(E.weeklyVolume(F.acts, 'bike', F.t, 4)), young = F.profile.age && F.profile.age < 18;
  show(`<form id="f-ride" novalidate><h2 id="dlg-title">Cycling goal</h2><p class="soft">Track your riding time beside any running or rowing plan. Your plan does not change.</p><div class="fields">
    <fieldset class="full"><legend>Riding time each week</legend>${hmFields('b', g.week)}<span class="hint">${usual ? `You have averaged ${minsOf(usual)} a week over the last four weeks.` : 'No rides logged in the last four weeks.'} ${young ? 'For ages 5 to 17, the World Health Organization advises an average of 60 minutes of activity a day, all sports together.' : 'The World Health Organization advises adults to do 150 to 300 minutes of moderate activity a week, all sports together.'}</span></fieldset>
    <fieldset class="full"><legend>Longest ride to build up to</legend>${hmFields('bl', g.long)}<span class="hint">Optional. Counts single rides from the day you set it.</span></fieldset>
    ${field('b-by', 'By', `<input id="b-by" type="date" value="${g.by || ''}">`, 'Optional')}</div>
    <div id="b-out" aria-live="polite"></div><p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save goal</button><button type="button" data-act="close">Cancel</button>${g.week ? '<button type="button" class="quiet push" id="b-del">Remove goal</button>' : ''}</div></form>`, 'ride');
  const read = p => Math.round(n(p + '-h') * 60 + n(p + '-m')), wrong = p => ['h', 'm'].some(k => wrongNum(`${p}-${k}`, true)) || ['h', 'm'].some(k => val(`${p}-${k}`)) && !read(p);
  const upd = () => {
    const w = read('b'); $('#b-out').innerHTML = w >= 10 && w !== g.week && E.rideJump(w, usual) ? noteHtml({ level: 'warn', text: `That is well above ${usual ? 'what you ride now' : 'the riding in your log'}. If you are new to it, start lower and raise it as it gets comfortable. The World Health Organization advises building up gradually, and we found no study that sets a safe rate for cyclists.` }) : '';
  };
  dlg.oninput = upd; upd();
  const put = (ride, msg) => { const was = Store.raw('profile'), { ride: old, ...rest } = Store.profile; dlg.close(); Store.set('profile', ride ? { ...rest, ride } : rest); toast(msg, () => Store.set('profile', was)); };
  if ($('#b-del')) $('#b-del').onclick = () => put(null, 'Cycling goal removed. Your rides are still in your log.');
  $('#f-ride').onsubmit = e => {
    e.preventDefault(); const week = read('b'), far = read('bl'), by = val('b-by');
    if (wrong('b') || !week) return fail('Enter how long you want to ride each week.');
    if (week < 10 || week > 2400) return fail('Weekly riding time should be between 10 minutes and 40 hours.');
    if (wrong('bl')) return fail('The longest ride must be more than zero. Leave it blank if you have none.');
    if (far && (far < 10 || far > 1440)) return fail('The longest ride should be between 10 minutes and 24 hours.');
    if (by && !far) return fail('Add the longest ride you want to reach by that date, or clear the date.');
    if (by && by !== g.by && by <= F.t) return fail('Choose a date from tomorrow.');
    put({ week, since: week === g.week ? g.since : F.t, ...(far ? { long: far, longSince: g.long ? g.longSince || g.since : F.t, ...(by ? { by } : {}) } : {}) }, 'Cycling goal saved');
  };
}
function strengthForm() {
  const p = Store.plan; if (!p) return; const now = p.strength || 0, run = E.GOALS[p.goal].sport === 'run';
  show(`<form id="f-str" novalidate><h2 id="dlg-title">Strength sessions</h2><p class="soft">About 25 minutes at home, made for ${run ? 'runners' : 'rowers'}. They are optional, and never fall the day before a hard or long session.</p><div class="fields">
    <fieldset class="full"><legend>Each week</legend><div class="chips">${['None', 'One', 'Two'].map((n, i) => `<label><input type="radio" id="x-${i}" name="str" value="${i}" ${i === now ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div><span class="hint">Some weeks may have fewer, when no day suits.</span></fieldset></div>
    <div class="actions"><button class="main">Save</button><button type="button" data-act="close">Cancel</button></div></form>`, 'strength');
  $('#f-str').onsubmit = e => {
    e.preventDefault(); const was = Store.plan, n = +$('input[name=str]:checked').value, next = E.placeStrength({ ...was, strength: n }, F.t, done), added = next.sessions.filter(s => s.strength && s.date >= F.t).length;
    dlg.close(); Store.set('plan', next); toast(n ? added ? `Strength added to your plan, ${plural(added, 'session', 'sessions')}` : 'No day suits strength with your current training days. Add a day and it will appear.' : 'Strength removed', () => Store.set('plan', was));
  };
}
function profileForm() {
  const p = F.profile, b = (p.bench && p.bench.run) || {}, w = (p.bench && p.bench.row) || {};
  show(`<form id="f-prof" novalidate><h2 id="dlg-title">Profile</h2>${Account.on && !Store.isSample ? `<ul class="nav-list acct"><li><button type="button" data-act="account"><span><b>${Account.email ? 'Your account' : 'Use Tuned on all your devices'}</b><small>${Account.email ? `${esc(Account.email)}. ${esc(Store.status)}` : 'Sign in or create a free account'}</small></span>${icon('next', 1)}</button></li></ul>` : ''}<p class="soft">Heart-rate zones use these. Everything is optional.</p><div class="fields">
    ${field('p-units', 'Running and cycling units', `<select id="p-units">${options({ km: 'Kilometres', mi: 'Miles' }, p.units || 'km')}</select>`)}
    ${field('p-age', 'Age', `<input id="p-age" inputmode="numeric" autocomplete="off" value="${p.age || ''}">`, 'Estimates maximum heart rate')}
    ${field('p-max', 'Maximum heart rate', `<input id="p-max" inputmode="numeric" autocomplete="off" value="${p.maxHr || ''}">`, 'Better than an estimate, if you have measured it')}
    ${field('p-rest', 'Resting heart rate', `<input id="p-rest" inputmode="numeric" autocomplete="off" value="${p.restHr || ''}">`, 'Taken on waking')}
    <fieldset class="full"><legend>Recent running result</legend><div class="fields" style="margin:0"><select id="p-rd" aria-label="Running distance">${options(RUN_D, String(b.dist || 5000))}</select>${hmsFields('p-r', b.dur, true)}${field('p-rdate', 'Date', `<input id="p-rdate" type="date" max="${F.t}" value="${b.date || ''}">`, EXPIRES)}</div></fieldset>
    <fieldset class="full"><legend>Recent rowing result</legend><div class="fields" style="margin:0"><select id="p-wd" aria-label="Rowing distance">${options(ROW_D, String(w.dist || 2000))}</select>${hmsFields('p-w', w.dur, true)}${field('p-wdate', 'Date', `<input id="p-wdate" type="date" max="${F.t}" value="${w.date || ''}">`, EXPIRES)}</div></fieldset></div>
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save profile</button><button type="button" data-act="close">Cancel</button>${Store.isSample ? '' : '<button type="button" class="quiet push" data-act="sample">View sample data</button>'}</div>${Store.isSample ? '' : '<button type="button" class="link" data-act="zones">Set your own zones</button> '}<button type="button" class="link" data-act="retour">Take the tour again</button></form>`, 'profile');
  $('#f-prof').onsubmit = e => {
    e.preventDefault();
    const age = Math.round(n('p-age')), mx = Math.round(n('p-max')), rs = Math.round(n('p-rest')), rt = readHms('p-r'), wt = readHms('p-w'), rd = +val('p-rd'), wd = +val('p-wd'), rday = val('p-rdate'), wday = val('p-wdate');
    for (const [id, name] of [['p-age', 'Age'], ['p-max', 'Maximum heart rate'], ['p-rest', 'Resting heart rate']]) if (wrongNum(id)) return fail(`${name} must be more than zero. Leave it blank if you do not know it.`);
    if (wrongHms('p-r') || wrongHms('p-w')) return fail('Results must be more than zero, with no negative numbers. Leave them blank if you have none.');
    if (age && (age < 10 || age > 100)) return fail('Age should be between 10 and 100.');
    if (mx && (mx < 120 || mx > 230)) return fail('Maximum heart rate should be between 120 and 230.');
    if (rs && (rs < 28 || rs > 110)) return fail('Resting heart rate should be between 28 and 110.');
    if (rt && Checks.tooFast('run', rd, rt) || wt && Checks.tooFast('row', wd, wt)) return fail('One of those results is too fast to be right. Check hours, minutes and seconds.');
    if (rt && Checks.tooSlow('run', rd, rt) || wt && Checks.tooSlow('row', wd, wt)) return fail('One of those results is too slow to be right. Check hours, minutes and seconds.');
    if (rt && !rday || wt && !wday) return fail(`Add the date of your ${rt && !rday ? 'running' : 'rowing'} result.`);
    if (rt && rday > F.t || wt && wday > F.t) return fail('A result cannot be dated in the future.');
    const out = { ...p, units: val('p-units') }, set = (k, v) => { if (v) out[k] = v; else delete out[k]; };
    set('age', age); set('maxHr', mx); set('restHr', rs);
    const keep = (o, d, t, date) => ({ dist: d, dur: o.dist === d && Math.abs((o.dur || 0) - t) < 0.06 ? o.dur : t, date });
    out.bench = {}; if (rt) out.bench.run = keep(b, rd, rt, rday); if (wt) out.bench.row = keep(w, wd, wt, wday);
    dlg.close(); Store.set('profile', out); toast('Profile saved');
  };
}

/* ---------- files ---------- */
const FREE_ROUTES = [                                                      // Strava's full archive is for years of history; stravaForm handles the regular top-up
  ['Apple Watch and Apple Fitness', ['On your iPhone, open the <b>Health</b> app and tap your picture, top right.', 'Tap <b>Export All Health Data</b>. It can take a few minutes.', 'Choose <b>Save to Files</b>, then pick <b>export.zip</b> below.'], 'Every workout in the Fitness app is included. The file is read on your device, and only workouts, average resting heart rate and age are kept.'],
  ['Strava, full history', ['On strava.com in a browser, go to <b>Settings</b>, then <b>My Account</b>.', 'Under <b>Download or Delete Your Account</b>, choose <b>Get Started</b>, then <b>Request Your Archive</b>. Do not press the delete button.', 'Strava emails you a zip. Pick it below, no need to open it.'], 'Only worth it once, for years of history. For regular updates use <b>Sync from Strava</b> on the Log page.'],
  ['Garmin, Coros, Polar, Suunto and others', ['Open a workout on the watch maker\'s website.', 'Export it as <b>TCX</b> or <b>GPX</b>. TCX is best.', 'Pick one or more files below.'], '']
];
/* Anything imported now would land in the sample and vanish, so importing waits until the person is back in their own log. */
function blocked(text) {
  if (!Store.isSample) return false;
  show(`<div class="body"><h2 id="dlg-title">Exit the sample first</h2><p style="margin-top:8px">You are looking at sample data, and nothing added to it is saved. Exit the sample to go back to your own log, then import.</p>${text ? '<p style="margin-top:8px">The workout your iPhone sent is waiting. It will be added when you exit.</p>' : ''}
    <div class="actions"><button class="main" data-act="endsample">Exit sample</button><button data-act="close">Cancel</button></div></div>`);
  return true;
}
function importForm() {
  if (blocked()) return;
  show(`<div class="body"><h2 id="dlg-title">Import workouts</h2><p class="soft">Import again whenever you like. Workouts you already have are skipped.</p>
    ${FREE_ROUTES.map(([t, st, note], i) => `<details class="wk" ${i ? '' : 'open'}><summary><b>${t}</b></summary><ol class="how">${st.map(x => `<li>${x}</li>`).join('')}</ol>${note ? `<p class="soft" style="margin-bottom:14px">${note}</p>` : ''}${i ? '' : '<p style="margin-bottom:14px"><button data-act="shortcut">Add new workouts automatically</button></p>'}</details>`).join('')}
    <div style="margin-top:16px">${field('i-since', 'How far back', `<select id="i-since">${options([['365', 'Last 12 months'], ['120', 'Last 4 months'], ['30', 'Last month'], ['36500', 'Everything']], '365')}</select>`)}</div>
    <p id="i-out" class="soft" role="status" style="margin-top:14px"></p>
    <div class="actions"><button class="main" data-act="pick">Choose files</button><button data-act="close">Cancel</button></div></div>`);
}
/* Put activities into `add`, skipping ones already logged or older than `since`. */
function mergeNew(list, since, add) {
  const byDay = {}, out = { count: 0, dup: 0, old: 0, fast: 0, high: 0, ids: [] }, top = E.maxHr(Store.profile);
  const file = x => new Set([x.date, x.src ? x.src.date : x.date]).forEach(d => (byDay[d] ||= []).push(x));
  const logged = Store.acts.map(x => add['a-' + x.id] || x), waiting = Object.keys(add).filter(k => k.startsWith('a-') && !logged.includes(add[k])).map(k => add[k]);
  [...logged, ...waiting].forEach(file);
  for (const a of list) {
    if (a.date > F.t) continue;
    if (Checks.tooFast(a.sport, a.dist, a.dur) || a.dist < 0) { out.fast++; continue; }
    if (a.hr && (a.hr < 40 || a.hr > 230)) delete a.hr;                    // a sensor fault, not a reason to lose the workout
    if (a.date < since) { out.old++; continue; }
    const near = [-1, 0, 1].flatMap(i => byDay[E.addDays(a.date, i)] || []), same = near.find(x => Importers.isDuplicate(a, x));
    if (same) {                                                           // keep the first copy, but fill gaps such as heart rate
      out.dup++; const more = {}; if (a.hr && !same.hr) more.hr = a.hr; if (a.start && !same.start && !(same.src && same.src.start)) more.start = a.start; if (a.dist && !same.dist) more.dist = a.dist;
      if (Object.keys(more).length) add['a-' + same.id] = { ...(add['a-' + same.id] || same), ...more };
      continue;
    }
    const id = newId(), rec = { id, at: Date.now(), type: a.sport === 'run' && a.dist >= 16000 ? 'long' : 'easy', review: true, ...a };
    add['a-' + id] = rec; file(rec); out.count++; out.ids.push(id); if (top && a.hr > top) out.high++;
  }
  return out;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fastText = n => `${plural(n, 'was', 'were')} left out as impossible, being faster than world-record pace`;
const highText = n => n ? ` ${plural(n, 'has', 'have')} an average heart rate above your maximum, so check ${n === 1 ? 'it' : 'them'}.` : '';
/* Imports arrive as Easy or Long and marked for review. Here each gets its real type. Nothing suggested counts until it is saved,
   and until then an import is left out of the person's usual easy pace. */
const waiting = () => F.acts.filter(a => a.review);
function reviewForm(only) {
  const all = waiting().filter(a => !only || only.includes(a.id)); if (!all.length) return;
  const known = { ...F.easy }; for (const s of ['run', 'row']) if (!known[s]) { const l = all.filter(a => a.sport === s && a.dist >= 1500).map(a => a.dur / a.dist * (s === 'run' ? 1000 : 500)).sort((x, y) => x - y); if (l.length > 3) known[s] = l[l.length >> 1]; }
  const guess = new Map(all.map(a => [a.id, E.guessType(a, known[a.sport])])), odd = all.filter(a => guess.get(a.id) !== a.type), rest = all.filter(a => !odd.includes(a)), seen = rest.slice(0, 100);
  const row = a => { const g = guess.get(a.id), name = a.notes || cap(NOUN[a.sport] || 'session'); return `<li class="rev"><span><b>${esc(name.slice(0, 60))}</b><small>${[date(a.date, DM), actKey(a), rate(a)].filter(Boolean).map(esc).join(', ')}${g !== a.type ? `. Looks like a ${g === 'test' ? 'time trial' : g}` : ''}</small></span><select id="v-${esc(a.id)}" aria-label="Type of ${esc(name.slice(0, 60))}, ${date(a.date)}">${options(TYPES, g)}</select></li>`; };
  show(`<form id="f-review" novalidate><h2 id="dlg-title">${all.length === 1 ? 'What was this?' : `Check ${all.length} imported activities`}</h2><p class="soft">Races and time trials set your targets, so check those first. Only mark one if the whole activity was all-out.</p>
    ${odd.length ? `<h3 style="margin-top:20px">Worth a look</h3><ul class="list">${odd.map(row).join('')}</ul>` : ''}${rest.length ? `<details class="more" ${odd.length ? '' : 'open'}><summary>${odd.length ? 'Everything else' : 'All look easy or long'}, ${rest.length}</summary><ul class="list">${seen.map(row).join('')}</ul>${rest.length > seen.length ? `<p class="soft">${rest.length - seen.length} older ones keep the type shown in your log.</p>` : ''}</details>` : ''}
    <div class="actions"><button class="main">Save types</button><button type="button" data-act="close">Later</button></div></form>`, 'review', only);
  $('#f-review').onsubmit = e => {
    e.preventDefault(); const change = {}, undo = {};
    for (const a of all) {
      const now = Store.acts.find(x => x.id === a.id); if (!now) continue;
      const { review, ...rec } = now, type = val('v-' + a.id) || now.type; rec.type = type;
      if (type !== now.type && !['easy', 'long'].includes(type) && !now.rpe) { rec.rpe = TYPE_RPE[type]; rec.src = now.src || { sport: now.sport, date: now.date, dist: now.dist || 0, dur: now.dur, ...(now.start ? { start: now.start } : {}) }; }
      undo['a-' + a.id] = now; change['a-' + a.id] = rec;
    }
    dlg.close(); Store.setMany(change); toast(Object.values(change).some(a => a.type === 'race' || a.type === 'test') ? 'Saved. Your targets now use those results.' : 'Types saved', () => Store.setMany(undo));
  };
}
/* Strava charges for its API, so this reads the list a person copies from their own activities page. */
function stravaForm() {
  if (blocked()) return;
  const newest = F.acts[0];
  show(`<form id="f-strava" novalidate><h2 id="dlg-title">Sync from Strava</h2><p class="soft">Free, and quickest on a computer. Only new activities are added.</p>
    <ol class="how" style="margin-top:14px"><li>Open <a href="https://www.strava.com/athlete/training" target="_blank" rel="noopener">your Strava activities</a>.${newest ? ` Your log runs to ${date(newest.date)}, so the first page is usually enough.` : ' Repeat for each page of older ones.'}</li><li>Select the whole page and copy it: Ctrl+A then Ctrl+C, or Cmd+A then Cmd+C on a Mac.</li><li>Come back and paste it here.</li></ol>
    ${field('v-text', 'Paste here', '<textarea id="v-text" rows="4" spellcheck="false" autocomplete="off"></textarea>')}
    <div id="v-out" role="status" style="margin-top:12px"></div><p class="err" id="err" role="alert"></p>
    <div class="actions"><button class="main" id="v-add" disabled>Add activities</button><button type="button" data-act="close">Cancel</button><button type="button" class="quiet push" data-act="import">Import a file instead</button></div></form>`, 'strava');
  let add = {}, found = { count: 0 };
  const upd = () => {
    const text = val('v-text'), list = text ? Importers.parseStravaPage(text, F.t, !/^en-US/i.test(navigator.language)) : [];
    add = {}; found = mergeNew(list, '2000-01-01', add); const fresh = Object.values(add).filter(x => !Store.acts.some(y => y.id === x.id));
    $('#v-add').disabled = !found.count; $('#v-add').textContent = found.count ? `Add ${found.count} ${found.count === 1 ? 'activity' : 'activities'}` : 'Add activities';
    $('#v-out').innerHTML = !text ? '' : !list.length ? '<p>No activities found in that text. Copy the whole My Activities page, with Strava set to English.</p>'
      : `<p><b>${found.count} new</b>${found.dup ? `, ${found.dup} already in your log` : ''}</p>${found.fast ? `<p>${fastText(found.fast)}.</p>` : ''}<ul class="list" style="max-height:260px;overflow:auto">${fresh.slice(0, 50).map(a => `<li style="padding:8px 0" class="row between"><span>${dot(a.sport)}${esc(a.notes || SPORTS[a.sport])}<small class="soft" style="display:block">${SPORTS[a.sport]}, ${date(a.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</small></span><span class="num">${[fmtDist(a.sport, a.dist), hms(a.dur)].filter(Boolean).join(', ')}</span></li>`).join('')}</ul>${fresh.length > 50 ? `<p class="soft">and ${fresh.length - 50} more</p>` : ''}`;
  };
  dlg.oninput = upd; $('#v-text').focus();
  $('#f-strava').onsubmit = e => { e.preventDefault(); if (!found.count || blocked()) return; dlg.close(); const left = linkNew(add, found.ids); Store.setMany(add); toast(`${found.count} ${found.count === 1 ? 'activity' : 'activities'} added from Strava.${left}`); reviewForm(found.ids); };
}
/* A backup is checked in full, then shown against what is here now. Nothing changes until the person agrees. */
function restoreForm(name, { docs, fast }) {
  Store.refresh();
  const has = id => Store.raw(id) !== null, ids = Object.keys(docs), of = k => ids.filter(id => id.startsWith(k)), mine = Store.acts.length;
  const race = p => `${E.GOALS[p.goal].name} on ${date(p.date, { day: 'numeric', month: 'short', year: 'numeric' })}`, now = Store.plan;
  const one = (id, label, text) => `<li><b>${label}</b><br>${!docs[id] ? (has(id) ? 'Not in this backup, so yours stays.' : 'Not in this backup.') : text}</li>`;
  const many = (k, label, stay) => { const all = of(k), over = all.filter(has).length, fresh = all.length - over; return `<li><b>${label}: ${all.length} in this backup</b><br>${[over && `${over} ${over === 1 ? 'replaces the same one' : 'replace the same ones'} here`, fresh && `${fresh} added`, stay && `${stay} not in the backup ${stay === 1 ? 'stays' : 'stay'}`].filter(Boolean).join(', ') || 'Nothing changes'}.</li>`; };
  const left = (k, n) => n - of(k).filter(id => has(id) && !Store.damaged.some(d => d.id === id)).length;
  show(`<div class="body"><h2 id="dlg-title">Restore this backup?</h2><p class="soft">${esc(name)}</p><ul class="plain" id="r-list">
    ${one('plan', 'Plan', docs.plan && (has('plan') ? `Replaces ${now ? `your ${race(now)}` : 'your damaged plan'} with ${race(docs.plan)}.` : `Adds ${race(docs.plan)}.`))}
    ${one('profile', 'Profile', has('profile') ? 'Replaces your profile.' : 'Adds the saved profile.')}
    ${many('a-', 'Activities', left('a-', mine))}${of('h-').length ? many('h-', 'Health entries', left('h-', Store.health.length)) : ''}</ul>
    ${fast.length ? noteHtml({ level: 'warn', text: `${plural(fast.length, 'activity', 'activities')} will be left out as impossible, being faster than world-record pace: ${fast.slice(0, 3).join(', ')}${fast.length > 3 ? ` and ${fast.length - 3} more` : ''}.` }) : ''}
    <div class="actions"><button class="main" id="r-go">Restore</button><button data-act="close">Cancel</button></div></div>`);
  $('#r-go').onclick = () => {
    if (blocked()) return;
    Store.refresh(); const undo = {}; ids.forEach(id => { undo[id] = Store.raw(id); });
    dlg.close(); Store.setMany(docs);
    toast(`Backup restored, with ${plural(of('a-').length, 'activity', 'activities')}.`, () => { Store.setMany(undo); toast('Restore undone. Everything is as it was.'); }, 30000);
  };
}
async function importFiles(files) {
  if (blocked()) return;
  const saved = files.filter(f => /\.json$/i.test(f.name));
  if (saved.length) {
    const no = m => { if (!$('#i-out')) importForm(); $('#i-out').innerHTML = noteHtml({ level: 'bad', text: m }); $('#i-out').scrollIntoView({ block: 'nearest' }); };
    if (files.length > 1) return no('Choose a backup on its own, so you can check what it replaces. Nothing was imported.');
    let got; try { got = Checks.backup(await saved[0].text()); } catch (e) { return no(`${saved[0].name} was not restored, and nothing has changed. ${e.message}`); }
    return restoreForm(saved[0].name, got);
  }
  const since = E.addDays(F.t, -(+val('i-since') || 365)), add = {}, bad = [], ids = []; let count = 0, dup = 0, old = 0, fast = 0, high = 0, prof = null;
  const say = m => { const o = $('#i-out'); if (o) o.textContent = m; };
  for (const f of files) {
    try {
      say(`Reading ${f.name}`);
      let list, last = -1;
      const progress = p => { const n = Math.round(p * 100); if (n !== last) { last = n; say(`Reading ${f.name}, ${n}%`); } };
      if (/\.(zip|xml)$/i.test(f.name)) {
        const r = await (/zip$/i.test(f.name) ? Importers.parseZip : Importers.parseApple)(f, progress); list = r.list;
        if ((r.age >= 10 && r.age <= 100 && !Store.profile.age) || (r.restHr && !Store.profile.restHr)) prof = { ...Store.profile, ...(r.age >= 10 && r.age <= 100 && !Store.profile.age ? { age: r.age } : {}), ...(r.restHr && !Store.profile.restHr ? { restHr: r.restHr } : {}) };
      } else list = Importers.parseFile(f.name, await f.text());
      const m = mergeNew(list, since, add); count += m.count; ids.push(...m.ids); dup += m.dup; old += m.old; fast += m.fast; high += m.high;
    } catch (e) { bad.push(f.name); }
  }
  if (blocked()) return;                                                   // the sample was opened while a long file was being read
  if (prof && !Store.damaged.some(d => d.id === 'profile')) add.profile = prof;
  const left = linkNew(add, ids);
  if (Object.keys(add).length) Store.setMany(add);
  const msg = [`${count} ${count === 1 ? 'activity' : 'activities'} imported`, dup && `${dup} already in your log`, old && `${old} older ones left out`, fast && fastText(fast), bad.length && `could not read ${bad.join(', ')}`].filter(Boolean).join('; ') + '.' + highText(high);
  if (bad.length && $('#i-out')) return say(msg + ' Check the file is one of the types above.');
  if (dlg.open) dlg.close();
  toast(msg + left); if (ids.length) reviewForm(ids);
}
/* Save a generated file: through the host when it is a Claude artifact, otherwise as an ordinary download. */
async function saveFile(filename, data, mime, done) {
  if (Store.hosted) {
    try { const d = await window.claude.use('downloads'); if (!d) throw 0; await d.save({ filename, data }); toast(done); } catch (e) { toast(e && e.code === 'declined' ? 'Not saved' : 'This view cannot save files. Try opening the page in a browser.'); }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: mime })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
/* All-day events, so the plan shows on iPhone, Apple Watch, Google Calendar and Outlook. */
function calendar() {
  const plain = h => { const d = document.createElement('div'); d.innerHTML = h.replace(/<br>/g, ', ').replace(/<\/span><span>/g, ': '); return [...d.querySelectorAll('li')].map(l => l.textContent.trim()).join('\n'); };
  const t = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n'), ymd = d => d.replace(/-/g, ''), stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const fold = l => { const out = []; let cur = '', n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { out.push(cur); cur = ' '; n = 1; } cur += c; n += b; } out.push(cur); return out.join('\r\n'); };
  const held = H.levels(F.health, F.t, F.t).hold, ev = F.plan.sessions.filter(s => !(s.race && held[s.sport]) && s.date >= F.t && !s.skip && !s.rest && !F.m[s.id]).flatMap(s => ['BEGIN:VEVENT', `UID:${s.id}@lane-one`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(s.date)}`, `DTEND;VALUE=DATE:${ymd(E.addDays(s.date, 1))}`, `SUMMARY:${t(`${s.title}, ${amount(s)}`)}`, `DESCRIPTION:${t(plain(steps(s)) + '\n' + s.why)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT']);
  saveFile('tuned-plan.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tuned//Training plan//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Training plan', ...ev, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n', 'text/calendar', 'Open the file to add your plan. Put it in its own calendar, so it is easy to replace later.');
}

/* ---------- health log ---------- */
const LIGHT = ['Fine to train', 'Ease off', 'Stop and recover'], LCLASS = ['ok', 'warn', 'bad'];
const painOf = c => Math.max(c.during || 0, c.morning || 0);
function painChart(r) {
  const c = [...(r.checks || [])].sort((a, b) => a.date < b.date ? -1 : 1).slice(-28); if (!c.length) return '';
  const last = c[c.length - 1], p = painOf(last), p0 = painOf(c[0]);
  const key = `<div class="key"><b>${p} <span class="soft">of 10</span></b><span>Worst pain, ${last.date === F.t ? 'today' : date(last.date)}${c.length > 1 ? `. ${p < p0 ? `Down from ${p0}` : p > p0 ? `Up from ${p0}` : 'No change'} since ${date(c[0].date)}` : ''}</span></div>`;
  if (c.length < 2) return key;
  return `${key}<div class="pain" role="img" aria-label="Worst pain from ${p0} to ${p} out of 10 over ${c.length} check-ins">${c.map(k => `<span data-tip="${esc(`${date(k.date)}\nDuring ${k.during}, next morning ${k.morning}`)}"><i style="height:${Math.max(painOf(k) * 10, 3)}%"></i></span>`).join('')}</div>`;
}
const DOING = { run: 'running', row: 'rowing', bike: 'cycling', swim: 'swimming', other: 'other sports' };
const either = (l, w) => l.length > 1 ? `${l.slice(0, -1).join(', ')} ${w} ${l[l.length - 1]}` : l[0];
/* Only what is true of each place. See Store.place. */
const KEPT = {
  account: 'Your health entries, like the rest of your log, are saved in a private area of this page that only your Claude account can open. Other visitors and the owner of this page cannot see them. A copy also stays in this browser, so anyone who uses this browser could see it.',
  cloud: 'Your health entries, like the rest of your log, are saved in your Tuned account and in this browser. Other users cannot see them. Whoever runs this site could, and so could anyone who uses this browser while you are signed in.',
  cloudwait: 'Your health entries, like the rest of your log, are saved in this browser, and the latest changes are not in your Tuned account yet. They are sent when Tuned can sync. Whoever runs this site can see what is in your account, and anyone who uses this browser could see them.',
  browser: 'Your health entries, like the rest of your log, are saved only in this browser, on this device. Other visitors and whoever runs this page cannot see them, but anyone who uses this browser could. Clearing browser data or changing device loses them, so use Back up under Log, More.',
  checking: 'Your health entries, like the rest of your log, are saved in this browser first. Tuned has not yet confirmed that it can also save them to your private area on Claude. Until it does, this browser holds the only copy, and anyone who uses it could see them.',
  none: 'This browser is blocking storage, so your entries are not saved and will be lost when you close the page.',
  sample: 'This is sample data. Nothing you enter here is saved.'
};
function viewHealth() {
  const { t, plan } = F, order = Object.keys(SPORTS).sort((a, b) => plan ? (b === E.GOALS[plan.goal].sport) - (a === E.GOALS[plan.goal].sport) : 0);
  const now = F.health.filter(r => H.isActive(r, t)), cond = now.filter(r => r.kind === 'condition'), past = F.health.filter(r => !H.isActive(r, t)).sort((a, b) => a.start < b.start ? 1 : -1);
  const temp = now.filter(r => r.kind !== 'condition').map(r => ({ r, g: H.guidance(r, t) })).sort((a, b) => b.g.level - a.g.level);
  const { lv, temp: brief, back: steps1 } = H.levels(F.health, t, t), at = l => order.filter(s => lv[s] === l), stop = at(2), easy = at(1), named = l => l.length > 1 && l.length < order.length ? l.filter(s => s !== 'other') : l, top = stop.length ? 2 : easy.length ? 1 : 0;
  const no = named(stop), slow = named(easy);                               // the list below always shows every sport, "other" included
  const title = stop.length === order.length ? 'Rest today' : no.length ? (no.length < 3 ? `No ${either(no.map(s => DOING[s]), 'or')} today` : 'Some sports are off today') : easy.length === order.length ? 'Keep it easy today' : slow.length ? (slow.length < 3 ? `Keep ${either(slow.map(s => DOING[s]), 'and')} easy today` : 'Keep some sports easy today') : 'Clear to train';
  const wait = cond.some(r => H.guidance(r, t).level), back = H.returning(F.health, t), ill = !temp.length && easy.some(s => brief[s] && !steps1[s]);
  const why = [!top && (temp.length ? 'Train as planned and keep checking in.' : 'No injuries or illness logged.'), back.length && `You are easing back from an injury: ${either(back.map(b => esc(H.lower(H.title(b.r)))), 'and')}.`, ill && 'You have just been ill, so the first few days back stay easy.', wait && 'Hard training waits until a clinician clears you.'].filter(Boolean).join(' ');
  const due = temp.map(x => x.r).filter(r => r.kind === 'injury' && H.lastCheck(r).date !== t)[0];
  const add = [['injury', 'Log an injury'], ['illness', 'Log an illness'], ['condition', 'Add a condition']];
  const state = l => `<span class="is ${LCLASS[l]}">${icon(['check', 'ease', 'stop'][l], 1)}${['As planned', 'Easy only', 'Not today'][l]}</span>`;
  const item = r => `<li><button class="item plain" data-health="${esc(r.id)}"><span><b>${esc(H.title(r))}</b><small>${date(r.start)} to ${date(r.end)}</small></span><span class="amt">${fig(days(r))}</span></button></li>`, days = r => { const n = E.diffDays(r.start, r.end) + 1; return `${n} ${n === 1 ? 'day' : 'days'}`; };
  return `<div class="wrap prog"><div class="title"><h1>Health</h1>${now.length ? `<details class="menu"><summary>Add</summary><div>${add.map(([k, n]) => `<button data-act="${k}">${n}</button>`).join('')}</div></details>` : ''}</div>
  <div class="well"><div class="stack"><section class="card can"><h2 class="lead-t ${LCLASS[top]}">${icon(top ? 'alert' : 'check')}<span>${title}</span></h2>${why ? `<p>${why}</p>` : ''}<ul>${order.map(s => `<li>${icon(s)}<b>${s === 'other' ? 'Other sports' : SPORTS[s]}</b>${state(lv[s])}</li>`).join('')}</ul>${due ? `<button class="main" data-check="${esc(due.id)}">Check in: ${esc(H.lower(H.title(due)))}</button>` : ''}</section>
    <section class="card help"><h2>${icon('alert')}Get help now if</h2><p>You have chest pain or pressure, faint or nearly faint, are breathless out of proportion to the effort, or your heart races or skips at rest. Call your emergency number.</p></section>
    ${back.map(b => `<section class="card"><h2>Easing back: ${esc(H.lower(H.title(b.r)))}</h2><ol class="how"><li>${b.step === 1 ? '<b>Short and easy, now</b>' : 'Short and easy, done'}: to ${date(E.addDays(b.easyFrom, -1))}</li><li>${b.step === 2 ? '<b>Normal easy training, now</b>' : 'Normal easy training'}: ${date(b.easyFrom)} to ${date(E.addDays(b.hardFrom, -1))}</li><li>Hard sessions: from ${date(b.hardFrom)}</li></ol><p class="soft">Based on how long it affected you and how bad the pain was. The order follows published return-to-running advice; the number of days is a judgement, so a physiotherapist's plan comes first.${b.r.nature === 'bone' ? ' After a stress fracture, running usually restarts with short walk and run intervals.' : ''}</p></section>`).join('')}
    ${temp.map(({ r, g }) => `<section class="card issue"><div class="head"><h2>${esc(H.title(r))}</h2><span class="soft">Day ${E.diffDays(r.start, t) + 1}</span></div><div class="note ${LCLASS[g.level]}"><b>${LIGHT[g.level]}</b><span>${esc(g.text)}</span></div>${painChart(r)}${r.notes ? `<p class="notes">${esc(r.notes)}</p>` : ''}<div class="row">${r.kind === 'injury' && r !== due ? `<button data-check="${esc(r.id)}">${H.lastCheck(r).date === t ? 'Update check-in' : 'Check in'}</button>` : ''}<button data-heal="${esc(r.id)}">Recovered</button><button class="quiet" data-health="${esc(r.id)}">Edit</button></div></section>`).join('')}</div>
  <div class="stack">${now.length ? '' : `<section class="card"><h2>Something wrong?</h2><ul class="nav-list">${add.map(([k, n]) => `<li><button data-act="${k}">${n}${icon('next', 1)}</button></li>`).join('')}</ul></section>`}
    ${cond.length ? `<section class="card"><h2>Conditions</h2><ul class="list">${cond.map(r => { const g = H.guidance(r, t); return `<li class="cond"><div class="head"><h3>${esc(H.title(r))}</h3><button class="link" data-health="${esc(r.id)}" aria-label="Edit ${esc(H.title(r))}">Edit</button></div>${g.level ? `<div class="note warn"><b>${LIGHT[1]}</b><span>${esc(g.text)}</span></div>` : `<p>${esc(g.text)}</p>`}${r.notes ? `<p class="soft">${esc(r.notes)}</p>` : ''}</li>`; }).join('')}</ul></section>` : ''}
    ${past.length ? `<section class="card"><h2>History</h2><ul class="list">${past.slice(0, 5).map(item).join('')}</ul>${past.length > 5 ? `<details class="more"><summary>See ${past.length - 5} more</summary><ul class="list">${past.slice(5).map(item).join('')}</ul></details>` : ''}</section>` : ''}
    <p class="soft about">This log guides training load and cannot diagnose.</p>
    <section class="card"><h2>Where this is kept</h2><p>${KEPT[Store.isSample ? 'sample' : Store.place]}</p>${Store.isSample ? '' : '<p class="soft" style="margin-top:8px">Backup files include your health entries, so keep them somewhere private.</p>'}</section></div></div></div>`;
}
const slider = (id, label, v) => `<label class="f full" for="${id}"><span>${label} <span id="${id}-o" style="font-weight:400">${v} of 10</span></span><input id="${id}" type="range" min="0" max="10" value="${v}"></label>`;
const tick = (id, label, on) => `<label class="tick full"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
const slide = () => $$('input[type=range]', dlg).forEach(e => { $('#' + e.id + '-o').textContent = `${e.value} of 10`; });
const FLAG = 'Swelling, limping, or pain at rest or at night';
function healthForm(arg) {
  const r = arg.id ? F.health.find(x => x.id === arg.id) : null; if (arg.id && !r) return;
  const kind = r ? r.kind : arg.kind, list = kind === 'injury' ? Object.fromEntries(Object.entries(H.AREAS).map(([k, a]) => [k, a.name])) : kind === 'illness' ? H.ILLNESS : Object.fromEntries(Object.entries(H.CONDITIONS).map(([k, c]) => [k, c.name]));
  const noun = { injury: 'injury', illness: 'illness', condition: 'condition' }[kind];
  show(`<form id="f-health" novalidate><h2 id="dlg-title">${r ? 'Edit' : kind === 'condition' ? 'Add a' : 'Log an'} ${noun}</h2><div class="fields">
    ${field('h-what', { injury: 'Where', illness: 'Symptoms', condition: 'Condition' }[kind], `<select id="h-what">${options(list, r && r.what)}</select>`, '', kind === 'injury' ? '' : 'full')}
    ${kind === 'injury' ? field('h-side', 'Side', `<select id="h-side">${options([['', 'Not applicable'], ['Left', 'Left'], ['Right', 'Right'], ['Both', 'Both']], (r && r.side) || '')}</select>`) + field('h-nature', 'Type', `<select id="h-nature">${options(H.NATURES, (r && r.nature) || 'soft')}</select>`, '', 'full') : ''}
    ${field('h-name', 'Name', `<input id="h-name" maxlength="80" autocomplete="off" value="${esc(r && r.name)}">`, kind === 'injury' ? 'Optional, such as a diagnosis' : 'Optional')}
    ${kind === 'condition' ? '' : field('h-start', 'Started', `<input id="h-start" type="date" max="${F.t}" value="${r ? r.start : F.t}">`)}
    ${r && r.end && kind !== 'condition' ? field('h-end', 'Last day affected', `<input id="h-end" type="date" max="${F.t}" value="${r.end}">`, 'Clear this to reopen it') : ''}
    ${kind === 'injury' && !r ? slider('h-during', 'Worst pain while moving or training', 3) + slider('h-morning', 'Pain this morning', 2) + tick('h-flag', FLAG) : ''}
    <div class="full" id="h-clear-w">${tick('h-clear', 'A doctor or physiotherapist has cleared me for hard training', r && r.cleared)}</div>
    ${field('h-notes', 'Notes', `<textarea id="h-notes" rows="3" maxlength="2000">${esc(r && r.notes)}</textarea>`, 'Optional: treatment, advice, what helps', 'full')}</div>
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save</button><button type="button" data-act="close">Cancel</button>${r ? `<button type="button" class="quiet push" data-delhealth="${esc(r.id)}">Delete</button>` : ''}</div></form>`, 'health', arg);
  const needs = () => kind === 'injury' ? val('h-nature') === 'bone' : kind === 'condition' && !!H.CONDITIONS[val('h-what')].clear;
  const upd = () => { slide(); $('#h-clear-w').hidden = !needs(); };
  dlg.oninput = upd; upd();
  $('#f-health').onsubmit = e => {
    e.preventDefault();
    const start = kind === 'condition' ? (r ? r.start : F.t) : val('h-start'), end = val('h-end');
    if (!start || start > F.t) return fail('Choose when it started, up to today.');
    if (end && end < start) return fail('The last day cannot be before it started.');
    const id = r ? r.id : newId(), rec = { ...(r || {}), id, kind, what: val('h-what'), start, name: val('h-name'), notes: val('h-notes'), cleared: needs() && $('#h-clear').checked };
    if (rec.cleared) rec.clearedOn = r && r.cleared && r.clearedOn || F.t; else delete rec.clearedOn;
    if (r && r.end) { if (end) rec.end = end; else { delete rec.end; delete rec.closed; } }
    if (kind === 'injury') { rec.side = val('h-side'); rec.nature = val('h-nature'); if (!r) rec.checks = [{ date: F.t, during: +val('h-during'), morning: +val('h-morning'), worse: false, flag: $('#h-flag').checked }]; }
    dlg.close(); Store.set('h-' + id, rec); if (route() !== 'health') location.hash = '#health';
    toast(!r && Store.plan ? 'Saved. Your plan has been checked against it.' : 'Saved');
  };
}
function checkForm(id) {
  const r = F.health.find(x => x.id === id); if (!r) return; const c = H.lastCheck(r), same = c.date === F.t;
  show(`<form id="f-check" novalidate><h2 id="dlg-title">Check in: ${esc(H.lower(H.title(r)))}</h2><p class="soft">0 is no pain, 10 is the worst you can imagine.</p><div class="fields">${slider('c-during', 'Worst pain in your last session or day', c.during || 0)}${slider('c-morning', 'Pain this morning', c.morning || 0)}${tick('c-worse', 'Worse than before my last session', same && c.worse)}${tick('c-flag', FLAG, c.flag)}</div>
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save check-in</button><button type="button" data-act="close">Cancel</button></div></form>`, 'check', id);
  dlg.oninput = slide;
  $('#f-check').onsubmit = e => {
    e.preventDefault(); const k = { date: F.t, during: +val('c-during'), morning: +val('c-morning'), worse: $('#c-worse').checked, flag: $('#c-flag').checked };
    const rec = { ...r, checks: [...(r.checks || []).filter(x => x.date !== F.t), k] }, l = H.injuryLevel(rec);
    dlg.close(); Store.set('h-' + r.id, rec); toast([H.comeback(rec, F.t) ? 'Good. Training now builds back up in steps.' : 'Good to go. Train as planned.', 'Eased your plan for the next week. Check in again tomorrow.', 'Paused the sports that load it. Check in again tomorrow.'][l]);
  };
}
function backup() {
  saveFile(`tuned-${today()}.json`, JSON.stringify({ app: 'lane-one', version: 1, saved: new Date().toISOString(), docs: Store.all() }, null, 1), 'application/json', 'Backup saved');
  if (!Store.isSample && Store.damaged.length) toast(`Backed up, without ${plural(Store.damaged.length, 'damaged record', 'damaged records')}.`);
}

/* Damaged records are set aside when the app opens. They stay saved until the person removes them here. */
function damagedForm() {
  const bad = Store.damaged, lost = Store.lost; if (!bad.length && !lost) return;
  show(`<div class="body"><h2 id="dlg-title">Damaged data</h2><p style="margin-top:8px">Tuned cannot use the data below, so it has been set aside. Everything else works as normal.</p><ul class="plain" id="d-list">${lost ? '<li><b>An earlier copy of your log</b><br>It is damaged or incomplete, so it cannot be read.</li>' : ''}${bad.slice(0, 20).map(({ id, why }) => `<li><b>${esc(Checks.nameOf(id, Store.raw(id)))}</b><br>${esc(why[0].toUpperCase() + why.slice(1))}.</li>`).join('')}</ul>${bad.length > 20 ? `<p class="soft">and ${bad.length - 20} more</p>` : ''}
    <p class="soft" style="margin-top:12px">If you have a backup, restore it after removing this.</p>
    <div class="actions"><button class="main" id="d-go">Remove damaged data</button><button id="d-save">Save a copy</button><button data-act="close" class="quiet push">Not now</button></div></div>`);
  $('#d-save').onclick = () => saveFile(`tuned-damaged-${today()}.txt`, JSON.stringify({ unreadable: lost, records: Object.fromEntries(bad.map(({ id }) => [id, Store.raw(id)])) }, null, 1), 'text/plain', 'Copy saved');
  $('#d-go').onclick = () => {
    const undo = Object.fromEntries(bad.map(({ id }) => [id, Store.raw(id)]));
    dlg.close(); if (lost) Store.dropLost(); if (bad.length) Store.setMany(Object.fromEntries(bad.map(({ id }) => [id, null])));
    toast('Damaged data removed.', lost ? null : () => Store.setMany(undo));
  };
}

/* ---------- sample data: built in memory, never saved ---------- */
function sampleData(sport) {
  if (sport === 'row') return sampleRow();
  const t = today(), docs = { profile: { units: Store.profile.units || 'km', age: 34, maxHr: 188, restHr: 52 } }, start = E.addDays(E.monday(t), -63);
  let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647, put = a => { const id = 's' + Object.keys(docs).length; docs['a-' + id] = { id, at: 0, notes: '', ...a }; };
  for (let i = 0; i < 28; i++) { const d = E.addDays(start, -28 + i), k = E.dow(d); if (k === 1 || k === 4) put({ sport: 'run', date: d, type: 'easy', dist: 6000 + 500 * k, dur: (6 + k / 2) * 345, rpe: 3, hr: 139 }); if (k === 6) put({ sport: 'run', date: d, type: 'long', dist: 12000, dur: 12 * 350, rpe: 4, hr: 143 }); if (k === 2) put({ sport: 'row', date: d, type: 'easy', dist: 7000, dur: 7000 / 500 * 131, rpe: 3 }); }
  put({ sport: 'run', date: E.addDays(start, -3), type: 'race', dist: 5000, dur: 1452, rpe: 10, hr: 176, notes: 'Parkrun, negative split' });
  put({ sport: 'row', date: E.addDays(start, 24), type: 'test', dist: 2000, dur: 462.4, rpe: 10, notes: 'First 2k test' });
  const o = { goal: 'half', date: E.addDays(E.monday(t), 27), days: [1, 2, 4, 5, 6], longDay: 6, cross: 'row', vol: 32, longest: 12, fit: E.vdot(5000, 1452), today: start };
  const plan = E.buildPlan(o), P = E.runPaces(o.fit, 35);
  plan.sessions.forEach((s, i) => {
    if (s.date >= t || (i % 11 === 6)) return;
    const f = 1 + (rnd() - 0.5) * 0.06, hard = ['hard', 'threshold', 'steady'].includes(s.kind), gain = 1 - i * 0.0006;
    if (s.test) put({ sport: 'run', date: s.date, type: 'test', dist: 5000, dur: i > 20 ? 1398 : 1431, rpe: 10, hr: 177, planId: s.id });
    else if (s.sport === 'row') put({ sport: 'row', date: s.date, type: 'easy', dist: Math.round(s.dur / 129 * 500 / 100) * 100, dur: s.dur, rpe: 3, planId: s.id });
    else put({ sport: 'run', date: s.date, type: hard ? 'workout' : s.kind, dist: Math.round(s.dist * f), dur: Math.round(s.dist * f / 1000 * (P.easy[0] * 0.95) * (hard ? 0.93 : 1) * gain), rpe: hard ? 7 : s.kind === 'long' ? 4 : 3, hr: hard ? 158 : 141, planId: s.id });
  });
  docs['h-s1'] = { id: 's1', kind: 'injury', what: 'calf', side: 'Left', nature: 'soft', name: '', notes: 'Stiff for the first ten minutes. Doing slow heel drops daily.', start: E.addDays(t, -9), checks: [[-9, 5, 4], [-7, 5, 4], [-5, 4, 4], [-3, 4, 3], [-1, 4, 2]].map(([d, during, morning]) => ({ date: E.addDays(t, d), during, morning, worse: false, flag: false })) };
  docs['h-s2'] = { id: 's2', kind: 'condition', what: 'asthma', start: E.addDays(t, -60), notes: '' };
  docs.plan = { goal: o.goal, date: o.date, target: 6540, days: o.days, longDay: 6, cross: 'row', vol: 32, created: start, ...plan };
  return docs;
}

function sampleRow() {
  const t = today(), docs = { profile: { units: Store.profile.units || 'km', age: 29, maxHr: 192, restHr: 54, ride: { week: 30, since: E.addDays(E.monday(t), -56) } } }, start = E.addDays(E.monday(t), -56);
  let r = 11; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647, put = a => { const id = 's' + Object.keys(docs).length; docs['a-' + id] = { id, at: 0, notes: '', ...a }; };
  const piece = (d, type, min, sp, x) => put({ sport: 'row', date: d, type, dur: min * 60, dist: Math.round(min * 60 / sp * 50) * 10, rpe: type === 'workout' ? 7 : 3, hr: type === 'workout' ? 166 : 142, ...x });
  for (let i = 0; i < 28; i++) { const d = E.addDays(start, i - 28), k = E.dow(d); if (k === 0 || k === 3) piece(d, 'easy', 35, 134); if (k === 5) piece(d, 'long', 50, 135); }
  put({ sport: 'row', date: E.addDays(start, -4), type: 'test', dist: 2000, dur: 465.8, rpe: 10, hr: 184, notes: 'Baseline 2k' });
  const o = { goal: 'row2k', date: E.addDays(E.monday(t), 26), days: [0, 1, 3, 4, 5], longDay: 5, cross: 'bike', vol: 190, longest: 55, fit: E.row2kSplit(2000, 465.8), today: start }, plan = E.buildPlan(o);
  plan.sessions.forEach((s, i) => {
    if (s.date >= t || i % 13 === 8) return;
    if (s.test) put({ sport: 'row', date: s.date, type: 'test', dist: 2000, dur: i > 25 ? 455.6 : 459.4, rpe: 10, hr: 186, planId: s.id });
    else if (s.sport === 'bike') put({ sport: 'bike', date: s.date, type: 'easy', dur: s.dur, dist: Math.round(s.dur * 7.6), rpe: 3, hr: 131, planId: s.id });
    else { const hard = ['hard', 'threshold', 'steady'].includes(s.kind); piece(s.date, hard ? 'workout' : s.kind, s.dur / 60 * (1 + (rnd() - 0.5) * 0.06), hard ? 131 : 135 - i * 0.05, { planId: s.id }); }
  });
  docs['h-s1'] = { id: 's1', kind: 'condition', what: 'asthma', start: E.addDays(t, -60), notes: '' };
  docs.plan = { goal: o.goal, date: o.date, target: 457, days: o.days, longDay: 5, cross: 'bike', vol: 190, created: start, ...plan };
  return docs;
}

/* What tells two versions of a record apart, for choosing between them. */
function brief(id, x, other) {
  if (Checks.doc(id, x)) return '<span>Damaged: cannot be shown</span>';
  const run = v => v && `${fmtDist('run', v.dist)} in ${hms(v.dur)}`, row = v => v && `${fmtDist('row', v.dist)} in ${hms(v.dur)}`, ride = g => g && `${minsOf(g.week)} a week${g.long ? `, longest ${minsOf(g.long)}` : ''}${g.by ? `, by ${date(g.by)}` : ''}`, o = other || {}, out = [];
  const say = (name, v, w) => { if (v || w) out.push([name, v || 'none', v !== w]); };
  if (id === 'plan') {
    const p = { ...x }, was = new Set((o.sessions || []).map(s => JSON.stringify(s))), diff = p.sessions.filter(s => !was.has(JSON.stringify(s)));
    say('Goal', E.GOALS[p.goal].name, o.goal && E.GOALS[o.goal].name); say('Race', date(p.date), o.date && date(o.date)); say('Starts', p.start && date(p.start), o.start && date(o.start)); say('Target', p.target && goalTime(E.GOALS[p.goal], p.target), o.target && goalTime(E.GOALS[o.goal], o.target));
    if (o.sessions && diff.length && diff.length < p.sessions.length / 2) diff.slice(0, 3).forEach(s => out.push([date(s.date, DM), `${s.title}${s.skip ? ', skipped' : ''}`, true]));
    if (diff.length > 3 && diff.length < p.sessions.length / 2) out.push(['And', `${diff.length - 3} more sessions`, true]);
  } else if (id === 'profile') {
    const b = x.bench || {}, c = o.bench || {};
    say('Units', x.units === 'mi' ? 'miles' : 'km', o.units === 'mi' ? 'miles' : 'km'); say('Age', x.age, o.age); say('Maximum heart rate', x.maxHr, o.maxHr); say('Resting heart rate', x.restHr, o.restHr); say('Running result', run(b.run), run(c.run)); say('Rowing result', row(b.row), row(c.row)); say('Cycling goal', ride(x.ride), ride(o.ride));
    say('Own zones', x.zones && 'set', o.zones && JSON.stringify(o.zones) === JSON.stringify(x.zones) ? 'set' : o.zones && 'other'); say('Saved sessions', (x.library || []).length, (o.library || []).length);
  } else if (id[0] === 'a') {
    say('Sport', SPORTS[x.sport], SPORTS[o.sport]); say('Date', date(x.date), o.date && date(o.date)); say('Distance', x.dist && fmtDist(x.sport, x.dist), o.dist && fmtDist(o.sport, o.dist)); say('Time', hms(x.dur), o.dur && hms(o.dur)); say('Type', x.type, o.type); say('Effort', x.rpe && `${x.rpe} of 10`, o.rpe && `${o.rpe} of 10`); say('Heart rate', x.hr, o.hr); say('Route', x.route, o.route); say('Notes', (x.notes || '').slice(0, 80), (o.notes || '').slice(0, 80));
  } else {
    const checks = v => (v.checks || []).length;
    say('Entry', H.title(x), o.what && H.title(o)); say('Started', date(x.start), o.start && date(o.start)); say('Ended', x.end && date(x.end), o.end && date(o.end)); say('Check-ins', checks(x), checks(o)); say('Notes', (x.notes || '').slice(0, 80), (o.notes || '').slice(0, 80));
  }
  const show = other && out.some(r => r[2]) ? out.filter(r => r[2]) : out;
  return show.map(([k, v]) => `<span>${esc(k)}: <b>${esc(v)}</b></span>`).join('') || '<span>Small details differ</span>';
}

/* ---------- toast and events ---------- */
let toastT;
function toast(msg, undo, ms) {
  const el = $('#toast'); el.textContent = ''; el.append(Object.assign(document.createElement('span'), { textContent: msg }));
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { el.className = ''; undo(); }; el.append(b); } else el.append(Object.assign(document.createElement('span'), { style: 'width:10px' }));
  el.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => { el.className = ''; }, ms || (undo ? 9000 : 5000));
}
const ACTS = {
  zones: zonesForm, tune: tuneForm, ride: rideForm, pacetest: () => logForm({ test: true }), strength: strengthForm, weekin: weekForm, review: () => reviewForm(), goal: goalForm, target: targetForm, pickup: pickUp, style: styleForm, plandetail: planDetail, log: () => logForm(), close: () => dlg.close(), import: importForm, strava: stravaForm, shortcut: shortcutForm, pick: () => $('#file').click(), export: backup, calendar, health: () => { if (dlg.open) dlg.close(); location.hash = '#health'; },
  injury: () => healthForm({ kind: 'injury' }), illness: () => healthForm({ kind: 'illness' }), condition: () => healthForm({ kind: 'condition' }),
  clearfind: () => { filter = search = ''; shown = 60; render(); },
  more: () => { shown += 100; $('#log-list').innerHTML = logList(); },
  sample: () => { if (dlg.open) dlg.close(); Store.loadSample(sampleData()); location.hash = '#home'; }, samplerow: () => { if (dlg.open) dlg.close(); Store.loadSample(sampleData('row')); location.hash = '#home'; }, endsample: () => { if (dlg.open) dlg.close(); Store.endSample(); if (held) { const t = held; held = null; take(t); } }, damaged: damagedForm, account: () => Account.open(),
  tour: () => Tour.ask(true, 'welcome'), retour: () => Tour.ask(true, 'profile'), example: () => Tour.ask(false),
  clearplan: () => { const p = Store.plan; Store.set('plan', null); toast('Plan removed. Your log is unchanged.', () => Store.set('plan', p)); }
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (b.id === 'profile-btn') profileForm();
  else if (d.act) ACTS[d.act]();
  else if (d.activity) activityCard(d.activity);
  else if (d.link) { const undo = linkTo(d.link, d.to); dlg.close(); if (undo) setTimeout(() => toast('Linked to your planned session', undo), 60); }
  else if (d.extra) { const a = F.acts.find(x => x.id === d.extra); if (a) Store.set('a-' + a.id, { ...unlinked(a), unplanned: true }); dlg.close(); }
  else if (d.unlink) { const a = F.acts.find(x => x.id === d.unlink); dlg.close(); Store.set('a-' + a.id, { ...unlinked(a), unplanned: true }); toast('Unlinked. The session is open again.', () => Store.set('a-' + a.id, a)); }
  else if (d.linkcard) linkCard(d.linkcard);
  else if (d.edit) logForm({ edit: d.edit });
  else if (d.logsession) logForm({ session: d.logsession });
  else if (d.copy) { const i = $('#' + d.copy); i.select(); (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Selected'; }); }
  else if (d.target) useTarget(+d.target);
  else if (d.check) checkForm(d.check);
  else if (d.health) healthForm({ id: d.health });
  else if (d.heal) { const r = F.health.find(x => x.id === d.heal); Store.set('h-' + r.id, { ...r, end: E.addDays(F.t, -1) < r.start ? r.start : E.addDays(F.t, -1), closed: true }); toast(r.kind === 'illness' ? 'Glad you are better. The first few days back stay easy after a fever.' : H.returning(Store.health, F.t).some(b => b.r.id === r.id) ? 'Marked as recovered. Your plan eases back in steps, with hard sessions last.' : 'Marked as recovered.', () => Store.set('h-' + r.id, r)); }
  else if (d.delhealth) { const r = F.health.find(x => x.id === d.delhealth); dlg.close(); Store.set('h-' + r.id, null); toast('Entry deleted', () => Store.set('h-' + r.id, r)); }
  else if (d.session) sessionCard(d.session);
  else if (d.daycard) dayCard(d.daycard);
  else if (d.week) { if (dlg.open) dlg.close(); openWeeks.add(d.week); setTimeout(() => { const w = $('#wk-' + d.week); if (w) { w.open = true; w.scrollIntoView({ block: 'center' }); } }, 60); }
  else if (d.del) { const a = F.acts.find(x => x.id === d.del); dlg.close(); Store.set('a-' + d.del, null); toast('Activity deleted', () => Store.set('a-' + a.id, a)); }
  else if (d.swap) swapSession(d.swap);
  else if (d.water) switchWater(d.water);
  else if (d.steps) stepsForm(d.steps);
  else if (d.untune) { const p = Store.plan; if (dlg.open) dlg.close(); Store.set('plan', settled(E.removeTune(p, d.untune, F.t))); toast('Race removed. Your sessions are back as they were.', () => Store.set('plan', p)); }
  else if (d.skip) { const s = F.plan.sessions.find(x => x.id === d.skip); if (dlg.open) dlg.close(); changeSession(s.id, { skip: !s.skip }); toast(s.skip ? 'Session restored' : 'Session skipped. Carry on with the next one, no need to catch up.', () => changeSession(s.id, { skip: !!s.skip })); }
  else if (d.move) {
    const to = val('s-date'), s = Store.plan.sessions.find(x => x.id === d.move);
    if (!s) return; const why = moveSession(d.move, to); if (why) return fail(why);
    dlg.close();
  }
});
/* ---------- drag a session to another day: at once with a mouse, after a short hold by touch ---------- */
let drag = null, hold = 0, swallow = false;
function dragStart() {
  const s = F.plan.sessions.find(x => x.id === drag.id); if (!s) { drag = null; return; }
  Object.assign(drag, { on: true, s }); document.body.classList.add('dragging'); tip();
  const wk = E.monday(s.date), fits = d => canLand(d) && d !== s.date && Math.abs(E.diffDays(wk, E.monday(d))) <= 7;
  drag.fits = fits; $$('.strip [data-day]').forEach(e => e.classList.add(fits(e.dataset.day) ? 'ok' : 'no'));
  // weeks that are not on screen as drop targets appear in a tray
  const weeks = [-7, 0, 7].map(n => E.addDays(wk, n)).filter(w => !(drag.strip && w === E.monday(F.t)) && [0, 1, 2, 3, 4, 5, 6].some(i => fits(E.addDays(w, i))));
  const name = w => { const n = E.diffDays(E.monday(F.t), w) / 7; return n === 0 ? 'This week' : n === 1 ? 'Next week' : `Week of ${date(w)}`; };
  const el = document.createElement('div'); el.id = 'tray'; el.className = drag.y > innerHeight * 0.55 ? 'high' : 'low';
  el.innerHTML = weeks.map(w => `<p>${name(w)}</p><div>${WEEK.map((l, i) => { const d = E.addDays(w, i); return `<span data-day="${d}" class="${fits(d) ? '' : 'no'}">${l}<br>${+d.slice(8)}<em>${F.plan.sessions.filter(x => x.date === d && !x.skip && !x.rest).map(x => `<i style="--c:var(--${typeOf(x).c})"></i>`).join('')}</em></span>`; }).join('')}</div>`).join('');
  if (weeks.length) document.body.append(el);
  const g = document.createElement('div'); g.id = 'ghost'; document.body.append(g); dragTo(drag.x, drag.y);
}
function dragTo(x, y) {
  const el = document.elementFromPoint(x, y), hit = el && el.closest('[data-day]'), to = hit && drag.fits(hit.dataset.day) ? hit.dataset.day : null, g = $('#ghost');
  $$('.over').forEach(e => e.classList.remove('over')); if (to) hit.classList.add('over'); drag.to = to;
  const c = to && clash(drag.id, to); g.innerHTML = `${esc(drag.s.title)}<small>${to ? `${date(to, { weekday: 'short', day: 'numeric', month: 'short' })}${c ? '. No easy day between hard sessions' : ''}` : 'Drop on a day'}</small>`;
  g.style.left = Math.max(8, Math.min(x + 12, innerWidth - g.offsetWidth - 8)) + 'px'; g.style.top = Math.max(8, y - g.offsetHeight - 16) + 'px';
}
function dragEnd(drop) {
  clearTimeout(hold); const d = drag; drag = null; if (!d || !d.on) return;
  document.body.classList.remove('dragging'); $$('#tray,#ghost').forEach(e => e.remove()); $$('.strip .ok,.strip .no,.strip .over').forEach(e => e.classList.remove('ok', 'no', 'over'));
  swallow = true;                                                          // the click that follows a drag must not open the session
  if (drop && d.to) { const why = moveSession(d.id, d.to); if (why) toast(why); }
}
document.addEventListener('pointerdown', e => {
  swallow = false; const b = e.target.closest('[data-drag]'); if (!b || e.button || drag) return;
  drag = { id: b.dataset.drag, x: e.clientX, y: e.clientY, strip: !!b.closest('.strip'), touch: e.pointerType === 'touch' };
  if (drag.touch) hold = setTimeout(dragStart, 350);
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return; if (drag.touch) return dragEnd(); dragStart(); }
  if (drag && drag.on) dragTo(e.clientX, e.clientY);
});
const settle = drop => { dragEnd(drop); setTimeout(() => { swallow = false; }, 400); };
document.addEventListener('pointerup', () => settle(true));
document.addEventListener('pointercancel', () => settle(false));
document.addEventListener('touchmove', e => { if (drag && drag.on) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', e => { if (drag) e.preventDefault(); });
document.addEventListener('dragstart', e => { if (e.target.closest && e.target.closest('[data-drag]')) e.preventDefault(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { dragEnd(); $$('.menu[open]').forEach(m => { m.open = false; m.firstElementChild.focus(); }); } });
document.addEventListener('click', e => { if (swallow && e.detail) { e.stopPropagation(); e.preventDefault(); } $$('.menu[open]').forEach(m => { if (!m.contains(e.target) || e.target.closest('.menu button')) m.open = false; }); }, true);
document.addEventListener('input', e => { if ($('#err')) $('#err').textContent = ''; if (e.target.id === 'search') { search = e.target.value; $('#log-list').innerHTML = logList(); } if (e.target.name === 'filter') { filter = e.target.value; shown = 60; $('#log-list').innerHTML = logList(); } });
document.addEventListener('toggle', e => { const d = e.target; if (d.classList && d.classList.contains('wk')) openWeeks[d.open ? 'add' : 'delete'](d.id.slice(3)); }, true);
document.addEventListener('pointermove', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) tip(el.dataset.tip, e.clientX, e.clientY); else if (!(e.target.closest && e.target.closest('#c-fit'))) tip(); });
$('#file').onchange = e => { importFiles([...e.target.files]); e.target.value = ''; };

const VIEWS = { home: viewHome, log: viewLog, progress: viewProgress, health: viewHealth };
const route = () => { const h = Tour.page || location.hash.slice(1); return VIEWS[h] ? h : 'home'; };                                           // #today and #plan are older links to Home
let lastRoute = null, lastHash = null;
function render() {
  facts();
  const r = route(), typing = document.activeElement && document.activeElement.id === 'search', at = typing && document.activeElement.selectionStart;
  const hurt = Store.isSample ? 0 : Store.damaged.length + (Store.lost ? 1 : 0);
  const trouble = (/^(Not saved|Storage is full)/.test(Store.status) ? `<div class="bar bad" role="alert">${esc(Store.status)}</div>` : '') + (hurt ? `<div class="bar" role="alert"><span>Some saved data is damaged and is not being used.</span><button data-act="damaged">Review and remove</button></div>` : '') + Account.notice;
  $('#view').innerHTML = (Store.isSample || trouble ? `<div class="wrap">${trouble}${Store.isSample ? '<div class="bar"><span>Sample data. Nothing here is saved.</span><button data-act="endsample">Exit sample</button></div>' : ''}</div>` : '') + VIEWS[r]();
  $$('nav a').forEach(a => a.getAttribute('href') === '#' + r ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#status').textContent = Store.status; Account.drawn();
  if (typing && $('#search')) { $('#search').focus(); $('#search').setSelectionRange(at, at); }
  if (r !== lastRoute) { scrollTo(0, 0); lastRoute = r; }
  if (location.hash !== lastHash) { lastHash = location.hash; const p = lastHash === '#plan' && $('#plan'); if (p) p.scrollIntoView(); }
  drawCharts(); Tour.rendered();
}
if (Store.hosted) setTimeout(() => { if (!Store.acts.length && !Store.plan) render(); }, 8100);     // stop waiting for the database
/* A Shortcut opens the page at #add=<workouts>. Complete ones are saved with an Undo; anything unclear opens the form. */
function receive() {
  const m = /^#add=(.*)$/s.exec(location.hash); if (!m) return;
  history.replaceState(null, '', '#log');                                  // so a reload does not send it twice
  let text; try { text = decodeURIComponent(m[1]); } catch (e) { text = m[1]; }
  render(); if (/^\s*test\s*$/i.test(text)) return toast('The link works. Nothing was added.');
  take(text);
}
let held = null;                                                           // sent while the sample was showing: added once it is closed
function take(text) {
  if (blocked(text)) { held = held ? held + '\n' + text : text; return; }
  Store.refresh(); render();
  const got = Importers.parseShared(text, Date.now()), add = {};
  if (!got.length) return toast('The Shortcut sent no workout. Check its Text step.');
  const m2 = mergeNew(Importers.clean(got.filter(x => x.sure).map(x => x.a)), '2000-01-01', add), ask = got.find(x => !x.sure && !Store.acts.some(y => x.a.dur && Importers.isDuplicate(x.a, y)));
  if (Object.keys(add).length) {
    const left = linkNew(add, m2.ids), undo = {}; Object.keys(add).forEach(k => { undo[k] = Store.acts.find(x => 'a-' + x.id === k) || null; });
    const one = m2.count === 1 && Object.values(add).find(x => undo['a-' + x.id] === null);
    Store.setMany(add);
    if (m2.count) toast((one ? `Added ${SPORTS[one.sport].toLowerCase()}: ${[fmtDist(one.sport, one.dist), hms(one.dur)].filter(Boolean).join(', ')}.` : `${m2.count} workouts added.`) + left + (m2.high ? highText(m2.high) : ''), () => Store.setMany(undo));
  }
  if (ask) { if (dlg.open) dlg.close(); logForm({ pre: ask.a }); } else if (m2.fast) toast(`${fastText(m2.fast)}.`); else if (!m2.count) toast('Already in your log');
}
function shortcutForm() {
  const web = !Store.hosted && /^https?:/.test(location.protocol), url = location.href.split('#')[0] + '#add=';
  const ios = +(/iPhone.*Version\/(\d+)/.exec(navigator.userAgent) || [])[1] || 0;   // Safari's version matches iOS
  const copy = (id, label, v) => `<label class="f" for="${id}">${label}<span class="row" style="flex-wrap:nowrap"><input id="${id}" readonly value="${esc(v)}" style="flex:1;min-width:0"><button type="button" data-copy="${id}">Copy</button></span></label>`;
  show(`<div class="body"><h2 id="dlg-title">Add Apple Watch workouts automatically</h2>${web ? `
    <p class="soft">When a workout ends, your iPhone opens Tuned and adds it. Free, and set up once on your iPhone.</p>
    <h3 style="margin-top:20px">1. Test the link</h3><ol class="how"><li>In the <b>Shortcuts</b> app, tap <b>+</b> and name the shortcut <b>Send to Tuned</b>.</li><li>Add the action <b>Open URLs</b> and paste the link below, then type <b>test</b> on the end.</li><li>Run it. Tuned should say the link works.</li></ol>${copy('k-url', 'Your link', url)}
    <h3 style="margin-top:20px">2. Send your workouts</h3><p class="soft">Follow the one for your iPhone. To check your version, open Settings, General, About.</p>
    <details class="wk" ${ios >= 26 ? '' : 'open'}><summary><b>Any iPhone, no extra apps</b></summary>
      <p style="margin-bottom:8px"><b>When a workout starts, note the time</b></p><ol class="how"><li>In Shortcuts, open <b>Automation</b> and add <b>Apple Watch Workout</b>. Choose your running workouts and <b>Starts</b>, then set it to run without asking.</li><li>Add <b>Format Date</b> for <b>Current Date</b>. Choose <b>ISO 8601</b> and include the time.</li><li>Add <b>Text</b>: type <b>Running |</b> and put the formatted date after it.</li><li>Add <b>Save File</b> for that text. Turn off asking where to save, turn on overwrite, and name it <b>tuned.txt</b>.</li></ol>
      <p style="margin:14px 0 8px"><b>In Send to Tuned, above Open URLs</b></p><ol class="how"><li>Add <b>Format Date</b> for <b>Current Date</b>, set the same way. This is the end time.</li><li>Add <b>Wait</b> for 30 seconds, so your watch can finish sending.</li><li>Add <b>Get File from Folder</b> for <b>tuned.txt</b>, then <b>Get Dates from Input</b> for that file. This is the start time.</li><li>Add <b>Find Health Samples</b>. Choose <b>Walking + Running Distance</b> in km, with <b>Start Date</b> between the start time and Current Date, and <b>Source</b> as your Apple Watch. Turn limit off.</li><li>Add <b>Calculate Statistics</b>, set to <b>Sum</b>.</li><li>Add <b>Find Health Samples</b> again for <b>Heart Rate</b> with the same dates, then <b>Calculate Statistics</b> set to <b>Average</b>.</li><li>Add <b>Text</b>. Paste the line below and replace each word with that result. Keep <b>km</b>.</li><li>Add <b>URL Encode</b> for that text. In Open URLs, replace <b>test</b> with the encoded text.</li></ol>${copy('k-old', 'Text line', 'file | end | sum km | average')}
      <p style="margin:14px 0 8px"><b>When a workout ends, send it</b></p><ol class="how"><li>Add another <b>Apple Watch Workout</b> automation for the same workouts. Choose <b>Ends</b> and run without asking.</li><li>Add <b>Run Shortcut</b>: Send to Tuned.</li></ol>
      <p class="soft" style="margin-bottom:14px">For another sport, add a second Starts automation with its name in place of Running, such as Cycling, and include it in the Ends one. Tuned then asks you for the distance. Time includes any pauses.</p></details>
    <details class="wk" ${ios >= 26 ? 'open' : ''}><summary><b>iOS 26 or later, fewer steps</b></summary><ol class="how"><li>Install the free <b>Actions</b> app by Sindre Sorhus from the App Store.</li><li>In Send to Tuned, above Open URLs, add <b>Find Workout</b>. Set it to the newest one, limit 1.</li><li>Add <b>Format Date</b> for the workout's start date. Choose <b>ISO 8601</b> and include the time.</li><li>Add <b>Text</b>. Paste the line below, then replace each word with that detail of the workout. Use the formatted date for start. Leave a gap between the bars for anything not offered.</li><li>Add <b>URL Encode</b> for that text. In Open URLs, replace <b>test</b> with the encoded text.</li><li>Open <b>Automation</b> and add <b>Apple Watch Workout</b>. Choose any workout and <b>Ends</b>, and set it to run without asking.</li><li>Add <b>Wait</b> for 30 seconds, then <b>Run Shortcut</b>: Send to Tuned.</li></ol>${copy('k-line', 'Text line', 'type | start | duration | distance | heart rate')}<br></details>
    <details class="wk"><summary><b>Simplest, you type the numbers</b></summary><p class="soft" style="margin:0 0 14px">Make one Ends automation per sport that opens your link with the sport on the end, such as <b>Running</b>. Tuned opens with the sport and date filled in, and you add time and distance.</p></details>
    <details class="wk"><summary><b>If something goes wrong</b></summary><ul class="how"><li>Nothing opens: unlock your iPhone, or run Send to Tuned by hand soon after you finish. Running it twice does not add a workout twice.</li><li>Older iPhones may show a notification to tap first.</li><li>The first run asks for access to Health and files. Allow it, or the numbers stay empty.</li><li>The distance is doubled: set Source to your Apple Watch, so steps from the iPhone are not counted too.</li><li>The wrong details: Tuned asks you to check anything it is unsure of. You can also press Undo.</li><li>Workouts go to the Safari version. A Home Screen icon keeps a separate log, so use a Safari bookmark instead.</li><li>Safari can clear a site you have not touched for a week, so back up from the Log page now and then.</li></ul></details>`
    : '<p style="margin-top:10px">An iPhone Shortcut can send each workout to Tuned as it ends, but only when Tuned has its own web address. Open this page on that version, on your iPhone, for the steps.</p><p style="margin-top:10px">Here, use the Apple Health export instead.</p>'}
    <div class="actions"><button data-act="close">Close</button><button class="quiet push" data-act="import">Back to import</button></div></div>`);
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#add=')) receive(); else render(); });
let wasW = innerWidth; addEventListener('resize', () => { if (innerWidth !== wasW) { wasW = innerWidth; drawCharts(); } });
setInterval(() => { if (F.t && F.t !== today() && !dlg.open && !drag) render(); }, 20000);         // left open past midnight: move on to the new day, but never under an open form
document.addEventListener('visibilitychange', () => { if (!document.hidden) { Store.refresh(); if (!dlg.open || F.t !== today()) render(); } });

/* ---------- start ---------- */
Tour.init({ show, render, icon, esc, today, day, onDay, toast, facts: () => F, sample: sampleData, goal: goalForm });
function start(saved) {
  /* What arrives from an account waits while a form, a drag or an Undo is open, so none of them works from a record that has changed. */
  Store.init(render, () => !!drag || dlg.open && !(openForm && openForm.name === 'account') || !!$('#toast.on button'));
  Account.init({ show, field, icon, esc, toast, render, name: Checks.nameOf, brief, showing: () => dlg.open && !!openForm && openForm.name === 'account', save: (name, data, mime) => saveFile(name, data, mime) });
  render(); receive();
  if (saved && saved.form) {                                               // the page was updated while a form was open: put it back
    const f = { log: logForm, goal: goalForm, target: targetForm, profile: profileForm, health: healthForm, check: checkForm, strava: stravaForm, review: reviewForm, week: weekForm, tune: tuneForm, ride: rideForm, strength: strengthForm, zones: zonesForm, steps: stepsForm }[saved.form.name];
    const put = ticks => (saved.vals || []).forEach(([id, v]) => { const el = document.getElementById(id); if (el && (typeof v === 'boolean' || !ticks)) el[typeof v === 'boolean' ? 'checked' : 'value'] = v; });
    const refresh = name => dlg.oninput && dlg.oninput({ target: { name } });
    if (f) { f(saved.form.arg); put(true); refresh('sport'); put(false); refresh(); }   // sport and goal first: they decide units and options
  }
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ form: openForm, vals: openForm ? $$('input,select,textarea', dlg).filter(e => e.id).map(e => [e.id, /checkbox|radio/.test(e.type) ? e.checked : e.value]) : [] }));
if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
if (!Store.hosted && /^http/.test(location.protocol)) {                    // ordinary website: installable, and works offline
  for (const [rel, href] of [['manifest', 'manifest.webmanifest'], ['icon', 'icon.svg'], ['apple-touch-icon', 'icon-180.png']]) document.head.append(Object.assign(document.createElement('link'), { rel, href }));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser not to clear the log
}
})();

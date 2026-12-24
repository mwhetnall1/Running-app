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
function facts() {
  const t = today(), acts = Store.acts, profile = Store.profile, health = Store.health, saved = Store.plan;
  // F.plan has sessions eased to match the health log; Store.plan keeps the originals and is the one to edit
  const plan = saved && { ...saved, sessions: H.adaptPlan(saved.sessions, health, t) };
  const hp = H.hrUnreliable(health, t) ? { ...profile, age: null, maxHr: null, noHr: true } : profile;
  const fit = { run: E.estimateFitness(acts, profile, 'run', t), row: E.estimateFitness(acts, profile, 'row', t) };
  const weekKm = E.weeklyVolume(acts, 'run', t, 6), m = plan ? E.matchPlan(plan.sessions, acts) : {};
  F = { t, acts, profile, hp, health, plan, fit, weekKm, m };
}
/* Text for one step's target: pace or split, heart rate and effort. */
function target(z, sport, goalKey) {
  const p = F.hp, f = F.fit[sport], hr = b => { const r = E.hrRange(p, b); return r ? `${r[0]}-${r[1]} bpm` : ''; };
  const rng = (a, fmt, u) => (Array.isArray(a) ? `${fmt(a[1])}-${fmt(a[0])}` : fmt(a)) + u;
  const join = (...x) => x.filter(Boolean).join(', ');
  if (z === 'max') return 'All-out, RPE 9-10';
  if (z === 'xeasy') return 'RPE 3';
  if (sport === 'run') {
    const P = f && E.runPaces(f.value, F.weekKm), u = ' /' + unit();
    if (z === 'hill') return 'RPE 8, walk or jog down';
    if (z === 'race') { const r = E.racePaceFor(goalKey, F.plan && F.plan.target, f && f.value, F.weekKm); return r ? pace(r) + u : 'Goal effort'; }
    const eff = { easy: 'RPE 3', steady: 'RPE 5', threshold: 'RPE 7', interval: 'RPE 8-9', rep: 'RPE 8' }[z];
    return join(P && rng(P[z], pace, u), z === 'easy' ? hr('easy') : z === 'threshold' ? hr('threshold') : '', !P && eff);
  }
  const S = f && E.rowSplits(f.value), u = ' /500 m', r = E.ROW_RATE[z];
  if (z === 'race') { const s = E.racePaceFor(goalKey, F.plan && F.plan.target, f && f.value); return join(s ? split(s) + u : 'Goal effort', `rate ${goalKey === 'row5k' ? '26-30' : r}`); }
  const eff = { ut2: 'RPE 3', ut1: 'RPE 5', at: 'RPE 7', tr: 'RPE 8', an: 'RPE 9' }[z];
  return join(S && rng(S[z], split, u), `rate ${r}`, !S && eff);
}
function stepText(s, sport) {
  const n = s.n ? s.n + ' x ' : '', amt = s.d ? (sport === 'run' && s.d >= 1000 && !(s.n && s.d < 1600) ? long(s.d) : s.d + ' m') : s.t < 120 ? s.t + ' s' : mins(s.t);
  return `<li><span><b>${n}${amt}</b> ${esc(s.label)}${s.r ? `<br><small>${s.r < 120 ? s.r + ' s' : hms(s.r) + ' min'} easy between</small>` : ''}</span><span>${target(s.z, sport, F.plan && F.plan.goal)}</span></li>`;
}
const steps = s => `<ul class="steps">${s.steps.map(x => stepText(x, s.sport)).join('')}</ul>`;
const amount = s => s.rest ? 'Rest' : s.sport === 'run' && s.dist ? long(s.dist) : s.race ? fmtDist(s.sport, s.dist) : mins(s.dur);
const planUnit = () => E.GOALS[F.plan.goal].sport === 'run' ? s => (s.dist || 0) : s => (s.dur || 0);
function weekVolumes() {
  const p = F.plan, g = E.GOALS[p.goal], val = planUnit();
  return p.weeks.map(w => {
    const end = E.addDays(w.start, 6), inW = x => x.date >= w.start && x.date <= end && x.sport === g.sport;
    return { ...w, end, plan: p.sessions.filter(s => inW(s) && !s.race).reduce((t, s) => t + val(s), 0), done: F.acts.filter(inW).filter(a => a.date <= F.t && a.type !== 'race').reduce((t, a) => t + val(a), 0) };
  });
}
const volText = v => E.GOALS[F.plan.goal].sport === 'run' ? long(v) : mins(v);
const statusOf = s => F.m[s.id] ? 'done' : s.skip ? 'skipped' : s.date < F.t ? (H.wasOff(F.health, s.date, F.t) ? 'paused' : 'missed') : s.date === F.t ? 'today' : 'ahead';

/* ---------- views ---------- */
const LANES = '<svg class="lanes" viewBox="0 0 1000 420" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" fill="none" stroke="#fff" stroke-width="4">' +
  [0, 1, 2, 3, 4, 5, 6].map(i => { const r = 90 + i * 46; return `<path d="M-200 ${210 - r}H660a${r} ${r} 0 0 1 0 ${2 * r}H-200"/>`; }).join('') + '</svg>';
function sessionItem(s, showDay) {
  const st = statusOf(s), a = F.m[s.id];
  const label = { done: 'Done', skipped: 'Skipped', missed: 'Not logged', paused: 'Injured or ill', today: 'Today', ahead: '' }[st] || (s.was ? 'Eased' : '');
  return `<li class="${st === 'today' ? 'today' : ''}"><button class="item" data-session="${esc(s.id)}"><span>${showDay ? WEEK[E.dow(s.date)] : ''}<small>${date(s.date)}</small></span><span>${dot(s.sport)}<b>${esc(s.title)}</b><small>${esc(mainSet(s))}</small></span><span class="amt">${s.rest ? '' : amount(s)}<small class="${st}">${label}${a && a.dist && s.sport === 'run' ? ' ' + long(a.dist) : ''}</small></span></button></li>`;
}
function mainSet(s) {
  if (s.was) return `Instead of ${H.lower(s.was)}`;
  const x = s.steps.find(k => k.n) || s.steps.find(k => k.z === 'max' || (k.z === 'race' && s.steps.length > 1));
  if (!x) return s.kind === 'race' ? '' : 'Conversational effort';
  return `${x.n ? x.n + ' x ' : ''}${x.d ? (x.d >= 1600 && s.sport === 'run' ? long(x.d) : x.d + ' m') : x.t < 120 ? x.t + ' s' : mins(x.t)}, ${target(x.z, s.sport, F.plan.goal)}`;
}
const noteHtml = n => `<div class="note ${n.level}"><b>${{ ok: 'Good', warn: 'Watch', bad: 'Rethink' }[n.level]}</b><span>${esc(n.text)}</span>${n.rebuild ? '<button data-act="goal">Rebuild plan</button>' : ''}</div>`;

function viewToday() {
  const { plan, acts, t } = F;
  if (!plan && !acts.length) return `<div class="hero">${LANES}<div class="wrap" style="grid-template-columns:minmax(0,1fr)"><div>
    <h1>Train for your next personal best</h1><p style="margin-top:14px;font-size:18px">Set a goal and get a week-by-week plan with paces from your own results. Log each session and the targets move as you improve.</p>
    <div class="row"><button class="main" data-act="goal">Set a goal</button><button data-act="log">Log an activity</button><button data-act="sample">Explore with sample data</button></div></div></div></div>
    <section class="band"><div class="wrap cols"><div><h2>Goals you can train for</h2><p style="margin-top:10px">5K, 10K, half marathon, marathon, 2k row and 5k row. Cycling, swimming and anything else can be logged and counts towards your fitness.</p></div>
    <div><h2>Already have a history?</h2><p style="margin-top:10px">Bring in workouts from Apple Watch and Apple Fitness, Strava, Garmin and most other watches. All of it is free.</p><div class="row" style="margin-top:14px"><button data-act="import">Import workouts</button></div></div></div></section>`;
  let hero, right = '';
  if (plan) {
    const g = E.GOALS[plan.goal], left = E.diffDays(t, plan.date), s = plan.sessions.find(x => x.date === t), next = plan.sessions.find(x => x.date > t && !x.skip && !x.rest);
    const when = left > 0 ? `${left} ${left === 1 ? 'day' : 'days'} to your ${esc(g.name.toLowerCase())}` : left === 0 ? 'It is race day' : `${esc(g.name)} was on ${date(plan.date)}`;
    if (left < 0) hero = `<h1>${when}</h1><p style="margin-top:12px">Log the result if you have not yet, then choose what comes next.</p><div class="row"><button class="main" data-act="goal">Set next goal</button><button data-act="log">Log an activity</button></div>`;
    else if (s && F.m[s.id]) hero = `<p>${when}</p><h1>${esc(s.title)}, done</h1><p style="margin-top:12px">${next ? `Next: ${esc(next.title.toLowerCase())} on ${date(next.date, { weekday: 'long' })}, ${amount(next)}.` : 'That was the last one. Rest up.'}</p><div class="row"><button class="main" data-act="log">Log another activity</button></div>`;
    else if (s && !s.skip && !s.rest) hero = `<p>${when}</p><h1>${esc(s.title)}, ${amount(s)}</h1><p style="margin-top:12px">${esc(s.why)}</p>${steps(s)}<div class="row"><button class="main" data-logsession="${esc(s.id)}">Log this session</button><button data-session="${esc(s.id)}">Move or skip</button></div>`;
    else hero = `<p>${when}</p><h1>Rest day</h1><p style="margin-top:12px">${s && s.rest ? esc(s.why) : 'Adaptation happens while you recover.'}${next ? ` Next: ${esc(next.title.toLowerCase())} on ${date(next.date, { weekday: 'long' })}, ${amount(next)}.` : ''}</p><div class="row"><button class="main" data-act="log">Log an activity</button></div>`;
    const w = weekVolumes(), mx = Math.max(...w.map(x => Math.max(x.plan, x.done)), 1);
    right = `<div><h3>Your season, week by week</h3><div class="season">${w.map(x => {
      const cur = t >= x.start && t <= x.end, top = Math.max(x.plan, x.done), h = top / mx * 100;
      return `<button data-week="${x.start}" ${cur ? 'aria-current="true"' : ''} data-tip="${esc(`Week ${x.n}, ${PHASES[x.phase]}${x.cut ? ', lighter' : ''}\n${volText(x.plan)} planned\n${volText(x.done)} done`)}" aria-label="Week ${x.n}: ${volText(x.plan)} planned, ${volText(x.done)} done"><i style="height:${Math.max(h, 2)}%"><u style="height:${top ? x.done / top * 100 : 0}%"></u></i></button>`;
    }).join('')}</div><div class="keys"><span><i style="background:#fff"></i>Done</span><span><i style="background:#ffffff4d"></i>Planned</span><span style="margin-left:auto">${date(w[0].start)} to ${date(plan.date)}</span></div></div>`;
  } else hero = `<h1>Give your training a goal</h1><p style="margin-top:12px">Your log is ready. A goal turns it into a plan with paces that fit you.</p><div class="row"><button class="main" data-act="goal">Set a goal</button><button data-act="log">Log an activity</button></div>`;
  const wkS = E.monday(t), week = plan ? plan.sessions.filter(s => s.date >= wkS && s.date <= E.addDays(wkS, 6)) : [];
  const notes = E.advice({ plan, acts, profile: F.hp, today: t, off: d => H.wasOff(F.health, d, t) });
  if (plan && plan.date >= t && plan.date <= E.addDays(t, 13)) {            // races are never rewritten, so say it plainly
    const l = H.levels(F.health, t, t).lv[E.GOALS[plan.goal].sport];
    if (l) notes.unshift({ level: l === 2 ? 'bad' : 'warn', text: l === 2 ? 'Your race is close and your health log says stop. Racing now risks a much longer layoff, so consider deferring.' : 'Your race is close and you are not fully fit. Racing all-out is not advised until you are back to normal.' });
  }
  const wkActs = acts.filter(a => a.date >= wkS && a.date <= t), sum = (f, l) => (l || wkActs).reduce((x, a) => x + (f(a) || 0), 0);
  const series = E.loadSeries(acts, F.hp, t), last = series[series.length - 1];
  const gs = plan && E.GOALS[plan.goal], gf = gs && F.fit[gs.sport];
  const pred = gf && (gs.sport === 'run' ? E.predictRun(gf.value, gs.dist, F.weekKm) : E.predictRow(gf.value, gs.dist));
  return `<div class="hero">${LANES}<div class="wrap"><div>${hero}</div>${right}</div></div>${healthStrip()}
  <section class="band"><div class="wrap stats">
    <div><b>${mins(sum(a => a.dur))}</b><span>Trained this week</span></div>
    ${pred ? `<div><b>${gs.sport === 'row' ? split(pred) : hms(pred)}</b><span>${esc(gs.name)} form today${gf.floor ? ' (at least)' : ''}</span></div>` : ''}
    ${plan && plan.target ? `<div><b>${gs.sport === 'row' ? split(plan.target) : hms(plan.target)}</b><span>${esc(gs.name)} target</span></div>` : ''}
    ${last ? `<div><b>${last.fitness.toFixed(0)}</b><span>Fitness, ${series.length > 28 ? trend(series) : 'building a baseline'}</span></div>` : ''}
  </div></section>
  <section class="band"><div class="wrap cols wide"><div>
    <div class="row between"><h2>${week.length ? 'This week' : 'Recent activities'}</h2><button data-act="log">Log an activity</button></div>
    <ul class="list">${week.length ? week.map(s => sessionItem(s, true)).join('') : acts.slice(0, 7).map(actItem).join('')}</ul></div>
    <div><h2>Coach notes</h2>${notes.length ? notes.map(noteHtml).join('') : '<p class="soft" style="margin-top:12px">Nothing to flag. Keep easy days easy, and log how hard each session felt.</p>'}
    ${gf && gf.floor ? noteHtml({ level: 'warn', text: `Your ${gs.sport === 'run' ? 'paces' : 'splits'} come from training sessions only, so they may be too gentle. A race or time trial will set them properly.` }) : ''}
    ${plan && !gf ? noteHtml({ level: 'warn', text: 'No recent result yet, so targets use effort (RPE). Log a race, time trial or steady session to unlock paces.' }) : ''}</div></div></section>`;
}
function trend(series) {
  const d = series[series.length - 1].fitness - series[series.length - 29].fitness;
  return Math.abs(d) < 1 ? 'level over 4 weeks' : `${d > 0 ? 'up' : 'down'} ${Math.abs(d).toFixed(0)} in 4 weeks`;
}

function viewPlan() {
  const { plan, t } = F;
  if (!plan) return `<section class="band"><div class="wrap"><h1>Plan</h1><div class="empty"><h3>No goal set</h3><p style="margin:8px 0 16px">Choose a race and a date. The plan starts from what you do now and builds towards race day.</p><button class="main" data-act="goal">Set a goal</button></div></div></section>`;
  const g = E.GOALS[plan.goal], w = weekVolumes(), f = F.fit[g.sport];
  const vol = g.sport === 'run' ? F.weekKm : 0, weeks = Math.max(0, Math.floor(E.diffDays(t, plan.date) / 7));
  const checks = plan.date > t ? E.goalCheck(plan.goal, plan.target, f && f.value, weeks, Math.max(vol, plan.vol || 0)).filter(c => !c.setup) : [];
  return `<section class="band"><div class="wrap"><div class="row between"><div><h1>${esc(g.name)}${plan.target ? ' in ' + (g.sport === 'row' ? split(plan.target) : hms(plan.target)) : ''}</h1><p class="soft">${date(plan.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
    <div class="row"><button data-act="goal">Change or rebuild</button>${plan.date >= t ? '<button data-act="calendar">Add to calendar</button>' : ''}<button class="quiet" data-act="clearplan">Remove plan</button></div></div>
    ${checks.map(noteHtml).join('')}</div></section>
  <section class="band"><div class="wrap cols wide"><div><h2>Weeks</h2><div style="margin-top:12px">${w.map(x => {
    const cur = t >= x.start && t <= x.end, ss = plan.sessions.filter(s => s.date >= x.start && s.date <= x.end);
    return `<details class="wk" id="wk-${x.start}" ${cur || openWeeks.has(x.start) ? 'open' : ''}><summary><b>Week ${x.n}</b><span>${PHASES[x.phase]}${x.cut ? ', lighter week' : ''}${cur ? ', now' : ''}</span><span class="soft num">${x.start <= t && x.done ? volText(x.done) + ' of ' : ''}${volText(x.plan)}</span></summary><ul class="list">${ss.map(s => sessionItem(s, true)).join('')}</ul></details>`;
  }).join('')}</div></div>
  <div><h2>How this plan works</h2><p style="margin-top:12px">Volume grows gradually from where you are now, with a lighter week after every three. Hard days are never back to back, and at least three quarters of your time stays easy.</p>
  <p style="margin-top:12px">${g.sport === 'run' ? 'No long run goes more than 10% beyond your longest of the previous 30 days, the change most clearly linked to overuse injury.' : 'Most rowing is low-rate UT2 work. Threshold pieces come next, then 1000s and 500s at race split.'}</p>
  <p style="margin-top:12px">Before race day the volume drops but the pace stays, so you arrive fresh without losing sharpness.</p>${zonesTable(g.sport)}</div></div></section>`;
}
const openWeeks = new Set();

function zonesTable(sport) {
  const f = F.fit[sport];
  if (!f) return `<h3 style="margin-top:28px">Your ${sport === 'run' ? 'paces' : 'splits'}</h3><p class="soft" style="margin-top:8px">Add a recent result in your profile, or log a race or time trial.</p>`;
  let rows;
  if (sport === 'run') {
    const P = E.runPaces(f.value, F.weekKm), r = a => Array.isArray(a) ? `${pace(a[1])}-${pace(a[0])}` : pace(a);
    rows = [['Easy and long', r(P.easy), 'easy'], ['Marathon', r(P.marathon), 'steady'], ['Threshold', r(P.threshold), 'threshold'], ['VO2max intervals', r(P.interval), 'hard'], ['Repetitions', r(P.rep), '']];
  } else {
    const S = E.rowSplits(f.value), r = a => Array.isArray(a) ? `${split(a[1])}-${split(a[0])}` : split(a);
    rows = [['UT2, steady', r(S.ut2), 'easy'], ['UT1, firm', r(S.ut1), 'steady'], ['Threshold', r(S.at), 'threshold'], ['VO2max', r(S.tr), 'hard'], ['2k race', r(S.race), '']];
  }
  const hr = rows.some(x => E.hrRange(F.hp, x[2]));
  return `<h3 style="margin-top:28px">Your ${sport === 'run' ? 'paces, min/' + unit() : 'splits, per 500 m'}</h3><table><thead><tr><th>Zone</th><th>${sport === 'run' ? 'Pace' : 'Split'}</th>${hr ? '<th>Heart rate</th>' : ''}</tr></thead><tbody>${rows.map(([n, p, b]) => { const h = E.hrRange(F.hp, b); return `<tr><th>${n}</th><td>${p}</td>${hr ? `<td>${h ? h.join('-') : 'n/a'}</td>` : ''}</tr>`; }).join('')}</tbody></table>
  <p class="soft" style="margin-top:8px;font-size:15px">From ${fmtDist(sport, f.from.dist)} in ${hms(f.from.dur)} on ${date(f.from.date)}${f.floor ? ', a training session, so treat these as a minimum' : ''}.</p>`;
}

let filter = '', search = '', shown = 60;
function actItem(a) {
  return `<li><button class="item" data-edit="${esc(a.id)}"><span>${WEEK[E.dow(a.date)]}<small>${date(a.date)}</small></span><span>${dot(a.sport)}<b>${esc(TYPES[a.type] || '')} ${SPORTS[a.sport] ? SPORTS[a.sport].toLowerCase() : ''}</b><small>${esc([rate(a), a.hr ? a.hr + ' bpm' : '', a.rpe ? 'RPE ' + a.rpe : '', a.notes].filter(Boolean).join(', ').slice(0, 120))}</small></span><span class="amt">${fmtDist(a.sport, a.dist) || mins(a.dur)}<small>${a.dist ? hms(a.dur) : ''}</small></span></button></li>`;
}
function logList() {
  const q = search.toLowerCase(), l = F.acts.filter(a => (!filter || a.sport === filter) && (!q || `${a.notes || ''} ${TYPES[a.type]} ${SPORTS[a.sport]}`.toLowerCase().includes(q)));
  if (!l.length) return `<div class="empty"><h3>${F.acts.length ? 'Nothing matches' : 'No activities yet'}</h3><p style="margin-top:8px">${F.acts.length ? 'Clear the search or pick another sport.' : 'Log your first session, or import your history.'}</p></div>`;
  const months = {};
  l.slice(0, shown).forEach(a => (months[a.date.slice(0, 7)] ||= []).push(a));
  return Object.keys(months).map(m => { const all = l.filter(a => a.date.startsWith(m)); return `<div style="margin-top:28px"><div class="row between"><h2>${date(m + '-01', { month: 'long', year: 'numeric' })}</h2><span class="soft">${all.length} ${all.length === 1 ? 'activity' : 'activities'}, ${mins(all.reduce((t, a) => t + a.dur, 0))}</span></div><ul class="list">${months[m].map(actItem).join('')}</ul></div>`; }).join('') +
    (l.length > shown ? '<div class="row" style="margin-top:20px"><button data-act="more">Show more</button></div>' : '');
}
function viewLog() {
  return `<section class="band"><div class="wrap"><div class="row between"><h1>Log</h1><div class="row"><button data-act="strava">Sync from Strava</button><button data-act="import">Import</button><button data-act="export">Back up</button><button class="main" data-act="log">Log an activity</button></div></div>
  <div class="row" style="margin-top:18px"><div class="chips">${['', ...Object.keys(SPORTS)].map(s => `<label><input type="radio" name="filter" value="${s}" ${filter === s ? 'checked' : ''}><span>${s ? SPORTS[s] : 'All'}</span></label>`).join('')}</div><input id="search" type="search" placeholder="Search notes" aria-label="Search notes" value="${esc(search)}" style="flex:1 1 180px;width:auto"></div>
  <div id="log-list">${logList()}</div></div></section>`;
}

function viewProgress() {
  const { acts, t } = F;
  if (!acts.length) return `<section class="band"><div class="wrap"><h1>Progress</h1><div class="empty"><h3>Your trends will appear here</h3><p style="margin:8px 0 16px">Log or import a few sessions to see fitness, volume and race predictions.</p><button class="main" data-act="log">Log an activity</button></div></div></section>`;
  const r = F.fit.run, w = F.fit.row;
  const RD = [[5000, '5K'], [10000, '10K'], [21097.5, 'Half marathon'], [42195, 'Marathon']], WD = [[2000, '2k'], [5000, '5k'], [6000, '6k'], [10000, '10k']];
  const best = (sport, d) => acts.filter(a => a.sport === sport && a.dist >= d * 0.995 && a.dist <= d * 1.04).map(a => ({ s: a.dur / a.dist * d, a })).sort((x, y) => x.s - y.s)[0];
  const table = (sport, ds, pred, fmt) => `<table><thead><tr><th>Distance</th><th>Best logged</th><th>Predicted now</th></tr></thead><tbody>${ds.map(([d, n]) => { const b = best(sport, d); return `<tr><th>${n}</th><td>${b ? `${fmt(b.s)} <span class="soft">${date(b.a.date)}</span>` : '<span class="soft">None yet</span>'}</td><td>${fmt(pred(d))}</td></tr>`; }).join('')}</tbody></table>`;
  const from = E.addDays(t, -28), zone = [0, 0, 0];
  acts.filter(a => a.date > from && a.date <= t).forEach(a => {
    // A workout's average effort hides its easy parts, so only part of it counts as hard.
    const rpe = a.rpe || 4, hard = a.type === 'race' || a.type === 'test' ? 0.7 : a.type === 'workout' ? 0.4 : rpe >= 7 ? 0.8 : 0, mid = !hard && rpe >= 5 ? 0.8 : 0;
    zone[2] += a.dur * hard; zone[1] += a.dur * mid; zone[0] += a.dur * (1 - hard - mid);
  });
  const zt = zone.reduce((a, b) => a + b, 0) || 1, pct = zone.map(z => Math.round(z / zt * 100));
  const easyOk = pct[0] >= 75;
  return `<section class="band"><div class="wrap"><h1>Progress</h1><div class="cols" style="margin-top:22px">
    <div><h2>Fitness and fatigue</h2><p class="soft" style="margin-top:4px">Fitness is your 42-day training load, fatigue your 7-day load. 100 points a day would be an hour at threshold daily.</p><svg class="chart" id="c-fit" role="img" aria-label="Fitness and fatigue over time"></svg><div class="keys"><span><i style="background:var(--run)"></i>Fitness</span><span><i style="background:var(--row)"></i>Fatigue</span></div><div id="t-fit"></div></div>
    <div><h2>Hours a week</h2><p class="soft" style="margin-top:4px">Every sport counts towards aerobic fitness.</p><svg class="chart" id="c-vol" role="img" aria-label="Training hours per week by sport"></svg><div class="keys" id="k-vol"></div><div id="t-vol"></div></div></div></div></section>
  <section class="band"><div class="wrap cols">${r ? `<div><h2>Running</h2>${table('run', RD, d => E.predictRun(r.value, d, F.weekKm), hms)}<p class="soft" style="margin-top:10px;font-size:15px">Estimated VDOT ${r.value.toFixed(1)}${r.floor ? ' or better' : ''}. The marathon prediction allows for your ${F.weekKm.toFixed(0)} km a week: low mileage slows the last 10 km.</p>${zonesTable('run')}</div>` : ''}
    ${w ? `<div><h2>Rowing</h2>${table('row', WD, d => E.predictRow(w.value, d), split)}<p class="soft" style="margin-top:10px;font-size:15px">Estimated 2k power ${Math.round(E.splitToWatts(w.value))} W${w.floor ? ' or better' : ''}.</p>${zonesTable('row')}</div>` : ''}
    <div><h2>How hard you train</h2><div class="split" role="img" aria-label="${pct[0]}% easy, ${pct[1]}% moderate, ${pct[2]}% hard">${pct.map((p, i) => p ? `<i style="flex:${p};background:${['light-dark(#84b9f3,#1757ac)', 'light-dark(#257de0,#338ced)', 'light-dark(#0e3d7e,#b6d5f8)'][i]}"></i>` : '').join('')}</div>
      <div class="keys">${['Easy', 'Moderate', 'Hard'].map((n, i) => `<span><i style="background:${['light-dark(#84b9f3,#1757ac)', 'light-dark(#257de0,#338ced)', 'light-dark(#0e3d7e,#b6d5f8)'][i]}"></i>${n} ${pct[i]}%</span>`).join('')}</div>
      <p style="margin-top:12px">${easyOk ? 'Good balance over the last four weeks. Endurance athletes typically keep about 80% easy.' : 'Aim for about 80% easy. Too much middling effort adds fatigue without much extra gain.'}</p><p class="soft" style="margin-top:6px;font-size:15px">Estimated from session type and RPE over four weeks.</p></div></div></section>`;
}

/* ---------- charts ---------- */
const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200];
const axis = max => { const st = NICE.find(s => max / s <= 4) || 500; return { st, top: Math.max(st, Math.ceil(max / st) * st) }; };
function frame(svg, max, W, H, u) {
  const { st, top } = axis(max), x0 = 34, y = v => H - 24 - v / top * (H - 40); let g = '';
  for (let v = 0; v <= top; v += st) g += `<line x1="${x0}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${x0 - 8}" y="${y(v) + 4}" text-anchor="end">${v}${u || ''}</text>`;
  return { g, y, x0 };
}
function drawCharts() {
  const a = $('#c-fit'), b = $('#c-vol');
  if (!a) return;
  const W = a.clientWidth, H = 240, t = F.t;
  { const s = E.loadSeries(F.acts, F.hp, t).slice(-182), max = Math.max(...s.map(p => Math.max(p.fitness, p.fatigue)), 1), f = frame(a, max, W, H);
    const x = i => f.x0 + 4 + (s.length > 1 ? i / (s.length - 1) : 1) * (W - f.x0 - 12), path = k => s.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + f.y(p[k]).toFixed(1)).join('');
    let lab = '', lastX = -99;
    s.forEach((p, i) => { if (p.date.endsWith('-01') && x(i) - lastX > 44 && x(i) < W - 24) { lab += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${date(p.date, { month: 'short' })}</text>`; lastX = x(i); } });
    const line = (k, c) => `<path d="${path(k)}" fill="none" stroke="var(--${c})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(s.length - 1)}" cy="${f.y(s[s.length - 1][k])}" r="4" fill="var(--${c})" stroke="var(--bg)" stroke-width="2"/>`;
    a.innerHTML = f.g + lab + line('fatigue', 'row') + line('fitness', 'run') + `<line id="cross" y1="10" y2="${H - 24}" stroke="var(--soft)" visibility="hidden"/>`;
    a.onpointermove = e => { const r = a.getBoundingClientRect(), i = E.clamp(Math.round((e.clientX - r.left - f.x0 - 4) / (W - f.x0 - 12) * (s.length - 1)), 0, s.length - 1), p = s[i], c = $('#cross'); c.setAttribute('x1', x(i)); c.setAttribute('x2', x(i)); c.setAttribute('visibility', 'visible'); tip(`${date(p.date)}\nFitness ${p.fitness.toFixed(0)}\nFatigue ${p.fatigue.toFixed(0)}\nForm ${p.form.toFixed(0)}`, e.clientX, e.clientY); };
    a.onpointerleave = () => { $('#cross').setAttribute('visibility', 'hidden'); tip(); };
    const wk = s.filter((p, i) => (s.length - 1 - i) % 7 === 0).reverse();
    $('#t-fit').innerHTML = dataTable(['Week to', 'Fitness', 'Fatigue', 'Form'], wk.map(p => [date(p.date), p.fitness.toFixed(0), p.fatigue.toFixed(0), p.form.toFixed(0)])); }
  { const n = W < 420 ? 10 : 16, m0 = E.monday(t), weeks = Array.from({ length: n }, (_, i) => { const st = E.addDays(m0, (i - n + 1) * 7), en = E.addDays(st, 6), o = { st }; for (const k in SPORTS) o[k] = 0; F.acts.forEach(q => { if (q.date >= st && q.date <= en) o[q.sport in SPORTS ? q.sport : 'other'] += q.dur / 3600; }); return o; });
    const tot = w => Object.keys(SPORTS).reduce((s, k) => s + w[k], 0), used = Object.keys(SPORTS).filter(k => weeks.some(w => w[k])), W2 = b.clientWidth, f = frame(b, Math.max(...weeks.map(tot), 1), W2, H, ' h');
    const slot = (W2 - f.x0 - 4) / n, bw = Math.min(24, slot - 4); let g = '', lx = -99;
    weeks.forEach((w, i) => {
      const cx = f.x0 + 4 + slot * (i + 0.5); let acc = 0; const ks = used.filter(k => w[k]);
      ks.forEach((k, j) => { const y1 = f.y(acc), y0 = f.y(acc + w[k]), h = Math.max(1, y1 - y0 - (j ? 2 : 0)), top = j === ks.length - 1, r = top ? Math.min(4, h) : 0; acc += w[k]; g += `<path fill="var(--${k})" d="M${cx - bw / 2} ${y0 + h}V${y0 + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${y0 + h}z"/>`; });
      if (cx - lx > 62 && cx < W2 - 18) { g += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${date(w.st)}</text>`; lx = cx; }
      g += `<rect x="${cx - slot / 2}" y="0" width="${slot}" height="${H - 24}" fill="transparent" data-tip="${esc(`Week of ${date(w.st)}\n${used.filter(k => w[k]).map(k => `${SPORTS[k]} ${w[k].toFixed(1)} h`).join('\n') || 'No training'}`)}"/>`;
    });
    b.innerHTML = f.g + g;
    $('#k-vol').innerHTML = used.map(k => `<span><i style="background:var(--${k})"></i>${SPORTS[k]}</span>`).join('');
    $('#t-vol').innerHTML = dataTable(['Week of', ...used.map(k => SPORTS[k]), 'Total'], [...weeks].reverse().map(w => [date(w.st), ...used.map(k => w[k].toFixed(1)), tot(w).toFixed(1) + ' h'])); }
}
const dataTable = (h, rows) => `<details class="data"><summary>Show as a table</summary><div class="scroll"><table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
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
dlg.addEventListener('close', () => { openForm = null; dlg.innerHTML = ''; });
const val = id => { const e = $('#' + id); return e ? e.value.trim() : ''; };
const n = id => { const v = parseFloat(val(id).replace(',', '.')); return Number.isFinite(v) ? v : 0; };
const hmsFields = (p, sec, tenths) => { sec = sec || 0; const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = tenths ? Math.round(sec % 60 * 10) / 10 : Math.round(sec % 60); return `<div class="hms">${[['h', 'Hours', h], ['m', 'Minutes', m], ['s', 'Seconds', s]].map(([k, l, v]) => `<label><input id="${p}-${k}" inputmode="decimal" autocomplete="off" value="${sec ? v : ''}"><span>${l}</span></label>`).join('')}</div>`; };
const readHms = p => n(p + '-h') * 3600 + n(p + '-m') * 60 + n(p + '-s');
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

function logForm(arg) {
  const old = arg && arg.edit && F.acts.find(a => a.id === arg.edit), s = arg && arg.session && F.plan && F.plan.sessions.find(x => x.id === arg.session);
  const pre = arg && arg.pre, a = old || (pre ? { type: 'easy', rpe: 3, ...pre } : s ? { sport: s.sport, date: s.date > F.t ? F.t : s.date, dist: s.test ? s.steps.find(x => x.z === 'max').d : s.sport === 'run' || s.race ? s.dist : 0, type: s.race ? 'race' : s.test ? 'test' : s.kind === 'long' ? 'long' : s.kind === 'easy' ? 'easy' : 'workout', rpe: s.race ? 10 : s.test ? 10 : { easy: 3, long: 4, steady: 6, threshold: 7, hard: 8 }[s.kind] } : { sport: F.acts[0] ? F.acts[0].sport : 'run', date: '', type: 'easy', rpe: 3 });
  show(`<form id="f-log" novalidate><h2 id="dlg-title">${old ? 'Edit activity' : pre ? 'Check this workout' : s ? 'Log: ' + esc(s.title.toLowerCase()) : 'Log an activity'}</h2>${pre ? '<p class="soft">Sent from your iPhone. Some details were missing or had no units, so check them before saving.</p>' : ''}<div class="fields">
    <fieldset class="full"><legend>Sport</legend><div class="chips">${Object.keys(SPORTS).map(k => `<label><input type="radio" id="l-sport-${k}" name="sport" value="${k}" ${k === a.sport ? 'checked' : ''}><span>${SPORTS[k]}</span></label>`).join('')}</div></fieldset>
    ${field('l-date', 'Date', `<input id="l-date" type="date" value="${a.date || F.t}">`)}
    ${field('l-type', 'Type', `<select id="l-type">${options(TYPES, a.type)}</select>`)}
    ${field('l-dist', `Distance, <span id="l-unit" style="display:contents">${dUnit(a.sport)}</span>`, `<input id="l-dist" inputmode="decimal" autocomplete="off" value="${a.dist ? fromM(a.dist, a.sport) : ''}">`)}
    <fieldset><legend>Time</legend>${hmsFields('l', a.dur, true)}</fieldset>
    <p class="full soft" id="l-out" role="status"></p>
    <div class="full"><label class="f" for="l-rpe"><span>How hard did it feel? <span id="l-rpe-out" style="font-weight:400"></span></span><input id="l-rpe" type="range" min="1" max="10" step="1" value="${a.rpe || 4}"></label></div>
    ${field('l-hr', 'Average heart rate', `<input id="l-hr" inputmode="numeric" autocomplete="off" value="${a.hr || ''}">`, 'Optional, in bpm')}
    ${field('l-notes', 'Notes', `<textarea id="l-notes" rows="2" maxlength="1000">${esc(a.notes)}</textarea>`, 'Optional')}</div>
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save activity</button><button type="button" data-act="close">Cancel</button>${old ? `<button type="button" class="quiet push" data-del="${esc(old.id)}">Delete</button>` : ''}</div></form>`, 'log', arg);
  const sport = () => $('input[name=sport]:checked').value; let unitNow = a.sport;
  const upd = e => {
    if (e && e.target.name === 'sport') { const v = n('l-dist'); if (v) $('#l-dist').value = fromM(toM(v, unitNow), sport()); unitNow = sport(); $('#l-unit').textContent = dUnit(unitNow); }
    if (e && e.target.id === 'l-type') $('#l-rpe').value = TYPE_RPE[val('l-type')];
    const max = ['race', 'test'].includes(val('l-type')), r = rate({ sport: sport(), dist: toM(n('l-dist'), sport()), dur: readHms('l') });
    $('#l-out').textContent = [r, max ? 'Enter only the all-out part, without warm-up. It sets your training targets.' : ''].filter(Boolean).join('. ') || 'Add distance and time to see your pace.';
    $('#l-rpe-out').textContent = `${val('l-rpe')} of 10, ${RPE[val('l-rpe')].toLowerCase()}`;
  };
  dlg.oninput = upd; upd();
  $('#f-log').onsubmit = e => {
    e.preventDefault();
    const sp = sport(), dist = Math.round(toM(n('l-dist'), sp)), dur = readHms('l'), hr = Math.round(n('l-hr')), type = val('l-type'), d = val('l-date');
    if (!d) return fail('Add a date.');
    if (d > today()) return fail('That date is in the future.');
    if (!(dur >= 10)) return fail('Add how long it took.');
    if (dur > 172800) return fail('That is over 48 hours. Check the time.');
    if (!dist && ['run', 'row'].includes(sp)) return fail('Add the distance, so your targets can be worked out.');
    if (sp === 'run' && dist / dur > 8) return fail('That is faster than world-record pace. Check the distance and time.');
    if (sp === 'row' && (dist / dur > 7 || dur / dist * 500 > 400)) return fail('That split does not look right. Distance is in metres, for example 2000.');
    if (hr && (hr < 40 || hr > 230)) return fail('Average heart rate should be between 40 and 230.');
    const id = old ? old.id : newId(), planId = old ? old.planId : s ? s.id : undefined, before = F.fit;
    const rec = { id, at: old ? old.at : Date.now(), sport: sp, date: d, type, dist, dur, rpe: +val('l-rpe'), notes: val('l-notes') };
    if (hr) rec.hr = hr; if (pre && pre.start && pre.date === d) rec.start = pre.start; if (planId) rec.planId = planId;
    dlg.close(); Store.set('a-' + id, rec);
    const now = F.fit[sp], was = before[sp];
    const better = now && was && now.from.date === d && (sp === 'run' ? now.value > was.value + 0.2 : now.value < was.value - 0.3);
    toast(better ? `Saved. New best form, so your ${sp === 'run' ? 'paces' : 'splits'} have been updated.` : old ? 'Changes saved' : 'Activity saved');
  };
}
function sessionCard(id) {
  const s = F.plan.sessions.find(x => x.id === id); if (!s) return;
  const a = F.m[id];
  show(`<div class="body"><p class="soft">${date(s.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p><h2 id="dlg-title">${esc(s.title)}, ${amount(s)}</h2><p>${esc(s.why)}</p>${steps(s)}
    ${s.was ? `<div class="note warn"><b>Eased</b><span>The plan had ${esc(H.lower(s.was))}. It comes back when your health log improves.</span><button data-act="health">Open health log</button></div>` : ''}
    ${a ? `<div class="note ok"><b>Done</b><span>${esc([fmtDist(a.sport, a.dist), hms(a.dur), rate(a)].filter(Boolean).join(', '))}</span></div>` : ''}
    ${!a && !s.race ? `<div style="margin-top:18px">${field('s-date', 'Move to', `<input id="s-date" type="date" value="${s.date}" min="${F.t}" max="${E.addDays(F.plan.date, -1)}">`, 'Keep a day between hard sessions.')}</div>` : ''}<p class="err" id="err" role="alert"></p>
    <div class="actions">${a ? `<button class="main" data-edit="${esc(a.id)}">Edit activity</button>` : s.date <= F.t && !s.rest ? `<button class="main" data-logsession="${esc(id)}">Log this session</button>` : ''}${!a && !s.race ? `<button data-move="${esc(id)}">Move</button><button data-skip="${esc(id)}">${s.skip ? 'Restore' : 'Skip'}</button>` : ''}<button data-act="close" class="quiet push">Close</button></div></div>`);
}
function changeSession(id, change) {
  const p = Store.plan; Store.set('plan', { ...p, sessions: p.sessions.map(s => s.id === id ? { ...s, ...change } : s).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0) });
}

function goalForm() {
  const p = Store.plan && Store.plan.date > F.t ? Store.plan : null, g0 = p ? p.goal : F.plan ? F.plan.goal : 'run10k', days = p ? p.days : [1, 3, 5, 6];
  show(`<form id="f-goal" novalidate><h2 id="dlg-title">${p ? 'Change or rebuild your plan' : 'Set a goal'}</h2><p class="soft">${p ? 'Past weeks stay in place. The rest is rebuilt from today.' : 'You can change all of this later.'}</p><div class="fields">
    <fieldset class="full"><legend>Goal</legend><div class="chips">${Object.entries(E.GOALS).map(([k, g]) => `<label><input type="radio" id="g-${k}" name="goal" value="${k}" ${k === g0 ? 'checked' : ''}><span>${g.name}</span></label>`).join('')}</div></fieldset>
    ${field('g-date', 'Race or test date', `<input id="g-date" type="date" value="${p ? p.date : ''}" min="${E.addDays(F.t, 7)}" max="${E.addDays(F.t, 371)}">`, '<span id="g-weeks"></span>')}
    <fieldset><legend>Target time</legend>${hmsFields('g', p && p.target, true)}<span class="hint">Optional. Leave blank to train from current fitness.</span></fieldset>
    <fieldset class="full"><legend>Days you can train</legend><div class="chips">${WEEK.map((d, i) => `<label><input type="checkbox" id="g-day-${i}" name="day" value="${i}" ${days.includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div></fieldset>
    ${field('g-long', 'Longest session on', `<select id="g-long">${options(Object.fromEntries(WEEK.map((d, i) => [i, d])), String(p ? p.longDay : 6))}</select>`)}
    ${field('g-cross', 'Swap one easy day for', `<select id="g-cross"></select>`)}
    ${field('g-vol', '<span id="g-vol-l"></span>', '<input id="g-vol" inputmode="decimal" autocomplete="off">', '<span id="g-vol-h"></span>')}
    ${field('g-longest', '<span id="g-lg-l"></span>', '<input id="g-longest" inputmode="decimal" autocomplete="off">', 'Used to keep your long sessions safe')}
    <fieldset class="full" id="g-bench"><legend>A recent best effort</legend><div class="fields" style="margin:0"><div><select id="g-bd" aria-label="Distance of your recent best effort"></select></div>${hmsFields('g-b', 0, true)}</div><span class="hint" id="g-bh"></span></fieldset></div>
    <div id="g-check" aria-live="polite"></div><p class="err" id="err" role="alert"></p><div class="actions"><button class="main">${p ? 'Rebuild plan' : 'Create plan'}</button><button type="button" data-act="close">Cancel</button></div></form>`, 'goal');
  const key = () => $('input[name=goal]:checked').value; let sport = null;
  const read = () => {
    const goal = key(), g = E.GOALS[goal], run = g.sport === 'run', k = run && miles() ? MI / 1000 : 1, bt = readHms('g-b'), bd = +val('g-bd');
    const prof = bt ? { ...F.profile, bench: { ...(F.profile.bench || {}), [g.sport]: { dist: bd, dur: bt, date: F.t } } } : F.profile;
    return { goal, g, date: val('g-date'), target: readHms('g') || null, days: $$('input[name=day]:checked').map(x => +x.value), longDay: +val('g-long'), cross: val('g-cross'), vol: n('g-vol') * k, longest: n('g-longest') * k, prof, bt, bd, fit: E.estimateFitness(F.acts, prof, g.sport, F.t) };
  };
  const upd = () => {
    const g = E.GOALS[key()], run = g.sport === 'run';
    if (sport !== g.sport) {
      sport = g.sport; const k = run && miles() ? 1000 / MI : 1, v = E.weeklyVolume(F.acts, sport, F.t, 4) * k, l = E.longestRecent(F.acts, sport, F.t) * k;
      $('#g-vol-l').textContent = run ? `Current weekly distance, ${unit()}` : 'Current weekly rowing, minutes'; $('#g-lg-l').textContent = run ? `Longest run this month, ${unit()}` : 'Longest row this month, minutes';
      $('#g-vol').value = v ? v.toFixed(0) : ''; $('#g-longest').value = l ? l.toFixed(run ? 1 : 0) : ''; $('#g-vol-h').textContent = v ? 'From your last four weeks. Correct it if the log is incomplete.' : 'A typical recent week. Be honest, not hopeful.';
      $('#g-cross').innerHTML = options({ '': 'Nothing', ...(run ? { bike: 'Cycling', row: 'Rowing', swim: 'Swimming' } : { run: 'Running', bike: 'Cycling', swim: 'Swimming' }) }, p && E.GOALS[p.goal].sport === sport ? p.cross : '');
      $('#g-bd').innerHTML = options(run ? RUN_D : ROW_D, run ? '5000' : '2000');
      const f = F.fit[sport]; $('#g-bh').textContent = f ? `Optional. We already have ${fmtDist(sport, f.from.dist)} in ${hms(f.from.dur)}${f.floor ? ' from training' : ''}.` : 'From the last few months. If you have none, leave it blank and train by effort.';
    }
    const o = read(), w = o.date ? Math.floor(E.diffDays(F.t, o.date) / 7) : null;
    $('#g-weeks').textContent = w === null ? `${g.weeks} weeks is ideal: around ${date(E.addDays(F.t, g.weeks * 7))}` : `${w} weeks away. ${g.weeks} is ideal.`;
    $('#g-check').innerHTML = w > 0 ? E.goalCheck(o.goal, o.target, o.fit && o.fit.value, w, o.vol).map(noteHtml).join('') : '';
  };
  dlg.oninput = upd; upd();
  $('#f-goal').onsubmit = e => {
    e.preventDefault();
    const o = read();
    if (!o.date) return fail('Choose a date for your race or test.');
    if (o.target && o.target / o.g.dist * 1000 < (o.g.sport === 'run' ? 140 : 150)) return fail('That target is beyond world-record pace. Check hours, minutes and seconds.');
    if (o.bt && (o.g.sport === 'run' ? o.bt / o.bd * 1000 < 140 : o.bt / o.bd * 500 < 70)) return fail('That best effort is too fast to be right. Check hours, minutes and seconds.');
    let built;
    try { built = E.buildPlan({ ...o, fit: o.fit && o.fit.value, today: F.t }); } catch (x) { return fail(x.message); }
    let { sessions, weeks } = built;
    if (p && p.goal === o.goal) {                                         // keep history when rebuilding the same goal
      const s0 = weeks[0].start, doneToday = p.sessions.find(s => s.date === F.t && F.m[s.id]);
      if (doneToday) sessions = sessions.filter(s => s.date !== F.t);
      sessions = [...p.sessions.filter(s => s.date < F.t || s === doneToday), ...sessions];
      weeks = [...p.weeks.filter(w => w.start < s0), ...weeks].map((w, i) => ({ ...w, n: i + 1 }));
    }
    dlg.close();
    const plan = { goal: o.goal, date: o.date, target: o.target, days: o.days, longDay: o.longDay, cross: o.cross, vol: o.vol, created: F.t, sessions, weeks };
    Store.setMany({ plan, ...(o.bt ? { profile: o.prof } : {}) });
    location.hash = '#plan'; toast('Your plan is ready');
  };
}
function profileForm() {
  const p = F.profile, b = (p.bench && p.bench.run) || {}, w = (p.bench && p.bench.row) || {};
  show(`<form id="f-prof" novalidate><h2 id="dlg-title">Profile</h2><p class="soft">Heart-rate zones use these. Everything is optional.</p><div class="fields">
    ${field('p-units', 'Running and cycling units', `<select id="p-units">${options({ km: 'Kilometres', mi: 'Miles' }, p.units || 'km')}</select>`)}
    ${field('p-age', 'Age', `<input id="p-age" inputmode="numeric" autocomplete="off" value="${p.age || ''}">`, 'Estimates maximum heart rate')}
    ${field('p-max', 'Maximum heart rate', `<input id="p-max" inputmode="numeric" autocomplete="off" value="${p.maxHr || ''}">`, 'Better than an estimate, if you have measured it')}
    ${field('p-rest', 'Resting heart rate', `<input id="p-rest" inputmode="numeric" autocomplete="off" value="${p.restHr || ''}">`, 'Taken on waking')}
    <fieldset class="full"><legend>Recent running result</legend><div class="fields" style="margin:0"><select id="p-rd" aria-label="Running distance">${options(RUN_D, String(b.dist || 5000))}</select>${hmsFields('p-r', b.dur, true)}</div></fieldset>
    <fieldset class="full"><legend>Recent rowing result</legend><div class="fields" style="margin:0"><select id="p-wd" aria-label="Rowing distance">${options(ROW_D, String(w.dist || 2000))}</select>${hmsFields('p-w', w.dur, true)}</div></fieldset></div>
    <p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Save profile</button><button type="button" data-act="close">Cancel</button>${Store.isSample ? '' : '<button type="button" class="quiet push" data-act="sample">View sample data</button>'}</div></form>`, 'profile');
  $('#f-prof').onsubmit = e => {
    e.preventDefault();
    const age = Math.round(n('p-age')), mx = Math.round(n('p-max')), rs = Math.round(n('p-rest')), rt = readHms('p-r'), wt = readHms('p-w'), rd = +val('p-rd'), wd = +val('p-wd');
    if (age && (age < 10 || age > 100)) return fail('Age should be between 10 and 100.');
    if (mx && (mx < 120 || mx > 230)) return fail('Maximum heart rate should be between 120 and 230.');
    if (rs && (rs < 28 || rs > 110)) return fail('Resting heart rate should be between 28 and 110.');
    if (rt && rt / rd * 1000 < 140 || wt && wt / wd * 500 < 70) return fail('One of those results is too fast to be right. Check hours, minutes and seconds.');
    const out = { ...p, units: val('p-units') }, set = (k, v) => { if (v) out[k] = v; else delete out[k]; };
    set('age', age); set('maxHr', mx); set('restHr', rs);
    const keep = (o, d, t) => o.dist === d && Math.abs((o.dur || 0) - t) < 0.06 ? o : { dist: d, dur: t, date: F.t };
    out.bench = {}; if (rt) out.bench.run = keep(b, rd, rt); if (wt) out.bench.row = keep(w, wd, wt);
    dlg.close(); Store.set('profile', out); toast('Profile saved');
  };
}

/* ---------- files ---------- */
const FREE_ROUTES = [                                                      // Strava's full archive is for years of history; stravaForm handles the regular top-up
  ['Apple Watch and Apple Fitness', ['On your iPhone, open the <b>Health</b> app and tap your picture, top right.', 'Tap <b>Export All Health Data</b>. It can take a few minutes.', 'Choose <b>Save to Files</b>, then pick <b>export.zip</b> below.'], 'Every workout in the Fitness app is included. The file is read on your device, and only workouts, average resting heart rate and age are kept.'],
  ['Strava, full history', ['On strava.com in a browser, go to <b>Settings</b>, then <b>My Account</b>.', 'Under <b>Download or Delete Your Account</b>, choose <b>Get Started</b>, then <b>Request Your Archive</b>. Do not press the delete button.', 'Strava emails you a zip. Pick it below, no need to open it.'], 'Only worth it once, for years of history. For regular updates use <b>Sync from Strava</b> on the Log page.'],
  ['Garmin, Coros, Polar, Suunto and others', ['Open a workout on the watch maker\'s website.', 'Export it as <b>TCX</b> or <b>GPX</b>. TCX is best.', 'Pick one or more files below.'], '']
];
function importForm() {
  show(`<div class="body"><h2 id="dlg-title">Import workouts</h2><p class="soft">Import again whenever you like. Workouts you already have are skipped.</p>
    ${FREE_ROUTES.map(([t, st, note], i) => `<details class="wk" ${i ? '' : 'open'}><summary><b>${t}</b></summary><ol class="how">${st.map(x => `<li>${x}</li>`).join('')}</ol>${note ? `<p class="soft" style="margin-bottom:14px">${note}</p>` : ''}${i ? '' : '<p style="margin-bottom:14px"><button data-act="shortcut">Add new workouts automatically</button></p>'}</details>`).join('')}
    <div style="margin-top:16px">${field('i-since', 'How far back', `<select id="i-since">${options([['365', 'Last 12 months'], ['120', 'Last 4 months'], ['30', 'Last month'], ['36500', 'Everything']], '365')}</select>`)}</div>
    <p id="i-out" class="soft" role="status" style="margin-top:14px"></p>
    <div class="actions"><button class="main" data-act="pick">Choose files</button><button data-act="close">Cancel</button></div></div>`);
}
/* Put activities into `add`, skipping ones already logged or older than `since`. */
function mergeNew(list, since, add) {
  const byDay = {}, out = { count: 0, dup: 0, old: 0 };
  const logged = Store.acts.map(x => add['a-' + x.id] || x), waiting = Object.keys(add).filter(k => k.startsWith('a-') && !logged.includes(add[k])).map(k => add[k]);
  [...logged, ...waiting].forEach(x => (byDay[x.date] ||= []).push(x));
  for (const a of list) {
    if (a.date > F.t) continue;
    if (a.date < since) { out.old++; continue; }
    const near = [-1, 0, 1].flatMap(i => byDay[E.addDays(a.date, i)] || []), same = near.find(x => Importers.isDuplicate(a, x));
    if (same) {                                                           // keep the first copy, but fill gaps such as heart rate
      out.dup++; const more = {}; if (a.hr && !same.hr) more.hr = a.hr; if (a.start && !same.start) more.start = a.start; if (a.dist && !same.dist) more.dist = a.dist;
      if (Object.keys(more).length) add['a-' + same.id] = { ...(add['a-' + same.id] || same), ...more };
      continue;
    }
    const id = newId(), rec = { id, at: Date.now(), type: a.sport === 'run' && a.dist >= 16000 ? 'long' : 'easy', ...a };
    add['a-' + id] = rec; (byDay[a.date] ||= []).push(rec); out.count++;
  }
  return out;
}
/* Strava charges for its API, so this reads the list a person copies from their own activities page. */
function stravaForm() {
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
      : `<p><b>${found.count} new</b>${found.dup ? `, ${found.dup} already in your log` : ''}</p><ul class="list" style="max-height:260px;overflow:auto">${fresh.slice(0, 50).map(a => `<li style="padding:8px 0" class="row between"><span>${dot(a.sport)}${esc(a.notes || SPORTS[a.sport])}<small class="soft" style="display:block">${SPORTS[a.sport]}, ${date(a.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</small></span><span class="num">${[fmtDist(a.sport, a.dist), hms(a.dur)].filter(Boolean).join(', ')}</span></li>`).join('')}</ul>${fresh.length > 50 ? `<p class="soft">and ${fresh.length - 50} more</p>` : ''}`;
  };
  dlg.oninput = upd; $('#v-text').focus();
  $('#f-strava').onsubmit = e => { e.preventDefault(); if (!found.count) return; dlg.close(); Store.setMany(add); toast(`${found.count} ${found.count === 1 ? 'activity' : 'activities'} added from Strava. Mark any races as Race so they set your paces.`); };
}
async function importFiles(files) {
  const since = E.addDays(F.t, -(+val('i-since') || 365)), add = {}, bad = []; let count = 0, dup = 0, old = 0, prof = null;
  const say = m => { const o = $('#i-out'); if (o) o.textContent = m; };
  for (const f of files) {
    try {
      say(`Reading ${f.name}`);
      if (/\.json$/i.test(f.name)) { const d = JSON.parse(await f.text()).docs; if (!d) throw 0; for (const k in d) if (k === 'profile' || k === 'plan' || /^[ah]-[\w-]+$/.test(k)) { add[k] = d[k]; if (k.startsWith('a-')) count++; } continue; }
      let list, last = -1;
      const progress = p => { const n = Math.round(p * 100); if (n !== last) { last = n; say(`Reading ${f.name}, ${n}%`); } };
      if (/\.(zip|xml)$/i.test(f.name)) {
        const r = await (/zip$/i.test(f.name) ? Importers.parseZip : Importers.parseApple)(f, progress); list = r.list;
        if ((r.age >= 10 && r.age <= 100 && !Store.profile.age) || (r.restHr && !Store.profile.restHr)) prof = { ...Store.profile, ...(r.age >= 10 && r.age <= 100 && !Store.profile.age ? { age: r.age } : {}), ...(r.restHr && !Store.profile.restHr ? { restHr: r.restHr } : {}) };
      } else list = Importers.parseFile(f.name, await f.text());
      const m = mergeNew(list, since, add); count += m.count; dup += m.dup; old += m.old;
    } catch (e) { bad.push(f.name); }
  }
  if (prof && !add.profile) add.profile = prof;
  if (Object.keys(add).length) Store.setMany(add);
  const msg = [`${count} ${count === 1 ? 'activity' : 'activities'} imported`, dup && `${dup} already in your log`, old && `${old} older ones left out`, bad.length && `could not read ${bad.join(', ')}`].filter(Boolean).join('; ') + '.';
  if (bad.length && $('#i-out')) return say(msg + ' Check the file is one of the types above.');
  if (dlg.open) dlg.close();
  toast(msg + (count ? ' Mark any races as Race so they set your paces.' : ''));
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
  const ev = F.plan.sessions.filter(s => s.date >= F.t && !s.skip && !s.rest && !F.m[s.id]).flatMap(s => ['BEGIN:VEVENT', `UID:${s.id}@lane-one`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(s.date)}`, `DTEND;VALUE=DATE:${ymd(E.addDays(s.date, 1))}`, `SUMMARY:${t(`${s.title}, ${amount(s)}`)}`, `DESCRIPTION:${t(plain(steps(s)) + '\n' + s.why)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT']);
  saveFile('lane-one-plan.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lane One//Training plan//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Training plan', ...ev, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n', 'text/calendar', 'Open the file to add your plan. Put it in its own calendar, so it is easy to replace later.');
}

/* ---------- health log ---------- */
const LIGHT = ['Fine to train', 'Ease off', 'Stop and recover'], LCLASS = ['ok', 'warn', 'bad'];
function healthStrip() {
  const l = F.health.filter(r => r.kind !== 'condition' && H.isActive(r, F.t)); if (!l.length) return '';
  return `<section class="band" style="padding-block:18px"><div class="wrap">${l.map(r => { const g = H.guidance(r, F.t), need = r.kind === 'injury' && H.lastCheck(r).date !== F.t; return `<div class="note ${LCLASS[g.level]}"><b>${LIGHT[g.level]}</b><span><strong>${esc(H.title(r))}.</strong> ${esc(g.text)}</span>${r.kind === 'injury' ? `<button data-check="${esc(r.id)}">${need ? 'Check in today' : 'Update check-in'}</button>` : `<button data-heal="${esc(r.id)}">I am better</button>`}</div>`; }).join('')}</div></section>`;
}
const painOf = c => Math.max(c.during || 0, c.morning || 0);
function painChart(r) {
  const c = [...(r.checks || [])].sort((a, b) => a.date < b.date ? -1 : 1).slice(-28); if (c.length < 2) return '';
  return `<p class="soft" style="margin-top:14px;font-size:15px">Worst pain at each check-in, out of 10</p><div class="pain" role="img" aria-label="Pain from ${painOf(c[0])} to ${painOf(c[c.length - 1])} out of 10 over ${c.length} check-ins">${c.map((k, i) => `<span data-tip="${esc(`${date(k.date)}\nDuring ${k.during}, next morning ${k.morning}`)}">${i === 0 || i === c.length - 1 ? `<em>${painOf(k)}</em>` : ''}<i style="height:${Math.max(painOf(k) * 6, 2)}px"></i></span>`).join('')}</div><div class="row between soft" style="font-size:14px;max-width:${c.length * 28}px"><span>${date(c[0].date)}</span><span>${date(c[c.length - 1].date)}</span></div>`;
}
function viewHealth() {
  const now = F.health.filter(r => H.isActive(r, F.t)), temp = now.filter(r => r.kind !== 'condition'), cond = now.filter(r => r.kind === 'condition'), past = F.health.filter(r => !H.isActive(r, F.t));
  const lv = H.levels(F.health, F.t, F.t).lv;
  return `<section class="band"><div class="wrap"><div class="row between"><h1>Health log</h1><div class="row"><button class="main" data-act="injury">Log an injury</button><button data-act="illness">Log an illness</button><button data-act="condition">Add a condition</button></div></div>
    <p style="margin-top:12px">Record what is going on and your plan adjusts. Sore areas get rest while other sports carry on, and normal training returns as you recover.</p>
    ${now.length ? `<h3 style="margin-top:28px">What you can do today</h3><ul class="can">${Object.keys(SPORTS).map(s => `<li class="${LCLASS[lv[s]]}"><b>${SPORTS[s]}</b><span>${['As planned', 'Easy only', 'Not today'][lv[s]]}</span></li>`).join('')}</ul>` : ''}</div></section>
  <section class="band"><div class="wrap cols"><div><h2>Current injuries and illness</h2>${temp.length ? temp.map(r => { const g = H.guidance(r, F.t); return `<div class="case"><div class="row between"><h3>${esc(H.title(r))}</h3><span class="soft">Day ${E.diffDays(r.start, F.t) + 1}</span></div><div class="note ${LCLASS[g.level]}"><b>${LIGHT[g.level]}</b><span>${esc(g.text)}</span></div>${r.notes ? `<p style="margin-top:10px">${esc(r.notes)}</p>` : ''}${painChart(r)}<div class="row" style="margin-top:14px">${r.kind === 'injury' ? `<button class="main" data-check="${esc(r.id)}">Check in</button>` : ''}<button data-heal="${esc(r.id)}">Recovered</button><button class="quiet" data-health="${esc(r.id)}">Edit</button></div></div>`; }).join('') : '<p class="soft" style="margin-top:12px">Nothing logged. Long may it last.</p>'}</div>
  <div><h2>Health conditions</h2>${cond.length ? cond.map(r => { const g = H.guidance(r, F.t); return `<div class="case"><div class="row between"><h3>${esc(H.title(r))}</h3><button class="quiet" data-health="${esc(r.id)}">Edit</button></div><p>${esc(g.text)}</p>${r.notes ? `<p class="soft" style="margin-top:8px">${esc(r.notes)}</p>` : ''}</div>`; }).join('') : '<p class="soft" style="margin-top:12px">Add anything that affects your training, such as asthma, diabetes, pregnancy or heart medicine.</p>'}
  ${past.length ? `<h2 style="margin-top:36px">History</h2><ul class="list">${past.sort((a, b) => a.start < b.start ? 1 : -1).map(r => `<li><button class="item" data-health="${esc(r.id)}" style="grid-template-columns:minmax(0,1fr) auto"><span><b>${esc(H.title(r))}</b><small>${date(r.start)} to ${date(r.end)}</small></span><span class="amt">${E.diffDays(r.start, r.end) + 1} days</span></button></li>`).join('')}</ul>` : ''}</div></div></section>
  <section class="band"><div class="wrap cols"><div><h2>Get help now if</h2><p style="margin-top:10px">You have chest pain or pressure, faint or nearly faint, are breathless out of proportion to the effort, or your heart races or skips at rest. Call your emergency number.</p></div><div><h2>About this log</h2><p style="margin-top:10px">It guides training load and cannot diagnose. Entries are kept with your other data and are not shared with anyone. Backups include them.</p></div></div></section>`;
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
    dlg.close(); Store.set('h-' + r.id, rec); toast(['Good to go. Train as planned.', 'Eased your plan for the next week. Check in again tomorrow.', 'Paused the sports that load it. Check in again tomorrow.'][l]);
  };
}
function backup() {
  saveFile(`lane-one-${today()}.json`, JSON.stringify({ app: 'lane-one', version: 1, saved: new Date().toISOString(), docs: Store.all() }, null, 1), 'application/json', 'Backup saved');
}

/* ---------- sample data: built in memory, never saved ---------- */
function sampleData() {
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

/* ---------- toast and events ---------- */
let toastT;
function toast(msg, undo) {
  const el = $('#toast'); el.textContent = ''; el.append(Object.assign(document.createElement('span'), { textContent: msg }));
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { undo(); el.className = ''; }; el.append(b); } else el.append(Object.assign(document.createElement('span'), { style: 'width:10px' }));
  el.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => { el.className = ''; }, undo ? 9000 : 5000);
}
const ACTS = {
  goal: goalForm, log: () => logForm(), close: () => dlg.close(), import: importForm, strava: stravaForm, shortcut: shortcutForm, pick: () => $('#file').click(), export: backup, calendar, health: () => { if (dlg.open) dlg.close(); location.hash = '#health'; },
  injury: () => healthForm({ kind: 'injury' }), illness: () => healthForm({ kind: 'illness' }), condition: () => healthForm({ kind: 'condition' }),
  more: () => { shown += 100; $('#log-list').innerHTML = logList(); },
  sample: () => { if (dlg.open) dlg.close(); Store.loadSample(sampleData()); location.hash = '#today'; }, endsample: () => Store.endSample(),
  clearplan: () => { const p = Store.plan; Store.set('plan', null); toast('Plan removed. Your log is unchanged.', () => Store.set('plan', p)); }
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (b.id === 'profile-btn') profileForm();
  else if (d.act) ACTS[d.act]();
  else if (d.edit) logForm({ edit: d.edit });
  else if (d.logsession) logForm({ session: d.logsession });
  else if (d.copy) { const i = $('#' + d.copy); i.select(); (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Selected'; }); }
  else if (d.check) checkForm(d.check);
  else if (d.health) healthForm({ id: d.health });
  else if (d.heal) { const r = F.health.find(x => x.id === d.heal); Store.set('h-' + r.id, { ...r, end: E.addDays(F.t, -1) < r.start ? r.start : E.addDays(F.t, -1), closed: true }); toast(r.kind === 'illness' ? 'Glad you are better. The first few days back stay easy after a fever.' : 'Marked as recovered. If you missed more than a week, rebuild your plan from what you do now.', () => Store.set('h-' + r.id, r)); }
  else if (d.delhealth) { const r = F.health.find(x => x.id === d.delhealth); dlg.close(); Store.set('h-' + r.id, null); toast('Entry deleted', () => Store.set('h-' + r.id, r)); }
  else if (d.session) sessionCard(d.session);
  else if (d.week) { openWeeks.add(d.week); location.hash = '#plan'; setTimeout(() => { const w = $('#wk-' + d.week); if (w) { w.open = true; w.scrollIntoView({ block: 'center' }); } }, 60); }
  else if (d.del) { const a = F.acts.find(x => x.id === d.del); dlg.close(); Store.set('a-' + d.del, null); toast('Activity deleted', () => Store.set('a-' + a.id, a)); }
  else if (d.skip) { const s = F.plan.sessions.find(x => x.id === d.skip); dlg.close(); changeSession(s.id, { skip: !s.skip }); toast(s.skip ? 'Session restored' : 'Session skipped. Carry on with the next one, no need to catch up.', () => changeSession(s.id, { skip: !!s.skip })); }
  else if (d.move) {
    const s = F.plan.sessions.find(x => x.id === d.move), to = val('s-date');
    if (!to || to < F.t || to >= F.plan.date) return fail('Choose a day from today up to the day before your race.');
    if (to === s.date) return fail('Pick a different day first.');
    const clash = F.plan.sessions.find(x => x.id !== s.id && x.date === to && !x.skip);
    dlg.close(); changeSession(s.id, { date: to, skip: false }); toast(`Moved to ${date(to, { weekday: 'long' })}${clash ? `, alongside your ${clash.title.toLowerCase()}` : ''}`, () => changeSession(s.id, { date: s.date, skip: !!s.skip }));
  }
});
document.addEventListener('input', e => { if ($('#err')) $('#err').textContent = ''; if (e.target.id === 'search') { search = e.target.value; $('#log-list').innerHTML = logList(); } if (e.target.name === 'filter') { filter = e.target.value; shown = 60; $('#log-list').innerHTML = logList(); } });
document.addEventListener('toggle', e => { const d = e.target; if (d.classList && d.classList.contains('wk')) openWeeks[d.open ? 'add' : 'delete'](d.id.slice(3)); }, true);
document.addEventListener('pointermove', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) tip(el.dataset.tip, e.clientX, e.clientY); else if (!(e.target.closest && e.target.closest('#c-fit'))) tip(); });
$('#file').onchange = e => { importFiles([...e.target.files]); e.target.value = ''; };

const VIEWS = { today: viewToday, plan: viewPlan, log: viewLog, progress: viewProgress, health: viewHealth };
const route = () => { const h = location.hash.slice(1); return VIEWS[h] ? h : 'today'; };
let lastRoute = null;
function render() {
  facts();
  const r = route(), typing = document.activeElement && document.activeElement.id === 'search', at = typing && document.activeElement.selectionStart;
  $('#view').innerHTML = (Store.isSample ? '<div class="wrap"><div class="note warn"><b>Sample</b><span>You are looking at made-up training. Nothing here is saved.</span><button data-act="endsample">Back to my data</button></div><br></div>' : '') + VIEWS[r]();
  $$('nav a').forEach(a => a.getAttribute('href') === '#' + r ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#status').textContent = Store.status;
  if (typing && $('#search')) { $('#search').focus(); $('#search').setSelectionRange(at, at); }
  if (r !== lastRoute) { scrollTo(0, 0); lastRoute = r; }
  drawCharts();
}
/* A Shortcut opens the page at #add=<workouts>. Complete ones are saved with an Undo; anything unclear opens the form. */
function receive() {
  const m = /^#add=(.*)$/s.exec(location.hash); if (!m) return;
  history.replaceState(null, '', '#log');                                  // so a reload does not send it twice
  let text; try { text = decodeURIComponent(m[1]); } catch (e) { text = m[1]; }
  if (Store.isSample) Store.endSample(); Store.refresh(); render();
  if (/^\s*test\s*$/i.test(text)) return toast('The link works. Nothing was added.');
  const got = Importers.parseShared(text, Date.now()), add = {};
  if (!got.length) return toast('The Shortcut sent no workout. Check its Text step.');
  const m2 = mergeNew(Importers.clean(got.filter(x => x.sure).map(x => x.a)), '2000-01-01', add), ask = got.find(x => !x.sure && !Store.acts.some(y => x.a.dur && Importers.isDuplicate(x.a, y)));
  if (Object.keys(add).length) {
    const undo = {}; Object.keys(add).forEach(k => { undo[k] = Store.acts.find(x => 'a-' + x.id === k) || null; });
    const one = m2.count === 1 && Object.values(add).find(x => undo['a-' + x.id] === null);
    Store.setMany(add);
    if (m2.count) toast(one ? `Added ${SPORTS[one.sport].toLowerCase()}: ${[fmtDist(one.sport, one.dist), hms(one.dur)].filter(Boolean).join(', ')}` : `${m2.count} workouts added`, () => Store.setMany(undo));
  }
  if (ask) { if (dlg.open) dlg.close(); logForm({ pre: ask.a }); } else if (!m2.count) toast('Already in your log');
}
function shortcutForm() {
  const web = !Store.hosted && /^https?:/.test(location.protocol), url = location.href.split('#')[0] + '#add=';
  const ios = +(/iPhone.*Version\/(\d+)/.exec(navigator.userAgent) || [])[1] || 0;   // Safari's version matches iOS
  const copy = (id, label, v) => `<label class="f" for="${id}">${label}<span class="row" style="flex-wrap:nowrap"><input id="${id}" readonly value="${esc(v)}" style="flex:1;min-width:0"><button type="button" data-copy="${id}">Copy</button></span></label>`;
  show(`<div class="body"><h2 id="dlg-title">Add Apple Watch workouts automatically</h2>${web ? `
    <p class="soft">When a workout ends, your iPhone opens Lane One and adds it. Free, and set up once on your iPhone.</p>
    <h3 style="margin-top:20px">1. Test the link</h3><ol class="how"><li>In the <b>Shortcuts</b> app, tap <b>+</b> and name the shortcut <b>Send to Lane One</b>.</li><li>Add the action <b>Open URLs</b> and paste the link below, then type <b>test</b> on the end.</li><li>Run it. Lane One should say the link works.</li></ol>${copy('k-url', 'Your link', url)}
    <h3 style="margin-top:20px">2. Send your workouts</h3><p class="soft">Follow the one for your iPhone. To check your version, open Settings, General, About.</p>
    <details class="wk" ${ios >= 26 ? '' : 'open'}><summary><b>Any iPhone, no extra apps</b></summary>
      <p style="margin-bottom:8px"><b>When a workout starts, note the time</b></p><ol class="how"><li>In Shortcuts, open <b>Automation</b> and add <b>Apple Watch Workout</b>. Choose your running workouts and <b>Starts</b>, then set it to run without asking.</li><li>Add <b>Format Date</b> for <b>Current Date</b>. Choose <b>ISO 8601</b> and include the time.</li><li>Add <b>Text</b>: type <b>Running |</b> and put the formatted date after it.</li><li>Add <b>Save File</b> for that text. Turn off asking where to save, turn on overwrite, and name it <b>lane-one.txt</b>.</li></ol>
      <p style="margin:14px 0 8px"><b>In Send to Lane One, above Open URLs</b></p><ol class="how"><li>Add <b>Format Date</b> for <b>Current Date</b>, set the same way. This is the end time.</li><li>Add <b>Wait</b> for 30 seconds, so your watch can finish sending.</li><li>Add <b>Get File from Folder</b> for <b>lane-one.txt</b>, then <b>Get Dates from Input</b> for that file. This is the start time.</li><li>Add <b>Find Health Samples</b>. Choose <b>Walking + Running Distance</b> in km, with <b>Start Date</b> between the start time and Current Date, and <b>Source</b> as your Apple Watch. Turn limit off.</li><li>Add <b>Calculate Statistics</b>, set to <b>Sum</b>.</li><li>Add <b>Find Health Samples</b> again for <b>Heart Rate</b> with the same dates, then <b>Calculate Statistics</b> set to <b>Average</b>.</li><li>Add <b>Text</b>. Paste the line below and replace each word with that result. Keep <b>km</b>.</li><li>Add <b>URL Encode</b> for that text. In Open URLs, replace <b>test</b> with the encoded text.</li></ol>${copy('k-old', 'Text line', 'file | end | sum km | average')}
      <p style="margin:14px 0 8px"><b>When a workout ends, send it</b></p><ol class="how"><li>Add another <b>Apple Watch Workout</b> automation for the same workouts. Choose <b>Ends</b> and run without asking.</li><li>Add <b>Run Shortcut</b>: Send to Lane One.</li></ol>
      <p class="soft" style="margin-bottom:14px">For another sport, add a second Starts automation with its name in place of Running, such as Cycling, and include it in the Ends one. Lane One then asks you for the distance. Time includes any pauses.</p></details>
    <details class="wk" ${ios >= 26 ? 'open' : ''}><summary><b>iOS 26 or later, fewer steps</b></summary><ol class="how"><li>Install the free <b>Actions</b> app by Sindre Sorhus from the App Store.</li><li>In Send to Lane One, above Open URLs, add <b>Find Workout</b>. Set it to the newest one, limit 1.</li><li>Add <b>Format Date</b> for the workout's start date. Choose <b>ISO 8601</b> and include the time.</li><li>Add <b>Text</b>. Paste the line below, then replace each word with that detail of the workout. Use the formatted date for start. Leave a gap between the bars for anything not offered.</li><li>Add <b>URL Encode</b> for that text. In Open URLs, replace <b>test</b> with the encoded text.</li><li>Open <b>Automation</b> and add <b>Apple Watch Workout</b>. Choose any workout and <b>Ends</b>, and set it to run without asking.</li><li>Add <b>Wait</b> for 30 seconds, then <b>Run Shortcut</b>: Send to Lane One.</li></ol>${copy('k-line', 'Text line', 'type | start | duration | distance | heart rate')}<br></details>
    <details class="wk"><summary><b>Simplest, you type the numbers</b></summary><p class="soft" style="margin:0 0 14px">Make one Ends automation per sport that opens your link with the sport on the end, such as <b>Running</b>. Lane One opens with the sport and date filled in, and you add time and distance.</p></details>
    <details class="wk"><summary><b>If something goes wrong</b></summary><ul class="how"><li>Nothing opens: unlock your iPhone, or run Send to Lane One by hand soon after you finish. Running it twice does not add a workout twice.</li><li>Older iPhones may show a notification to tap first.</li><li>The first run asks for access to Health and files. Allow it, or the numbers stay empty.</li><li>The distance is doubled: set Source to your Apple Watch, so steps from the iPhone are not counted too.</li><li>The wrong details: Lane One asks you to check anything it is unsure of. You can also press Undo.</li><li>Workouts go to the Safari version. A Home Screen icon keeps a separate log, so use a Safari bookmark instead.</li><li>Safari can clear a site you have not touched for a week, so back up from the Log page now and then.</li></ul></details>`
    : '<p style="margin-top:10px">An iPhone Shortcut can send each workout to Lane One as it ends, but only when Lane One has its own web address. Open this page on that version, on your iPhone, for the steps.</p><p style="margin-top:10px">Here, use the Apple Health export instead.</p>'}
    <div class="actions"><button data-act="close">Close</button><button class="quiet push" data-act="import">Back to import</button></div></div>`);
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#add=')) receive(); else render(); });
let wasW = innerWidth; addEventListener('resize', () => { if (innerWidth !== wasW) { wasW = innerWidth; drawCharts(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { Store.refresh(); if (!dlg.open || F.t !== today()) render(); } });

/* ---------- start ---------- */
function start(saved) {
  Store.init(render); render(); receive();
  if (saved && saved.form) {                                               // the page was updated while a form was open: put it back
    const f = { log: logForm, goal: goalForm, profile: profileForm, health: healthForm, check: checkForm, strava: stravaForm }[saved.form.name];
    const put = ticks => (saved.vals || []).forEach(([id, v]) => { const el = document.getElementById(id); if (el && (typeof v === 'boolean' || !ticks)) el[typeof v === 'boolean' ? 'checked' : 'value'] = v; });
    const refresh = name => dlg.oninput && dlg.oninput({ target: { name } });
    if (f) { f(saved.form.arg); put(true); refresh('sport'); put(false); refresh(); }   // sport and goal first: they decide units and options
  }
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ form: openForm, vals: openForm ? $$('input,select,textarea', dlg).filter(e => e.id).map(e => [e.id, /checkbox|radio/.test(e.type) ? e.checked : e.value]) : [] }));
if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
if (!Store.hosted && /^http/.test(location.protocol)) {                    // ordinary website: installable, and works offline
  document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: 'manifest.webmanifest' }));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser not to clear the log
}
})();

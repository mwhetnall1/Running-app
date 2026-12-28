/* First-time tour and setup checklist: the choice of sport, five steps on sample data, three things to set up, and the record of what was seen.
   The page redraws whenever data changes, so each step looks its element up again after every redraw. */
(function () {
'use strict';
const VERSION = 1, $ = s => document.querySelector(s);
const STEPS = [
  { page: 'home', at: '#view .now', text: sport => `Start here. This is what to do today, with your target ${sport === 'row' ? 'split' : 'pace'}.` },
  { page: 'home', at: '#view .head:has(~ .strip)', to: '#view .legend', pad: [14, 6], text: () => 'Planned against done. Drag a session to move it, or tap it to choose a date.' },
  { page: 'home', at: '#plan > .card', text: () => 'Your race, your progress and how to change the plan.' },
  { page: 'log', at: '#view .title', pad: [12, 4], text: () => 'Add sessions by hand or import them. Your targets update as your results improve.' },
  { page: 'health', at: '#view .can', text: () => 'Log an injury or illness and your plan eases off.', care: true }
];
let app, box, open = false, step = 0, sport = 'run', own = {}, opener = '', refocus = '', seeking = false, pushed = false, todo = null;

/* ---------- the saved record: {version, tour: 'finished' or 'skipped', checklist: 'open', 'done', 'dismissed' or 'before'} ---------- */
/* Has the person's saved data arrived? Until then an empty log may only mean a slow connection. */
const loaded = () => !Store.hosted || !/^(Connecting|Offline)/.test(Store.status);
function keep(patch) { todo = { ...todo, ...patch }; flush(); }
function flush() {                                                         // writes made in sample mode are thrown away, so wait until it is over
  if (!todo || Store.isSample || !loaded()) return;
  const patch = todo; todo = null; Store.refresh();
  Store.set('tour', { ...Store.all().tour, ...patch, version: VERSION });
}

/* ---------- setup checklist, on Home with real data only ---------- */
/* Ticks come from the log and plan, never from clicks. The first planned session does not also count as recent training. */
function ticks() {
  const f = app.facts(), logged = Object.keys(f.m).length > 0;
  return { goal: !!f.plan, recent: f.acts.length > (logged ? 1 : 0), session: logged };
}
const both = () => { const f = app.facts(); return !!f.plan && f.acts.length > 0; };
/* What the record should say now. Someone with a plan and activities on first sight had them before this feature existed. */
function listState() {
  const was = (Store.all().tour || {}).checklist;
  return !was ? (both() ? 'before' : 'open') : was === 'open' && Object.values(ticks()).every(Boolean) ? 'done' : was;
}
function settle() {                                                        // only once the saved record is certain to have arrived, so an old one is never overwritten
  if (Store.isSample || todo || Store.hosted && !/^(Synced|Syncing|Waiting)/.test(Store.status)) return;
  const now = listState(); if (now !== (Store.all().tour || {}).checklist) keep({ checklist: now });
}
function checklist() {
  if (Store.isSample || !loaded() || listState() !== 'open') return '';
  const f = app.facts(), on = ticks(), open = f.plan ? f.plan.sessions.filter(s => !f.m[s.id] && !s.skip && !s.rest) : [];
  const due = open.find(s => s.date === f.t) || open.filter(s => s.date < f.t).pop(), next = open.find(s => s.date > f.t);
  const row = (done, name, act, extra) => `<li class="${done ? 'did' : ''}"><span class="box">${done ? app.icon('check', 1) : ''}</span>${done || !act ? `<span class="nm">${name}${done ? '<span class="vh">, done</span>' : ''}${done ? '' : extra}</span>` : `<button class="nm" ${act}><span>${name}</span>${extra ? '' : app.icon('next', 1)}</button>${extra}`}</li>`;
  return `<section class="card setup" aria-labelledby="setup-t"><div class="head"><h2 id="setup-t">Get set up</h2><span class="soft">${Object.values(on).filter(Boolean).length} of 3</span><button class="link" data-tour="hide" aria-label="Dismiss Get set up">Dismiss</button></div><ul>
    ${row(on.goal, 'Set a goal', 'data-act="goal"', '')}
    ${row(on.recent, 'Add your recent training', 'data-act="import"', '<button class="link" data-act="log">Log by hand</button>')}
    ${row(on.session, `Log your first planned session${due || !next || on.session ? '' : `<small>Next is ${app.esc(next.title)}, ${app.onDay(next.date)}</small>`}`, f.plan ? due ? `data-logsession="${app.esc(due.id)}"` : 'data-act="log"' : '', f.plan ? '' : '<small>Set a goal first</small>')}</ul></section>`;
}
function hide() {
  keep({ checklist: 'dismissed' }); focusOn('#view h1');
  app.toast('Checklist dismissed', () => keep({ checklist: 'open' }));
}

/* ---------- running or rowing? ---------- */
function ask(forTour, from) {
  if (from) opener = from;
  const pick = (k, act, name) => `<button ${forTour ? `data-tour="${k}"` : `data-act="${act}"`}>${app.icon(k)}${name}</button>`;
  app.show(`<div class="body"><h2 id="dlg-title">Running or rowing?</h2><p class="soft">${forTour ? 'The tour uses' : 'This opens'} sample data. Nothing in it is saved.</p>
    <div class="pick">${pick('run', 'sample', 'Running')}${pick('row', 'samplerow', 'Rowing')}</div><div class="actions"><button data-act="close">Cancel</button></div></div>`);
}
/* The samples have rest days. The first step needs a session with a target, so add an easy one if today has none. */
function withToday(docs) {
  const plan = docs.plan, t = app.today(), main = s => s.sport === sport && !s.race && !s.rest;
  if (plan.sessions.some(s => s.date === t && main(s))) return docs;
  const later = plan.sessions.filter(s => s.date > t && main(s)), next = later.find(s => s.kind === 'easy') || later[0], week = plan.weeks.filter(w => w.start <= t).pop();
  if (next) plan.sessions = [...plan.sessions.filter(s => s.date !== t), { ...next, id: 'tour-today', date: t, wk: week ? week.n : next.wk }].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return docs;
}

/* ---------- start and stop ---------- */
function start(kind) {
  if ($('#dlg').open) $('#dlg').close();
  if (Store.isSample) Store.endSample();
  sport = kind; own = { plan: !!Store.plan, any: !!Store.plan || Store.acts.length > 0 }; refocus = '';
  if (!/^#?(home)?$/.test(location.hash)) location.hash = '#home';
  try { history.pushState({ tour: 1 }, ''); pushed = true; } catch (e) { pushed = false; }   // so the Back button ends the tour and stays in the app
  open = true; step = 0; seeking = true;
  document.documentElement.classList.add('touring');
  Store.loadSample(withToday(app.sample(kind)));
  seeking = false; box.showModal(); go(0, 1);
}
function close() {
  open = false; box.close(); box.innerHTML = ''; document.documentElement.classList.remove('touring');
  if (pushed) { pushed = false; history.back(); }
}
function focusOn(sel) { refocus = sel; const e = $(sel); if (e) { if (!e.matches('button,a')) e.tabIndex = -1; e.focus({ preventScroll: true }); } }
/* Back to the person's own data: the welcome screen if they have none. */
function leave(result) {
  if (!open) return;
  close(); Store.endSample(); if (result) keep({ tour: result });
  scrollTo(0, 0); focusOn(opener === 'profile' ? '#profile-btn' : '[data-act=tour]');
}
const DONE = {
  hide,
  skip: () => leave(STEPS[step] ? 'skipped' : 'finished'),
  home: () => leave('finished'),
  goal: () => { leave('finished'); refocus = ''; app.goal(); },
  look: () => {                                                            // step out of the sample to save, then straight back in
    const docs = Store.all(); close(); Store.endSample(); keep({ tour: 'finished' }); Store.loadSample(docs);
    scrollTo(0, 0); focusOn('#view h1');
  },
  back: () => { if (step) go(step - 1, -1); else { leave(); ask(true); } },
  next: () => go(step + 1, 1)
};

/* ---------- steps ---------- */
const target = () => { const e = STEPS[step] && $(STEPS[step].at); return e && e.getClientRects().length ? e : null; };
/* The part of the page to highlight: one element, or everything from `at` down to `to`. */
function area(e) {
  const a = e.getBoundingClientRect(), last = STEPS[step].to && $(STEPS[step].to), b = last ? last.getBoundingClientRect() : a;
  return { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: a.top, bottom: Math.max(a.bottom, b.bottom) };
}
/* Show step i, or the nearest one in that direction whose element is on the page. */
function go(i, dir) {
  seeking = true;
  for (; i >= 0 && i < STEPS.length; i += dir) { step = i; app.render(); if (target()) break; }
  if (i < 0) { seeking = false; return go(0, 1); }
  step = i; seeking = false; draw(); place(true); box.querySelector('.step').focus({ preventScroll: true });
}
function draw() {
  const s = STEPS[step], btn = (k, text, cls) => `<button data-tour="${k}" class="${cls || ''}">${text}</button>`;
  const care = s && s.care && $('footer .care');
  box.innerHTML = `<div class="spot"></div>` + (s ? `<div class="step" tabindex="-1" role="group" aria-labelledby="tour-n tour-x">
    <p class="n" id="tour-n"><span class="vh">Step </span>${step + 1} of ${STEPS.length}</p>${btn('skip', 'Skip tour', 'link')}
    <div class="x" id="tour-x"><p>${s.text(sport)}</p>${care ? `<p class="care">${app.esc(care.textContent)}</p>` : ''}</div>
    <div class="nx">${btn('back', 'Back')}${btn('next', 'Next', 'main')}</div></div>`
    : `<div class="step end" tabindex="-1" role="group" aria-labelledby="tour-n tour-x"><h2 id="tour-n">${own.plan ? 'That is the tour' : 'Now make it yours'}</h2>
    <p class="x" id="tour-x">${own.plan ? 'Your own plan and log are just as you left them.' : 'Pick a race and a date to get a plan with your own targets.'}</p>
    <div class="nx">${own.plan ? btn('home', 'Back to my training', 'main') : btn('goal', 'Set my goal', 'main') + (own.any ? btn('home', 'Back to my training', 'quiet') : btn('look', 'Look around first', 'quiet'))}</div></div>`);
}
/* Put the highlight on the element and the card beside it. On a phone the card's place is fixed in the stylesheet. */
function place(scroll) {
  const spot = box.querySelector('.spot'), card = box.querySelector('.step'), e = target();
  if (!card) return;
  spot.className = e ? 'spot' : 'spot none'; card.style.left = card.style.top = '';
  if (!e) return;
  const phone = matchMedia('(max-width:759px)').matches, top = $('.top').getBoundingClientRect().bottom + 12, foot = phone ? card.getBoundingClientRect().top - 12 : innerHeight - 16;
  let r = area(e);
  if (scroll && (r.top < top || r.bottom > foot)) { scrollBy(0, r.top - top); r = area(e); }
  const [px, py] = STEPS[step].pad || [6, 6], y0 = Math.max(r.top - py, top - 8), y1 = Math.min(r.bottom + py, phone ? $('nav').getBoundingClientRect().top - 8 : Infinity);
  Object.assign(spot.style, { left: r.left - px + 'px', top: y0 + 'px', width: r.right - r.left + 2 * px + 'px', height: Math.max(0, y1 - y0) + 'px' });
  if (phone) return;
  const w = card.offsetWidth, h = card.offsetHeight, gap = px + 14, in_ = (v, max) => Math.max(16, Math.min(v, max - 16));
  const x = r.right + gap + w <= innerWidth - 16 ? r.right + gap : r.left - gap - w >= 16 ? r.left - gap - w : null;
  const y = r.bottom + gap + h <= innerHeight - 16 ? r.bottom + gap : r.top - gap - h >= top ? r.top - gap - h : innerHeight - h - 16;
  card.style.left = (x === null ? in_(r.right - w, innerWidth - w) : x) + 'px';
  card.style.top = (x === null ? y : in_(Math.max(r.top, top), innerHeight - h)) + 'px';
}
/* Called by the app after every redraw. */
function rendered() {
  if (seeking) return;
  if (open && !Store.isSample) { pushed = false; close(); }                // something else ended the sample, such as an #add= link
  if (open) { if (STEPS[step] && !target()) go(step + 1, 1); else place(true); return; }
  flush(); settle();
  if (refocus && document.activeElement === document.body) focusOn(refocus);   // a redraw replaced the button that had focus
}

function init(hooks) {
  app = hooks;
  box = Object.assign(document.createElement('dialog'), { id: 'tour' }); box.setAttribute('aria-label', 'Tour'); document.body.append(box);
  try { if (history.state && history.state.tour) history.replaceState(null, ''); } catch (e) { /* no history here */ }   // reloaded mid-tour
  document.addEventListener('click', e => { const b = e.target.closest('[data-tour]'), k = b && b.dataset.tour; if (k) (DONE[k] || start)(k); });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); DONE.skip(); }
    if (e.key !== 'Tab') return;
    const all = [...box.querySelectorAll('button')], first = all[0], last = all[all.length - 1], on = document.activeElement;
    if (e.shiftKey ? on === first || !all.includes(on) : on === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  });
  box.addEventListener('cancel', e => { e.preventDefault(); DONE.skip(); });   // the Back gesture on Android
  box.addEventListener('close', () => { if (open && !box.open) DONE.skip(); });
  addEventListener('popstate', () => { if (open && pushed) { pushed = false; DONE.skip(); } });
  addEventListener('scroll', () => { if (open) place(); }, { passive: true });
  addEventListener('resize', () => { if (open) place(true); });
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { refocus = ''; }, true);
}
window.Tour = { init, rendered, loaded, ask, checklist, get page() { return open && Store.isSample ? (STEPS[step] || STEPS[0]).page : null; } };
})();

/* Storage. Every record is one document: 'profile', 'plan', 'a-<id>' for an activity or 'h-<id>' for a health entry.
   - Opened as an ordinary website or file: kept in this browser (localStorage).
   - Opened as a Claude artifact: also synced to the viewer's own private database.
   - Signed in to a Tuned account on the website: also synced to that account. See "Tuned account" below.
   When syncing, edits queue in `pending` until the database confirms them, so nothing is lost offline. */
(function () {
'use strict';
const KEY = 'lane-one-v1', LOST = KEY + '-unreadable', BEFORE = KEY + '-before-account', hosted = !!(window.claude && window.claude.use);
let docs = {}, pending = {}, col = null, live = false, busy = false, sample = null, notify = () => {};
let uid = null, soon = 0, kept = false, status = hosted ? 'Connecting' : 'Saved in this browser';
let cloud = null, remote = null, stored = false;                           // cloud: what is known about the account's copy, saved with the records

function read() {
  let raw = null; try { raw = localStorage.getItem(KEY); } catch (e) { return; }   // storage blocked: memory only
  if (!raw) { if (stored && !hosted) { docs = {}; pending = {}; cloud = remote = null; stored = false; status = 'Saved in this browser'; } return; }   // cleared by signing out in another tab
  stored = true;
  try {
    const x = JSON.parse(raw); if (!plain(x) || !plain(x.docs)) throw 0;
    docs = x.docs; pending = plain(x.pending) ? x.pending : {}; uid = x.uid || null; cloud = !hosted && plain(x.cloud) && x.cloud.uid ? x.cloud : null;
  } catch (e) {                                                            // damaged: set it aside, so the next save cannot write over it
    try { localStorage.removeItem(KEY); localStorage.setItem(LOST, raw); } catch (e2) { try { localStorage.setItem(KEY, raw); } catch (e3) { /* nothing more to do */ } }
  }
}
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
/* Records that are damaged stay saved but are kept away from the app until the person removes them. Each is judged once. */
const judged = new WeakMap();
function why(id) {
  const x = docs[id]; if (!plain(x)) return Checks.doc(id, x);
  let w = judged.get(x); if (!w || w.id !== id) judged.set(x, w = { id, text: Checks.doc(id, x) });
  return w.text;
}
const usable = id => !!sample || Checks.known(id) && !why(id);
const good = id => { const d = sample || docs; return id in d && usable(id) ? d[id] : null; };
const list = start => { const d = sample || docs; return Object.keys(d).filter(k => k.startsWith(start) && usable(k)).map(k => d[k]); };
function write() {
  try { localStorage.setItem(KEY, JSON.stringify({ docs, pending, uid, ...(cloud ? { cloud } : {}) })); return stored = true; }
  catch (e) { if (!hosted) setStatus('Not saved: this browser is blocking storage'); return false; }
}
function setStatus(s) { if (s !== status) { status = s; notify(); } }

function set(id, data) { setMany({ [id]: data }); }
function setMany(changes) {
  if (!sample && !hosted) read();                                         // another tab may have saved since: start from what is stored
  const target = sample || docs;
  for (const id in changes) {
    if (!sample && cloud && !(id in pending) && alike(docs[id], changes[id])) continue;                // nothing new to send
    if (changes[id] === null) delete target[id]; else target[id] = changes[id];
    if (!sample && (hosted || cloud)) pending[id] = changes[id];
  }
  if (!sample) { write(); if (cloud) syncSoon(); else flush(); }
  notify();
}
async function flush() {
  if (!col || !live || busy) return;
  busy = true;
  let ids;
  while ((ids = Object.keys(pending)).length) {
    const id = ids[0], data = pending[id];
    setStatus('Syncing');
    try {
      if (data === null) await col.doc(id).delete(); else await col.doc(id).set(data);
      kept = true;
      if (pending[id] === data) delete pending[id];
      write();
    } catch (e) {
      const code = e && e.code;
      if (code === 'quota_exceeded') setStatus('Storage is full: latest changes are only in this browser');
      else if (code === 'unavailable' || code === 'resource_exhausted') { setStatus('Waiting to sync'); setTimeout(flush, 6000); }
      else setStatus('Saved in this browser only');
      busy = false; return;
    }
  }
  busy = false; setStatus('Synced');
}
async function connect() {
  if (!hosted) return;
  try {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    const id = db && user && await user.id();
    if (!id) return setStatus('Saved in this browser only');
    if (uid && uid !== id) { docs = {}; pending = {}; kept = false; notify(); }           // another person used this browser: never mix two people's records
    uid = id; write();
    col = db.collection('data/users/' + id);
    const slow = setTimeout(() => { if (!live) setStatus('Offline: showing the copy in this browser'); }, 10000);
    col.onSnapshot(snap => {
      if (snap.metadata.fromCache) return;                               // unconfirmed; our own copy is already on screen
      clearTimeout(slow);
      const next = {};
      snap.docs.forEach(d => { next[d.id] = d.data(); });
      for (const k in pending) { if (pending[k] === null) delete next[k]; else next[k] = pending[k]; }
      docs = next; live = true; if (snap.docs.length) kept = true; write();
      if (Object.keys(pending).length) flush(); else setStatus('Synced');
      clearTimeout(soon); soon = setTimeout(notify, 120);                 // a big import confirms hundreds of writes; redraw once
    }, () => { clearTimeout(slow); live = false; setStatus('Saved in this browser only'); });
  } catch (e) { setStatus('Saved in this browser only'); }
}

/* ---------- Tuned account ----------
   Every record in the account has a revision, `rev`, that goes up by one with each change. `cloud.base` holds the revision this browser
   last agreed with. An edit is sent with that number, so an edit made elsewhere in the meantime is noticed and never written over:
   it becomes a clash, and the person chooses. The server refuses any write that skips a revision (firestore.rules).
   Each async step reads what is stored again and checks the person is still the same, since another tab may have signed out.
   `remote` is made by account.js: { uid, pull(cursor, overlap), push(items), closed() }. */
const canon = x => JSON.stringify(x === undefined ? null : x, (k, v) => plain(v) ? Object.fromEntries(Object.keys(v).sort().map(n => [n, v[n]])) : v);
const alike = (a, b) => canon(a) === canon(b);
const OVERLAP = 60, CALM = 120000, EVERY = 30000, BATCH = 50, BIG = 900000;
let occupied = () => false, syncing = null, again = false, timer = 0, next = 0, waits = 0, fault = false;
const sendable = id => Checks.known(id) && /^[\w-]{1,200}$/.test(id);
const still = who => !!cloud && !!remote && cloud.uid === who && remote.uid === who;

/* Take on one record as the account has it. */
function accept(id, rev, data) {
  if (rev <= (cloud.base[id] || 0)) return;
  if (id in pending && id !== 'tour' && !alike(pending[id], data)) { cloud.clash[id] = { rev, data }; return; }
  delete pending[id]; delete cloud.clash[id];
  if (data === null) delete docs[id]; else docs[id] = data;
  cloud.base[id] = rev;
}
/* First sign-in on a browser that already has a log: the same workout may be in both under different IDs, such as after importing twice.
   Keep the account's copy and fill its gaps from this one. Each of the account's activities absorbs one of ours at most. */
function foldDuplicates(ids) {
  const theirs = ids.filter(id => id.startsWith('a-') && docs[id] && !(id in pending) && !why(id)), byDay = {}, used = new Set();
  theirs.forEach(id => (byDay[docs[id].date] ||= []).push(id));
  for (const id of Object.keys(pending).filter(k => k.startsWith('a-') && pending[k] && !cloud.clash[k] && !why(k))) {
    const mine = docs[id], hit = [-1, 0, 1].flatMap(n => byDay[Engine.addDays(mine.date, n)] || []).find(k => !used.has(k) && Importers.isDuplicate(mine, docs[k]));
    if (!hit) continue;
    used.add(hit);
    const full = { ...mine, ...Object.fromEntries(Object.entries(docs[hit]).filter(([, v]) => v !== null && v !== undefined && v !== '')) };
    if (!alike(full, docs[hit])) { docs[hit] = full; pending[hit] = full; }
    delete docs[id]; delete pending[id];
  }
}
async function pull(who) {
  const began = Date.now(), rows = await remote.pull(cloud.cursor, cloud.calm ? 0 : OVERLAP);
  read(); if (!still(who)) return false;
  if (occupied()) return !cloud.join;                                      // a form was opened meanwhile: its record must not change underneath it
  const was = canon([docs, cloud.clash]), news = rows.filter(r => r.rev > (cloud.base[r.id] || 0)), last = rows[rows.length - 1];
  for (const r of rows) if (Checks.known(r.id)) accept(r.id, r.rev, r.data);
  if (cloud.join) { foldDuplicates(rows.map(r => r.id)); cloud.join = false; }
  /* Server times can arrive slightly out of order, so recent ones are asked for again until things have been quiet for a while. */
  if (last && !alike(cloud.cursor, last.at)) { cloud.cursor = last.at; cloud.calm = false; cloud.seen = began; }
  else if (!news.length && Math.abs(began - (cloud.seen || 0)) > CALM) cloud.calm = true;
  cloud.full = true;
  if (!write()) return false;
  if (canon([docs, cloud.clash]) !== was) notify();
  return true;
}
async function push(who) {
  for (;;) {
    const items = [];
    for (const id of Object.keys(pending)) {
      if (cloud.clash[id] || !sendable(id)) continue;
      const json = pending[id] === null ? null : JSON.stringify(pending[id]);
      if (json && json.length > BIG) continue;                             // over what one record may hold; counted as not synced
      if (items.length && (items.length >= BATCH || items.reduce((n, x) => n + (x.json || '').length, 0) + (json || '').length > BIG * 2)) break;
      items.push({ id, rev: cloud.base[id] || 0, json });
    }
    if (!items.length) return;
    setStatus('Syncing');
    const out = await remote.push(items);
    read(); if (!still(who)) return;
    const was = Object.keys(cloud.clash).length;
    out.forEach((r, i) => {
      const sent = items[i];
      if (!r.saved) return accept(sent.id, r.rev, r.data);
      cloud.base[sent.id] = r.rev;
      if (sent.id in pending && alike(pending[sent.id], sent.json === null ? null : JSON.parse(sent.json))) delete pending[sent.id];
    });
    if (!write()) return;
    if (Object.keys(cloud.clash).length !== was) notify();
  }
}
async function round() {
  read(); if (!cloud || !remote || !still(cloud.uid)) return;
  const who = cloud.uid;
  if (!occupied()) { if (!await pull(who)) return; } else if (cloud.join) return;
  await push(who); if (!still(who)) return;
  waits = 0; fault = false; next = Date.now() + EVERY; cloud.last = Date.now(); write();
  setStatus(unsynced() ? 'Some changes are waiting for you' : 'Synced');
}
async function trouble(e) {
  const code = String(e && e.code || '').replace(/^\w+\//, ''), who = cloud && cloud.uid; if (!who) return;
  waits++; next = Date.now() + Math.min(15000 * 2 ** (waits - 1), 300000);
  if (code === 'resource-exhausted') { next = Date.now() + 600000; fault = true; return setStatus('Daily sync limit reached: saved in this browser until it resets'); }
  if (code === 'permission-denied' || code === 'unauthenticated') {
    fault = true; let closed = false; try { closed = !!remote && await remote.closed(); } catch (e2) { /* offline or refused */ }
    return setStatus(closed ? 'This account is being deleted' : 'Your account refused to sync: saved in this browser');
  }
  setStatus(unsynced() ? 'Offline: changes are saved here and will sync later' : 'Offline: showing the copy in this browser');
}
/* One tab syncs at a time. */
const alone = fn => navigator.locks ? navigator.locks.request('tuned-sync', fn) : fn();
function sync() {
  if (!cloud || !remote) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  return syncing = alone(async () => { do { again = false; await round(); } while (again); }).catch(trouble).finally(() => { syncing = null; again = false; });
}
function syncSoon() { clearTimeout(timer); if (syncing) again = true; else timer = setTimeout(() => { if (!waits || Date.now() >= next) sync(); else if (!fault) setStatus('Offline: changes are saved here and will sync later'); }, 300); }
const unsynced = () => cloud ? Object.keys(pending).filter(k => k !== 'tour').length : 0;

/* Sign this browser's records in to an account. Nothing here is thrown away: all of it is sent, after what the account has arrives.
   Returns {other, unsynced} instead if the records here belong to a different account. */
function signIn(who, service) {
  read();
  if (cloud && cloud.uid !== who.uid) return { other: cloud.email, unsynced: unsynced() };
  if (!cloud) {
    if (Object.keys(docs).some(k => k !== 'tour')) {
      try { localStorage.setItem(BEFORE, JSON.stringify({ app: 'lane-one', version: 1, docs })); } catch (e) { return { full: true }; }
    }
    cloud = { uid: who.uid, base: {}, clash: {}, cursor: null, calm: false, seen: 0, full: false, join: true };
    pending = Object.fromEntries(Object.keys(docs).filter(sendable).map(id => [id, docs[id]]));
    cloud.email = who.email; if (!write()) { cloud = null; pending = {}; try { localStorage.removeItem(BEFORE); } catch (e) { /* storage blocked */ } return { full: true }; }
  }
  cloud.email = who.email; remote = service; waits = 0; next = 0; fault = false; write(); setStatus('Syncing'); sync();
  return {};
}
/* The account can no longer be reached as this person, such as after a password change elsewhere. Records and unsent changes stay. */
function pause() { remote = null; read(); if (cloud) setStatus('Signed out: sign in again to sync'); }
/* Remove every record from this browser, once signed out or when the account is deleted. */
function forget() {
  for (const k of [KEY, LOST, BEFORE]) try { localStorage.removeItem(k); } catch (e) { /* storage blocked */ }
  docs = {}; pending = {}; cloud = remote = null; stored = fault = false; status = 'Saved in this browser'; notify();
}
/* Settle a clash. side: 'mine' or 'theirs'. */
function resolve(ids, side) {
  read(); if (!cloud) return;
  for (const id of ids) {
    const c = cloud.clash[id]; if (!c) continue;
    if (side === 'theirs') { delete pending[id]; if (c.data === null) delete docs[id]; else docs[id] = c.data; }
    cloud.base[id] = c.rev; delete cloud.clash[id];
  }
  write(); notify(); sync();
}

window.Store = {
  init(fn, busy) {
    notify = fn; if (busy) occupied = busy; read(); connect();
    if (cloud) status = 'Signing in';
    if (!hosted) {
      setInterval(() => { if (cloud && remote && !document.hidden && Date.now() >= next) sync(); }, 5000);
      window.addEventListener('online', () => { waits = 0; sync(); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
    }
    window.addEventListener('storage', e => { if ((e.key === KEY || e.key === null) && !hosted) { read(); notify(); } });
  },
  set, setMany,
  refresh() { if (!hosted) read(); },
  get profile() { return good('profile') || {}; },
  get plan() { const p = good('plan'); return p ? Engine.distinctIds(p) : null; },
  get acts() {
    return list('a-').sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at || 0) - (a.at || 0));
  },
  get health() { return list('h-'); },
  get status() { return sample ? 'Sample data: nothing is saved' : status; },
  /* Where the records really are: 'account' only once the private database has held some, 'browser' when this is the only copy,
     'none' if even that is blocked, 'checking' until we know. 'cloud' and 'cloudwait' are the same as the first and last for a Tuned account. Being connected is not proof: some visitors can read but not save. */
  get place() {
    if (!hosted) return /^Not saved/.test(status) ? 'none' : !cloud ? 'browser' : cloud.full && !fault && !unsynced() ? 'cloud' : 'cloudwait';
    return /^(Saved in this browser only|Storage is full)/.test(status) ? 'browser' : kept ? 'account' : 'checking';
  },
  get isSample() { return !!sample; },
  hosted,
  loadSample(d) { sample = d; notify(); },
  endSample() { sample = null; notify(); },
  all() { const d = sample || docs; return Object.fromEntries(Object.keys(d).filter(usable).map(k => [k, d[k]])); },
  /* As saved, damaged or not: what a restore has to put back if it is undone. */
  raw(id) { return id in docs ? docs[id] : null; },
  /* Damaged records of the person's own, as [{id, why}]. The tour record mends itself. */
  get damaged() { return Object.keys(docs).filter(k => k !== 'tour' && Checks.known(k) && why(k)).map(id => ({ id, why: why(id) })); },
  get lost() { try { return localStorage.getItem(LOST); } catch (e) { return null; } },
  /* Tuned account */
  signIn, pause, forget, resolve, sync,
  get account() { return cloud ? { uid: cloud.uid, email: cloud.email, last: cloud.last || 0, live: !!remote, unsynced: unsynced() } : null; },
  get clashes() { return cloud ? Object.keys(cloud.clash).map(id => ({ id, mine: id in docs ? docs[id] : null, theirs: cloud.clash[id].data })) : []; },
  get before() { try { return localStorage.getItem(BEFORE); } catch (e) { return null; } },
  dropBefore() { try { localStorage.removeItem(BEFORE); } catch (e) { /* storage blocked */ } },
  dropLost() { try { localStorage.removeItem(LOST); } catch (e) { /* storage blocked */ } notify(); }
};
})();

/* Storage. Every record is one document: 'profile', 'plan', 'a-<id>' for an activity or 'h-<id>' for a health entry.
   - Opened as an ordinary website or file: kept in this browser (localStorage).
   - Opened as a Claude artifact: also synced to the viewer's own private database.
     Edits queue in `pending` until the database confirms them, so nothing is lost offline. */
(function () {
'use strict';
const KEY = 'lane-one-v1', LOST = KEY + '-unreadable', hosted = !!(window.claude && window.claude.use);
let docs = {}, pending = {}, col = null, live = false, busy = false, sample = null, notify = () => {};
let uid = null, soon = 0, kept = false, status = hosted ? 'Connecting' : 'Saved in this browser';

function read() {
  let raw = null; try { raw = localStorage.getItem(KEY); } catch (e) { return; }   // storage blocked: memory only
  if (!raw) return;
  try {
    const x = JSON.parse(raw); if (!plain(x) || !plain(x.docs)) throw 0;
    docs = x.docs; pending = plain(x.pending) ? x.pending : {}; uid = x.uid || null;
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
  try { localStorage.setItem(KEY, JSON.stringify({ docs, pending, uid })); }
  catch (e) { if (!hosted) setStatus('Not saved: this browser is blocking storage'); }
}
function setStatus(s) { if (s !== status) { status = s; notify(); } }

function set(id, data) { setMany({ [id]: data }); }
function setMany(changes) {
  if (!sample && !hosted) read();                                         // another tab may have saved since: start from what is stored
  const target = sample || docs;
  for (const id in changes) {
    if (changes[id] === null) delete target[id]; else target[id] = changes[id];
    if (!sample && hosted) pending[id] = changes[id];
  }
  if (!sample) { write(); flush(); }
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

window.Store = {
  init(fn) {
    notify = fn; read(); connect();
    window.addEventListener('storage', e => { if (e.key === KEY && !hosted) { read(); notify(); } });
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
     'none' if even that is blocked, 'checking' until we know. Being connected is not proof: some visitors can read but not save. */
  get place() {
    if (!hosted) return /^Not saved/.test(status) ? 'none' : 'browser';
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
  dropLost() { try { localStorage.removeItem(LOST); } catch (e) { /* storage blocked */ } notify(); }
};
})();

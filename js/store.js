/* Storage. Every record is one document: 'profile', 'plan', 'a-<id>' for an activity or 'h-<id>' for a health entry.
   - Opened as an ordinary website or file: kept in this browser (localStorage).
   - Opened as a Claude artifact: also synced to the viewer's own private database.
     Edits queue in `pending` until the database confirms them, so nothing is lost offline. */
(function () {
'use strict';
const KEY = 'lane-one-v1', hosted = !!(window.claude && window.claude.use);
let docs = {}, pending = {}, col = null, live = false, busy = false, sample = null, notify = () => {};
let uid = null, soon = 0, kept = false, status = hosted ? 'Connecting' : 'Saved in this browser';

function read() {
  try { const x = JSON.parse(localStorage.getItem(KEY)); if (x) { docs = x.docs || {}; pending = x.pending || {}; uid = x.uid || null; } } catch (e) { /* storage blocked: memory only */ }
}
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
  get profile() { return (sample || docs).profile || {}; },
  get plan() { return (sample || docs).plan || null; },
  get acts() {
    const d = sample || docs;
    return Object.keys(d).filter(k => k.startsWith('a-')).map(k => d[k]).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at || 0) - (a.at || 0));
  },
  get health() { const d = sample || docs; return Object.keys(d).filter(k => k.startsWith('h-')).map(k => d[k]); },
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
  all() { return { ...(sample || docs) }; }
};
})();

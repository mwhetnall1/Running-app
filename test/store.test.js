'use strict';
/* Saving and syncing: store.js run once per "device", all of them against one pretend account that follows the same rules as firestore.rules. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const Engine = require('../js/engine.js'), Health = require('../js/health.js'), Checks = require('../js/checks.js'), Importers = require('../js/importers.js');
const SRC = fs.readFileSync(path.join(__dirname, '../js/store.js'), 'utf8'), KEY = 'lane-one-v1';
const run = (id, o = {}) => ({ id, at: 1, sport: 'run', date: '2026-06-22', type: 'easy', dist: 8000, dur: 2700, ...o });
const plain = x => JSON.parse(JSON.stringify(x));

function account() {
  const db = new Map(); let clock = 1000;
  const acc = {
    db, down: null, writes: 0, before: null, isClosed: false,
    data: () => Object.fromEntries([...db].filter(([, r]) => r.data !== null).map(([k, r]) => [k, r.data])),
    later: s => { clock += s; },
    link: uid => ({
      uid, closed: async () => acc.isClosed,
      async pull(cursor, overlap) {
        if (acc.down) throw { code: acc.down };
        const rows = [...db].map(([id, r]) => ({ id, rev: r.rev, data: plain(r.data), at: [r.at, 0] })).filter(r => !cursor || (overlap ? r.at[0] >= cursor[0] - overlap : r.at[0] > cursor[0])).sort((a, b) => a.at[0] - b.at[0]);
        if (acc.before) await acc.before('pull'); return rows;
      },
      async push(items) {
        if (acc.down) throw { code: acc.down }; if (acc.before) await acc.before('push');
        clock++;
        return items.map(x => {
          const now = db.get(x.id), rev = now ? now.rev : 0;
          if (now && rev > x.rev) return { rev, data: plain(now.data) };
          if (!now && x.json === null) return { saved: true, rev: 0 };
          db.set(x.id, { rev: rev + 1, data: x.json === null ? null : JSON.parse(x.json), at: clock }); acc.writes++;
          return { saved: true, rev: rev + 1 };
        });
      }
    })
  };
  return acc;
}
function device(saved, disk = new Map()) {
  if (saved) disk.set(KEY, JSON.stringify({ docs: saved, pending: {}, uid: null }));
  const on = {}, d = { disk, busy: false, room: Infinity };
  const window = { addEventListener: (k, f) => { on[k] = f; } }, document = { addEventListener() {}, hidden: false };
  const localStorage = { getItem: k => disk.has(k) ? disk.get(k) : null, setItem: (k, v) => { if (v.length > d.room) throw new Error('full'); disk.set(k, v); }, removeItem: k => disk.delete(k) };
  vm.runInNewContext(SRC, { window, document, localStorage, navigator: {}, Engine, Health, Checks, Importers, setTimeout, clearTimeout, setInterval() {}, console });
  d.S = window.Store; d.S.init(() => {}, () => d.busy); d.storage = () => on.storage({ key: KEY });
  d.join = async (acc, uid = 'u1') => { const r = d.S.signIn({ uid, email: uid + '@example.com' }, acc.link(uid)); await d.S.sync(); return plain(r); };
  d.docs = () => plain(d.S.all()); d.clashes = () => plain(d.S.clashes);
  return d;
}
async function pair() { const acc = account(), a = device({ 'a-1': run('1'), profile: { age: 30 } }), b = device(); await a.join(acc); await b.join(acc); return { acc, a, b }; }

test('inside Claude, syncing works as it did and accounts stay out of it', async () => {
  const disk = new Map(), sent = []; let hear; const col = { doc: id => ({ set: async x => { sent.push([id, x]); }, delete: async () => { sent.push([id, null]); } }), onSnapshot: f => { hear = f; } };
  const window = { addEventListener() {}, claude: { use: async k => k === 'db' ? { collection: () => col } : { id: async () => 'me' } } }, localStorage = { getItem: k => disk.get(k) || null, setItem: (k, v) => disk.set(k, v), removeItem: k => disk.delete(k) };
  vm.runInNewContext(SRC, { window, document: {}, localStorage, navigator: {}, Engine, Health, Checks, Importers, setTimeout, clearTimeout, console }); const S = window.Store; S.init(() => {}); S.set('a-1', run('1'));
  await new Promise(r => setTimeout(r, 5)); hear({ metadata: {}, docs: [{ id: 'profile', data: () => ({ age: 30 }) }] }); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(plain(sent), [['a-1', run('1')]]); assert.equal(S.status, 'Synced'); assert.equal(S.place, 'account'); assert.equal(S.account, null); assert.equal(S.profile.age, 30);
});
test('without an account nothing changes: saved in the browser, nothing queued', () => {
  const a = device(); a.S.set('a-1', run('1')); assert.equal(a.S.place, 'browser'); assert.equal(a.S.account, null);
  assert.deepEqual(JSON.parse(a.disk.get(KEY)), { docs: { 'a-1': run('1') }, pending: {}, uid: null });
});
test('first sign-in sends what the browser holds, keeps a copy, and a second device receives it', async () => {
  const { acc, a, b } = await pair();
  assert.deepEqual(acc.data(), a.docs()); assert.deepEqual(b.docs(), a.docs()); assert.equal(b.S.status, 'Synced'); assert.equal(b.S.place, 'cloud');
  assert.deepEqual(Checks.backup(a.S.before).docs, a.docs()); assert.equal(b.S.before, null);
});
test('edits and deletions travel both ways', async () => {
  const { a, b, acc } = await pair();
  a.S.set('a-2', run('2', { date: '2026-06-23' })); await a.S.sync(); await b.S.sync(); assert.ok(b.docs()['a-2']);
  b.S.set('a-1', null); await b.S.sync(); await a.S.sync(); assert.equal(a.docs()['a-1'], undefined); assert.equal(acc.db.get('a-1').data, null);
  a.S.set('a-1', run('1')); await a.S.sync(); await b.S.sync(); assert.ok(b.docs()['a-1'], 'an undone deletion comes back');
});
test('joining combines both logs and asks about a different profile', async () => {
  const { acc } = await pair(), c = device({ 'a-9': run('9', { date: '2026-05-01' }), profile: { age: 41 } }); await c.join(acc);
  assert.deepEqual(Object.keys(c.docs()).sort(), ['a-1', 'a-9', 'profile']); assert.ok(acc.data()['a-9']);
  assert.deepEqual(c.clashes(), [{ id: 'profile', mine: { age: 41 }, theirs: { age: 30 } }]); assert.equal(acc.data().profile.age, 30, 'not written over while undecided');
});
test('the same workout under two IDs is joined once, and keeps details only this browser had', async () => {
  const { acc } = await pair(), c = device({ 'a-x': run('x', { dur: 2710, hr: 150 }), 'a-y': run('y', { dur: 2690 }) }); await c.join(acc);
  assert.deepEqual(Object.keys(acc.data()).sort(), ['a-1', 'a-y', 'profile'], 'one absorbed, the second real one kept');
  assert.equal(acc.data()['a-1'].hr, 150); assert.equal(acc.data()['a-1'].dur, 2700); assert.equal(c.S.status, 'Synced');
});
test('different records edited offline on two devices are both kept', async () => {
  const { a, b, acc } = await pair(); acc.down = 'unavailable';
  a.S.set('a-3', run('3', { date: '2026-06-01' })); b.S.set('a-4', run('4', { date: '2026-06-02' })); await a.S.sync(); await b.S.sync();
  assert.match(a.S.status, /^Offline/); assert.equal(a.S.account.unsynced, 1); assert.equal(a.S.place, 'cloudwait');
  acc.down = null; await a.S.sync(); await b.S.sync(); await a.S.sync(); assert.deepEqual(a.docs(), b.docs()); assert.ok(a.docs()['a-3'] && a.docs()['a-4']); assert.equal(a.clashes().length, 0);
});
for (const side of ['mine', 'theirs']) test(`the same record edited on both asks, and "${side}" ends up everywhere`, async () => {
  const { a, b, acc } = await pair();
  a.S.set('profile', { age: 31 }); b.S.set('profile', { age: 32 }); await a.S.sync(); await b.S.sync();
  assert.deepEqual(b.clashes(), [{ id: 'profile', mine: { age: 32 }, theirs: { age: 31 } }]); assert.equal(acc.data().profile.age, 31);
  b.S.set('profile', { age: 33 }); await b.S.sync(); assert.equal(acc.data().profile.age, 31, 'later edits wait too');
  b.S.resolve(['profile'], side); await b.S.sync(); await a.S.sync();
  const want = side === 'mine' ? 33 : 31; for (const x of [acc.data(), a.docs(), b.docs()]) assert.equal(x.profile.age, want); assert.equal(b.clashes().length, 0); assert.equal(b.S.status, 'Synced');
});
test('a change that slips in between reading and writing is caught', async () => {
  const { a, b, acc } = await pair(); b.S.set('profile', { age: 50 });
  acc.before = async what => { if (what === 'push') { acc.before = null; acc.db.set('profile', { rev: 2, data: { age: 60 }, at: 5000 }); } };
  await b.S.sync(); assert.equal(acc.data().profile.age, 60); assert.equal(b.clashes()[0].theirs.age, 60);
  await a.S.sync(); assert.equal(a.docs().profile.age, 60);
});
test('edited here and deleted there asks; the same edit on both does not', async () => {
  const { a, b } = await pair(); a.S.set('a-1', null); b.S.set('a-1', run('1', { rpe: 5 })); await a.S.sync(); await b.S.sync();
  assert.equal(b.clashes()[0].theirs, null); b.S.resolve(['a-1'], 'theirs'); assert.equal(b.docs()['a-1'], undefined);
  a.S.set('profile', { age: 44, units: 'mi' }); b.S.set('profile', { units: 'mi', age: 44 }); await a.S.sync(); await b.S.sync(); assert.equal(b.clashes().length, 0); assert.equal(b.S.account.unsynced, 0);
});
test('an edit made while its earlier version is being sent is sent next', async () => {
  const { a, acc } = await pair(); let done = false; a.S.set('profile', { age: 35 });
  acc.before = async what => { if (what === 'push' && !done) { done = true; a.S.set('profile', { age: 36 }); } };
  await a.S.sync(); assert.equal(acc.data().profile.age, 36); assert.equal(a.docs().profile.age, 36); assert.equal(a.clashes().length, 0);
});
test('nothing arrives underneath an open form', async () => {
  const { a, b } = await pair(); b.busy = true; a.S.set('profile', { age: 70 }); await a.S.sync(); await b.S.sync(); assert.equal(b.docs().profile.age, 30);
  b.S.set('profile', { ...b.docs().profile, restHr: 50 }); await b.S.sync(); assert.equal(b.clashes().length, 1, 'saving the form does not silently undo the other device');
  b.busy = false; await b.S.sync(); assert.equal(b.clashes().length, 1);
});
test('signing out clears this browser only, and another tab lets go too', async () => {
  const { a, acc } = await pair(), tab = device(null, a.disk); assert.ok(tab.docs()['a-1']);
  a.S.forget(); assert.equal(a.disk.size, 0); assert.deepEqual(a.docs(), {}); assert.ok(acc.data()['a-1']);
  tab.storage(); assert.deepEqual(tab.docs(), {}); assert.equal(tab.S.account, null); tab.S.set('a-5', run('5')); assert.deepEqual(Object.keys(JSON.parse(a.disk.get(KEY)).docs), ['a-5']);
});
test('signing out in the middle of a sync does not bring anything back', async () => {
  const { a, b, acc } = await pair(); a.S.set('a-7', run('7')); await a.S.sync();
  acc.before = async () => { acc.before = null; b.S.forget(); }; await b.S.sync(); assert.equal(b.disk.size, 0); assert.deepEqual(b.docs(), {});
});
test("two people's records are never mixed", async () => {
  const { a, acc } = await pair(), other = account(); acc.down = 'unavailable'; a.S.set('a-8', run('8')); await a.S.sync(); a.S.pause();
  const was = a.disk.get(KEY); assert.deepEqual(await a.join(other, 'u2'), { other: 'u1@example.com', unsynced: 1 }); assert.equal(other.db.size, 0); assert.equal(a.disk.get(KEY), was);
  acc.down = null; assert.deepEqual(await a.join(acc), {}); assert.ok(acc.data()['a-8'], 'the first person carries on where they were');
});
test('too little room for the safety copy stops the sign-in with nothing changed', async () => {
  const acc = account(), a = device({ 'a-1': run('1') }), was = a.disk.get(KEY); a.room = 10; assert.deepEqual(await a.join(acc), { full: true }); assert.equal(a.disk.get(KEY), was); assert.equal(acc.db.size, 0); assert.equal(a.S.account, null);
});
test('too little room for what arrives keeps the browser as it was', async () => {
  const { a, b, acc } = await pair(); a.S.set('a-6', run('6', { notes: 'x'.repeat(3000) })); await a.S.sync(); b.room = 2000; await b.S.sync(); assert.match(b.S.status, /^Not saved/);
  b.room = Infinity; await b.S.sync(); assert.ok(b.docs()['a-6']); assert.deepEqual(b.docs(), acc.data());
});
test('refusals and limits are said plainly and lose nothing', async () => {
  const { a, acc } = await pair(); a.S.set('a-2', run('2')); acc.down = 'permission-denied'; await a.S.sync(); assert.match(a.S.status, /refused/); assert.equal(a.S.place, 'cloudwait');
  acc.isClosed = true; await a.S.sync(); assert.match(a.S.status, /being deleted/); acc.down = 'resource-exhausted'; await a.S.sync(); assert.match(a.S.status, /limit/);
  acc.down = null; await a.S.sync(); assert.equal(a.S.status, 'Synced'); assert.ok(acc.data()['a-2']);
});
test('a big log goes in batches, and saving the same thing again sends nothing', async () => {
  const acc = account(), many = Object.fromEntries(Array.from({ length: 330 }, (_, i) => ['a-n' + i, run('n' + i, { date: Engine.addDays('2024-01-01', i) })])), a = device(many); await a.join(acc);
  assert.deepEqual(acc.data(), many); assert.equal(acc.writes, 330); a.S.set('a-n1', plain(many['a-n1'])); await a.S.sync(); assert.equal(acc.writes, 330);
});
test('the tour record never asks', async () => {
  const acc = account(), a = device({ tour: { version: 1, checklist: 'done' } }), b = device({ tour: { version: 1, checklist: 'open' } }); await a.join(acc); await b.join(acc);
  assert.equal(b.clashes().length, 0); assert.equal(b.docs().tour.checklist, 'done'); assert.equal(b.S.before, null);
});

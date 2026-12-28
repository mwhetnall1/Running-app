/* The real app in separate browsers, against the emulators: npm test in this folder. SHOTS=folder saves pictures. */
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('../../', import.meta.url), TYPE = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/json' };
const CONFIG = `window.TUNED_ACCOUNTS={firebase:{apiKey:'demo',authDomain:'demo-tuned.firebaseapp.com',projectId:'demo-tuned',appId:'1'},region:'Testland',contact:'test@example.com',emulators:{auth:'http://127.0.0.1:9099',host:'127.0.0.1',port:8080}};`;
const server = createServer(async (q, r) => { const p = q.url.split('?')[0].slice(1) || 'index.html'; try { r.setHeader('content-type', TYPE[p.split('.').pop()] || 'text/plain'); r.end(p === 'js/config.js' ? CONFIG : await readFile(new URL(p, ROOT))); } catch (e) { r.statusCode = 404; r.end(); } });
await new Promise(ok => server.listen(4180, '127.0.0.1', ok));
const URL0 = 'http://127.0.0.1:4180/', AUTH = 'http://127.0.0.1:9099', KEY = 'lane-one-v1', PASS = 'correct horse 1';
const rules = await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-tuned:securityRules', { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: await readFile(new URL('firestore.rules', ROOT), 'utf8') }] } }) }); assert.ok(rules.ok, 'the real access rules are in force');
const chrome = await chromium.launch(), errors = [], shots = process.env.SHOTS;
async function device(name, seed, o = {}) {
  const c = await chrome.newContext({ viewport: { width: 1100, height: 850 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await p.goto(URL0); if (seed) { await p.evaluate(([k, d]) => localStorage.setItem(k, JSON.stringify({ docs: d, pending: {}, uid: null })), [KEY, seed]); await p.reload(); }
  const d = { c, p, name,
    fill: (id, v) => p.fill('#' + id, v), go: t => p.locator('#dlg button.main', { hasText: t }).click(), tap: async t => p.locator((await p.locator('#dlg[open]').count() ? '#dlg ' : '') + 'button:visible', { hasText: t }).first().click(),
    account: async () => { if (await p.locator('#dlg[open]').count()) await p.keyboard.press('Escape'); await p.click('#profile-btn'); await p.click('#dlg [data-act=account]'); },
    title: t => p.locator('#dlg-title', { hasText: t }).waitFor(), closed: () => p.locator('#dlg[open]').waitFor({ state: 'detached' }), err: t => p.locator('#err', { hasText: t }).waitFor(),
    sync: () => p.evaluate(() => Store.sync()), docs: () => p.evaluate(() => JSON.parse(JSON.stringify(Store.all()))), set: (id, x) => p.evaluate(([i, v]) => Store.set(i, v), [id, x]), status: () => p.evaluate(() => Store.status),
    until: f => p.waitForFunction(f), shot: n => shots && p.screenshot({ path: `${shots}/${n}.png` }),
    signIn: async (mail, pw = PASS) => { await d.account(); await d.title('Sign in'); await d.fill('u-email', mail); await d.fill('u-pass', pw); await d.go('Sign in'); } };
  return d;
}
const codes = async (mail, type) => (await (await fetch(`${AUTH}/emulator/v1/projects/demo-tuned/oobCodes`)).json()).oobCodes.filter(x => x.email === mail && x.requestType === type);
const openLink = async (mail, type, more = '') => { const l = await codes(mail, type); assert.ok(l.length, 'an email was sent'); const r = await fetch(l.pop().oobLink + more); assert.ok(r.ok); };
const remote = async () => (await (await fetch('http://127.0.0.1:8080/v1/projects/demo-tuned/databases/(default)/documents:runQuery', { method: 'POST', headers: { authorization: 'Bearer owner' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'records', allDescendants: true }] } }) })).json()).filter(x => x.document);
const run = (id, date, o = {}) => ({ id, at: 1, sport: 'run', date, type: 'easy', dist: 8000, dur: 2700, notes: '', ...o });
let n = 0; const step = async (what, f) => { try { await f(); n++; console.log('ok   ' + what); } catch (e) { console.error('FAIL ' + what + '\n     ' + e.message.split('\n').slice(0, 6).join('\n     ')); if (shots) for (const d of [A, B]) if (d) await d.p.screenshot({ path: `${shots}/fail-${d.name}.png` }); process.exitCode = 1; throw e; } };
let A, B; const day = i => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), mail = 'ann@example.com';
const OLD = { 'a-1': run('1', day(3)), 'a-2': run('2', day(5), { dist: 5000, dur: 1600 }), profile: { units: 'km', age: 30 }, 'h-1': { id: '1', kind: 'injury', what: 'knee', nature: 'soft', side: '', name: '', notes: 'private', start: day(9), cleared: false, checks: [{ date: day(1), during: 2, morning: 1 }] } };
try {
  A = await device('A', OLD); B = await device('B');
  await step('sign-up checks what is typed', async () => {
    await A.account(); await A.title('Sign in'); await A.tap('Create an account'); await A.shot('create'); await A.go('Create account'); await A.err('Enter your email'); await A.fill('u-email', mail); await A.fill('u-pass', 'short'); await A.go('Create account'); await A.err('8 characters');
    await A.fill('u-pass', PASS); await A.go('Create account'); await A.err('Tick the box'); await A.tap('What is stored'); await A.title('Your data and your account'); await A.shot('privacy'); await A.tap('Back'); await A.title('Create an account');
    await A.fill('u-email', 'nonsense'); await A.fill('u-pass', PASS); await A.p.check('#u-ok'); await A.go('Create account'); await A.err('does not look like');
  });
  await step('sign-up asks to confirm the email, and nothing is sent before that', async () => {
    await A.fill('u-email', mail); await A.go('Create account'); await A.title('Confirm your email'); await A.shot('confirm'); await A.go('I have confirmed it'); await A.err('Not confirmed yet'); assert.equal((await remote()).length, 0);
    await A.p.reload(); await A.p.locator('.bar', { hasText: 'Confirm your email' }).waitFor(); assert.deepEqual(Object.keys(await A.docs()).filter(k => k !== 'tour').sort(), Object.keys(OLD).sort());
  });
  await step('once confirmed, the existing log moves to the account', async () => {
    await openLink(mail, 'VERIFY_EMAIL'); await A.account(); await A.go('I have confirmed it'); await A.title('Your account'); await A.until(() => Store.status === 'Synced'); await A.shot('account');
    const d = await A.docs(); for (const k in OLD) assert.deepEqual(d[k], OLD[k]); assert.equal((await remote()).length, Object.keys(d).length); await A.p.keyboard.press('Escape');
  });
  await step('the same address cannot sign up twice, and a wrong password is refused', async () => {
    await B.account(); await B.tap('Create an account'); await B.fill('u-email', mail); await B.fill('u-pass', PASS); await B.p.check('#u-ok'); await B.go('Create account'); await B.err('already an account');
    await B.p.keyboard.press('Escape'); await B.signIn(mail, 'wrong password'); await B.err('wrong'); assert.deepEqual(Object.keys(await B.docs()).filter(k => k !== 'tour'), []);
  });
  await step('signing in on a second device shows the same profile, log and health', async () => {
    await B.fill('u-pass', PASS); await B.go('Sign in'); await B.closed(); await B.until(() => Store.status === 'Synced'); assert.deepEqual(await B.docs(), await A.docs());
    await B.p.click('#profile-btn'); assert.equal(await B.p.inputValue('#p-age'), '30'); await B.shot('profile'); await B.p.keyboard.press('Escape');
  });
  await step('a change made in the app appears on the other device by itself', async () => {
    await A.p.click('#profile-btn'); await A.fill('p-rest', '51'); await A.go('Save profile'); await A.until(() => Store.status === 'Synced' && !Store.account.unsynced);
    await B.p.waitForFunction(() => Store.profile.restHr === 51, null, { timeout: 45000 });
  });
  await step('a plan made on one device shows on the other', async () => {
    await B.p.evaluate(() => { const o = { goal: 'run10k', date: Engine.addDays(new Date().toISOString().slice(0, 10), 70), days: [1, 3, 5, 6], longDay: 6, cross: '', vol: 25, style: 'balanced' }; Store.set('plan', { ...o, target: null, created: new Date().toISOString().slice(0, 10), ...Engine.buildPlan({ ...o, longest: 8, today: new Date().toISOString().slice(0, 10) }) }); });
    await B.sync(); await A.sync(); assert.deepEqual((await A.docs()).plan, (await B.docs()).plan); assert.ok((await A.docs()).plan.sessions.length > 20);
  });
  await step('offline: opens, saves, and sends when back', async () => {
    await B.p.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true)); await B.p.reload(); await B.until(() => Store.status === 'Synced');
    await B.c.setOffline(true); await B.p.reload(); await B.until(() => Store.acts.length === 2); await B.until(() => /^Offline/.test(Store.status)); await B.set('a-3', run('3', day(2), { dist: 3000, dur: 1000 })); await B.sync(); assert.match(await B.status(), /^Offline: changes/);
    await B.p.reload(); await B.until(() => Store.acts.length === 3); await A.set('a-4', run('4', day(1), { dist: 4000, dur: 1300 })); await A.sync();
    await B.c.setOffline(false); await B.until(() => Store.status === 'Synced' && Store.acts.length === 4); await A.sync(); assert.deepEqual(await A.docs(), await B.docs());
  });
  await step('the same record changed on both devices: the person chooses, each way', async () => {
    for (const [keep, want] of [['This device', 42], ['Your account', 51]]) {
      await B.c.setOffline(true); const p = (await B.docs()).profile; await B.set('profile', { ...p, age: want === 42 ? 42 : 60 }); await A.set('profile', { ...p, age: want === 42 ? 40 : 51 }); await A.sync(); await B.c.setOffline(false);
      await B.p.locator('.bar', { hasText: 'changed on two devices' }).waitFor(); assert.equal((await A.docs()).profile.age, want === 42 ? 40 : 51); await B.tap('Choose'); await B.title('Changed on two devices'); if (want === 42) await B.shot('clash');
      await B.p.locator('.pair button', { hasText: keep }).click(); await B.closed(); await B.sync(); await A.sync(); assert.equal((await A.docs()).profile.age, want); assert.equal((await B.docs()).profile.age, want); assert.equal(await B.p.locator('.bar', { hasText: 'two devices' }).count(), 0);
    }
  });
  await step('nothing arrives underneath an open form, and it does once the form closes', async () => {
    await B.p.click('#profile-btn'); await A.set('profile', { ...(await A.docs()).profile, maxHr: 190 }); await A.sync(); await B.sync(); assert.notEqual((await B.docs()).profile.maxHr, 190);
    await B.p.keyboard.press('Escape'); await B.until(() => Store.profile.maxHr === 190);
  });
  await step('signing out warns about unsent changes, then clears only this browser', async () => {
    await B.c.setOffline(true); await B.set('a-5', run('5', day(6))); await B.sync(); await B.account(); await B.title('Your account'); await B.tap('Sign out'); await B.p.locator('#dlg', { hasText: '1 change not in your account yet' }).waitFor(); await B.shot('leave'); await B.tap('Stay signed in');
    await B.c.setOffline(false); await B.until(() => Store.status === 'Synced'); await B.account(); await B.tap('Sign out'); await B.p.locator('#dlg', { hasText: 'It stays in your account' }).waitFor(); await B.go('Sign out'); await B.closed();
    assert.equal(await B.p.evaluate(k => localStorage.getItem(k) && Object.keys(JSON.parse(localStorage.getItem(k)).docs).filter(x => x !== 'tour').length || 0, KEY), 0); await B.p.reload(); assert.equal(await B.p.evaluate(() => Store.account), null);
    await A.sync(); assert.ok((await A.docs())['a-5']);
  });
  await step('a second person on the same browser sees none of it', async () => {
    const m = 'bob@example.com'; await B.account(); await B.tap('Create an account'); await B.fill('u-email', m); await B.fill('u-pass', PASS); await B.p.check('#u-ok'); await B.go('Create account'); await B.title('Confirm'); await openLink(m, 'VERIFY_EMAIL'); await B.go('I have confirmed it'); await B.until(() => Store.status === 'Synced');
    assert.deepEqual(Object.keys(await B.docs()).filter(k => k !== 'tour'), []); await B.set('a-b', run('b', day(1))); await B.sync(); await A.sync(); assert.equal((await A.docs())['a-b'], undefined);
  });
  await step('password reset: the old password stops working and the new one opens the same log', async () => {
    const m = 'bob@example.com'; await B.account(); await B.tap('Change password'); await B.go('Send link'); await B.title('Check your email'); await B.shot('sent'); await openLink(m, 'PASSWORD_RESET', '&newPassword=another-one-9'); await B.p.keyboard.press('Escape');
    const C = await device('C'); await C.signIn(m); await C.err('wrong'); await C.fill('u-pass', 'another-one-9'); await C.go('Sign in'); await C.closed(); await C.until(() => Store.status === 'Synced'); assert.ok((await C.docs())['a-b']); await C.c.close();
  });
  await step('another account signing in over a signed-out log is stopped, and the log is kept', async () => {
    /* as after the session ends by itself: the records stay, the sign-in does not */
    await B.p.evaluate(() => new Promise(ok => { const r = indexedDB.deleteDatabase('firebaseLocalStorageDb'); r.onsuccess = r.onerror = r.onblocked = ok; })); await B.p.reload(); await B.p.locator('.bar', { hasText: 'You were signed out' }).waitFor(); await B.shot('expired');
    await B.account(); await B.title('Sign in'); await B.fill('u-email', mail); await B.fill('u-pass', PASS); await B.go('Sign in'); await B.title("someone else's log"); await B.shot('other'); assert.deepEqual(Object.keys(await B.docs()).filter(k => k[0] === 'a'), ['a-b']);
    await B.go('Keep it and sign out'); await B.closed(); assert.ok((await B.docs())['a-b']); await B.account(); await B.fill('u-pass', 'another-one-9'); await B.go('Sign in'); await B.closed(); await B.until(() => Store.status === 'Synced');
  });
  await step('deleting an account needs the password, removes everything of theirs and nothing else', async () => {
    const before = (await remote()).length; await B.account(); await B.tap('Delete account'); await B.shot('erase'); await B.fill('u-pass', 'nope'); await B.go('Delete for good'); await B.err('wrong'); await B.fill('u-pass', 'another-one-9'); await B.go('Delete for good'); await B.closed();
    const left = await remote(); assert.ok(left.length < before); assert.equal(left.filter(x => x.document.name.endsWith('/a-b')).length, 0); assert.deepEqual(Object.keys(await B.docs()).filter(k => k !== 'tour'), []); await A.sync(); assert.equal(await A.status(), 'Synced');
    await B.signIn('bob@example.com', 'another-one-9'); await B.err('wrong'); await B.p.keyboard.press('Escape');
  });
  await step('a browser with its own log joins: both kept, repeats folded, different plans asked about', async () => {
    const plan = { ...(await A.docs()).plan, target: 3000 }; const C = await device('C', { 'a-z': run('z', day(3), { hr: 141 }), 'a-q': run('q', day(20)), plan }); await C.signIn(mail); await C.closed(); await C.p.locator('.bar', { hasText: 'changed on two devices' }).waitFor();
    const d = await C.docs(); assert.equal(d['a-z'], undefined); assert.equal(d['a-1'].hr, 141); assert.ok(d['a-q']); await C.tap('Choose'); await C.shot('clash-plan'); await C.p.locator('.pair button', { hasText: 'Your account' }).click(); await C.closed(); await C.sync(); await A.sync(); assert.deepEqual(await C.docs(), await A.docs()); assert.equal((await A.docs()).plan.target, null); assert.ok(await C.p.evaluate(() => JSON.parse(Store.before).docs.plan.target === 3000)); await C.c.close();
  });
  await step('fits a phone', async () => {
    const C = await device('C', null, { viewport: { width: 360, height: 740 } }); await C.shot('phone-home'); await C.account(); await C.shot('phone-signin'); assert.ok(await C.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#dlg').scrollWidth <= innerWidth)); await C.c.close();
  });
  await step('with no Firebase project set, the app offers no accounts and still saves', async () => {
    const c = await chrome.newContext({ serviceWorkers: 'block' }), p = await c.newPage(); p.on('pageerror', e => errors.push('plain: ' + e.message)); await p.route('**/js/config.js', async r => r.fulfill({ contentType: 'text/javascript', body: await readFile(new URL('js/config.js', ROOT), 'utf8') })); await p.goto(URL0);
    if (await p.evaluate(() => !TUNED_ACCOUNTS.firebase)) { await p.evaluate(x => Store.set('a-1', x), run('1', day(1))); await p.reload(); assert.equal(await p.evaluate(() => Store.acts.length), 1); assert.equal(await p.evaluate(() => Store.status), 'Saved in this browser'); await p.click('#profile-btn'); assert.equal(await p.locator('[data-act=account],[data-account]').count(), 0); assert.equal(await p.locator('script[src*=firebase]').count(), 0); }
    await c.close();
  });
  await step('no script errors', async () => assert.deepEqual(errors, []));
} catch (e) { process.exitCode = 1; }
await chrome.close(); server.close(); console.log(`browser: ${n} steps passed${process.exitCode ? ', ONE FAILED' : ''}`); process.exit();

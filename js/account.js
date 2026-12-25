/* Tuned accounts: signing in with Firebase, and the screens for it. How records are synced and merged is in store.js.
   Offered only on the ordinary website, and only once js/config.js names a Firebase project. The library loads when first needed. */
(function () {
'use strict';
const CONFIG = window.TUNED_ACCOUNTS || {}, on = !Store.hosted && !!CONFIG.firebase && /^http/.test(location.protocol);
let app, F = null, auth = null, db = null, user = null, loading = null, leaving = false, screen = '', typed = '';
const $ = s => document.querySelector(s), esc = x => app.esc(x);

/* ---------- Firebase ---------- */
function load() {
  return loading ||= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'lib/firebase.js'; s.onload = ok; s.onerror = () => { s.remove(); no(Object.assign(new Error(), { code: 'auth/network-request-failed' })); }; document.head.append(s);
  }).then(() => {
    F = window.Firebase; const fb = F.initializeApp(CONFIG.firebase), local = CONFIG.emulators;
    auth = F.initializeAuth(fb, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence] }); db = F.getFirestore(fb);
    if (local) { F.connectAuthEmulator(auth, local.auth, { disableWarnings: true }); F.connectFirestoreEmulator(db, local.host, local.port); }
    return new Promise(ready => F.onAuthStateChanged(auth, u => { changed(u); ready(); }));
  }).catch(e => { loading = null; throw e; });
}
const records = uid => F.collection(db, 'users', uid, 'records');
const parse = x => { if (x.gone) return null; try { return JSON.parse(x.data); } catch (e) { return { unreadable: true }; } };   // shown as damaged, never as deleted
/* What store.js needs of the database. */
const service = uid => ({
  uid,
  async pull(cursor, overlap) {
    const out = [], size = 500, since = cursor ? [F.where('at', overlap ? '>=' : '>', new F.Timestamp(cursor[0] - overlap, cursor[1]))] : [];
    for (let after = null; ;) {
      const got = await F.getDocs(F.query(records(uid), ...since, F.orderBy('at'), ...(after ? [F.startAfter(after)] : []), F.limit(size)));
      got.docs.forEach(d => { const x = d.data(); out.push({ id: d.id, rev: x.rev, data: parse(x), at: [x.at.seconds, x.at.nanoseconds] }); });
      if (got.docs.length < size) return out;
      after = got.docs[got.docs.length - 1];
    }
  },
  /* All or nothing. A record someone else has moved on is returned as it now is, and is not written. */
  push(items) {
    return F.runTransaction(db, async t => {
      const refs = items.map(x => F.doc(records(uid), x.id)), now = await Promise.all(refs.map(r => t.get(r)));
      return items.map((x, i) => {
        const has = now[i].exists(), was = has && now[i].data(), rev = has ? was.rev : 0;
        if (has && rev > x.rev) return { rev, data: parse(was) };
        if (!has && x.json === null) return { saved: true, rev: 0 };
        t.set(refs[i], { data: x.json || '', rev: rev + 1, at: F.serverTimestamp(), gone: x.json === null });
        return { saved: true, rev: rev + 1 };
      });
    });
  },
  async closed() { return (await F.getDoc(F.doc(db, 'users', uid))).exists(); }
});

function changed(u) {
  user = u; const a = Store.account;
  try { if (u) localStorage.setItem('tuned-signed-in', '1'); else localStorage.removeItem('tuned-signed-in'); } catch (e) { /* storage blocked */ }
  if (leaving) return;
  if (!u) { if (a) Store.pause(); } else if (u.emailVerified) join();
  if (app.showing() && screen !== 'clash' && (u || !/^(signin|create|reset|sent|privacy)$/.test(screen))) open();
  app.render();
}
let refused = null;
function join() {
  const r = Store.signIn({ uid: user.uid, email: user.email }, service(user.uid)); refused = r.other || r.full ? r : null;
}

/* ---------- words ---------- */
const SAY = {
  'invalid-email': 'That does not look like an email address.', 'missing-email': 'Enter your email address.',
  'invalid-credential': 'The email or password is wrong.', 'wrong-password': 'The email or password is wrong.', 'user-not-found': 'The email or password is wrong.', 'invalid-login-credentials': 'The email or password is wrong.',
  'email-already-in-use': 'There is already an account with that email. Sign in, or reset the password.',
  'weak-password': 'Choose a longer password.', 'password-does-not-meet-requirements': 'Choose a stronger password.', 'user-disabled': 'This account has been turned off.',
  'too-many-requests': 'Too many tries. Wait a few minutes and try again.', 'network-request-failed': 'No connection. Check you are online and try again.',
  'user-token-expired': 'You have been signed out. Sign in again.', 'unavailable': 'No connection. Check you are online and try again.'
};
const say = e => SAY[String(e && e.code || '').replace(/^\w+\//, '')] || 'That did not work. Try again in a moment.';
const fail = m => { const el = $('#err'); if (el) { el.textContent = m; el.scrollIntoView({ block: 'nearest' }); } };
const count = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

/* ---------- screens ---------- */
const page = (name, html) => { screen = name; app.show(html, 'account'); };
const link = (to, text) => `<button type="button" class="link" data-account="${to}">${text}</button>`;
const foot = main => `<p class="err" id="err" role="alert"></p><div class="actions">${main}<button type="button" data-act="close">Close</button></div>`;
const emailBox = v => app.field('u-email', 'Email', `<input id="u-email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="200" value="${esc(v || '')}">`, '', 'full');
const passBox = (kind, hint) => app.field('u-pass', 'Password', `<input id="u-pass" type="password" autocomplete="${kind}" maxlength="200">`, hint, 'full');
const email = () => { const el = $('#u-email'); return el ? typed = el.value.trim() : typed; }, pass = () => $('#u-pass').value;
/* Run a form's work once at a time, with its button held down and any failure in words. */
function onsubmit(id, work) {
  const form = $(id); form.onsubmit = async e => {
    e.preventDefault(); const b = form.querySelector('button.main'); if (b.disabled) return; b.disabled = true; fail('');
    try { await load(); await work(); } catch (err) { if (form.isConnected) fail(say(err)); } finally { b.disabled = false; }
  };
}
const FORMS = {
  signin(at) {
    page('signin', `<form id="f-in" novalidate><h2 id="dlg-title">Sign in</h2><p class="soft">See your profile, plan and log on all your devices. What is saved in this browser is added to your account.</p><div class="fields">${emailBox(at)}${passBox('current-password')}</div>${foot('<button class="main">Sign in</button>')}<div class="row between">${link('create', 'Create an account')}${link('reset', 'Forgot your password?')}</div></form>`);
    onsubmit('#f-in', async () => { if (!email()) return fail(SAY['missing-email']); if (!pass()) return fail('Enter your password.'); await F.signInWithEmailAndPassword(auth, email(), pass()); done(); });
  },
  create(at) {
    page('create', `<form id="f-new" novalidate><h2 id="dlg-title">Create an account</h2><p class="soft">Free, and optional. Tuned works without one, on this device only.</p><div class="fields">${emailBox(at)}${passBox('new-password', 'At least 8 characters')}
      <label class="tick full"><input type="checkbox" id="u-ok"><span>I am 16 or over, and I agree to my training and health log being stored in my account</span></label></div>${link('privacy', 'What is stored, and who can see it')}${foot('<button class="main">Create account</button>')}${link('signin', 'I already have an account')}</form>`);
    onsubmit('#f-new', async () => {
      if (!email()) return fail(SAY['missing-email']); if (pass().length < 8) return fail('Use at least 8 characters for the password.'); if (!$('#u-ok').checked) return fail('Tick the box to agree before creating an account.');
      const made = await F.createUserWithEmailAndPassword(auth, email(), pass());
      try { await F.sendEmailVerification(made.user); } catch (e) { return fail('Your account is ready, but the email could not be sent. Use Send again.'); }
    });
  },
  reset(at) {
    page('reset', `<form id="f-reset" novalidate><h2 id="dlg-title">Reset your password</h2><p class="soft">We will email you a link to choose a new one.</p><div class="fields">${emailBox(at)}</div>${foot('<button class="main">Send link</button>')}${user ? '' : link('signin', 'Back to sign in')}</form>`);
    onsubmit('#f-reset', async () => {
      if (!email()) return fail(SAY['missing-email']);
      try { await F.sendPasswordResetEmail(auth, email()); } catch (e) { if (!/user-not-found/.test(e.code)) throw e; }       // never says whether an address has an account
      page('sent', `<div class="body"><h2 id="dlg-title">Check your email</h2><p>If there is an account for that address, a link is on its way. It may be in your junk folder.</p><div class="actions"><button class="main" data-act="close">Done</button></div></div>`);
    });
  },
  confirm() {
    page('confirm', `<form id="f-confirm" novalidate><h2 id="dlg-title">Confirm your email</h2><p>We sent a link to <b>${esc(user.email)}</b>. Open it, then come back here. Syncing starts once it is confirmed; until then everything stays in this browser.</p><p class="soft" style="margin-top:8px">Not there? Look in your junk folder.</p><p class="err" id="err" role="alert"></p><div class="actions"><button class="main">I have confirmed it</button><button type="button" data-account="again">Send again</button><button type="button" class="quiet push" data-account="leave">Sign out</button></div>${link('erase', 'Delete this account')}</form>`);
    onsubmit('#f-confirm', async () => { if (!await confirmed()) fail('Not confirmed yet. Open the link in the email first.'); });
  },
  account() {
    const a = Store.account || { unsynced: 0 }, clash = Store.clashes.length;
    page('account', `<div class="body"><h2 id="dlg-title">Your account</h2><p>Signed in as <b>${esc(user.email)}</b></p><p class="soft" id="u-status" role="status">${esc(Store.status)}</p>
      ${clash ? `<div class="note warn" style="margin-top:12px"><b>${count(clash, 'record')} changed on two devices</b><span>Choose which to keep.</span><div class="row"><button data-account="clash">Review</button></div></div>` : ''}
      <ul class="nav-list" style="margin-top:12px"><li>${row('now', 'Sync now')}</li><li>${row('reset', 'Change password')}</li>${Store.before ? `<li>${row('before', 'Download the copy from before you signed in')}</li>` : ''}<li>${row('privacy', 'What is stored, and who can see it')}</li><li>${row('erase', 'Delete account')}</li></ul>
      ${foot('<button class="main" data-account="leave">Sign out</button>')}</div>`);
  },
  other() {
    const n = refused.unsynced;
    page('other', `<div class="body"><h2 id="dlg-title">This browser holds someone else's log</h2><p>It belongs to <b>${esc(refused.other)}</b>${n ? `, with ${count(n, 'change')} not yet in their account` : ', and is safely in their account'}. The two are never mixed.</p>${foot(`<button class="main" data-account="leave-other">Keep it and sign out</button><button data-account="clear-other">Remove it from this browser${n ? ', losing those changes' : ''}</button>`)}</div>`);
  },
  full() {
    page('full', `<div class="body"><h2 id="dlg-title">This browser is out of space</h2><p>Tuned keeps a safety copy of your log before adding it to an account, and there is no room for one. Nothing was changed. Back up, free some space for this site, then sign in again.</p>${foot('<button class="main" data-act="export">Back up</button><button data-account="leave-other">Sign out</button>')}</div>`);
  },
  expired() { FORMS.signin(Store.account.email); $('#dlg-title').insertAdjacentHTML('afterend', '<p>You were signed out. Your log and any unsent changes are still in this browser.</p>'); $('#f-in').querySelector('.actions').insertAdjacentHTML('beforeend', '<button type="button" class="quiet push" data-account="leave">Remove my data from this browser</button>'); },
  leave() {
    const a = Store.account, n = a ? a.unsynced : 0;
    if (!a) return leave();
    page('leave', `<div class="body"><h2 id="dlg-title">Sign out?</h2><p>Your log is removed from this browser${Store.before ? ', along with the copy from before you signed in' : ''}. ${n ? '' : 'It stays in your account.'}</p>${n ? `<div class="note bad" style="margin-top:12px"><b>${count(n, 'change')} not in your account yet</b><span>Signing out now loses ${n === 1 ? 'it' : 'them'}. Connect to the internet and sync first, or back up.</span></div>` : ''}<p class="err" id="err" role="alert"></p>
      <div class="actions"><button class="main" data-account="gone">${n ? `Sign out and lose ${n === 1 ? 'it' : 'them'}` : 'Sign out'}</button>${n ? '<button data-act="export">Back up</button>' : ''}<button data-act="close">Stay signed in</button></div></div>`);
  },
  erase() {
    page('erase', `<form id="f-erase" novalidate><h2 id="dlg-title">Delete your account?</h2><p>This removes your account and everything in it, for good, and clears this browser. Your other devices are signed out within about an hour.</p><p style="margin-top:8px"><button type="button" class="link" data-act="export">Back up first</button></p><input type="email" autocomplete="username" value="${esc(user.email)}" hidden><div class="fields">${passBox('current-password', 'To check it is you')}</div><p class="err" id="err" role="alert"></p><div class="actions"><button class="main">Delete for good</button><button type="button" data-act="close">Cancel</button></div></form>`);
    onsubmit('#f-erase', async () => {
      if (!pass()) return fail('Enter your password.');
      const u = user; await F.reauthenticateWithCredential(u, F.EmailAuthProvider.credential(u.email, pass()));
      leaving = true;
      try {
        if (u.emailVerified) {
          await F.getIdToken(u, true); Store.pause();
          const mark = F.doc(db, 'users', u.uid); if (!(await F.getDoc(mark)).exists()) await F.setDoc(mark, { closed: true, at: F.serverTimestamp() });       // from here no device can add to it
          for (;;) { const some = await F.getDocs(F.query(records(u.uid), F.limit(400))); if (some.empty) break; const b = F.writeBatch(db); some.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
        }
        await F.deleteUser(u);
      } catch (e) { leaving = false; if (u.emailVerified) join(); throw Object.assign(new Error(), { code: e.code }); }
      leaving = false; user = null; if (Store.account) Store.forget(); finish('Your account and its data are deleted');
    });
  },
  privacy() {
    page('privacy', `<div class="body"><h2 id="dlg-title">Your data and your account</h2><ul class="how" style="margin-top:12px"><li><b>What is stored:</b> your email address, and your profile, plan, activities and health log.</li><li><b>Why:</b> only to show them on your devices. There is no advertising or tracking.</li><li><b>Where:</b> with Google Firebase. Sign-in details are handled in the United States${CONFIG.region ? `; your log is kept in ${esc(CONFIG.region)}` : ''}.</li><li><b>Who can see it:</b> other users cannot. It is encrypted on the way and in storage, but not end to end, so whoever runs this site could see it.</li><li><b>How long:</b> until you delete it. Deleting your account removes all of it.</li><li><b>Your copy:</b> Log, More, Back up saves everything as a file.</li>${CONFIG.contact ? `<li><b>Questions:</b> ${esc(CONFIG.contact)}</li>` : ''}</ul><div class="actions"><button class="main" data-account="${user ? '' : 'create'}">Back</button></div></div>`);
  },
  clash() {
    const list = Store.clashes; if (!list.length) return open();
    page('clash', `<div class="body"><h2 id="dlg-title">Changed on two devices</h2><p class="soft">Choose which version to keep. The other is discarded everywhere.</p>
      ${list.length > 1 ? `<div class="row" style="margin-top:12px"><button data-keep="mine">Keep all from this device</button><button data-keep="theirs">Keep all from your account</button></div>` : ''}
      <ul class="list clash">${list.slice(0, 40).map(c => `<li><b>${esc(app.name(c.id, c.mine || c.theirs))}</b><div class="pair">${side(c, 'mine', 'This device')}${side(c, 'theirs', 'Your account')}</div></li>`).join('')}</ul>${list.length > 40 ? `<p class="soft">${list.length - 40} more after these.</p>` : ''}
      <div class="actions"><button data-act="close">Decide later</button></div></div>`);
  }
};
const row = (to, text) => `<button data-account="${to}">${text}${app.icon('next', 1)}</button>`;
const side = (c, k, title) => `<button data-keep="${k}" data-clash="${esc(c.id)}"><small>${title}</small>${c[k] ? app.brief(c.id, c[k], c[k === 'mine' ? 'theirs' : 'mine']) : 'Deleted'}<span class="pick">Keep this</span></button>`;

/* The screen that fits how things stand. */
function open() {
  if (user) return refused ? FORMS[refused.full ? 'full' : 'other']() : user.emailVerified ? FORMS.account() : FORMS.confirm();
  return Store.account ? FORMS.expired() : FORMS.signin();
}
async function confirmed() {
  await F.reload(user); if (!user.emailVerified) return false;
  await F.getIdToken(user, true); join(); open(); app.render(); return true;                    // a new token, since the rules read the old one as unconfirmed
}
function finish(msg) { if ($('#dlg').open) $('#dlg').close(); app.render(); app.toast(msg); }
/* After signing in: say what happened, or show what needs doing. */
function done() { if (!user) changed(auth.currentUser); if (user && user.emailVerified && !refused) finish('Signed in. Your devices will stay in step.'); }
async function leave() {
  leaving = true;
  try { await load(); await F.signOut(auth); } catch (e) { leaving = false; return fail(say(e)); }
  leaving = false; user = null; refused = null; typed = ''; Store.forget(); finish('Signed out');
}
const DO = {
  '': open, privacy: () => { email(); FORMS.privacy(); }, leave: () => FORMS.leave(), gone: leave, now: async () => { await Store.sync(); if (app.showing() && screen === 'account') FORMS.account(); },
  async again(b) { b.disabled = true; try { await F.sendEmailVerification(user); b.textContent = 'Sent'; } catch (e) { b.disabled = false; fail(say(e)); } },
  before() { app.save('tuned-before-account.json', Store.before, 'application/json'); },
  async 'leave-other'() { leaving = true; try { await F.signOut(auth); } catch (e) { return fail(say(e)); } finally { leaving = false; } user = null; refused = null; if (Store.account) Store.pause(); finish('Signed out'); },
  'clear-other'() { Store.forget(); join(); done(); },
  reset: () => FORMS.reset(user ? user.email : email()), create: () => FORMS.create(email()), signin: () => FORMS.signin(email())
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !on) return;
  if (b.dataset.account !== undefined) (DO[b.dataset.account] || FORMS[b.dataset.account])(b);
  else if (b.dataset.keep) { Store.resolve(b.dataset.clash ? [b.dataset.clash] : Store.clashes.map(c => c.id), b.dataset.keep); if (Store.clashes.length) FORMS.clash(); else finish('Saved. Your other devices will follow.'); }
});

window.Account = {
  on,
  init(a) {
    app = a; if (!on) { if (Store.account) Store.pause(); return; }
    if (Store.account || leftIn()) load().catch(() => { if (Store.account) Store.pause(); addEventListener('online', () => load().catch(() => {}), { once: true }); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && user && !user.emailVerified) confirmed().catch(() => {}); });
  },
  open() { if (on) { open(); load().then(() => { if (app.showing() && screen === 'signin' && user) open(); }, () => {}); } },
  /* The status line on the account screen follows along. */
  drawn() { const s = $('#u-status'); if (s) s.textContent = Store.status; },
  get email() { return user ? user.email : Store.account ? Store.account.email : ''; },
  /* One line for the top of the page when something needs the person, or ''. */
  get notice() {
    if (!on || Store.isSample) return '';
    const n = Store.clashes.length, bar = (text, to, name) => `<div class="bar" role="status"><span>${text}</span><button data-account="${to}">${name}</button></div>`;
    if (refused) return bar('You are signed in, but this log is not in your account.', '', 'See why');
    if (user && !user.emailVerified) return bar('Confirm your email to start syncing.', '', 'Open');
    if (Store.account && !user && /^Signed out/.test(Store.status)) return bar('You were signed out, so changes stay on this device.', '', 'Sign in');
    return n ? bar(`${count(n, 'record was', 'records were')} changed on two devices.`, 'clash', 'Choose') : '';
  }
};
/* Signed in but not yet confirmed: there is no account on the records yet, so remember to look. */
function leftIn() { try { return !!localStorage.getItem('tuned-signed-in'); } catch (e) { return false; } }
})();

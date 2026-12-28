/* firestore.rules, tried as the owner, as a stranger, unconfirmed and signed out. */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails as no, assertSucceeds as yes } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, deleteDoc, collectionGroup, serverTimestamp, Timestamp, setLogLevel } from 'firebase/firestore';
setLogLevel('silent');                                                    // refusals are expected here
const env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
const as = (uid, ok = true) => env.authenticatedContext(uid, { email: uid + '@example.com', email_verified: ok }).firestore();
const ann = as('ann'), bob = as('bob'), raw = as('ann', false), out = env.unauthenticatedContext().firestore();
const at = (db, id = 'a-1', uid = 'ann') => doc(db, 'users', uid, 'records', id), rec = (o = {}) => ({ data: '{}', rev: 1, at: serverTimestamp(), gone: false, ...o });
let n = 0; const t = async (what, p) => { try { await p; n++; } catch (e) { console.error('FAILED:', what, e.message); process.exitCode = 1; } };

await t('owner creates', yes(setDoc(at(ann), rec())));
await t('owner reads one', yes(getDoc(at(ann)))); await t('owner lists', yes(getDocs(collection(ann, 'users/ann/records'))));
for (const [who, db] of [['another person', bob], ['unconfirmed owner', raw], ['signed-out visitor', out]]) {
  await t(who + ' reads', no(getDoc(at(db)))); await t(who + ' lists', no(getDocs(collection(db, 'users/ann/records')))); await t(who + ' creates', no(setDoc(at(db, 'a-2'), rec())));
  await t(who + ' updates', no(setDoc(at(db), rec({ rev: 2 })))); await t(who + ' deletes', no(deleteDoc(at(db)))); await t(who + ' closes', no(setDoc(doc(db, 'users/ann'), { closed: true, at: serverTimestamp() })));
  await t(who + ' reads every account at once', no(getDocs(collectionGroup(db, 'records'))));
}
await t('owner reads every account at once', no(getDocs(collectionGroup(ann, 'records')))); await t('owner lists people', no(getDocs(collection(ann, 'users'))));
await t('next revision', yes(setDoc(at(ann), rec({ rev: 2 }))));
for (const rev of [1, 2, 4, '3', 2.5]) await t('revision ' + rev, no(setDoc(at(ann), rec({ rev }))));
await t('first revision is 1', no(setDoc(at(ann, 'a-3'), rec({ rev: 2 }))));
for (const [what, o] of [['extra field', { x: 1 }], ['own clock', { at: Timestamp.fromMillis(1) }], ['not text', { data: {} }], ['deleted but still holding data', { gone: true }], ['too big', { data: 'x'.repeat(1000000) }], ['wrong mark', { gone: 'no' }]]) await t(what, no(setDoc(at(ann), rec({ rev: 3, ...o }))));
for (const id of ['x', 'a-', 'plan2', 'a-b c']) await t('record called ' + id, no(setDoc(at(ann, id), rec())));
for (const id of ['plan', 'profile', 'tour', 'h-a_B-9']) await t('record called ' + id, yes(setDoc(at(ann, id), rec())));
await t('elsewhere', no(setDoc(doc(ann, 'other/x'), { a: 1 }))); await t('deleted record', yes(setDoc(at(ann), rec({ rev: 3, gone: true, data: '' }))));
await t('close', yes(setDoc(doc(ann, 'users/ann'), { closed: true, at: serverTimestamp() })));
await t('create once closed', no(setDoc(at(ann, 'a-9'), rec()))); await t('update once closed', no(setDoc(at(ann), rec({ rev: 4 })))); await t('remove once closed', yes(deleteDoc(at(ann)))); await t('reopen', no(deleteDoc(doc(ann, 'users/ann'))));
await env.cleanup(); console.log(`rules: ${n} checks passed${process.exitCode ? ', SOME FAILED' : ''}`); process.exit();

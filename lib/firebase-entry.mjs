/* What lib/firebase.js contains. README.md says how to rebuild it. */
export { initializeApp } from 'firebase/app';
export { initializeAuth, browserLocalPersistence, indexedDBLocalPersistence, connectAuthEmulator, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signOut, reload, getIdToken, deleteUser, reauthenticateWithCredential, EmailAuthProvider } from 'firebase/auth';
export { getFirestore, connectFirestoreEmulator, collection, doc, query, where, orderBy, limit, startAfter, getDocs, getDoc, setDoc, runTransaction, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore/lite';

/**
 * auth.js — Firebase Authentication logic for Aalfaz customer accounts
 * Handles: Email/Password sign-up/sign-in, Google Sign-In, Sign-out
 * Saves user profile to Firestore on first sign-up.
 * Depends on: firebase-config.js (must be loaded first as a module)
 */
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

import {
  doc,
  getDoc,
  serverTimestamp,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

// Wait for firebase-config.js to expose auth + db
function waitForFirebase(cb, needsDb = true) {
  const ready = () => window.firebaseAuth && (!needsDb || window.firebaseDb);
  if (ready()) return cb(window.firebaseAuth, window.firebaseDb || null);
  const started = Date.now();
  const timer = setInterval(() => {
    if (ready()) {
      clearInterval(timer);
      cb(window.firebaseAuth, window.firebaseDb || null);
    } else if (Date.now() - started > 5000) {
      clearInterval(timer);
      const err = new Error('Firebase did not initialise');
      console.warn('[Auth] Firebase did not initialise');
      cb(null, null, err);
    }
  }, 50);
}

// ── Save user profile to Firestore on first sign-up ───────────────
async function saveUserProfile(auth, db, user, extra = {}) {
  const ref = doc(db, 'users', user.uid);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      tx.set(ref, {
        uid: user.uid,
        name: extra.name || user.displayName || '',
        email: user.email,
        phone: extra.phone || '',
        createdAt: serverTimestamp(),
        addresses: [],
        orders: []
      });
      return;
    }
    const data = snap.data();
    const updates = {};
    if (!data.name && (extra.name || user.displayName)) updates.name = extra.name || user.displayName;
    if (!data.phone && extra.phone) updates.phone = extra.phone;
    if (Object.keys(updates).length) tx.update(ref, updates);
  });
}

function pendingProfileKey(uid) { return 'alfaaz_pending_profile_' + uid; }

// ── Email/Password Sign-Up ─────────────────────────────────────────
export async function signUpWithEmail(firstName, lastName, email, password, phone) {
  return new Promise((resolve, reject) => {
    waitForFirebase(async (auth, db) => {
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        const displayName = `${firstName} ${lastName}`.trim();
        try {
          await updateProfile(cred.user, { displayName });
          await saveUserProfile(auth, db, cred.user, { name: displayName, phone });
        } catch (profileErr) {
          // Account exists; keep the profile details for completion on next sign-in
          try {
            localStorage.setItem(
              pendingProfileKey(cred.user.uid),
              JSON.stringify({ name: displayName, phone })
            );
          } catch (_) {}
          console.warn('[Auth] Profile completion failed:', profileErr.message);
        }
        resolve(cred.user);
      } catch (err) {
        reject(err);
      }
    });
  });
}

// ── Email/Password Sign-In ─────────────────────────────────────────
export async function signInWithEmail(email, password) {
  return new Promise((resolve, reject) => {
    waitForFirebase(async (auth, db) => {
      try {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        // Recover accounts whose profile write failed during signup
        let pending = {};
        try {
          pending = JSON.parse(localStorage.getItem(pendingProfileKey(cred.user.uid)) || '{}') || {};
        } catch (_) {}
        try {
          await saveUserProfile(auth, db, cred.user, pending);
          localStorage.removeItem(pendingProfileKey(cred.user.uid));
        } catch (profileErr) {
          console.warn('[Auth] Could not provision profile:', profileErr.message);
        }
        resolve(cred.user);
      } catch (err) {
        reject(err);
      }
    });
  });
}

// ── Google Sign-In ─────────────────────────────────────────────────
export async function signInWithGoogle() {
  return new Promise((resolve, reject) => {
    waitForFirebase(async (auth, db) => {
      try {
        const provider = new GoogleAuthProvider();
        const cred = await signInWithPopup(auth, provider);
        try {
          await saveUserProfile(auth, db, cred.user, { name: cred.user.displayName });
        } catch (profileErr) {
          console.warn('[Auth] Could not provision profile:', profileErr.message);
        }
        resolve(cred.user);
      } catch (err) {
        reject(err);
      }
    });
  });
}

// ── Sign Out ───────────────────────────────────────────────────────
export async function signOutUser() {
  return new Promise((resolve, reject) => {
    waitForFirebase(async (auth) => {
      try {
        await signOut(auth);
        resolve();
      } catch (err) {
        reject(err);
      }
    }, false);
  });
}

// ── Password Reset Email ───────────────────────────────────────────
export async function resetPassword(email) {
  return new Promise((resolve, reject) => {
    waitForFirebase(async (auth) => {
      try {
        await sendPasswordResetEmail(auth, email);
        resolve();
      } catch (err) {
        reject(err);
      }
    }, false);
  });
}

// ── Get current user's Firestore profile ──────────────────────────
export async function getUserProfile(uid) {
  return new Promise((resolve, reject) => {
    waitForFirebase(async (auth, db) => {
      try {
        const ref = doc(db, 'users', uid);
        const snap = await getDoc(ref);
        resolve(snap.exists() ? snap.data() : null);
      } catch (err) {
        reject(err);
      }
    });
  });
}

// ── Listen for auth state changes ─────────────────────────────────
export function onAuthChange(callback) {
  waitForFirebase((auth, _db, initError) => {
    if (initError || !auth) {
      console.warn('[Auth] Unable to start auth listener:', initError?.message || 'Firebase unavailable');
      return;
    }
    onAuthStateChanged(auth, callback);
  }, false);
}

// ── Error message helper ───────────────────────────────────────────
export function getAuthErrorMessage(code) {
  const messages = {
    'auth/email-already-in-use':    'An account with this email already exists.',
    'auth/invalid-email':           'Please enter a valid email address.',
    'auth/weak-password':           'Password must be at least 6 characters.',
    'auth/user-not-found':          'No account found with this email.',
    'auth/wrong-password':          'Incorrect password. Please try again.',
    'auth/invalid-credential':      'Invalid email or password.',
    'auth/too-many-requests':       'Too many attempts. Please wait and try again.',
    'auth/popup-closed-by-user':    'Google sign-in was cancelled.',
    'auth/network-request-failed':  'Network error. Please check your connection.',
  };
  return messages[code] || 'Something went wrong. Please try again.';
}

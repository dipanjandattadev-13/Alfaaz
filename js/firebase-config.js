import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// Firebase web configuration — public client identifiers, not secrets.
// Portfolio project: alfaaz-ca717. Storage and Analytics are intentionally
// not initialised in this edition (media is referenced by URL only).
const firebaseConfig = {
  apiKey: "AIzaSyCZdTcNCoWgk8B9Zz3KvjN4wXTHRFSNtdc",
  authDomain: "alfaaz-ca717.firebaseapp.com",
  projectId: "alfaaz-ca717",
  messagingSenderId: "170634162976",
  appId: "1:170634162976:web:1a93770755636080621d45"
};

// Authorised administrator account UID (Firebase Authentication → Users).
// Must match the isAdmin() rule in firestore.rules.
export const ADMIN_UIDS = ["3FnTngex6jUqUaKqkkzFe78qeNC3"];

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// Make available for classic scripts (ecommerce.js, shop.js, etc.)
window.firebaseApp = app;
window.firebaseDb = db;
window.firebaseAuth = auth;

export { app, db, auth };

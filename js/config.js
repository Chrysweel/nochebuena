// Firebase web app config (Firebase console > Project settings > Your apps).
// These values are public by design; security comes from firestore.rules.
// Leave apiKey empty to run in demo mode (data stored only in this browser).
export const firebaseConfig = {
  apiKey: 'AIzaSyC9QiFccKRm2v-sCWQ3WRRXz9n4SpmS4j0',
  authDomain: 'nochebuena-24058.firebaseapp.com',
  projectId: 'nochebuena-24058',
  storageBucket: 'nochebuena-24058.firebasestorage.app',
  messagingSenderId: '366400921943',
  appId: '1:366400921943:web:711b9d7f08a9de82b75e12',
};

// The single organizer account created in Firebase Authentication.
// The "silly password" is that account's password.
export const ORGANIZER_EMAIL = 'organizador@nochebuena.app';

// Shared guest account (Firebase only): its password is the one given to the family.
// Without signing in, nothing can be read (see firestore.rules).
export const GUEST_EMAIL = 'comensal@nochebuena.app';

export const EVENT_TITLE = 'Navidad 2026';

export const DEFAULT_CATEGORIES = ['Bebida', 'Comida', 'Pinchos', 'Postres', 'Otros'];

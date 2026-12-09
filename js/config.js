// Firebase web app config (Firebase console > Project settings > Your apps).
// These values are public by design; security comes from firestore.rules.
// Leave apiKey empty to run in demo mode (data stored only in this browser).
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: '',
};

// The single organizer account created in Firebase Authentication.
// The "silly password" is that account's password.
export const ORGANIZER_EMAIL = 'organizador@nochebuena.app';

export const EVENT_TITLE = 'Navidad 2026';

export const DEFAULT_CATEGORIES = ['Bebida', 'Comida', 'Pinchos', 'Postres', 'Otros'];

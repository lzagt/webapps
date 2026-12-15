import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';

const isLocalHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

// Defense-in-depth: explicit opt-in flag + localhost guard.
// Keep `import.meta.env.VITE_USE_FIREBASE_EMULATOR` accessed directly (never aliased)
// so Vite dead-code-eliminates all emulator code and URLs from production builds.
export const USE_EMULATORS =
  import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true' && isLocalHost;

const firebaseConfig = USE_EMULATORS
  ? {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'demo-api-key',
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'demo-project.firebaseapp.com',
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'demo-project',
    }
  : {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
      measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
      databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
    };

if (!USE_EMULATORS) {
  for (const key of ['apiKey', 'projectId', 'appId'] as const) {
    if (!firebaseConfig[key]) {
      throw new Error(`Missing Firebase config "${key}". Set VITE_FIREBASE_* vars (see env/.env.example).`);
    }
  }
}

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

let emulatorsConnected = false;
if (USE_EMULATORS && !emulatorsConnected) {
  emulatorsConnected = true;

  const authUrl = import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL || 'http://localhost:9099';
  const fsHost = import.meta.env.VITE_FIREBASE_FIRESTORE_HOST || 'localhost';
  const fsPort = Number(import.meta.env.VITE_FIREBASE_FIRESTORE_PORT || 8080);

  connectAuthEmulator(auth, authUrl, { disableWarnings: true });
  connectFirestoreEmulator(db, fsHost, fsPort);
}

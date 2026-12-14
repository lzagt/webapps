import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { getRequestListener } from '@hono/node-server';
import { createApp } from './app.js';
import { QuoteCache } from './quotes.js';

const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true';
if (isEmulator && !process.env.FIRESTORE_EMULATOR_HOST) {
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:5713';
}

if (getApps().length === 0) initializeApp();
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

const cache = new QuoteCache(db, () => ({
  // Optional: set FINNHUB_API_KEY in functions env to prefer Finnhub over Yahoo Finance
  finnhubKey: process.env.FINNHUB_API_KEY || undefined,
  // MARKET_DATA_MOCK=true in firebase/functions/.env.local -> fully offline emulator
  mockAll: isEmulator && process.env.MARKET_DATA_MOCK === 'true',
}));

const app = createApp({
  db,
  cache,
  verifyToken: (token) => getAuth().verifyIdToken(token),
});

export const finagentApi = onRequest(
  {
    region: 'australia-southeast1',
    memory: '256MiB',
    minInstances: 0,
    maxInstances: 3,
    concurrency: 80,
  },
  getRequestListener(app.fetch),
);

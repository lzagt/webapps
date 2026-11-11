import { auth } from './firebase';

/**
 * Client for the server-side PIN API (firebase/functions, /aac/api/pin/*).
 * The PIN is never compared in the browser; see docs/pin-protection.md.
 */

export type PinResult =
  | { ok: true }
  | { ok: false; locked: false; attemptsLeft: number }
  | { ok: false; locked: true; retryAfterSec: number };

const BASE = '/aac/api/pin';

async function call(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<PinResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (init.auth) {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Not signed in');
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${BASE}/${path}`, { ...init, headers });
  // 200 ok, 401 wrong PIN, 429 locked: all carry a PinResult body
  if (res.status === 200 || res.status === 401 || res.status === 429) return res.json();
  throw new Error(`PIN service error (${res.status})`);
}

const post = (path: string, body: object, authed = false) =>
  call(path, { method: 'POST', body: JSON.stringify(body), auth: authed });

export const getPinStatus = (userId: string) =>
  call(`status?userId=${encodeURIComponent(userId)}`);

export const verifyPin = (userId: string, pin: string) => post('verify', { userId, pin });

/** Parent only: set/replace the PIN (also resets any lockout). */
export const setPin = (userId: string, pin: string) => post('set', { userId, pin }, true);

/** Parent only: clear a lockout and let the parent in without the PIN. */
export const parentUnlock = (userId: string) => post('unlock', { userId }, true);

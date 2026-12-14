import { auth } from './firebase';

/**
 * Client for the server-side PIN API (firebase/functions, /aac/api/pin/*).
 * The PIN is never compared in the browser in production; see docs/pin-protection.md.
 *
 * When `VITE_PIN_MOCK=true` (e.g. `npm run build:emul` for local emulator containers
 * running without Cloud Functions), calls are handled in-browser using localStorage
 * with the same 5-attempt / escalating lockout behavior.
 */

export type PinResult =
  | { ok: true }
  | { ok: false; locked: false; attemptsLeft: number }
  | { ok: false; locked: true; retryAfterSec: number };

const BASE = '/aac/api/pin';
const USE_MOCK = import.meta.env.VITE_PIN_MOCK === 'true';

if (USE_MOCK) {
  console.info('[pinApi] VITE_PIN_MOCK=true: using localStorage mock instead of /aac/api/pin/*');
}

// --- Client-side localStorage mock (stripped from production builds by Vite) ---

const MAX_ATTEMPTS = 5;
const LOCK_SECONDS = [60, 300, 900, 3600];
const LEVEL_RESET_MS = 24 * 60 * 60 * 1000;
const MOCK_KEY_PREFIX = 'aacal_mock_pin_';

interface MockPinState {
  pin?: string;
  failures: number;
  lockLevel: number;
  lockedUntil: number;
  lastFailAt: number;
}

const freshMockState = (): MockPinState => ({
  failures: 0,
  lockLevel: 0,
  lockedUntil: 0,
  lastFailAt: 0,
});

function readMockState(userId: string): MockPinState {
  try {
    const raw = localStorage.getItem(`${MOCK_KEY_PREFIX}${userId}`);
    if (!raw) return freshMockState();
    return { ...freshMockState(), ...(JSON.parse(raw) as Partial<MockPinState>) };
  } catch {
    return freshMockState();
  }
}

function writeMockState(userId: string, state: MockPinState): void {
  try {
    localStorage.setItem(`${MOCK_KEY_PREFIX}${userId}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota/privacy mode errors in local mock mode
  }
}

async function mockStatus(userId: string): Promise<PinResult> {
  const state = readMockState(userId);
  const now = Date.now();
  if (state.lockedUntil > now) {
    return {
      ok: false,
      locked: true,
      retryAfterSec: Math.ceil((state.lockedUntil - now) / 1000),
    };
  }
  const stale = state.lastFailAt && now - state.lastFailAt > LEVEL_RESET_MS;
  const failures = stale ? 0 : state.failures;
  return { ok: false, locked: false, attemptsLeft: MAX_ATTEMPTS - failures };
}

async function mockVerify(userId: string, pin: string): Promise<PinResult> {
  const state = readMockState(userId);
  const now = Date.now();
  if (state.lockedUntil > now) {
    return {
      ok: false,
      locked: true,
      retryAfterSec: Math.ceil((state.lockedUntil - now) / 1000),
    };
  }

  const next: MockPinState =
    state.lastFailAt && now - state.lastFailAt > LEVEL_RESET_MS
      ? { ...state, failures: 0, lockLevel: 0 }
      : { ...state };

  if (!next.pin || next.pin === pin) {
    writeMockState(userId, { ...freshMockState(), pin: next.pin });
    return { ok: true };
  }

  next.failures += 1;
  next.lastFailAt = now;
  if (next.failures >= MAX_ATTEMPTS) {
    const secs = LOCK_SECONDS[Math.min(next.lockLevel, LOCK_SECONDS.length - 1)];
    next.lockedUntil = now + secs * 1000;
    next.lockLevel += 1;
    next.failures = 0;
    writeMockState(userId, next);
    return { ok: false, locked: true, retryAfterSec: secs };
  }

  writeMockState(userId, next);
  return { ok: false, locked: false, attemptsLeft: MAX_ATTEMPTS - next.failures };
}

async function mockSet(userId: string, pin: string): Promise<PinResult> {
  if (!auth.currentUser) throw new Error('Not signed in');
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits');
  writeMockState(userId, { ...freshMockState(), pin });
  return { ok: true };
}

async function mockUnlock(userId: string): Promise<PinResult> {
  if (!auth.currentUser) throw new Error('Not signed in');
  const state = readMockState(userId);
  writeMockState(userId, { ...freshMockState(), pin: state.pin });
  return { ok: true };
}

// --- Real server API client ---

async function call(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<PinResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (init.auth) {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Not signed in');
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${BASE}/${path}`, { ...init, headers });
  // 200 ok, 401 wrong PIN, 429 locked: all carry a PinResult body
  if (res.status === 200 || res.status === 401 || res.status === 429) {
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(
        'PIN API returned non-JSON (is the Cloud Functions emulator/rewrite running? For local emulators without Functions, set VITE_PIN_MOCK=true).'
      );
    }
    return res.json();
  }
  throw new Error(`PIN service error (${res.status})`);
}

const post = (path: string, body: object, authed = false) =>
  call(path, { method: 'POST', body: JSON.stringify(body), auth: authed });

export const getPinStatus = (userId: string): Promise<PinResult> =>
  USE_MOCK ? mockStatus(userId) : call(`status?userId=${encodeURIComponent(userId)}`);

export const verifyPin = (userId: string, pin: string): Promise<PinResult> =>
  USE_MOCK ? mockVerify(userId, pin) : post('verify', { userId, pin });

/** Parent only: set/replace the PIN (also resets any lockout). */
export const setPin = (userId: string, pin: string): Promise<PinResult> =>
  USE_MOCK ? mockSet(userId, pin) : post('set', { userId, pin }, true);

/** Parent only: clear a lockout and let the parent in without the PIN. */
export const parentUnlock = (userId: string): Promise<PinResult> =>
  USE_MOCK ? mockUnlock(userId) : post('unlock', { userId }, true);

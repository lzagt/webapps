import { randomBytes, scryptSync, timingSafeEqual } from "crypto";

/**
 * Kid PIN protection: hashing + brute-force throttling (pure logic, no I/O).
 * Policy and rationale are documented in docs/pin-protection.md.
 */

/** Wrong guesses allowed per round before the PIN is locked. */
export const MAX_ATTEMPTS = 5;
/** Lock duration (seconds) per consecutive lockout; the last value repeats. */
export const LOCK_SECONDS = [60, 300, 900, 3600];
/** Forget past lockouts after this long without a wrong guess. */
export const LEVEL_RESET_MS = 24 * 60 * 60 * 1000;

export interface PinGuardState {
  /** scrypt hash (hex) and salt (hex); absent until a PIN is set. */
  hash?: string;
  salt?: string;
  /** Wrong guesses in the current round. */
  failures: number;
  /** How many lockouts happened in a row (drives the escalating delay). */
  lockLevel: number;
  /** Epoch ms until which guesses are rejected (0 = not locked). */
  lockedUntil: number;
  /** Epoch ms of the last wrong guess. */
  lastFailAt: number;
}

export type AttemptResult =
  | { ok: true }
  | { ok: false; locked: false; attemptsLeft: number }
  | { ok: false; locked: true; retryAfterSec: number };

export const freshGuard = (): PinGuardState => ({
  failures: 0,
  lockLevel: 0,
  lockedUntil: 0,
  lastFailAt: 0,
});

export function isValidPin(pin: unknown): pin is string {
  return typeof pin === "string" && /^\d{4}$/.test(pin);
}

export function hashPin(pin: string, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(pin, salt, 32).toString("hex");
  return { hash, salt };
}

export function matchesPin(pin: string, state: PinGuardState): boolean {
  if (!state.hash || !state.salt) return false;
  const actual = scryptSync(pin, state.salt, 32);
  const expected = Buffer.from(state.hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Constant-time compare for the legacy plaintext PIN being migrated. */
export function matchesPlain(pin: string, stored: string): boolean {
  const a = Buffer.from(pin);
  const b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Current lock/attempt status without consuming an attempt. */
export function statusOf(state: PinGuardState, now: number): AttemptResult {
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

/**
 * Apply one guess. `check` is only invoked when the PIN is not locked
 * (a locked PIN rejects without even looking at the guess).
 */
export function applyAttempt(
  state: PinGuardState,
  now: number,
  check: () => boolean,
): { state: PinGuardState; result: AttemptResult } {
  if (state.lockedUntil > now) {
    return { state, result: statusOf(state, now) };
  }

  let next = { ...state };
  if (next.lastFailAt && now - next.lastFailAt > LEVEL_RESET_MS) {
    next = { ...next, failures: 0, lockLevel: 0 };
  }

  if (check()) {
    return {
      state: { ...next, failures: 0, lockLevel: 0, lockedUntil: 0, lastFailAt: 0 },
      result: { ok: true },
    };
  }

  next.failures += 1;
  next.lastFailAt = now;
  if (next.failures >= MAX_ATTEMPTS) {
    const secs = LOCK_SECONDS[Math.min(next.lockLevel, LOCK_SECONDS.length - 1)];
    next.lockedUntil = now + secs * 1000;
    next.lockLevel += 1;
    next.failures = 0;
    return {
      state: next,
      result: { ok: false, locked: true, retryAfterSec: secs },
    };
  }
  return {
    state: next,
    result: {
      ok: false,
      locked: false,
      attemptsLeft: MAX_ATTEMPTS - next.failures,
    },
  };
}

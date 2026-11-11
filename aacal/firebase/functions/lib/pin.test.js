import test from "node:test";
import assert from "node:assert/strict";
import { MAX_ATTEMPTS, LOCK_SECONDS, LEVEL_RESET_MS, applyAttempt, freshGuard, hashPin, matchesPin, statusOf, } from "./pin.js";
const T0 = 1_000_000;
const fail = () => false;
const pass = () => true;
test("hash round-trip", () => {
    const g = { ...freshGuard(), ...hashPin("1234") };
    assert.ok(matchesPin("1234", g));
    assert.ok(!matchesPin("1235", g));
});
test("counts down attempts, then locks", () => {
    let s = freshGuard();
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
        const r = applyAttempt(s, T0, fail);
        s = r.state;
        assert.deepEqual(r.result, {
            ok: false,
            locked: false,
            attemptsLeft: MAX_ATTEMPTS - i,
        });
    }
    const r = applyAttempt(s, T0, fail);
    assert.deepEqual(r.result, {
        ok: false,
        locked: true,
        retryAfterSec: LOCK_SECONDS[0],
    });
});
test("locked PIN rejects without checking the guess", () => {
    const s = { ...freshGuard(), lockedUntil: T0 + 30_000 };
    let checked = false;
    const r = applyAttempt(s, T0, () => ((checked = true), true));
    assert.equal(checked, false);
    assert.deepEqual(r.result, { ok: false, locked: true, retryAfterSec: 30 });
});
test("lock escalates and caps", () => {
    let s = freshGuard();
    let now = T0;
    const seen = [];
    for (let round = 0; round < LOCK_SECONDS.length + 2; round++) {
        let last;
        for (let i = 0; i < MAX_ATTEMPTS; i++)
            last = applyAttempt(s, now, fail), (s = last.state);
        seen.push(last.result.retryAfterSec);
        now = s.lockedUntil + 1; // wait it out
    }
    const cap = LOCK_SECONDS[LOCK_SECONDS.length - 1];
    assert.deepEqual(seen, [...LOCK_SECONDS, cap, cap]);
});
test("correct PIN resets everything", () => {
    let s = freshGuard();
    s = applyAttempt(s, T0, fail).state;
    s = applyAttempt(s, T0, fail).state;
    const r = applyAttempt(s, T0, pass);
    assert.deepEqual(r.result, { ok: true });
    assert.deepEqual(r.state, freshGuard());
});
test("old failures are forgotten after 24h", () => {
    let s = freshGuard();
    for (let i = 0; i < MAX_ATTEMPTS; i++)
        s = applyAttempt(s, T0, fail).state;
    const later = s.lockedUntil + LEVEL_RESET_MS + 1;
    assert.equal(statusOf(s, later).attemptsLeft, MAX_ATTEMPTS);
    const r = applyAttempt(s, later, fail);
    assert.deepEqual(r.result, {
        ok: false,
        locked: false,
        attemptsLeft: MAX_ATTEMPTS - 1,
    });
    assert.equal(r.state.lockLevel, 0);
});

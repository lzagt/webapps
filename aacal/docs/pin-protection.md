# Kid PIN protection

The kid's calendar is gated by a 4-digit PIN. A 4-digit PIN has only 10,000
combinations, so it is only safe if guessing is slow. This document describes
how guessing is limited and how the UI stays friendly for kids.

## Threat model

| Who | What we defend against |
|---|---|
| A curious/bored kid or sibling | Mashing numbers until it opens |
| Someone who knows the kid's slug | Scripted guessing against the API |

**Not in scope:** the schedule data itself is still publicly readable in
Firestore (see [Limitations](#limitations)). The PIN is a gate on the UI, not
encryption of the data.

## How it works

```
Browser (PinPrompt)  --POST /aac/api/pin/verify-->  Cloud Function (Hono)
                                                          |
                                      Firestore users/{id}/private/pin
                                      (hash + counters, no client access)
```

- The PIN is **never compared in the browser** and never sent back to it.
- It is stored as a salted **scrypt** hash in `users/{id}/private/pin`.
  Firestore rules deny all client reads/writes of `private/*`; only the
  Cloud Function (Admin SDK) touches it.
- `users/{id}.settings.pinRequired = true` (public) tells the UI to ask for a
  PIN. The old plaintext `settings.pin` is **migrated automatically** to a
  hash and removed on the first successful verify.
- Each guess runs in a Firestore **transaction**, so parallel requests cannot
  bypass the counter. A locked PIN rejects without even looking at the guess.
- Hash comparison is constant-time.

## Throttling policy

Defined in [`pin.ts`](../firebase/functions/src/pin.ts).

- **5 wrong tries** per round, then the PIN is locked.
- Each consecutive lockout is longer: **1 min -> 5 min -> 15 min -> 1 hour**
  (stays at 1 hour after that).
- A correct PIN resets everything.
- With no wrong guess for **24 h**, the history is forgotten.

Worst case an attacker gets 5 guesses/hour (after the first few rounds),
i.e. about 0.05% chance per hour against 10,000 PINs.

## Kid-friendly UX

[`PinPrompt.tsx`](../src/components/PinPrompt.tsx)

- Big on-screen number pad, 4 dots, auto-submits on the 4th digit.
- Tries left shown as 5 stars (⭐ fade out) rather than an error count.
- Wrong PIN: gentle shake + "Oops, not quite! Try again".
- Locked: a sleepy face, "Time for a little rest", a live countdown, and
  "A grown-up can help". No scary wording, no dead end.
- Lock state is loaded on open, so reloading the page does not reset it.
- **Grown-up unlock:** a signed-in parent sees an "I'm the grown-up: unlock"
  button that clears the lock and lets them in without the PIN.

## API

All under `/aac/api/pin` (served by the `api` function via the `/aac/**`
hosting rewrite; `vite dev` proxies it to the Functions emulator, override
with `VITE_API_PROXY_TARGET`).

| Method & path | Auth | Purpose |
|---|---|---|
| `GET status?userId=` | none | Lock state; does not use a try |
| `POST verify {userId, pin}` | none | 200 ok, 401 wrong (`attemptsLeft`), 429 locked (`retryAfterSec`) |
| `POST set {userId, pin}` | parent ID token | Set/replace PIN (used by onboarding) |
| `POST unlock {userId}` | parent ID token | Clear lock, skip PIN |

## Limitations

- **Data is still readable.** Firestore rules allow public reads of
  `users/{id}` and `schedule`, and the legacy Kindle pages
  (`/aac/legacy/...`) never asked for a PIN. Anyone who knows the slug can read
  the calendar outside the app. Closing this needs signed per-kid session
  tokens plus rule changes (and a PIN flow for Kindle pages).
- **The "verified" flag is client-side.** After a correct PIN the app stores
  `aacal_verified_<id>` in `sessionStorage`; a tech-savvy user can set it
  by hand. Same fix as above (server-issued token).
- **Lock-out abuse:** anyone who knows the slug can lock the kid out for a
  while by guessing wrong. The parent unlock button and the short first
  lockout (1 min) limit the damage. Per-IP limits are not implemented.
- Existing users keep a plaintext `settings.pin` until their first successful
  verify migrates it.

## Tests

```bash
cd firebase/functions && npm test   # throttling + hashing unit tests
```

## Local development without Cloud Functions

If you are running against an emulator container or local setup that only provides **Auth + Firestore** (without the Cloud Functions emulator / `/aac/**` rewrite), set `VITE_PIN_MOCK=true` (already enabled in [`env/.env.emulator`](../env/.env.emulator) for `npm run build:emul`):

- [`src/lib/pinApi.ts`](../src/lib/pinApi.ts) stores the PIN and attempt/lockout state in browser `localStorage` under `aacal_mock_pin_<userId>` instead of calling `/aac/api/pin/*`.
- It mirrors the 5-attempt limit, escalating lockout countdown, and parent unlock flow so UI/onboarding testing works normally.
- **For local testing only:** client-side `localStorage` provides **no real security** (anyone can inspect or clear it in DevTools). Never enable `VITE_PIN_MOCK=true` in production; Vite strips the mock code from builds where `VITE_PIN_MOCK` is unset.

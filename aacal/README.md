# AACal

React + Vite + Firebase (Auth, Firestore, Cloud Functions, Hosting) web app.

## 1. Prerequisites

- Node.js 24 (Cloud Functions require it)
- Firebase CLI: `npm i -g firebase-tools`
- Java 11+ (needed by the Firestore emulator)

## 2. Quick start (local, no Firebase account needed)

```bash
npm install
(cd firebase/functions && npm install && npm run build)

# terminal 1: emulators (Auth, Firestore, Functions, Hosting)
npm run emulator

# terminal 2: web app
npm run dev
```

Open http://localhost:3000 (Vite dev server). Emulator UI: http://localhost:5700.

`npm run dev` uses `env/.env.development`, which points at a fake `demo-aacal` project
and the local emulators, so nothing touches real Firebase data.
Data is lost when the emulators stop (add `--export-on-exit` / `--import` to keep it).

## 3. How configuration works

Vite loads env files by mode (later wins):
`.env` < `.env.[mode]` < `env/.env.local` < `.env.[mode].local`
(all in `env/`, set via `envDir` in `vite.config.ts`)

| Command | Mode | Env file | Target |
|---|---|---|---|
| `npm run dev` | development | `env/.env.development` | emulators, project `demo-aacal` |
| `npm run build:emul` | emulator | `env/.env.emulator` | emulator container without Functions (`demo-project`, `VITE_PIN_MOCK=true`) |
| `npm run build` | production | `env/.env.production` | real Firebase project |

Put personal overrides in `env/.env.local` (git-ignored). See `env/.env.example` for all variables.

### Firebase web config (`VITE_FIREBASE_*`)

`API_KEY`, `PROJECT_ID`, `APP_ID` are required; the rest are optional
(`AUTH_DOMAIN`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `MEASUREMENT_ID`, `DATABASE_URL`).
Find them in Firebase console > Project settings > Your apps. The app fails fast with a
clear error if a required one is missing. Web API keys are not secrets.

### Emulator settings

The web app does not read `firebase/firebase.json`. Ports are set in `env/.env.development` / `env/.env.emulator`
(Firestore 5703, Auth 5705) and must match `firebase/firebase.json`; fallback is Firebase defaults. Overrides:

| Variable | Meaning |
|---|---|
| `VITE_USE_EMULATORS` | `true` / `false` / `auto` (auto = only on localhost) |
| `VITE_EMULATOR_HOST` | host for all emulators (default `127.0.0.1`) |
| `VITE_FIRESTORE_EMULATOR_HOST` / `_PORT` | Firestore only |
| `VITE_AUTH_EMULATOR_HOST` / `_PORT` | Auth only |

Ports are read when Vite starts: restart `npm run dev` after editing env files.

### Running without the Cloud Functions emulator (`VITE_PIN_MOCK`)

When creating a kid profile or entering a kid PIN, the app normally sends requests to `/aac/api/pin/*` on the Cloud Functions emulator. If your local setup or emulator container only runs **Auth + Firestore** (without Cloud Functions), those `/aac/api/pin/*` requests will fall back to `index.html` and fail with a JSON error.

To work around this, set `VITE_PIN_MOCK=true`:
- **What it does:** Handles `/aac/api/pin/*` in your browser's `localStorage` (under `aacal_mock_pin_<kidId>`) with the same 5-wrong-tries lockout UX, instead of calling the server.
- **Emulator container builds (`npm run build:emul`):** Already enabled in `env/.env.emulator`, so `npm run build:emul` works out of the box without Cloud Functions.
- **Local dev (`npm run dev`):** If you don't want to run the Functions emulator locally, add `VITE_PIN_MOCK=true` to `env/.env.local` and restart `npm run dev`. Remove it (or set `VITE_PIN_MOCK=false`) when you want to test the real Cloud Functions.
- **Resetting a mocked PIN or lockout:** Open browser DevTools → Console and run `localStorage.removeItem('aacal_mock_pin_<kidId>')` (or clear site data).
- **Production safety:** Vite removes the mock code during `npm run build` as long as `VITE_PIN_MOCK` is not set. **Never** set `VITE_PIN_MOCK=true` in `.env.production`.

### Recipes

- **Dev against the real project** – `env/.env.local`:
  ```
  VITE_USE_EMULATORS=false
  VITE_FIREBASE_API_KEY=...
  VITE_FIREBASE_AUTH_DOMAIN=...
  VITE_FIREBASE_PROJECT_ID=...
  VITE_FIREBASE_APP_ID=...
  ```
- **Emulators on another machine** – `env/.env.local`: `VITE_EMULATOR_HOST=192.168.1.5`
- **Different emulator project id** – change `VITE_FIREBASE_PROJECT_ID` and the
  `--project` flag in the `emulator` script in `package.json` so they match.

## 4. Production

```bash
npm run build                      # type-check + build into dist/ using .env.production
npm run build:functions
firebase login
(cd firebase && firebase use --add)  # choose your project (creates git-ignored firebase/.firebaserc)
npm run deploy                     # hosting + functions + firestore rules/indexes
```

To use your own Firebase project, edit `env/.env.production` with its web config.
The `firebase/` dir is the only place that knows about backend deployment; the web app only consumes `VITE_*`
vars, so retargeting (emulator / staging / prod) = swap env file (`--mode`) + `firebase use <alias>`.

## 5. Project layout

```
src/lib/firebase.ts         Firebase init (reads VITE_FIREBASE_*)
src/lib/emulatorConfig.ts   Emulator host/port resolution
src/components/             Login, Dashboard, Editor, ...
env/                        Vite env files (VITE_* only: web config + emulator endpoints)
docs/                       Design docs (PIN protection)
firebase/                   Backend/deploy config, independent of the web app
  firebase.json             Hosting (public: ../dist), functions, emulator ports
  firestore.rules/.indexes  Security rules, indexes
  functions/                Cloud Function `api` (served under /aac/**)
```

## PIN protection

The kid PIN is verified server-side with lockouts: see [docs/pin-protection.md](docs/pin-protection.md).

## Troubleshooting

- **"Missing Firebase config"** – required `VITE_FIREBASE_*` var is absent for the current mode.
- **"PIN API returned non-JSON" / `Unexpected token '<', "<!DOCTYPE "...`** – `/aac/api/pin/*` was served `index.html` instead of reaching the Cloud Function. Either build & start the Functions emulator (`npm run build:func && npm run emulator`), or enable `VITE_PIN_MOCK=true` (already set in `env/.env.emulator` for `npm run build:emul`).
- **Auth/Firestore connection refused** – emulators not running, or ports differ from `firebase.json`/env.
- **Firestore emulator won't start** – install Java.
- **Port already in use** – change ports in `firebase/firebase.json` and `env/` and restart both processes.

# FinAgent

自由市场模拟器（美股 · 外汇 · 加密货币）— React + Vite + Firebase (Auth, Firestore, Cloud Functions, Hosting)。

每位注册用户开户即获得 **$100,000 USD** 虚拟资金（可 1:1 随时与 **USDC** 互换用于加密货币交易），通过真实公共市场行情交易并实时追踪总资产净值、资产曲线、浮动盈亏与已实现盈亏。

## 1. Prerequisites

- Node.js 24+ (Cloud Functions require Node 24)
- Firebase CLI: `npm i -g firebase-tools`
- Java 11+ (needed by the Firestore emulator)

## 2. Quick start (local, no Firebase account needed)

```bash
npm install
(cd functions && npm install && npm run build)

# terminal 1: emulators (Auth, Firestore, Functions, Hosting)
npm run emulator

# terminal 2: web app
npm run dev
```

Open http://localhost:3100 (Vite dev server). Emulator UI: http://localhost:5710.

`npm run dev` uses `env/.env.development`, which points at a fake `demo-finagent` project
and the local emulators, so nothing touches real Firebase data.
Data is lost when the emulators stop (add `--export-on-exit` / `--import` to keep it).

## 3. Market data sources

All quotes are fetched and cached server-side in Cloud Functions (`functions/src/quotes.ts` & `providers.ts`) and persisted to Firestore `marketdata/{market}` so every user shares the cached snapshot and free API quotas are respected.

| Market | Default Provider | Auth / Key | Cache TTL | Notes |
|---|---|---|---|---|
| 美股 (`stock`) | Yahoo Finance (`query1.finance.yahoo.com`) | 无需 Key | 60s | 可选配置 `FINNHUB_API_KEY` 优先使用 Finnhub 实时行情 |
| 外汇 (`forex`) | 欧洲央行参考汇率 (ECB via `api.frankfurter.dev`) | 无需 Key | 30m | 每个 TARGET 工作日约 16:00 CET 更新 |
| 加密货币 (`crypto`) | Coinbase Exchange (`api.exchange.coinbase.com`) | 无需 Key | 20s | `X-USD` 现货行情与 24h 涨跌幅，1:1 锚定 USDC |

### Offline mock mode (`MARKET_DATA_MOCK`)

When running local emulators without internet access, create `functions/.env.local` with:

```
MARKET_DATA_MOCK=true
```

This switches all three markets to deterministic mock quotes (`mockQuotes`). Never used in production.

### Live price smoke check

Verify all three public market feeds directly from CLI (no Firebase emulator required):

```bash
cd functions && npm run smoke:prices
```

## 4. How configuration works

Vite loads env files by mode (later wins):
`.env` < `.env.local` < `.env.[mode]` < `.env.[mode].local`
(all in `env/`, set via `envDir` in `vite.config.ts`)

| Command | Mode | Env file | Target |
|---|---|---|---|
| `npm run dev` | development | `env/.env.development` | local emulators, project `demo-finagent` |
| `npm run build:emulator` | emulator | `env/.env.emulator` | `app-deploy` emulator container (`demo-project`, ports 8080/9099) |
| `npm run build` | production | `env/.env.production.local` | real Firebase project |

For `app-deploy` emulator container runs, pre-build Functions and the emulator static bundle (`npm run build:func && npm run build:emulator`), and put offline overrides such as `MARKET_DATA_MOCK=true` in `functions/.env.local`. See `docs/agent-firebase-emulator-adaptation.md` and `docs/emulator-adaptation-handoff.md` for details.

Put personal overrides in `env/.env.local` (git-ignored). See `env/.env.example` for all variables.

## 5. Production

```bash
# 1. Put your real Firebase web config in env/.env.production.local
npm run build                        # type-check + build into dist/
npm run build:func                   # build Cloud Functions
firebase login
firebase use --add                  # choose your project (creates git-ignored .firebaserc)
npm run deploy                       # hosting + functions + firestore rules/indexes
```

## 6. Architecture & Security

- **Shared pure core (`functions/src/core/`)**: `catalog.ts` & `engine.ts` define all 36 instruments and average-cost accounting (`equity - initialCapital == realizedPnl + unrealizedPnl`). Both the backend and frontend (`@core/*` alias) share this logic.
- **Authoritative server execution (`functions/src/app.ts`)**: Hono HTTP API mounted under `/fa/api/**` via Hosting rewrites and Vite dev proxy. Every account open, trade, USD⇄USDC conversion, equity mark, and reset executes atomically in Firestore transactions using server-cached quotes.
- **Firestore Rules (`firestore.rules`)**: Users can only read their own `accounts/{uid}` document and subcollections (`trades`, `equity`), and read cached `marketdata/{market}`. All client writes are denied (`allow write: if false`).

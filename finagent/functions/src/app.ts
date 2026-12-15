/**
 * FinAgent HTTP API (Hono), mounted under /fa/api/** by Firebase Hosting rewrites.
 *
 *   GET  /fa/api/quotes?markets=stock,forex,crypto   public, cached quotes
 *   POST /fa/api/account/open                         create the paper account (idempotent)
 *   POST /fa/api/trade     {instrumentId, side, qty}  market order at the cached server price
 *   POST /fa/api/convert   {from, to, amount}         USD <-> USDC 1:1
 *   POST /fa/api/account/mark                         record an equity snapshot (for the P&L chart)
 *   POST /fa/api/account/reset                        start over with 100k
 *
 * Authenticated routes expect `Authorization: Bearer <Firebase ID token>`.
 * Clients can only READ their account in Firestore; every write happens here.
 */

import { Hono, type Context } from 'hono';
import type { Firestore } from 'firebase-admin/firestore';
import { MARKETS, getInstrument, type CashCurrency, type Market } from './core/catalog.js';
import {
  convertCash,
  executeTrade,
  newAccount,
  toAccount,
  TradeError,
  valueAccount,
  type Account,
  type Side,
} from './core/engine.js';
import { flattenQuotes, type QuoteCache } from './quotes.js';

export interface Deps {
  db: Firestore;
  cache: QuoteCache;
  verifyToken: (token: string) => Promise<{ uid: string; name?: string; email?: string }>;
  now?: () => number;
}

type Env = { Variables: { uid: string; name: string } };

const EQUITY_BUCKET_MS = 15 * 60_000;

export function createApp({ db, cache, verifyToken, now = Date.now }: Deps) {
  const app = new Hono<Env>().basePath('/fa/api');
  const accountRef = (uid: string) => db.collection('accounts').doc(uid);

  app.onError((err, c) => {
    if (err instanceof TradeError) return c.json({ error: err.message, code: err.code }, 400);
    console.error('[api] unhandled', err);
    return c.json({ error: '服务器错误，请稍后再试' }, 500);
  });

  // ---------------- public ----------------

  app.get('/quotes', async (c) => {
    const requested = (c.req.query('markets') || MARKETS.join(','))
      .split(',')
      .filter((m): m is Market => (MARKETS as string[]).includes(m));
    const snaps = await cache.getMany(requested.length ? requested : MARKETS);
    const markets = Object.fromEntries(
      Object.values(snaps).map((s) => [s.market, { fetchedAt: s.fetchedAt, source: s.source, error: s.lastError }]),
    );
    c.header('Cache-Control', 'no-store');
    return c.json({ quotes: flattenQuotes(snaps), markets, serverTime: now() });
  });

  // ---------------- authenticated ----------------

  const authed = new Hono<Env>();
  authed.use('*', async (c, next) => {
    const m = /^Bearer (.+)$/.exec(c.req.header('Authorization') || '');
    if (!m) return c.json({ error: '请先登录' }, 401);
    try {
      const t = await verifyToken(m[1]);
      c.set('uid', t.uid);
      c.set('name', t.name || t.email?.split('@')[0] || '交易员');
    } catch {
      return c.json({ error: '登录已过期，请重新登录' }, 401);
    }
    await next();
  });

  /** Write an equity point (bucketed so the series stays small). Best effort. */
  async function markEquity(uid: string, account: Account) {
    const held = new Set<Market>();
    for (const id of Object.keys(account.positions)) {
      const inst = getInstrument(id);
      if (inst) held.add(inst.market);
    }
    const snaps = await cache.getMany([...held]);
    const v = valueAccount(account, flattenQuotes(snaps));
    const t = now();
    const bucket = Math.floor(t / EQUITY_BUCKET_MS) * EQUITY_BUCKET_MS;
    await accountRef(uid)
      .collection('equity')
      .doc(String(bucket))
      .set({ at: t, equity: v.equity, pnl: v.totalPnl, cash: v.cashTotal });
    return v;
  }

  authed.post('/account/open', async (c) => {
    const uid = c.get('uid');
    const created = await db.runTransaction(async (tx) => {
      const ref = accountRef(uid);
      const snap = await tx.get(ref);
      if (snap.exists) return false;
      tx.set(ref, { ...newAccount(now()), displayName: c.get('name') });
      return true;
    });
    if (created) await markEquity(uid, newAccount(now()));
    return c.json({ ok: true, created });
  });

  authed.post('/trade', async (c) => {
    const uid = c.get('uid');
    const body = (await c.req.json().catch(() => ({}))) as { instrumentId?: string; side?: Side; qty?: number };
    const inst = getInstrument(String(body.instrumentId));
    if (!inst) return c.json({ error: '未知的交易品种', code: 'UNKNOWN_INSTRUMENT' }, 400);

    // Price is fetched/validated before the transaction (network I/O must not run inside it).
    const { quote, error } = await cache.quoteForTrade(inst.market, inst.id);
    if (!quote) return c.json({ error, code: 'PRICE_UNAVAILABLE' }, 503);

    const result = await db.runTransaction(async (tx) => {
      const ref = accountRef(uid);
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const r = executeTrade(
        toAccount(snap.data()),
        { instrumentId: inst.id, side: body.side as Side, qty: Number(body.qty) },
        quote,
        now(),
      );
      // update() replaces each top-level field wholesale, so closed positions disappear from the map
      const { cash, positions, realizedPnl, realizedByMarket, tradeCount } = r.account;
      tx.update(ref, { cash, positions, realizedPnl, realizedByMarket, tradeCount });
      tx.create(ref.collection('trades').doc(), r.fill);
      return r;
    });
    if (!result) return c.json({ error: '账户不存在，请刷新页面', code: 'NO_ACCOUNT' }, 404);

    await markEquity(uid, result.account).catch((e) => console.warn('[api] markEquity failed', e));
    return c.json({ ok: true, fill: result.fill });
  });

  authed.post('/convert', async (c) => {
    const uid = c.get('uid');
    const body = (await c.req.json().catch(() => ({}))) as { from?: CashCurrency; to?: CashCurrency; amount?: number };
    const ok = await db.runTransaction(async (tx) => {
      const ref = accountRef(uid);
      const snap = await tx.get(ref);
      if (!snap.exists) return false;
      const next = convertCash(toAccount(snap.data()), body.from as CashCurrency, body.to as CashCurrency, Number(body.amount));
      tx.update(ref, { cash: next.cash });
      return true;
    });
    if (!ok) return c.json({ error: '账户不存在，请刷新页面', code: 'NO_ACCOUNT' }, 404);
    return c.json({ ok: true });
  });

  authed.post('/account/mark', async (c) => {
    const snap = await accountRef(c.get('uid')).get();
    if (!snap.exists) return c.json({ error: '账户不存在', code: 'NO_ACCOUNT' }, 404);
    const v = await markEquity(c.get('uid'), toAccount(snap.data()));
    return c.json({ ok: true, equity: v.equity, pnl: v.totalPnl });
  });

  authed.post('/account/reset', async (c) => {
    const uid = c.get('uid');
    const ref = accountRef(uid);
    await db.recursiveDelete(ref.collection('trades'));
    await db.recursiveDelete(ref.collection('equity'));
    const fresh = newAccount(now());
    const prev = await ref.get();
    await ref.set({ ...fresh, displayName: c.get('name'), resets: (Number(prev.data()?.resets) || 0) + 1 });
    await markEquity(uid, fresh);
    return c.json({ ok: true });
  });

  app.route('/', authed);
  app.all('*', (c) => c.json({ error: 'not found' }, 404));
  return app;
}

/**
 * Shared quote cache.
 *  memory (per instance)  ->  Firestore marketdata/{market} (shared by all instances + readable by clients)
 *  ->  provider fetch when older than the market's TTL.
 * Free API quotas are protected because every user shares the same cached snapshot.
 */

import type { Firestore } from 'firebase-admin/firestore';
import { MARKETS, type Market, type Quote } from './core/catalog.js';
import { fetchMarket, type ProviderConfig } from './providers.js';

/** How long a snapshot is served before refreshing from the provider. */
export const TTL_MS: Record<Market, number> = {
  stock: 60_000,
  forex: 30 * 60_000, // ECB publishes once per day
  crypto: 20_000,
};

/** A trade is rejected if we could not refresh the instrument's price within this window. */
export const MAX_TRADE_STALENESS_MS: Record<Market, number> = {
  stock: 5 * 60_000,
  forex: 12 * 3600_000,
  crypto: 5 * 60_000,
};

export interface CachedQuote extends Quote {
  /** When our server last fetched this price successfully */
  fetchedAt: number;
}

export interface MarketSnapshot {
  market: Market;
  quotes: Record<string, CachedQuote>;
  /** Last successful refresh (any symbol) */
  fetchedAt: number;
  /** Last refresh attempt (success or failure); used for backoff */
  attemptedAt: number;
  source: string;
  lastError: string | null;
}

const empty = (market: Market): MarketSnapshot => ({
  market,
  quotes: {},
  fetchedAt: 0,
  attemptedAt: 0,
  source: '',
  lastError: null,
});

export class QuoteCache {
  private memory = new Map<Market, MarketSnapshot>();
  private inflight = new Map<Market, Promise<MarketSnapshot>>();

  constructor(
    private db: Firestore,
    private config: () => ProviderConfig,
    private now: () => number = Date.now,
  ) {}

  private ref(market: Market) {
    return this.db.collection('marketdata').doc(market);
  }

  async get(market: Market, opts: { force?: boolean } = {}): Promise<MarketSnapshot> {
    const fresh = (s: MarketSnapshot | undefined) => s && this.now() - s.attemptedAt < TTL_MS[market];
    const mem = this.memory.get(market);
    if (!opts.force && fresh(mem)) return mem!;

    let p = this.inflight.get(market);
    if (!p) {
      p = this.load(market, opts.force ?? false).finally(() => this.inflight.delete(market));
      this.inflight.set(market, p);
    }
    return p;
  }

  async getMany(markets: Market[] = MARKETS): Promise<Record<Market, MarketSnapshot>> {
    const snaps = await Promise.all(markets.map((m) => this.get(m)));
    return Object.fromEntries(snaps.map((s) => [s.market, s])) as Record<Market, MarketSnapshot>;
  }

  /** Fresh-enough quote for execution, or a reason why trading is not possible. */
  async quoteForTrade(market: Market, id: string): Promise<{ quote?: CachedQuote; error?: string }> {
    const snap = await this.get(market);
    const quote = snap.quotes[id];
    if (!quote) return { error: snap.lastError ? `行情不可用：${snap.lastError}` : '暂无该品种行情' };
    if (this.now() - quote.fetchedAt > MAX_TRADE_STALENESS_MS[market]) {
      return { error: '行情数据过期，暂时无法成交，请稍后重试' };
    }
    return { quote };
  }

  private async load(market: Market, force: boolean): Promise<MarketSnapshot> {
    const doc = await this.ref(market).get();
    const stored: MarketSnapshot = doc.exists ? { ...empty(market), ...(doc.data() as MarketSnapshot) } : empty(market);
    if (!force && this.now() - stored.attemptedAt < TTL_MS[market]) {
      this.memory.set(market, stored);
      return stored;
    }
    const next = await this.refresh(stored);
    this.memory.set(market, next);
    return next;
  }

  private async refresh(prev: MarketSnapshot): Promise<MarketSnapshot> {
    const now = this.now();
    const next: MarketSnapshot = { ...prev, quotes: { ...prev.quotes }, attemptedAt: now };
    try {
      const r = await fetchMarket(prev.market, this.config());
      for (const q of r.quotes) next.quotes[q.id] = { ...q, fetchedAt: now };
      if (r.quotes.length > 0) next.fetchedAt = now;
      next.source = r.source;
      next.lastError = r.errors.length ? r.errors.slice(0, 5).join('; ') : null;
      if (r.quotes.length === 0) next.lastError = next.lastError ?? 'no quotes returned';
    } catch (e) {
      next.lastError = (e as Error).message || String(e);
      console.warn(`[quotes] ${prev.market} refresh failed: ${next.lastError}`);
    }
    await this.ref(prev.market).set(next);
    return next;
  }
}

export function flattenQuotes(snaps: Partial<Record<Market, MarketSnapshot>>): Record<string, CachedQuote> {
  const out: Record<string, CachedQuote> = {};
  for (const s of Object.values(snaps)) if (s) Object.assign(out, s.quotes);
  return out;
}

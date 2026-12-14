/**
 * Market data providers (free, public, no scraping):
 *
 *  stock  -> Yahoo Finance /v8/finance/chart  free public quotes (no key required);
 *            Finnhub /api/v1/quote            optional when FINNHUB_API_KEY is set (60 calls/min)
 *  forex  -> Frankfurter (ECB reference rates) official European Central Bank fixings, no key,
 *                                              updated once per TARGET working day (~16:00 CET)
 *  crypto -> Coinbase Exchange /products/{X}-USD/stats  public market data, no key
 *
 *  mock   -> deterministic random walk around catalog.mockPrice (offline dev only)
 */

import { instrumentsOf, type Instrument, type Market, type Quote } from './core/catalog.js';

export interface FetchResult {
  quotes: Quote[];
  /** Per-symbol failures (partial success is allowed) */
  errors: string[];
  source: string;
}

const UA = 'finagent-paper-trading/1.0 (+https://github.com/lzagt/webapps)';
const TIMEOUT_MS = 8000;

async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url.replace(/token=[^&]+/, 'token=***')}`);
  return res.json();
}

/** Run `fn` over items with a small concurrency limit (be polite to free APIs). */
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { status: 'fulfilled', value: await fn(items[i]) };
      } catch (reason) {
        out[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function collect(insts: Instrument[], settled: PromiseSettledResult<Quote>[], source: string): FetchResult {
  const quotes: Quote[] = [];
  const errors: string[] = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') quotes.push(r.value);
    else errors.push(`${insts[i].symbol}: ${(r.reason as Error)?.message ?? r.reason}`);
  });
  return { quotes, errors, source };
}

// ---------------- Stocks: Yahoo Finance (zero-key) & Finnhub (optional) ----------------

export async function fetchYahooFinance(): Promise<FetchResult> {
  const insts = instrumentsOf('stock');
  const settled = await mapLimit(insts, 4, async (inst) => {
    const d = await getJson(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(inst.symbol)}?range=1d&interval=1d`,
      { 'User-Agent': 'Mozilla/5.0' },
    );
    const meta = d?.chart?.result?.[0]?.meta;
    const price = Number(meta?.regularMarketPrice);
    if (!(price > 0)) throw new Error('no price');
    const prev = Number(meta?.chartPreviousClose ?? meta?.previousClose);
    return {
      id: inst.id,
      price,
      prevPrice: prev > 0 ? prev : undefined,
      asOf: meta?.regularMarketTime ? Number(meta.regularMarketTime) * 1000 : Date.now(),
      source: 'yahoo',
    } satisfies Quote;
  });
  return collect(insts, settled, 'yahoo');
}

export async function fetchFinnhub(apiKey: string): Promise<FetchResult> {
  const insts = instrumentsOf('stock');
  const settled = await mapLimit(insts, 5, async (inst) => {
    const d = await getJson(
      `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(inst.symbol)}&token=${encodeURIComponent(apiKey)}`,
    );
    // { c: current, pc: previous close, t: unix seconds }. c === 0 means unknown symbol / no data.
    if (!(d?.c > 0)) throw new Error('no price');
    return {
      id: inst.id,
      price: Number(d.c),
      prevPrice: d.pc > 0 ? Number(d.pc) : undefined,
      asOf: d.t ? Number(d.t) * 1000 : Date.now(),
      source: 'finnhub',
    } satisfies Quote;
  });
  return collect(insts, settled, 'finnhub');
}

// ---------------- Forex: ECB via Frankfurter ----------------

export async function fetchEcbForex(now = Date.now()): Promise<FetchResult> {
  const insts = instrumentsOf('forex');
  const symbols = insts.map((i) => i.symbol).join(',');
  // A 10-day window always contains the two most recent fixings (weekends/holidays included).
  const start = new Date(now - 10 * 86400_000).toISOString().slice(0, 10);
  const d = await getJson(`https://api.frankfurter.dev/v1/${start}..?base=USD&symbols=${symbols}`);
  const dates = Object.keys(d?.rates ?? {}).sort();
  if (dates.length === 0) throw new Error('ECB: no rates returned');
  const last = d.rates[dates[dates.length - 1]];
  const prev = dates.length > 1 ? d.rates[dates[dates.length - 2]] : undefined;
  // ECB publishes around 16:00 CET (~15:00 UTC) on the fixing date.
  const asOf = Date.parse(`${dates[dates.length - 1]}T15:00:00Z`);

  const quotes: Quote[] = [];
  const errors: string[] = [];
  for (const inst of insts) {
    const perUsd = Number(last?.[inst.symbol]); // units of foreign currency per 1 USD
    if (!(perUsd > 0)) {
      errors.push(`${inst.symbol}: missing`);
      continue;
    }
    const prevPerUsd = Number(prev?.[inst.symbol]);
    quotes.push({
      id: inst.id,
      price: 1 / perUsd, // USD per 1 unit of foreign currency
      prevPrice: prevPerUsd > 0 ? 1 / prevPerUsd : undefined,
      asOf,
      source: 'ecb',
    });
  }
  return { quotes, errors, source: 'ecb' };
}

// ---------------- Crypto: Coinbase Exchange ----------------

export async function fetchCoinbase(): Promise<FetchResult> {
  const insts = instrumentsOf('crypto');
  const settled = await mapLimit(insts, 5, async (inst) => {
    // stats = 24h { open, high, low, last, volume }
    const d = await getJson(`https://api.exchange.coinbase.com/products/${inst.symbol}-USD/stats`);
    const last = Number(d?.last);
    if (!(last > 0)) throw new Error('no price');
    const open = Number(d?.open);
    return {
      id: inst.id,
      price: last,
      prevPrice: open > 0 ? open : undefined,
      asOf: Date.now(),
      source: 'coinbase',
    } satisfies Quote;
  });
  return collect(insts, settled, 'coinbase');
}

// ---------------- Offline mock ----------------

/** Smooth pseudo-random walk, deterministic per instrument + minute. NOT real data. */
export function mockQuotes(market: Market, now = Date.now()): FetchResult {
  const minute = Math.floor(now / 60_000);
  const day = Math.floor(now / 86400_000);
  const wave = (seed: number, t: number) =>
    Math.sin(t / 37 + seed) * 0.03 + Math.sin(t / 7.3 + seed * 2) * 0.01 + Math.sin(t / 1.7 + seed * 3) * 0.003;
  const quotes = instrumentsOf(market).map((inst) => {
    const seed = [...inst.id].reduce((s, ch) => s + ch.charCodeAt(0), 0);
    return {
      id: inst.id,
      price: inst.mockPrice * (1 + wave(seed, minute)),
      prevPrice: inst.mockPrice * (1 + wave(seed, (day * 1440) - 1)),
      asOf: minute * 60_000,
      source: 'mock',
    } satisfies Quote;
  });
  return { quotes, errors: [], source: 'mock' };
}

export interface ProviderConfig {
  finnhubKey?: string;
  /** Use the offline mock for every market */
  mockAll?: boolean;
}

export async function fetchMarket(market: Market, cfg: ProviderConfig): Promise<FetchResult> {
  if (cfg.mockAll) return mockQuotes(market);
  switch (market) {
    case 'stock':
      if (cfg.finnhubKey) {
        try {
          const res = await fetchFinnhub(cfg.finnhubKey);
          if (res.quotes.length > 0) return res;
        } catch {
          // Fall back to zero-key Yahoo Finance feed
        }
      }
      return fetchYahooFinance();
    case 'forex':
      return fetchEcbForex();
    case 'crypto':
      return fetchCoinbase();
  }
}

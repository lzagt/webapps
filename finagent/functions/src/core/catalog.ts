/**
 * Instrument catalog shared by the web app and Cloud Functions.
 * Pure TypeScript: no Node or Firebase imports (the web app imports it via `@core`).
 *
 * Price convention: every instrument is priced in its account currency per 1 unit
 *   stock  -> USD per share           (cash account: USD)
 *   forex  -> USD per 1 unit of `base` (cash account: USD; you hold the foreign currency)
 *   crypto -> USDC per 1 coin          (cash account: USDC; quotes come from X-USD books, USDC = USD 1:1)
 */

export type Market = 'stock' | 'forex' | 'crypto';
export type CashCurrency = 'USD' | 'USDC';

export interface Instrument {
  id: string;
  market: Market;
  /** Provider symbol: Finnhub ticker, ISO currency code, or Coinbase base asset */
  symbol: string;
  name: string;
  /** Display label, e.g. "AAPL", "EUR/USD", "USD/JPY", "BTC" */
  label: string;
  /** Forex only: show the conventional quote (units of foreign currency per 1 USD) */
  inverse?: boolean;
  /** Max decimals for quantity */
  qtyDecimals: number;
  /** Rough reference price for the offline mock price feed only (not real data) */
  mockPrice: number;
}

export const INITIAL_CAPITAL = 100_000;
export const MIN_ORDER_VALUE = 1; // USD / USDC
export const MARKETS: Market[] = ['stock', 'forex', 'crypto'];

export const MARKET_LABEL: Record<Market, string> = {
  stock: '美股',
  forex: '外汇',
  crypto: '加密货币',
};

export function cashCurrencyOf(market: Market): CashCurrency {
  return market === 'crypto' ? 'USDC' : 'USD';
}

const stock = (symbol: string, name: string, mockPrice: number): Instrument => ({
  id: `stock-${symbol}`,
  market: 'stock',
  symbol,
  name,
  label: symbol,
  qtyDecimals: 4,
  mockPrice,
});

const fx = (code: string, name: string, mockPrice: number, inverse = false): Instrument => ({
  id: `fx-${code}`,
  market: 'forex',
  symbol: code,
  name,
  label: inverse ? `USD/${code}` : `${code}/USD`,
  inverse,
  qtyDecimals: 2,
  mockPrice,
});

const coin = (symbol: string, name: string, mockPrice: number): Instrument => ({
  id: `crypto-${symbol}`,
  market: 'crypto',
  symbol,
  name,
  label: symbol,
  qtyDecimals: 8,
  mockPrice,
});

export const INSTRUMENTS: Instrument[] = [
  // US stocks & ETFs (Finnhub /quote; 1 call each, free tier = 60 calls/min)
  stock('SPY', 'SPDR S&P 500 ETF', 600),
  stock('QQQ', 'Invesco QQQ (Nasdaq-100)', 520),
  stock('AAPL', 'Apple', 230),
  stock('MSFT', 'Microsoft', 450),
  stock('NVDA', 'NVIDIA', 140),
  stock('GOOGL', 'Alphabet', 180),
  stock('AMZN', 'Amazon', 200),
  stock('META', 'Meta Platforms', 580),
  stock('TSLA', 'Tesla', 300),
  stock('AMD', 'AMD', 150),
  stock('NFLX', 'Netflix', 800),
  stock('JPM', 'JPMorgan Chase', 230),
  stock('V', 'Visa', 300),
  stock('KO', 'Coca-Cola', 65),
  stock('DIS', 'Walt Disney', 110),
  stock('BABA', 'Alibaba (ADR)', 90),

  // Forex: ECB euro foreign exchange reference rates (via Frankfurter), priced in USD per unit
  fx('EUR', '欧元', 1.08),
  fx('GBP', '英镑', 1.28),
  fx('AUD', '澳元', 0.65),
  fx('NZD', '新西兰元', 0.59),
  fx('JPY', '日元', 0.0066, true),
  fx('CHF', '瑞士法郎', 1.13, true),
  fx('CAD', '加元', 0.72, true),
  fx('CNY', '人民币', 0.14, true),
  fx('HKD', '港币', 0.128, true),
  fx('SGD', '新加坡元', 0.75, true),

  // Crypto (Coinbase Exchange public market data, X-USD books)
  coin('BTC', 'Bitcoin', 60000),
  coin('ETH', 'Ethereum', 3000),
  coin('SOL', 'Solana', 150),
  coin('XRP', 'XRP', 0.6),
  coin('DOGE', 'Dogecoin', 0.15),
  coin('ADA', 'Cardano', 0.45),
  coin('AVAX', 'Avalanche', 30),
  coin('LINK', 'Chainlink', 15),
  coin('LTC', 'Litecoin', 80),
  coin('DOT', 'Polkadot', 6),
];

const BY_ID = new Map(INSTRUMENTS.map((i) => [i.id, i]));

export function getInstrument(id: string): Instrument | undefined {
  return BY_ID.get(id);
}

export function instrumentsOf(market: Market): Instrument[] {
  return INSTRUMENTS.filter((i) => i.market === market);
}

/** A price observation from a market data provider. */
export interface Quote {
  id: string;
  /** Price in the instrument's cash currency per unit (see convention above) */
  price: number;
  /** Reference price for the change figure (prev close / 24h open / previous ECB fixing) */
  prevPrice?: number;
  /** When the provider says the price was observed (ms since epoch) */
  asOf: number;
  source: string;
}

export function changePct(q: Quote | undefined): number | undefined {
  if (!q || !q.prevPrice) return undefined;
  return ((q.price - q.prevPrice) / q.prevPrice) * 100;
}

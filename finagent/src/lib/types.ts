import type { Market, Quote } from '@core/catalog';
import type { Fill } from '@core/engine';

export interface CachedQuote extends Quote {
  fetchedAt: number;
}

export interface MarketStatus {
  fetchedAt: number;
  source: string;
  error: string | null;
}

export interface QuotesResponse {
  quotes: Record<string, CachedQuote>;
  markets: Partial<Record<Market, MarketStatus>>;
  serverTime: number;
}

export interface TradeRecord extends Fill {
  docId: string;
}

export interface EquityPoint {
  at: number;
  equity: number;
  pnl: number;
}

/**
 * Paper-trading engine: pure functions over an Account value.
 * Shared by Cloud Functions (authoritative execution) and the web app (live valuation).
 *
 * Model
 *  - Two cash wallets: USD (stocks + forex) and USDC (crypto). Convert 1:1, no fee.
 *  - Long-only spot positions, fractional quantities, no leverage, no fees.
 *  - Average-cost accounting: buys update avgCost, sells realize (price - avgCost) * qty.
 *  - Invariant: equity - initialCapital == realizedPnl + unrealizedPnl.
 */

import {
  cashCurrencyOf,
  getInstrument,
  INITIAL_CAPITAL,
  MARKETS,
  MIN_ORDER_VALUE,
  type CashCurrency,
  type Instrument,
  type Market,
  type Quote,
} from './catalog.js';

export interface Position {
  qty: number;
  avgCost: number;
  /** Realized P&L accumulated on this instrument */
  realizedPnl: number;
}

export interface Account {
  cash: Record<CashCurrency, number>;
  positions: Record<string, Position>;
  realizedPnl: number;
  realizedByMarket: Record<Market, number>;
  initialCapital: number;
  createdAt: number;
  tradeCount: number;
}

export type Side = 'buy' | 'sell';

export interface Fill {
  instrumentId: string;
  market: Market;
  side: Side;
  qty: number;
  price: number;
  /** Cash moved (always positive) */
  value: number;
  currency: CashCurrency;
  /** Sells only */
  realizedPnl: number;
  priceAsOf: number;
  priceSource: string;
  at: number;
}

export type TradeErrorCode =
  | 'UNKNOWN_INSTRUMENT'
  | 'INVALID_QTY'
  | 'ORDER_TOO_SMALL'
  | 'INSUFFICIENT_CASH'
  | 'INSUFFICIENT_POSITION'
  | 'INVALID_PRICE'
  | 'INVALID_CONVERSION';

export class TradeError extends Error {
  constructor(
    public code: TradeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TradeError';
  }
}

const EPS = 1e-9;
export const roundTo = (n: number, d: number) => {
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON * Math.sign(n)) * f) / f;
};
export const money = (n: number) => roundTo(n, 2);
export const floorTo = (n: number, d: number) => {
  const f = 10 ** d;
  return Math.floor(n * f + 1e-7) / f;
};

export function newAccount(now: number): Account {
  return {
    cash: { USD: INITIAL_CAPITAL, USDC: 0 },
    positions: {},
    realizedPnl: 0,
    realizedByMarket: { stock: 0, forex: 0, crypto: 0 },
    initialCapital: INITIAL_CAPITAL,
    createdAt: now,
    tradeCount: 0,
  };
}

/** Normalize a Firestore document into a well-formed Account. */
export function toAccount(data: any): Account {
  const positions: Record<string, Position> = {};
  for (const [id, p] of Object.entries<any>(data?.positions ?? {})) {
    if (p && Number(p.qty) > 0) {
      positions[id] = {
        qty: Number(p.qty),
        avgCost: Number(p.avgCost) || 0,
        realizedPnl: Number(p.realizedPnl) || 0,
      };
    }
  }
  return {
    cash: { USD: Number(data?.cash?.USD) || 0, USDC: Number(data?.cash?.USDC) || 0 },
    positions,
    realizedPnl: Number(data?.realizedPnl) || 0,
    realizedByMarket: {
      stock: Number(data?.realizedByMarket?.stock) || 0,
      forex: Number(data?.realizedByMarket?.forex) || 0,
      crypto: Number(data?.realizedByMarket?.crypto) || 0,
    },
    initialCapital: Number(data?.initialCapital) || INITIAL_CAPITAL,
    createdAt: Number(data?.createdAt) || 0,
    tradeCount: Number(data?.tradeCount) || 0,
  };
}

export interface TradeRequest {
  instrumentId: string;
  side: Side;
  qty: number;
}

/** Execute a market order at `quote.price`. Returns a new Account; never mutates the input. */
export function executeTrade(
  account: Account,
  req: TradeRequest,
  quote: Quote,
  now: number,
): { account: Account; fill: Fill } {
  const inst = getInstrument(req.instrumentId);
  if (!inst) throw new TradeError('UNKNOWN_INSTRUMENT', '未知的交易品种');
  if (req.side !== 'buy' && req.side !== 'sell') throw new TradeError('INVALID_QTY', '无效的买卖方向');
  if (!(quote.price > 0) || !Number.isFinite(quote.price)) throw new TradeError('INVALID_PRICE', '暂无有效价格');

  const qty = roundTo(Number(req.qty), inst.qtyDecimals);
  if (!(qty > 0) || !Number.isFinite(qty)) throw new TradeError('INVALID_QTY', '数量必须大于 0');

  const currency = cashCurrencyOf(inst.market);
  const price = quote.price;
  const value = money(qty * price);
  if (value < MIN_ORDER_VALUE) {
    throw new TradeError('ORDER_TOO_SMALL', `单笔金额至少 ${MIN_ORDER_VALUE} ${currency}`);
  }

  const next: Account = {
    ...account,
    cash: { ...account.cash },
    positions: { ...account.positions },
    tradeCount: account.tradeCount + 1,
  };
  const pos = account.positions[inst.id] ?? { qty: 0, avgCost: 0, realizedPnl: 0 };
  let realized = 0;

  if (req.side === 'buy') {
    if (value > account.cash[currency] + EPS) {
      throw new TradeError('INSUFFICIENT_CASH', `${currency} 余额不足（需要 ${value.toFixed(2)}）`);
    }
    const newQty = roundTo(pos.qty + qty, inst.qtyDecimals);
    next.cash[currency] = money(account.cash[currency] - value);
    next.positions[inst.id] = {
      qty: newQty,
      avgCost: (pos.qty * pos.avgCost + value) / newQty,
      realizedPnl: pos.realizedPnl,
    };
  } else {
    if (qty > pos.qty + EPS) {
      throw new TradeError('INSUFFICIENT_POSITION', `持仓不足（当前 ${pos.qty}）`);
    }
    realized = money(value - qty * pos.avgCost);
    const left = roundTo(pos.qty - qty, inst.qtyDecimals);
    next.cash[currency] = money(account.cash[currency] + value);
    next.realizedPnl = money(account.realizedPnl + realized);
    next.realizedByMarket = {
      ...account.realizedByMarket,
      [inst.market]: money(account.realizedByMarket[inst.market] + realized),
    };
    if (left <= EPS) {
      delete next.positions[inst.id];
    } else {
      next.positions[inst.id] = {
        qty: left,
        avgCost: pos.avgCost,
        realizedPnl: money(pos.realizedPnl + realized),
      };
    }
  }

  return {
    account: next,
    fill: {
      instrumentId: inst.id,
      market: inst.market,
      side: req.side,
      qty,
      price,
      value,
      currency,
      realizedPnl: realized,
      priceAsOf: quote.asOf,
      priceSource: quote.source,
      at: now,
    },
  };
}

/** Move cash between USD and USDC at 1:1. */
export function convertCash(account: Account, from: CashCurrency, to: CashCurrency, amount: number): Account {
  const amt = money(Number(amount));
  const valid = ['USD', 'USDC'];
  if (!valid.includes(from) || !valid.includes(to) || from === to) {
    throw new TradeError('INVALID_CONVERSION', '只支持 USD ⇄ USDC 互换');
  }
  if (!(amt > 0) || !Number.isFinite(amt)) throw new TradeError('INVALID_QTY', '金额必须大于 0');
  if (amt > account.cash[from] + EPS) throw new TradeError('INSUFFICIENT_CASH', `${from} 余额不足`);
  return {
    ...account,
    cash: { ...account.cash, [from]: money(account.cash[from] - amt), [to]: money(account.cash[to] + amt) },
  };
}

// ------------------------------------------------------------------
// Valuation
// ------------------------------------------------------------------

export interface PositionView {
  instrument: Instrument;
  qty: number;
  avgCost: number;
  costBasis: number;
  price: number;
  /** false when no quote was available and avgCost was used instead */
  priced: boolean;
  marketValue: number;
  unrealizedPnl: number;
  unrealizedPct: number;
  realizedPnl: number;
  /** Share of total equity, 0..1 */
  weight: number;
}

export interface MarketBreakdown {
  market: Market;
  marketValue: number;
  costBasis: number;
  unrealizedPnl: number;
  realizedPnl: number;
}

export interface Valuation {
  cash: Record<CashCurrency, number>;
  cashTotal: number;
  positionsValue: number;
  equity: number;
  unrealizedPnl: number;
  realizedPnl: number;
  totalPnl: number;
  totalPnlPct: number;
  positions: PositionView[];
  byMarket: Record<Market, MarketBreakdown>;
}

export function valueAccount(account: Account, quotes: Record<string, Quote | undefined>): Valuation {
  const byMarket = Object.fromEntries(
    MARKETS.map((m) => [
      m,
      { market: m, marketValue: 0, costBasis: 0, unrealizedPnl: 0, realizedPnl: account.realizedByMarket[m] },
    ]),
  ) as Record<Market, MarketBreakdown>;

  const positions: PositionView[] = [];
  for (const [id, p] of Object.entries(account.positions)) {
    const instrument = getInstrument(id);
    if (!instrument) continue;
    const q = quotes[id];
    const priced = !!q && q.price > 0;
    const price = priced ? q!.price : p.avgCost;
    const marketValue = p.qty * price;
    const costBasis = p.qty * p.avgCost;
    const unrealizedPnl = marketValue - costBasis;
    positions.push({
      instrument,
      qty: p.qty,
      avgCost: p.avgCost,
      costBasis,
      price,
      priced,
      marketValue,
      unrealizedPnl,
      unrealizedPct: costBasis > 0 ? (unrealizedPnl / costBasis) * 100 : 0,
      realizedPnl: p.realizedPnl,
      weight: 0,
    });
    const b = byMarket[instrument.market];
    b.marketValue += marketValue;
    b.costBasis += costBasis;
    b.unrealizedPnl += unrealizedPnl;
  }

  const cashTotal = account.cash.USD + account.cash.USDC;
  const positionsValue = positions.reduce((s, p) => s + p.marketValue, 0);
  const equity = cashTotal + positionsValue;
  const unrealizedPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0);
  for (const p of positions) p.weight = equity > 0 ? p.marketValue / equity : 0;
  positions.sort((a, b) => b.marketValue - a.marketValue);

  const totalPnl = equity - account.initialCapital;
  return {
    cash: { ...account.cash },
    cashTotal,
    positionsValue,
    equity,
    unrealizedPnl,
    realizedPnl: account.realizedPnl,
    totalPnl,
    totalPnlPct: (totalPnl / account.initialCapital) * 100,
    positions,
    byMarket,
  };
}

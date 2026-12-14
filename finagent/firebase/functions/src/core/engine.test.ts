import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_CAPITAL, INSTRUMENTS, type Quote } from './catalog.js';
import { convertCash, executeTrade, newAccount, toAccount, TradeError, valueAccount, type Account } from './engine.js';

const q = (id: string, price: number): Quote => ({ id, price, asOf: 0, source: 'test' });
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as TradeError).code;
  }
  return 'NO_ERROR';
};

test('new account starts with 100k USD and zero P&L', () => {
  const a = newAccount(1);
  const v = valueAccount(a, {});
  assert.equal(a.cash.USD, INITIAL_CAPITAL);
  assert.equal(v.equity, INITIAL_CAPITAL);
  assert.equal(v.totalPnl, 0);
});

test('catalog ids are unique and Firestore-map safe', () => {
  const ids = INSTRUMENTS.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z]+-[A-Z]+$/);
});

test('buy then sell stock: avg cost, realized P&L, cash', () => {
  let a = newAccount(0);
  a = executeTrade(a, { instrumentId: 'stock-AAPL', side: 'buy', qty: 10 }, q('stock-AAPL', 100), 1).account;
  a = executeTrade(a, { instrumentId: 'stock-AAPL', side: 'buy', qty: 10 }, q('stock-AAPL', 200), 2).account;
  assert.equal(a.positions['stock-AAPL'].qty, 20);
  assert.equal(a.positions['stock-AAPL'].avgCost, 150);
  assert.equal(a.cash.USD, 97_000);

  const r = executeTrade(a, { instrumentId: 'stock-AAPL', side: 'sell', qty: 5 }, q('stock-AAPL', 180), 3);
  assert.equal(r.fill.realizedPnl, 150);
  assert.equal(r.account.realizedPnl, 150);
  assert.equal(r.account.realizedByMarket.stock, 150);
  assert.equal(r.account.positions['stock-AAPL'].qty, 15);
  assert.equal(r.account.cash.USD, 97_900);
  assert.equal(r.account.tradeCount, 3);
});

test('selling the whole position removes it', () => {
  let a = newAccount(0);
  a = executeTrade(a, { instrumentId: 'stock-KO', side: 'buy', qty: 3 }, q('stock-KO', 60), 1).account;
  a = executeTrade(a, { instrumentId: 'stock-KO', side: 'sell', qty: 3 }, q('stock-KO', 50), 2).account;
  assert.equal(a.positions['stock-KO'], undefined);
  assert.equal(a.realizedPnl, -30);
  assert.equal(valueAccount(a, {}).totalPnl, -30);
});

test('crypto settles in USDC; requires conversion first', () => {
  let a = newAccount(0);
  assert.equal(code(() => executeTrade(a, { instrumentId: 'crypto-BTC', side: 'buy', qty: 0.1 }, q('crypto-BTC', 50_000), 1)), 'INSUFFICIENT_CASH');
  a = convertCash(a, 'USD', 'USDC', 10_000);
  assert.deepEqual(a.cash, { USD: 90_000, USDC: 10_000 });
  a = executeTrade(a, { instrumentId: 'crypto-BTC', side: 'buy', qty: 0.1 }, q('crypto-BTC', 50_000), 1).account;
  assert.equal(a.cash.USDC, 5_000);
  const v = valueAccount(a, { 'crypto-BTC': q('crypto-BTC', 60_000) });
  assert.equal(v.byMarket.crypto.unrealizedPnl, 1_000);
  assert.equal(v.totalPnl, 1_000);
});

test('forex: hold foreign currency priced in USD per unit', () => {
  let a = newAccount(0);
  a = executeTrade(a, { instrumentId: 'fx-JPY', side: 'buy', qty: 1_000_000 }, q('fx-JPY', 0.0065), 1).account;
  assert.equal(a.cash.USD, 93_500);
  const v = valueAccount(a, { 'fx-JPY': q('fx-JPY', 0.0066) });
  assert.ok(Math.abs(v.unrealizedPnl - 100) < 1e-6);
});

test('validation errors', () => {
  const a = newAccount(0);
  assert.equal(code(() => executeTrade(a, { instrumentId: 'nope', side: 'buy', qty: 1 }, q('nope', 1), 0)), 'UNKNOWN_INSTRUMENT');
  assert.equal(code(() => executeTrade(a, { instrumentId: 'stock-AAPL', side: 'buy', qty: -1 }, q('stock-AAPL', 1), 0)), 'INVALID_QTY');
  assert.equal(code(() => executeTrade(a, { instrumentId: 'stock-AAPL', side: 'buy', qty: 1 }, q('stock-AAPL', 0), 0)), 'INVALID_PRICE');
  assert.equal(code(() => executeTrade(a, { instrumentId: 'stock-AAPL', side: 'buy', qty: 0.001 }, q('stock-AAPL', 100), 0)), 'ORDER_TOO_SMALL');
  assert.equal(code(() => executeTrade(a, { instrumentId: 'stock-AAPL', side: 'buy', qty: 1000 }, q('stock-AAPL', 101), 0)), 'INSUFFICIENT_CASH');
  assert.equal(code(() => executeTrade(a, { instrumentId: 'stock-AAPL', side: 'sell', qty: 1 }, q('stock-AAPL', 100), 0)), 'INSUFFICIENT_POSITION');
  assert.equal(code(() => convertCash(a, 'USD', 'USD', 1)), 'INVALID_CONVERSION');
  assert.equal(code(() => convertCash(a, 'USDC', 'USD', 1)), 'INSUFFICIENT_CASH');
});

test('can spend the entire balance exactly', () => {
  const a = newAccount(0);
  const r = executeTrade(a, { instrumentId: 'stock-SPY', side: 'buy', qty: 200 }, q('stock-SPY', 500), 0);
  assert.equal(r.account.cash.USD, 0);
});

test('invariant: equity - initial == realized + unrealized over random trading', () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let a: Account = convertCash(newAccount(0), 'USD', 'USDC', 40_000);
  const prices: Record<string, Quote> = {};
  for (const i of INSTRUMENTS) prices[i.id] = q(i.id, i.mockPrice);
  for (let n = 0; n < 2000; n++) {
    const inst = INSTRUMENTS[Math.floor(rnd() * INSTRUMENTS.length)];
    prices[inst.id] = q(inst.id, prices[inst.id].price * (0.9 + rnd() * 0.2));
    const held = a.positions[inst.id]?.qty ?? 0;
    const side = rnd() < 0.5 || held === 0 ? 'buy' : 'sell';
    const qty = side === 'sell' ? held * rnd() : (500 * rnd()) / prices[inst.id].price;
    try {
      a = executeTrade(a, { instrumentId: inst.id, side, qty }, prices[inst.id], n).account;
    } catch (e) {
      if (!(e instanceof TradeError)) throw e;
    }
  }
  const v = valueAccount(a, prices);
  assert.ok(a.tradeCount > 1000);
  assert.ok(Math.abs(v.totalPnl - (v.realizedPnl + v.unrealizedPnl)) < 1, `${v.totalPnl} vs ${v.realizedPnl + v.unrealizedPnl}`);
  const byMarketRealized = a.realizedByMarket.stock + a.realizedByMarket.forex + a.realizedByMarket.crypto;
  assert.ok(Math.abs(byMarketRealized - a.realizedPnl) < 0.05);
  for (const c of Object.values(a.cash)) assert.ok(c >= 0);
});

test('toAccount normalizes Firestore data', () => {
  const a = toAccount({ cash: { USD: '5' }, positions: { x: { qty: 0 }, 'stock-AAPL': { qty: 2, avgCost: 3 } } });
  assert.deepEqual(a.cash, { USD: 5, USDC: 0 });
  assert.deepEqual(Object.keys(a.positions), ['stock-AAPL']);
  assert.equal(a.initialCapital, INITIAL_CAPITAL);
});

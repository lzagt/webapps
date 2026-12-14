import React, { useMemo, useState } from 'react';
import { cashCurrencyOf, MARKET_LABEL, MIN_ORDER_VALUE, type Instrument } from '@core/catalog';
import { floorTo, roundTo, type Fill, type Side } from '@core/engine';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { displayChange, displayPrice, fmtAgo, fmtMoney, fmtPrice, fmtQty } from '../lib/format';
import { Pct, Pnl } from './Pnl';

const SOURCE: Record<string, string> = {
  yahoo: 'Yahoo Finance 实时',
  finnhub: 'Finnhub 实时',
  ecb: '欧洲央行参考汇率（每日）',
  coinbase: 'Coinbase Exchange 实时',
  mock: '离线模拟数据',
};

export const TradeDialog: React.FC<{ instrument: Instrument; initialSide?: Side; onClose: () => void }> = ({
  instrument: inst,
  initialSide = 'buy',
  onClose,
}) => {
  const { account, quotes } = useStore();
  const [side, setSide] = useState<Side>(initialSide);
  const [mode, setMode] = useState<'qty' | 'value'>(inst.market === 'stock' ? 'qty' : 'value');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Fill | null>(null);

  const quote = quotes[inst.id];
  const price = quote?.price ?? 0;
  const currency = cashCurrencyOf(inst.market);
  const cash = account?.cash[currency] ?? 0;
  const pos = account?.positions[inst.id];
  const held = pos?.qty ?? 0;

  const qty = useMemo(() => {
    const n = Number(input);
    if (!(n > 0) || !price) return 0;
    return mode === 'qty' ? roundTo(n, inst.qtyDecimals) : floorTo(n / price, inst.qtyDecimals);
  }, [input, mode, price, inst.qtyDecimals]);
  const value = qty * price;
  const maxQty = side === 'buy' ? (price ? floorTo(cash / price, inst.qtyDecimals) : 0) : held;
  const estRealized = side === 'sell' && pos ? (price - pos.avgCost) * qty : 0;

  let problem: string | null = null;
  if (!price) problem = '暂无行情';
  else if (qty > 0 && value < MIN_ORDER_VALUE) problem = `单笔金额至少 ${MIN_ORDER_VALUE} ${currency}`;
  else if (side === 'buy' && value > cash + 1e-9) problem = `${currency} 余额不足`;
  else if (side === 'sell' && qty > held + 1e-9) problem = '持仓不足';

  const setFraction = (f: number) => {
    const q = floorTo(maxQty * f, inst.qtyDecimals);
    setInput(mode === 'qty' ? String(q) : (q * price).toFixed(2));
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.trade(inst.id, side, qty);
      setDone(r.fill);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const usdNeeded = side === 'buy' && currency === 'USDC' ? Math.ceil(Math.max(0, value - cash) * 100) / 100 : 0;
  const convert = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.convert('USD', 'USDC', usdNeeded);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel w-full max-w-md p-6 relative">
        <button className="absolute right-4 top-3 text-2xl muted" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <div className="flex items-baseline gap-2">
          <h3 className="text-xl font-bold">{inst.label}</h3>
          <span className="muted text-sm">
            {inst.name} · {MARKET_LABEL[inst.market]}
          </span>
        </div>
        <div className="flex items-baseline gap-3 mt-1">
          <span className="num text-2xl">{price ? displayPrice(inst, price) : '—'}</span>
          <Pct value={quote ? displayChange(inst, quote.price, quote.prevPrice) : undefined} />
        </div>
        {quote && (
          <p className="text-xs muted mt-0.5">
            {SOURCE[quote.source] ?? quote.source} · 报价时间 {fmtAgo(quote.asOf)}
            {inst.market === 'forex' && ` · 成交价 1 ${inst.symbol} = ${fmtPrice(price)} USD`}
          </p>
        )}

        {done ? (
          <div className="mt-6 space-y-3">
            <div className={`rounded-xl p-4 ${done.side === 'buy' ? 'bg-up' : 'bg-down'}`}>
              <p className="font-semibold">{done.side === 'buy' ? '买入' : '卖出'}成交 ✅</p>
              <p className="num text-sm mt-1">
                {fmtQty(done.qty, inst.qtyDecimals)} {inst.market === 'forex' ? inst.symbol : inst.label} @ {fmtPrice(done.price)} = {fmtMoney(done.value)} {done.currency}
              </p>
              {done.side === 'sell' && (
                <p className="text-sm mt-1">
                  本次实现盈亏：<Pnl value={done.realizedPnl} />
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <button className="btn btn-ghost flex-1" onClick={() => { setDone(null); setInput(''); }}>
                继续交易
              </button>
              <button className="btn btn-primary flex-1" onClick={onClose}>
                完成
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 mt-5">
              <button className={`btn ${side === 'buy' ? 'btn-buy' : 'btn-ghost'}`} onClick={() => setSide('buy')}>
                买入
              </button>
              <button className={`btn ${side === 'sell' ? 'btn-sell' : 'btn-ghost'}`} onClick={() => setSide('sell')} disabled={!held}>
                卖出
              </button>
            </div>

            <div className="flex justify-between text-xs muted mt-4">
              <span>
                可用 {currency}: <span className="num text-white">{fmtMoney(cash)}</span>
              </span>
              <span>
                持仓: <span className="num text-white">{fmtQty(held, inst.qtyDecimals)}</span>
              </span>
            </div>

            <div className="flex gap-2 mt-2">
              <div className="relative flex-1">
                <input
                  className="input num pr-16"
                  inputMode="decimal"
                  placeholder={mode === 'qty' ? '数量' : `金额 (${currency})`}
                  value={input}
                  onChange={(e) => setInput(e.target.value.replace(/[^0-9.]/g, ''))}
                  autoFocus
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs muted">
                  {mode === 'qty' ? (inst.market === 'forex' ? inst.symbol : inst.market === 'stock' ? '股' : inst.label) : currency}
                </span>
              </div>
              <button className="btn btn-ghost !px-3 text-xs" onClick={() => { setMode(mode === 'qty' ? 'value' : 'qty'); setInput(''); }}>
                按{mode === 'qty' ? '金额' : '数量'}
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2 mt-2">
              {[0.25, 0.5, 0.75, 1].map((f) => (
                <button key={f} className="btn btn-ghost !py-1 text-xs" onClick={() => setFraction(f)} disabled={!maxQty}>
                  {f === 1 ? '全部' : `${f * 100}%`}
                </button>
              ))}
            </div>

            <div className="rounded-xl bg-black/20 p-3 mt-4 space-y-1 text-sm">
              <Row label="数量" value={`${fmtQty(qty, inst.qtyDecimals)}`} />
              <Row label={side === 'buy' ? '预计花费' : '预计收入'} value={`${fmtMoney(value)} ${currency}`} />
              {side === 'sell' && pos && (
                <div className="flex justify-between">
                  <span className="muted">预计实现盈亏（成本 {fmtPrice(pos.avgCost)}）</span>
                  <Pnl value={estRealized} />
                </div>
              )}
            </div>

            {usdNeeded > 0 && (
              <div className="mt-3 text-sm rounded-xl border border-white/10 p-3">
                加密货币用 USDC 结算，还差 <span className="num">{fmtMoney(usdNeeded)}</span> USDC。
                <button className="btn btn-ghost !py-1 mt-2 w-full text-xs" onClick={convert} disabled={busy || usdNeeded > (account?.cash.USD ?? 0)}>
                  用 {fmtMoney(usdNeeded)} USD 兑换 USDC（1:1）
                </button>
              </div>
            )}

            {(error || (qty > 0 && problem)) && <p className="text-sm down mt-3">{error || problem}</p>}

            <button
              className={`btn w-full mt-4 !py-3 ${side === 'buy' ? 'btn-buy' : 'btn-sell'}`}
              disabled={busy || !qty || !!problem}
              onClick={submit}
            >
              {busy ? '提交中…' : `${side === 'buy' ? '买入' : '卖出'} ${inst.label}`}
            </button>
            <p className="text-[11px] muted mt-2 text-center">市价单，按服务器最新行情成交，无手续费</p>
          </>
        )}
      </div>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex justify-between">
    <span className="muted">{label}</span>
    <span className="num">{value}</span>
  </div>
);

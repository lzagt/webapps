import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MARKET_LABEL, MARKETS, type Instrument } from '@core/catalog';
import type { Side } from '@core/engine';
import { useStore } from '../lib/store';
import { fmtMoney, fmtPrice, fmtQty } from '../lib/format';
import { ConvertCash } from './ConvertCash';
import { EquityChart } from './EquityChart';
import { Pnl } from './Pnl';
import { TradeDialog } from './TradeDialog';

export const Portfolio: React.FC = () => {
  const { account, valuation, equity, marketStatus, quotesError, refreshQuotes } = useStore();
  const [showConvert, setShowConvert] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tradeTarget, setTradeTarget] = useState<{ instrument: Instrument; side: Side } | null>(null);

  const livePoint = useMemo(() => {
    const eq = valuation?.equity ?? account?.initialCapital ?? 100_000;
    const pnl = valuation?.totalPnl ?? 0;
    const lastRecorded = equity.length ? equity[equity.length - 1].at : 0;
    return {
      at: Math.max(Date.now(), lastRecorded + 2000),
      equity: eq,
      pnl,
    };
  }, [valuation?.equity, valuation?.totalPnl, account?.initialCapital, equity]);

  if (!account || !valuation) return null;

  const marketErrors = MARKETS.flatMap((m) => {
    const err = marketStatus[m]?.error;
    return err ? [`${MARKET_LABEL[m]}: ${err}`] : [];
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshQuotes();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      {(quotesError || marketErrors.length > 0) && (
        <div className="panel p-4 border-amber-400/30 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <span className="font-semibold text-amber-300">行情提示：</span>
            <span className="muted">{quotesError || marketErrors.join(' · ')}</span>
          </div>
          <button className="btn btn-ghost !py-1.5 text-xs" onClick={handleRefresh} disabled={refreshing}>
            {refreshing ? '刷新中…' : '刷新行情'}
          </button>
        </div>
      )}

      {/* Hero P&L Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="panel p-5">
          <p className="text-xs muted">总资产净值</p>
          <p className="num text-2xl font-bold mt-1">${fmtMoney(valuation.equity)}</p>
          <p className="text-xs muted mt-2">
            初始本金 <span className="num">${fmtMoney(account.initialCapital)}</span>
          </p>
        </div>

        <div className="panel p-5">
          <p className="text-xs muted">总盈亏与收益率</p>
          <p className="text-2xl font-bold mt-1">
            <Pnl value={valuation.totalPnl} />
          </p>
          <p className="text-sm mt-2">
            <Pnl value={valuation.totalPnl} pct={valuation.totalPnlPct} className="text-xs" />
          </p>
        </div>

        <div className="panel p-5">
          <p className="text-xs muted">浮动盈亏 / 已实现盈亏</p>
          <p className="text-lg font-semibold mt-1">
            <Pnl value={valuation.unrealizedPnl} />
          </p>
          <p className="text-xs muted mt-2 flex items-center justify-between">
            <span>已实现盈亏</span>
            <Pnl value={valuation.realizedPnl} />
          </p>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs muted">可用资金</p>
            <button
              type="button"
              className="text-xs font-semibold cursor-pointer"
              style={{ color: 'var(--accent)' }}
              onClick={() => setShowConvert((v) => !v)}
            >
              {showConvert ? '收起兑换' : 'USD ⇄ USDC'}
            </button>
          </div>
          <div className="mt-1 space-y-1">
            <div className="flex items-baseline justify-between">
              <span className="text-xs muted">USD</span>
              <span className="num text-base font-semibold">${fmtMoney(valuation.cash.USD)}</span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs muted">USDC</span>
              <span className="num text-base font-semibold">{fmtMoney(valuation.cash.USDC)}</span>
            </div>
          </div>
          {showConvert && (
            <div className="mt-3 pt-3 border-t border-white/10">
              <ConvertCash compact />
            </div>
          )}
        </div>
      </section>

      {/* Equity Curve */}
      <EquityChart points={equity} initial={account.initialCapital} live={livePoint} />

      {/* Per-market breakdown */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {MARKETS.map((m) => {
          const b = valuation.byMarket[m];
          const combined = b.unrealizedPnl + b.realizedPnl;
          return (
            <div key={m} className="panel p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-base">{MARKET_LABEL[m]}</h2>
                <Link to={`/markets?tab=${m}`} className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                  去交易 →
                </Link>
              </div>
              <div className="flex justify-between text-sm">
                <span className="muted">持仓市值</span>
                <span className="num">${fmtMoney(b.marketValue)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="muted">浮动盈亏</span>
                <Pnl value={b.unrealizedPnl} />
              </div>
              <div className="flex justify-between text-sm">
                <span className="muted">已实现盈亏</span>
                <Pnl value={b.realizedPnl} />
              </div>
              <div className="flex justify-between text-sm pt-2 border-t border-white/10 font-semibold">
                <span>板块合计盈亏</span>
                <Pnl value={combined} />
              </div>
            </div>
          );
        })}
      </section>

      {/* Holdings Table */}
      <section className="panel p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-base">当前持仓 ({valuation.positions.length})</h2>
          <Link to="/markets" className="btn btn-ghost !py-1.5 text-xs">
            浏览市场
          </Link>
        </div>

        {valuation.positions.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="muted text-sm">暂无持仓，你现在手握 100% 现金。去挑一只美股、外汇或加密货币开始模拟投资吧！</p>
            <Link to="/markets" className="btn btn-primary">
              去市场交易
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="grid">
              <thead>
                <tr>
                  <th>品种</th>
                  <th>持仓数量</th>
                  <th>持仓均价</th>
                  <th>最新价</th>
                  <th>市值 / 占比</th>
                  <th>浮动盈亏</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {valuation.positions.map((p) => (
                  <tr key={p.instrument.id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="font-bold">{p.instrument.label}</span>
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-white/5 muted">
                          {MARKET_LABEL[p.instrument.market]}
                        </span>
                      </div>
                      <div className="text-xs muted">{p.instrument.name}</div>
                    </td>
                    <td className="num">{fmtQty(p.qty, p.instrument.qtyDecimals)}</td>
                    <td className="num">{fmtPrice(p.avgCost)}</td>
                    <td className="num">
                      {p.priced ? fmtPrice(p.price) : <span className="muted text-xs">暂无行情</span>}
                    </td>
                    <td>
                      <div className="num">${fmtMoney(p.marketValue)}</div>
                      <div className="text-xs muted num">{(p.weight * 100).toFixed(1)}%</div>
                    </td>
                    <td>
                      <Pnl value={p.unrealizedPnl} pct={p.unrealizedPct} />
                    </td>
                    <td>
                      <div className="flex justify-end gap-1.5">
                        <button
                          className="btn btn-buy !px-2.5 !py-1 text-xs"
                          onClick={() => setTradeTarget({ instrument: p.instrument, side: 'buy' })}
                        >
                          买入
                        </button>
                        <button
                          className="btn btn-sell !px-2.5 !py-1 text-xs"
                          onClick={() => setTradeTarget({ instrument: p.instrument, side: 'sell' })}
                        >
                          卖出
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {tradeTarget && (
        <TradeDialog
          instrument={tradeTarget.instrument}
          initialSide={tradeTarget.side}
          onClose={() => setTradeTarget(null)}
        />
      )}
    </div>
  );
};

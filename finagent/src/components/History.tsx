import React, { useMemo, useState } from 'react';
import { getInstrument, MARKET_LABEL, MARKETS, type Market } from '@core/catalog';
import type { Side } from '@core/engine';
import { useStore } from '../lib/store';
import { fmtMoney, fmtPrice, fmtQty, fmtTime } from '../lib/format';
import { Pnl } from './Pnl';

export const History: React.FC = () => {
  const { account, trades } = useStore();
  const [marketFilter, setMarketFilter] = useState<'all' | Market>('all');
  const [sideFilter, setSideFilter] = useState<'all' | Side>('all');

  const stats = useMemo(() => {
    const sells = trades.filter((t) => t.side === 'sell');
    const wins = sells.filter((t) => t.realizedPnl > 0).length;
    return {
      total: trades.length,
      sells: sells.length,
      winRate: sells.length > 0 ? `${((wins / sells.length) * 100).toFixed(1)}%` : '—',
    };
  }, [trades]);

  const filtered = useMemo(
    () =>
      trades.filter((t) => {
        if (marketFilter !== 'all' && t.market !== marketFilter) return false;
        if (sideFilter !== 'all' && t.side !== sideFilter) return false;
        return true;
      }),
    [trades, marketFilter, sideFilter],
  );

  if (!account) return null;

  return (
    <div className="space-y-4">
      {/* Summary Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="panel p-4">
          <p className="text-xs muted">总成交笔数</p>
          <p className="num text-2xl font-bold mt-1">{stats.total}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs muted">已平仓卖出笔数</p>
          <p className="num text-2xl font-bold mt-1">{stats.sells}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs muted">平仓胜率</p>
          <p className="num text-2xl font-bold mt-1">{stats.winRate}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs muted">累计已实现盈亏</p>
          <p className="text-2xl font-bold mt-1">
            <Pnl value={account.realizedPnl} />
          </p>
        </div>
      </section>

      {/* Filters */}
      <div className="panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          <button className="tab" aria-selected={marketFilter === 'all'} onClick={() => setMarketFilter('all')}>
            全部市场
          </button>
          {MARKETS.map((m) => (
            <button key={m} className="tab" aria-selected={marketFilter === m} onClick={() => setMarketFilter(m)}>
              {MARKET_LABEL[m]}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          {(
            [
              ['all', '全部方向'],
              ['buy', '买入'],
              ['sell', '卖出'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} className="tab" aria-selected={sideFilter === k} onClick={() => setSideFilter(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Trades Table */}
      <div className="panel p-4">
        {filtered.length === 0 ? (
          <p className="py-10 text-center muted text-sm">暂无符合条件的交易记录</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="grid">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>市场</th>
                  <th>品种</th>
                  <th>方向</th>
                  <th>数量</th>
                  <th>成交价</th>
                  <th>成交额</th>
                  <th>实现盈亏</th>
                  <th>行情来源</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const inst = getInstrument(t.instrumentId);
                  return (
                    <tr key={t.docId}>
                      <td className="num text-xs muted">{fmtTime(t.at)}</td>
                      <td className="text-xs muted">{MARKET_LABEL[t.market]}</td>
                      <td className="font-semibold">{inst?.label ?? t.instrumentId}</td>
                      <td>
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                            t.side === 'buy' ? 'bg-up up' : 'bg-down down'
                          }`}
                        >
                          {t.side === 'buy' ? '买入' : '卖出'}
                        </span>
                      </td>
                      <td className="num">{fmtQty(t.qty, inst?.qtyDecimals ?? 4)}</td>
                      <td className="num">{fmtPrice(t.price)}</td>
                      <td className="num">
                        {fmtMoney(t.value)} {t.currency}
                      </td>
                      <td>{t.side === 'sell' ? <Pnl value={t.realizedPnl} /> : <span className="muted">—</span>}</td>
                      <td className="text-xs muted">{t.priceSource}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

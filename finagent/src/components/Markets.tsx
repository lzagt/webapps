import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { INSTRUMENTS, MARKET_LABEL, MARKETS, type Instrument, type Market } from '@core/catalog';
import { useStore } from '../lib/store';
import { displayChange, displayPrice, fmtAgo, fmtMoney, fmtQty } from '../lib/format';
import { ConvertCash } from './ConvertCash';
import { Pct, Pnl } from './Pnl';
import { TradeDialog } from './TradeDialog';

type Tab = 'all' | Market;

const SOURCE_LABEL: Record<string, string> = {
  yahoo: 'Yahoo Finance',
  finnhub: 'Finnhub',
  ecb: '欧洲央行 ECB',
  coinbase: 'Coinbase Exchange',
  mock: '离线模拟',
};

export const Markets: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const tab: Tab = (MARKETS as string[]).includes(initialTab || '') ? (initialTab as Market) : 'all';

  const { account, valuation, quotes, marketStatus, quotesError, refreshQuotes } = useStore();
  const [queryText, setQueryText] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [showConvert, setShowConvert] = useState(tab === 'crypto');
  const [selected, setSelected] = useState<Instrument | null>(null);

  const setTab = (next: Tab) => {
    if (next === 'all') {
      setSearchParams({});
    } else {
      setSearchParams({ tab: next });
      if (next === 'crypto') setShowConvert(true);
    }
  };

  const list = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return INSTRUMENTS.filter((inst) => {
      if (tab !== 'all' && inst.market !== tab) return false;
      if (!q) return true;
      return (
        inst.label.toLowerCase().includes(q) ||
        inst.symbol.toLowerCase().includes(q) ||
        inst.name.toLowerCase().includes(q)
      );
    });
  }, [tab, queryText]);

  const posById = useMemo(
    () => new Map((valuation?.positions ?? []).map((p) => [p.instrument.id, p])),
    [valuation?.positions],
  );

  const visibleMarkets = tab === 'all' ? MARKETS : [tab];

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshQuotes();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Tabs + Search + Refresh */}
      <div className="panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="tablist">
          <button className="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>
            全部 ({INSTRUMENTS.length})
          </button>
          {MARKETS.map((m) => (
            <button key={m} className="tab" aria-selected={tab === m} onClick={() => setTab(m)}>
              {MARKET_LABEL[m]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial">
          <input
            className="input !py-1.5 sm:w-56 text-sm"
            placeholder="搜索代码或名称（如 AAPL / BTC）"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
          />
          <button className="btn btn-ghost !py-1.5 text-xs whitespace-nowrap" onClick={handleRefresh} disabled={refreshing}>
            {refreshing ? '刷新中…' : '刷新行情'}
          </button>
        </div>
      </div>

      {/* Market Data Status Strip */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-xs muted">
        {visibleMarkets.map((m) => {
          const st = marketStatus[m];
          return (
            <span key={m}>
              <span className="font-semibold text-white/80">{MARKET_LABEL[m]}：</span>
              {st ? (
                <>
                  {SOURCE_LABEL[st.source] ?? (st.source || '未连接')}
                  {st.fetchedAt > 0 && ` · 更新于 ${fmtAgo(st.fetchedAt)}`}
                  {st.error && <span className="down ml-1">({st.error})</span>}
                </>
              ) : (
                '加载中…'
              )}
            </span>
          );
        })}
        {quotesError && <span className="down">请求失败：{quotesError}</span>}
      </div>

      {/* Wallet & Quick USD <-> USDC Converter */}
      {account && (
        <div className="panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <span>
                <span className="muted">可用 USD（美股/外汇）：</span>
                <span className="num font-semibold">${fmtMoney(account.cash.USD)}</span>
              </span>
              <span>
                <span className="muted">可用 USDC（加密货币）：</span>
                <span className="num font-semibold">{fmtMoney(account.cash.USDC)}</span>
              </span>
            </div>
            <button
              type="button"
              className="btn btn-ghost !py-1 text-xs"
              onClick={() => setShowConvert((v) => !v)}
            >
              {showConvert ? '收起兑换' : 'USD ⇄ USDC 兑换'}
            </button>
          </div>
          {showConvert && (
            <div className="mt-3 pt-3 border-t border-white/10">
              <ConvertCash compact />
            </div>
          )}
        </div>
      )}

      {/* Quotes Table */}
      <div className="panel p-4">
        {list.length === 0 ? (
          <p className="py-10 text-center muted text-sm">没有找到匹配的交易品种</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="grid">
              <thead>
                <tr>
                  <th>品种</th>
                  <th>最新价</th>
                  <th>涨跌幅</th>
                  <th>我的持仓</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {list.map((inst) => {
                  const q = quotes[inst.id];
                  const chg = q ? displayChange(inst, q.price, q.prevPrice) : undefined;
                  const pos = posById.get(inst.id);
                  return (
                    <tr key={inst.id} className="cursor-pointer" onClick={() => setSelected(inst)}>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="font-bold">{inst.label}</span>
                          {tab === 'all' && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-white/5 muted">
                              {MARKET_LABEL[inst.market]}
                            </span>
                          )}
                        </div>
                        <div className="text-xs muted">{inst.name}</div>
                      </td>
                      <td className="num">{q ? displayPrice(inst, q.price) : '—'}</td>
                      <td>
                        <Pct value={chg} />
                      </td>
                      <td>
                        {pos ? (
                          <div>
                            <div className="num text-xs">{fmtQty(pos.qty, inst.qtyDecimals)}</div>
                            <Pnl value={pos.unrealizedPnl} className="text-xs" />
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="btn btn-primary !px-3 !py-1 text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(inst);
                          }}
                        >
                          交易
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && <TradeDialog instrument={selected} onClose={() => setSelected(null)} />}
    </div>
  );
};

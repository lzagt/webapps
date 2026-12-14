import React from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useStore } from './lib/store';
import { Login } from './components/Login';
import { Pnl } from './components/Pnl';
import { fmtMoney } from './lib/format';

const Portfolio = React.lazy(() => import('./components/Portfolio').then((m) => ({ default: m.Portfolio })));
const Markets = React.lazy(() => import('./components/Markets').then((m) => ({ default: m.Markets })));
const History = React.lazy(() => import('./components/History').then((m) => ({ default: m.History })));
const Settings = React.lazy(() => import('./components/Settings').then((m) => ({ default: m.Settings })));

const Center: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-dvh flex flex-col items-center justify-center gap-3 p-6 text-center">{children}</div>
);

const NAV = [
  { to: '/', label: '我的盈亏', end: true },
  { to: '/markets', label: '市场' },
  { to: '/history', label: '交易记录' },
  { to: '/settings', label: '设置' },
];

const App: React.FC = () => {
  const { user, account, accountError, valuation, colorMode } = useStore();

  let body: React.ReactNode;
  if (user === undefined) {
    body = (
      <Center>
        <div className="spinner" />
      </Center>
    );
  } else if (!user) {
    body = <Login />;
  } else if (!account) {
    body = (
      <Center>
        {accountError ? (
          <>
            <p className="down font-semibold">账户加载失败</p>
            <p className="muted text-sm max-w-md">{accountError}</p>
          </>
        ) : (
          <>
            <div className="spinner" />
            <p className="muted text-sm">正在为你开设模拟账户（$100,000）…</p>
          </>
        )}
      </Center>
    );
  } else {
    body = (
      <>
        <header className="sticky top-0 z-40 border-b border-white/5 bg-[#0b0f17]/90 backdrop-blur">
          <div className="max-w-6xl mx-auto px-4 h-14 flex items-center gap-6">
            <NavLink to="/" className="font-extrabold tracking-tight text-lg whitespace-nowrap">
              Fin<span style={{ color: 'var(--accent)' }}>Agent</span>
            </NavLink>
            <nav className="flex gap-1 overflow-x-auto">
              {NAV.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.end}
                  className={({ isActive }) => `tab whitespace-nowrap ${isActive ? '!text-white bg-white/5' : ''}`}
                >
                  {n.label}
                </NavLink>
              ))}
            </nav>
            {valuation && (
              <div className="ml-auto hidden md:flex flex-col items-end leading-tight">
                <span className="num text-sm">${fmtMoney(valuation.equity)}</span>
                <Pnl value={valuation.totalPnl} pct={valuation.totalPnlPct} className="text-xs" />
              </div>
            )}
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-4 py-6">
          <React.Suspense
            fallback={
              <Center>
                <div className="spinner" />
              </Center>
            }
          >
            <Routes>
              <Route path="/" element={<Portfolio />} />
              <Route path="/markets" element={<Markets />} />
              <Route path="/history" element={<History />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </React.Suspense>
        </main>
        <footer className="max-w-6xl mx-auto px-4 pb-8 text-xs muted">
          虚拟资金模拟交易，不构成投资建议。行情：美股 Yahoo Finance / Finnhub · 外汇 欧洲央行(ECB)参考汇率 · 加密货币 Coinbase Exchange。
        </footer>
      </>
    );
  }

  return (
    <div className="fa-theme" data-color={colorMode}>
      {body}
    </div>
  );
};

export default App;

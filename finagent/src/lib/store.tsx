import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, limit, limitToLast, onSnapshot, orderBy, query } from 'firebase/firestore';
import { auth, db } from './firebase';
import { api } from './api';
import { toAccount, valueAccount, type Account, type Valuation } from '@core/engine';
import type { Market } from '@core/catalog';
import type { CachedQuote, EquityPoint, MarketStatus, TradeRecord } from './types';

/**
 * App-wide state:
 *  - Firebase Auth user
 *  - account / trades / equity history, live from Firestore (read-only for clients)
 *  - quotes, polled from /fa/api/quotes (server-side cached; shared by all users)
 *  - valuation = engine.valueAccount(account, quotes), recomputed on every tick
 */

const QUOTE_POLL_MS = 15_000;
const MARK_EVERY_MS = 15 * 60_000;

export type ColorMode = 'red-up' | 'green-up';

interface Store {
  user: User | null | undefined; // undefined = still loading
  account: Account | null | undefined;
  accountError: string | null;
  trades: TradeRecord[];
  equity: EquityPoint[];
  quotes: Record<string, CachedQuote>;
  marketStatus: Partial<Record<Market, MarketStatus>>;
  quotesError: string | null;
  valuation: Valuation | null;
  refreshQuotes: () => Promise<void>;
  colorMode: ColorMode;
  setColorMode: (m: ColorMode) => void;
}

const Ctx = createContext<Store | null>(null);

export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside <StoreProvider>');
  return s;
};

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [equity, setEquity] = useState<EquityPoint[]>([]);
  const [quotes, setQuotes] = useState<Record<string, CachedQuote>>({});
  const [marketStatus, setMarketStatus] = useState<Partial<Record<Market, MarketStatus>>>({});
  const [quotesError, setQuotesError] = useState<string | null>(null);
  const [colorMode, setColorModeState] = useState<ColorMode>(
    () => (localStorage.getItem('finagent_color_mode') as ColorMode) || 'red-up',
  );
  const opening = useRef(false);

  const setColorMode = (m: ColorMode) => {
    localStorage.setItem('finagent_color_mode', m);
    setColorModeState(m);
  };

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  // Account + subcollections
  useEffect(() => {
    setAccount(user ? undefined : null);
    setTrades([]);
    setEquity([]);
    setAccountError(null);
    if (!user) return;
    const ref = doc(db, 'accounts', user.uid);
    const unsubs = [
      onSnapshot(
        ref,
        (snap) => {
          if (snap.exists()) {
            setAccount(toAccount(snap.data()));
            return;
          }
          setAccount(null);
          if (opening.current) return;
          opening.current = true;
          api
            .openAccount()
            .catch((e) => setAccountError((e as Error).message))
            .finally(() => (opening.current = false));
        },
        (e) => setAccountError(e.message),
      ),
      onSnapshot(query(collection(ref, 'trades'), orderBy('at', 'desc'), limit(300)), (s) =>
        setTrades(s.docs.map((d) => ({ ...(d.data() as TradeRecord), docId: d.id }))),
      ),
      onSnapshot(query(collection(ref, 'equity'), orderBy('at'), limitToLast(2000)), (s) =>
        setEquity(s.docs.map((d) => d.data() as EquityPoint)),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  // Quotes polling (paused while the tab is hidden)
  const refreshQuotes = useCallback(async () => {
    try {
      const r = await api.quotes();
      setQuotes(r.quotes);
      setMarketStatus(r.markets);
      setQuotesError(null);
    } catch (e) {
      setQuotesError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    refreshQuotes();
    const t = setInterval(() => document.visibilityState === 'visible' && refreshQuotes(), QUOTE_POLL_MS);
    const onVis = () => document.visibilityState === 'visible' && refreshQuotes();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [user, refreshQuotes]);

  // Record equity snapshots while the app is open so the P&L curve fills in over time
  const hasAccount = !!account;
  useEffect(() => {
    if (!user || !hasAccount) return;
    const mark = () => api.mark().catch(() => {});
    mark();
    const t = setInterval(mark, MARK_EVERY_MS);
    return () => clearInterval(t);
  }, [user, hasAccount]);

  const valuation = useMemo(() => (account ? valueAccount(account, quotes) : null), [account, quotes]);

  const value: Store = {
    user,
    account,
    accountError,
    trades,
    equity,
    quotes,
    marketStatus,
    quotesError,
    valuation,
    refreshQuotes,
    colorMode,
    setColorMode,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

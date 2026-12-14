import { auth } from './firebase';
import type { CashCurrency } from '@core/catalog';
import type { Fill, Side } from '@core/engine';
import type { QuotesResponse } from './types';

/** Client for the Cloud Function API (firebase/functions/src/app.ts), served under /fa/api/**. */

const BASE = '/fa/api';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { authed?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (init.authed !== false) {
    const user = auth.currentUser;
    if (!user) throw new ApiError('请先登录', 401);
    headers.Authorization = `Bearer ${await user.getIdToken()}`;
  }
  const res = await fetch(BASE + path, { ...init, headers: { ...headers, ...(init.headers as object) } });
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError(
      `API 返回了非 JSON 内容（HTTP ${res.status}）。请确认 Functions 模拟器已启动：npm run build:func && npm run emulator`,
      res.status,
    );
  }
  if (!res.ok) throw new ApiError(data?.error || `HTTP ${res.status}`, res.status, data?.code);
  return data as T;
}

const post = <T>(path: string, body?: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

export const api = {
  quotes: () => call<QuotesResponse>('/quotes', { authed: false }),
  openAccount: () => post<{ ok: true; created: boolean }>('/account/open'),
  trade: (instrumentId: string, side: Side, qty: number) => post<{ ok: true; fill: Fill }>('/trade', { instrumentId, side, qty }),
  convert: (from: CashCurrency, to: CashCurrency, amount: number) => post<{ ok: true }>('/convert', { from, to, amount }),
  mark: () => post<{ ok: true; equity: number; pnl: number }>('/account/mark'),
  reset: () => post<{ ok: true }>('/account/reset'),
};

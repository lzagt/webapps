import type { Instrument } from '@core/catalog';

const usd = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 12,345.67 */
export const fmtMoney = (n: number) => usd.format(n);

/** +1,234.56 / -1,234.56 */
export const fmtSigned = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + usd.format(Math.abs(n));

export const fmtPct = (n: number | undefined, digits = 2) =>
  n === undefined || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}%`;

/** Price with sensible precision for its magnitude. */
export function fmtPrice(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const d = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : 8;
  return n.toLocaleString('en-US', { minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: d });
}

/** Price shown the way traders quote it (USD/JPY shows JPY per USD). */
export function displayPrice(inst: Instrument, usdPerUnit: number): string {
  return fmtPrice(inst.inverse ? 1 / usdPerUnit : usdPerUnit);
}

/** Change % in the displayed direction (inverse pairs move opposite). */
export function displayChange(inst: Instrument, price: number, prev?: number): number | undefined {
  if (!prev) return undefined;
  if (inst.inverse) return ((1 / price - 1 / prev) / (1 / prev)) * 100;
  return ((price - prev) / prev) * 100;
}

export function fmtQty(n: number, decimals: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: decimals });
}

/** CSS class for a P&L number. Colors depend on the user's red/green preference. */
export const pnlClass = (n: number | undefined) => (n === undefined || Math.abs(n) < 0.005 ? 'flat' : n > 0 ? 'up' : 'down');

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function fmtAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.round(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.round(s / 3600)} 小时前`;
  return `${Math.round(s / 86400)} 天前`;
}

import React, { useState } from 'react';
import type { CashCurrency } from '@core/catalog';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { fmtMoney } from '../lib/format';

/** USD <-> USDC at 1:1 (stocks/forex settle in USD, crypto in USDC). */
export const ConvertCash: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const { account } = useStore();
  const [from, setFrom] = useState<CashCurrency>('USD');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const to: CashCurrency = from === 'USD' ? 'USDC' : 'USD';
  const available = account?.cash[from] ?? 0;
  const n = Number(amount);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.convert(from, to, n);
      setMsg({ ok: true, text: `已兑换 ${fmtMoney(n)} ${from} → ${to}` });
      setAmount('');
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={compact ? '' : 'panel p-4'}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-semibold">USD ⇄ USDC 兑换 (1:1)</span>
        <button type="button" className="text-xs" style={{ color: 'var(--accent)' }} onClick={() => setFrom(to)}>
          {from} → {to} ⇅
        </button>
      </div>
      <div className="flex gap-2">
        <input
          className="input num"
          inputMode="decimal"
          placeholder={`金额（可用 ${fmtMoney(available)} ${from}）`}
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
        />
        <button type="button" className="btn btn-ghost text-xs" onClick={() => setAmount(available.toFixed(2))}>
          全部
        </button>
        <button className="btn btn-primary" disabled={busy || !(n > 0) || n > available + 1e-9}>
          兑换
        </button>
      </div>
      {msg && <p className={`text-xs mt-2 ${msg.ok ? 'muted' : 'down'}`}>{msg.text}</p>}
    </form>
  );
};

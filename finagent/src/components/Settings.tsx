import React, { useState } from 'react';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { fmtMoney, fmtTime } from '../lib/format';
import { ConvertCash } from './ConvertCash';

export const Settings: React.FC = () => {
  const { user, account, colorMode, setColorMode } = useStore();
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!user || !account) return null;

  const handleReset = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.reset();
      setConfirmReset(false);
      setMsg({ ok: true, text: '模拟账户已重置为 $100,000.00 USD' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      {/* Account Info */}
      <section className="panel p-6 space-y-3">
        <h2 className="font-bold text-base">账户信息</h2>
        <div className="grid grid-cols-2 gap-y-2.5 text-sm">
          <span className="muted">用户昵称</span>
          <span className="text-right font-medium">{user.displayName || '交易员'}</span>

          <span className="muted">登录邮箱</span>
          <span className="text-right num">{user.email || '—'}</span>

          <span className="muted">开户时间</span>
          <span className="text-right num">{account.createdAt ? fmtTime(account.createdAt) : '—'}</span>

          <span className="muted">初始本金</span>
          <span className="text-right num">${fmtMoney(account.initialCapital)}</span>

          <span className="muted">累计成交笔数</span>
          <span className="text-right num">{account.tradeCount}</span>
        </div>
      </section>

      {/* Color Preference */}
      <section className="panel p-6 space-y-3">
        <h2 className="font-bold text-base">涨跌配色习惯</h2>
        <p className="text-xs muted">切换盈亏与涨跌幅的显示颜色，仅影响当前浏览器。</p>
        <div className="flex gap-2">
          <button
            className={`btn flex-1 ${colorMode === 'red-up' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setColorMode('red-up')}
          >
            红涨绿跌（中国 / 日本）
          </button>
          <button
            className={`btn flex-1 ${colorMode === 'green-up' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setColorMode('green-up')}
          >
            绿涨红跌（欧美 / 加密）
          </button>
        </div>
      </section>

      {/* Cash Conversion */}
      <ConvertCash />

      {/* Danger Zone: Reset */}
      <section className="panel p-6 border-red-500/25 space-y-3">
        <h2 className="font-bold text-base">重置模拟账户</h2>
        <p className="text-xs muted">
          清空当前所有持仓、历史成交和资产曲线，重新发放 ${fmtMoney(account.initialCapital)} 虚拟资金。此操作不可撤销。
        </p>

        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <input
            type="checkbox"
            checked={confirmReset}
            onChange={(e) => setConfirmReset(e.target.checked)}
          />
          <span>确认清空所有持仓和记录并重置为 $100,000</span>
        </label>

        <button
          className="btn btn-sell"
          disabled={!confirmReset || busy}
          onClick={handleReset}
        >
          {busy ? '正在重置…' : '重置账户'}
        </button>

        {msg && <p className={`text-sm ${msg.ok ? 'muted' : 'down'}`}>{msg.text}</p>}
      </section>

      {/* Sign out */}
      <div className="flex justify-end">
        <button className="btn btn-ghost" onClick={() => signOut(auth)}>
          退出登录
        </button>
      </div>
    </div>
  );
};

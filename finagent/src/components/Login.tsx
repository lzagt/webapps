import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../lib/firebase';

const ERRORS: Record<string, string> = {
  'auth/invalid-credential': '邮箱或密码错误',
  'auth/invalid-email': '邮箱格式不正确',
  'auth/email-already-in-use': '该邮箱已注册，请直接登录',
  'auth/weak-password': '密码至少 6 位',
  'auth/popup-closed-by-user': '登录窗口已关闭',
  'auth/too-many-requests': '尝试次数过多，请稍后再试',
};
const message = (e: any) => ERRORS[e?.code] || e?.message || '登录失败，请重试';

export const Login: React.FC = () => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'signin') {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
      }
    });
  };

  return (
    <div className="min-h-dvh grid md:grid-cols-2">
      <section className="hidden md:flex flex-col justify-center gap-6 p-12 bg-gradient-to-br from-[#121826] to-[#0b0f17] border-r border-white/5">
        <h1 className="text-4xl font-extrabold tracking-tight">
          Fin<span style={{ color: 'var(--accent)' }}>Agent</span>
          <span className="block text-2xl font-semibold mt-2 muted">自由市场模拟器</span>
        </h1>
        <ul className="space-y-4 text-base">
          <li>💵 注册即得 <b className="num">$100,000</b> 虚拟资金（可 1:1 兑换 USDC）</li>
          <li>📈 美股 · 💱 外汇 · ₿ 加密货币，使用真实市场行情</li>
          <li>🧮 实时看到每一笔投资的 <span className="up font-semibold">盈利</span> 与 <span className="down font-semibold">亏损</span></li>
          <li>🔁 亏光了？一键重置，从头再来</li>
        </ul>
        <p className="text-xs muted">仅供学习与娱乐，不涉及真实资金，不构成投资建议。</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm panel p-8">
          <h2 className="text-xl font-bold mb-1 md:hidden">
            Fin<span style={{ color: 'var(--accent)' }}>Agent</span> 自由市场模拟器
          </h2>
          <p className="muted text-sm mb-6">{mode === 'signin' ? '登录你的模拟交易账户' : '注册并领取 $100,000 虚拟资金'}</p>

          <button
            className="btn btn-ghost w-full mb-4"
            disabled={busy}
            onClick={() => run(() => signInWithPopup(auth, new GoogleAuthProvider()))}
          >
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l3.66-2.85z" fill="#FBBC05" />
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335" />
            </svg>
            使用 Google 登录
          </button>

          <div className="flex items-center gap-3 my-4 text-xs muted">
            <div className="h-px flex-1 bg-white/10" />或<div className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={submit} className="space-y-3">
            {mode === 'signup' && (
              <input className="input" placeholder="昵称（可选）" value={name} onChange={(e) => setName(e.target.value)} />
            )}
            <input
              className="input"
              type="email"
              placeholder="邮箱"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <input
              className="input"
              type="password"
              placeholder="密码（至少 6 位）"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error && <p className="text-sm down">{error}</p>}
            <button className="btn btn-primary w-full" disabled={busy} type="submit">
              {busy ? '请稍候…' : mode === 'signin' ? '登录' : '注册并开户'}
            </button>
          </form>

          <p className="text-sm muted mt-5 text-center">
            {mode === 'signin' ? '还没有账户？' : '已有账户？'}
            <button className="ml-1 font-semibold" style={{ color: 'var(--accent)' }} onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
              {mode === 'signin' ? '注册' : '登录'}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
};

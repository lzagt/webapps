import React, { useCallback, useEffect, useState } from 'react';
import { getPinStatus, parentUnlock, verifyPin, type PinResult } from '../lib/pinApi';

interface PinPromptProps {
  userId: string;
  onVerify: () => void;
  title: string;
  onCancel?: () => void;
  /** Signed-in parent of this kid: offers a "grown-up unlock" button. */
  isParent?: boolean;
}

const PIN_LENGTH = 4;
const MAX_ATTEMPTS = 5; // display only; the server enforces the real limit

const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

export const PinPrompt: React.FC<PinPromptProps> = ({ userId, onVerify, title, onCancel, isParent }) => {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState(MAX_ATTEMPTS);
  const [lockedUntil, setLockedUntil] = useState(0); // epoch ms
  const [now, setNow] = useState(Date.now());
  const [message, setMessage] = useState('');

  const applyResult = useCallback((r: PinResult) => {
    if (r.ok) return;
    if (r.locked) {
      setLockedUntil(Date.now() + r.retryAfterSec * 1000);
      setAttemptsLeft(MAX_ATTEMPTS);
    } else {
      setAttemptsLeft(r.attemptsLeft);
    }
  }, []);

  // Already locked from an earlier visit? Show it straight away.
  useEffect(() => {
    getPinStatus(userId).then(applyResult).catch(() => {});
  }, [userId, applyResult]);

  const remaining = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  const locked = remaining > 0;

  useEffect(() => {
    if (!locked) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [locked]);

  useEffect(() => {
    if (lockedUntil && !locked) setMessage('');
  }, [locked, lockedUntil]);

  const submit = useCallback(async (value: string) => {
    setBusy(true);
    try {
      const r = await verifyPin(userId, value);
      if (r.ok) return onVerify();
      applyResult(r);
      setMessage(r.locked ? '' : 'Oops, not quite! Try again 💪');
      setNow(Date.now());
      setShake(true);
      setTimeout(() => setShake(false), 400);
    } catch {
      setMessage("Can't reach the server. Check the internet and try again.");
    } finally {
      setPin('');
      setBusy(false);
    }
  }, [userId, onVerify, applyResult]);

  const press = (d: string) => {
    if (busy || locked || pin.length >= PIN_LENGTH) return;
    const next = pin + d;
    setPin(next);
    if (next.length === PIN_LENGTH) submit(next);
  };

  // Physical keyboard support
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin(p => p.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const unlockAsParent = async () => {
    setBusy(true);
    try {
      await parentUnlock(userId);
      onVerify();
    } catch {
      setMessage('Could not unlock. Please sign in as the parent.');
    } finally {
      setBusy(false);
    }
  };

  const keyStyle: React.CSSProperties = {
    height: '64px', borderRadius: '20px', border: '1px solid rgba(255,255,255,0.08)',
    background: 'rgba(255,255,255,0.07)', color: '#fff', fontSize: '28px', fontWeight: 700,
    fontFamily: 'Outfit, sans-serif', cursor: 'pointer', opacity: busy || locked ? 0.4 : 1
  };

  return (
    <div className="pin-overlay" style={{
      position: 'fixed', inset: 0, background: 'rgba(9, 13, 22, 0.85)', backdropFilter: 'blur(16px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px'
    }}>
      <div className={`glass-card ${shake ? 'shake' : ''}`} style={{
        maxWidth: '360px', width: '100%', padding: '28px', borderRadius: '28px', textAlign: 'center',
        border: '1px solid rgba(255, 255, 255, 0.08)', background: 'rgba(30, 41, 59, 0.7)',
        boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.1)'
      }}>
        <div style={{ fontSize: '48px', lineHeight: 1, marginBottom: '8px' }}>{locked ? '😴' : '🔒'}</div>
        <h2 style={{ fontFamily: 'Outfit, sans-serif', fontSize: '22px', fontWeight: 700, margin: '0 0 6px', color: '#fff' }}>
          {locked ? 'Time for a little rest' : title}
        </h2>
        <p style={{ fontSize: '14px', color: '#94a3b8', margin: '0 0 16px', minHeight: '20px' }}>
          {locked
            ? `Try again in ${fmt(remaining)}. A grown-up can help!`
            : message || 'Tap your secret number'}
        </p>

        {/* PIN dots */}
        <div aria-label="PIN entered" style={{ display: 'flex', gap: '14px', justifyContent: 'center', marginBottom: '12px' }}>
          {Array.from({ length: PIN_LENGTH }, (_, i) => (
            <span key={i} style={{
              width: '18px', height: '18px', borderRadius: '50%',
              background: i < pin.length ? '#a78bfa' : 'rgba(255,255,255,0.12)', transition: 'background 0.15s'
            }} />
          ))}
        </div>

        {/* Tries left: stars instead of scary numbers */}
        {!locked && (
          <div aria-label={`${attemptsLeft} tries left`} style={{ fontSize: '18px', marginBottom: '16px', letterSpacing: '4px' }}>
            {Array.from({ length: MAX_ATTEMPTS }, (_, i) => (
              <span key={i} style={{ opacity: i < attemptsLeft ? 1 : 0.2 }}>⭐</span>
            ))}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '16px' }}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
            <button key={d} type="button" style={keyStyle} disabled={busy || locked} onClick={() => press(d)}>{d}</button>
          ))}
          <button type="button" style={{ ...keyStyle, fontSize: '22px' }} aria-label="Delete" disabled={busy || locked}
            onClick={() => setPin(p => p.slice(0, -1))}>⌫</button>
          <button type="button" style={keyStyle} disabled={busy || locked} onClick={() => press('0')}>0</button>
          <span />
        </div>

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
          {onCancel && (
            <button type="button" onClick={onCancel} className="btn-link" style={{
              flex: 1, padding: '12px', borderRadius: '14px', background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.05)', color: '#94a3b8', cursor: 'pointer', fontWeight: 600, fontSize: '14px'
            }}>Cancel</button>
          )}
          {isParent && (
            <button type="button" onClick={unlockAsParent} disabled={busy} className="btn-link btn-save" style={{
              flex: 2, padding: '12px', borderRadius: '14px', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: '14px'
            }}>I'm the grown-up: unlock</button>
          )}
        </div>
      </div>
    </div>
  );
};

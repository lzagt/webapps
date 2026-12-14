import React from 'react';
import { fmtPct, fmtSigned, pnlClass } from '../lib/format';

/** Signed P&L amount (+ optional %) colored by the user's up/down preference. */
export const Pnl: React.FC<{ value: number; pct?: number; className?: string; prefix?: string }> = ({
  value,
  pct,
  className = '',
  prefix = '$',
}) => (
  <span className={`num ${pnlClass(value)} ${className}`}>
    {fmtSigned(value).replace(/^([+−]?)/, `$1${prefix}`)}
    {pct !== undefined && <span className="ml-1.5">({fmtPct(pct)})</span>}
  </span>
);

export const Pct: React.FC<{ value: number | undefined; className?: string }> = ({ value, className = '' }) => (
  <span className={`num ${pnlClass(value)} ${className}`}>{fmtPct(value)}</span>
);

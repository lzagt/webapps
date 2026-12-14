import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EquityPoint } from '../lib/types';
import { fmtMoney, fmtSigned, fmtTime } from '../lib/format';

const RANGES = [
  { key: '1d', label: '1天', ms: 86400_000 },
  { key: '1w', label: '1周', ms: 7 * 86400_000 },
  { key: '1m', label: '1月', ms: 30 * 86400_000 },
  { key: 'all', label: '全部', ms: Infinity },
] as const;

const H = 220;
const PAD = { top: 12, right: 8, bottom: 22, left: 8 };

/** Equity curve vs. the initial capital line. The last point is the live valuation. */
export const EquityChart: React.FC<{ points: EquityPoint[]; initial: number; live: EquityPoint }> = ({ points, initial, live }) => {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [range, setRange] = useState<(typeof RANGES)[number]['key']>('all');
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const data = useMemo(() => {
    const ms = RANGES.find((r) => r.key === range)!.ms;
    const from = live.at - ms;
    const all = [...points.filter((p) => p.at < live.at - 1000), live];
    const inRange = all.filter((p) => p.at >= from);
    // Carry the last point before the window so the line starts at the left edge
    const before = all.filter((p) => p.at < from).pop();
    const series = before ? [{ ...before, at: from }, ...inRange] : inRange;
    return series.length === 1 ? [{ ...series[0], at: series[0].at - 60_000 }, series[0]] : series;
  }, [points, live, range]);

  const t0 = data[0].at;
  const t1 = data[data.length - 1].at;
  const values = data.map((d) => d.equity).concat(initial);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.12, initial * 0.002);
  lo -= pad;
  hi += pad;

  const innerW = width - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + (t1 === t0 ? innerW : ((t - t0) / (t1 - t0)) * innerW);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * innerH;

  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.at).toFixed(1)},${y(d.equity).toFixed(1)}`).join('');
  const area = `${line}L${x(t1).toFixed(1)},${y(initial).toFixed(1)}L${x(t0).toFixed(1)},${y(initial).toFixed(1)}Z`;
  const last = data[data.length - 1];
  const color = last.equity >= initial ? 'var(--up)' : 'var(--down)';
  const h = hover !== null ? data[hover] : null;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - rect.left - PAD.left) / innerW) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < data.length; i++) if (Math.abs(data[i].at - t) < Math.abs(data[best].at - t)) best = i;
    setHover(best);
  };

  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="text-sm">
          <span className="muted">资产曲线</span>
          {h && (
            <span className="ml-3 num">
              {fmtTime(h.at)} · ${fmtMoney(h.equity)}{' '}
              <span className={h.equity >= initial ? 'up' : 'down'}>({fmtSigned(h.equity - initial)})</span>
            </span>
          )}
        </div>
        <div className="flex gap-1" role="tablist">
          {RANGES.map((r) => (
            <button key={r.key} className="tab !text-xs" aria-selected={range === r.key} onClick={() => setRange(r.key)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div ref={wrap}>
        <svg width={width} height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} className="block">
          <defs>
            <linearGradient id="eqfill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(initial)} y2={y(initial)} stroke="rgba(255,255,255,0.25)" strokeDasharray="4 4" />
          <text x={width - PAD.right} y={y(initial) - 4} textAnchor="end" fontSize="10" fill="var(--muted)">
            本金 ${fmtMoney(initial)}
          </text>
          <path d={area} fill="url(#eqfill)" />
          <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <circle cx={x(last.at)} cy={y(last.equity)} r="3.5" fill={color} />
          {h && (
            <>
              <line x1={x(h.at)} x2={x(h.at)} y1={PAD.top} y2={H - PAD.bottom} stroke="rgba(255,255,255,0.2)" />
              <circle cx={x(h.at)} cy={y(h.equity)} r="4" fill={color} stroke="#fff" strokeWidth="1.5" />
            </>
          )}
          <text x={PAD.left} y={H - 6} fontSize="10" fill="var(--muted)">
            {fmtTime(t0)}
          </text>
          <text x={width - PAD.right} y={H - 6} fontSize="10" fill="var(--muted)" textAnchor="end">
            现在
          </text>
        </svg>
      </div>
      {points.length < 3 && <p className="text-xs muted mt-1">曲线会随着你的交易和每次访问（每 15 分钟一个点）逐渐丰富。</p>}
    </div>
  );
};

import { useMemo, useRef, useState } from 'react';
import { num } from '../format';

export interface Series {
  id: string;
  label: string;
  color: string;
  values: (number | null)[];
}

/** Lightweight interactive SVG line chart with toggleable series. */
export function LineChart({ turns, series, height = 200 }: { turns: number[]; series: Series[]; height?: number }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [cursor, setCursor] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement | null>(null);
  const W = 340;
  const H = height;
  const pad = { l: 36, r: 10, t: 10, b: 22 };
  const shown = series.filter((s) => !hidden.has(s.id));
  const max = useMemo(() => {
    let m = 1;
    for (const s of shown) for (const v of s.values) if (v !== null && v > m) m = v;
    const mag = Math.pow(10, Math.floor(Math.log10(m)));
    return Math.ceil(m / mag) * mag;
  }, [shown]);
  const n = turns.length;
  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const ticks = [0, max / 2, max];

  const onMove = (e: any) => {
    const svg = ref.current;
    if (!svg || n === 0) return;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1));
    setCursor(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div className="chart">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="chart-svg" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setCursor(null)} role="img">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={pad.l - 6} y={y(t) + 3} className="chart-axis" textAnchor="end">
              {num(t)}
            </text>
          </g>
        ))}
        {n > 0 && (
          <>
            <text x={pad.l} y={H - 6} className="chart-axis">
              T{turns[0]}
            </text>
            <text x={W - pad.r} y={H - 6} className="chart-axis" textAnchor="end">
              T{turns[n - 1]}
            </text>
          </>
        )}
        {shown.map((s) => {
          let d = '';
          s.values.forEach((v, i) => {
            if (v === null) return;
            d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
          });
          return <path key={s.id} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />;
        })}
        {cursor !== null && <line x1={x(cursor)} x2={x(cursor)} y1={pad.t} y2={H - pad.b} className="chart-cursor" />}
        {cursor !== null &&
          shown.map((s) => (s.values[cursor] !== null ? <circle key={s.id} cx={x(cursor)} cy={y(s.values[cursor] as number)} r={3.5} fill={s.color} /> : null))}
      </svg>
      {cursor !== null && (
        <div className="chart-tip">
          <strong>Turn {turns[cursor]}</strong>
          {shown.map((s) => (
            <span key={s.id}>
              <i style={{ background: s.color }} />
              {s.label}: {s.values[cursor] === null ? '—' : num(s.values[cursor])}
            </span>
          ))}
        </div>
      )}
      <div className="legend">
        {series.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`legend-item ${hidden.has(s.id) ? 'off' : ''}`}
            onClick={() =>
              setHidden((h) => {
                const next = new Set(h);
                if (next.has(s.id)) next.delete(s.id);
                else next.add(s.id);
                return next;
              })
            }
          >
            <i style={{ background: s.color }} />
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";

export interface DailyPoint { day: string; count: number }

const dayMs = 86_400_000;
const shortDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const longDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Every UTC day in [from, to), with 0 where the report has no group for that day. */
export function fillDays(from: string, to: string, counts: Map<string, number>): DailyPoint[] {
  const out: DailyPoint[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t < end; t += dayMs) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, count: counts.get(day) ?? 0 });
  }
  return out;
}

/** Round axis maximum: 1, 2, 5, 10, 20, 50… at or above the largest value. */
function niceMax(value: number): number {
  if (value <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map(m => m * step).find(n => n >= value) ?? 10 * step;
}

const H = 220, PAD_L = 34, PAD_R = 8, PAD_T = 12, PAD_B = 26;

/** One-series daily bar chart with a hover/focus tooltip and a screen-reader table. */
export function DailyBarChart({ points, unit, caption }: { points: DailyPoint[]; unit: string; caption: string }) {
  const [active, setActive] = useState<number | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = plotRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width > 0) setW(Math.round(entry.contentRect.width)); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const max = niceMax(Math.max(0, ...points.map(p => p.count)));
  const plotW = W - PAD_L - PAD_R, plotH = H - PAD_T - PAD_B;
  const slot = plotW / Math.max(points.length, 1);
  const barW = Math.max(4, Math.min(22, slot - 4));
  const y = (v: number) => PAD_T + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotW / 64))));
  const total = points.reduce((sum, p) => sum + p.count, 0);
  const current = active === null ? null : points[active];

  return (
    <figure className="overview-chart">
      <div className="overview-chart-plot" ref={plotRef} onMouseLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${caption}: tổng ${total} ${unit}`}>
          {ticks.map(t => (
            <g key={t} className="overview-chart-grid">
              <line x1={PAD_L} x2={W - PAD_R} y1={y(t)} y2={y(t)} />
              <text x={PAD_L - 8} y={y(t)} dy="0.35em" textAnchor="end">{Number.isInteger(t) ? t : t.toFixed(1)}</text>
            </g>
          ))}
          {points.map((p, i) => {
            const x = PAD_L + i * slot + (slot - barW) / 2;
            const h = Math.max(0, plotH - (y(p.count) - PAD_T));
            const r = Math.min(4, barW / 2, h);
            return (
              <g key={p.day}>
                {p.count > 0 && (
                  <path className={`overview-chart-bar${active === i ? " is-active" : ""}`}
                    d={`M${x},${PAD_T + plotH} V${y(p.count) + r} Q${x},${y(p.count)} ${x + r},${y(p.count)} H${x + barW - r} Q${x + barW},${y(p.count)} ${x + barW},${y(p.count) + r} V${PAD_T + plotH} Z`} />
                )}
                {(i % labelEvery === 0 || (i === points.length - 1 && i % labelEvery >= labelEvery / 2)) && (
                  <text className="overview-chart-xlabel" x={PAD_L + i * slot + slot / 2} y={H - 8} textAnchor="middle">{shortDay(p.day)}</text>
                )}
                <rect className="overview-chart-hit" x={PAD_L + i * slot} y={PAD_T} width={slot} height={plotH}
                  onMouseEnter={() => setActive(i)} />
              </g>
            );
          })}
          <line className="overview-chart-axis" x1={PAD_L} x2={W - PAD_R} y1={PAD_T + plotH} y2={PAD_T + plotH} />
        </svg>
        {current && active !== null && (
          <div className="overview-chart-tooltip" role="status"
            style={{ left: `${((PAD_L + active * slot + slot / 2) / W) * 100}%` }}>
            <strong>{current.count} {unit}</strong>
            <span>{longDay(current.day)}</span>
          </div>
        )}
      </div>
      <figcaption>{caption} · tổng <strong>{total}</strong> {unit}</figcaption>
      <table className="visually-hidden">
        <caption>{caption}</caption>
        <thead><tr><th scope="col">Ngày (UTC)</th><th scope="col">Số {unit}</th></tr></thead>
        <tbody>{points.map(p => <tr key={p.day}><td>{longDay(p.day)}</td><td>{p.count}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

export interface Segment { key: string; label: string; value: number; tone: "good" | "warning" | "neutral" | "critical" }

/** Part-to-whole bar with a labelled legend, so no share is shown by colour alone. */
export function SegmentBar({ segments, label }: { segments: Segment[]; label: string }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  return (
    <div className="segment-chart">
      <div className="segment-bar" role="img" aria-label={`${label}: ${segments.map(s => `${s.label} ${s.value}`).join(", ")}`}>
        {total === 0
          ? <span className="segment-empty" />
          : segments.filter(s => s.value > 0).map(s => (
            <span key={s.key} className={`segment segment-${s.tone}`} style={{ flexGrow: s.value }} title={`${s.label}: ${s.value} (${pct(s.value)}%)`} />
          ))}
      </div>
      <ul className="segment-legend">
        {segments.map(s => (
          <li key={s.key}>
            <span className={`segment-dot segment-${s.tone}`} aria-hidden="true" />
            <span className="segment-name">{s.label}</span>
            <strong>{s.value}</strong>
            <small>{pct(s.value)}%</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

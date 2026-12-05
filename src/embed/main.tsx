import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { EquityWidget, MissedWidget, MonthWidget, WidgetData } from '../domain/embed/widgets';
import './embed.css';

/**
 * Widgets for embedding in Notion:  /embed?w=month|equity|missed&t=TOKEN
 * Optional: theme=light|dark|auto, m=YYYY-MM (month), metric=r|pct & range=all|ytd|90d (equity).
 */

const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = ['light', 'dark', 'auto'].includes(params.get('theme') ?? '') ? params.get('theme')! : 'auto';

const MINUS = '−';
const signed = (n: number, unit: string, dp = 2) => `${n > 0 ? '+' : n < 0 ? MINUS : ''}${Math.abs(n).toFixed(dp)}${unit}`;
const tone = (n: number | null) => (n === null || n === 0 ? '' : n > 0 ? 'gain' : 'loss');
const money = (n: number) => `${n > 0 ? '+' : n < 0 ? MINUS : ''}${Math.abs(n).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
};
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Tile({ label, value, cls = '' }: { label: string; value: string; cls?: string }) {
  return (
    <div className="tile">
      <div className="tile__label">{label}</div>
      <div className={`tile__value ${cls}`}>{value}</div>
    </div>
  );
}

function Month({ d }: { d: MonthWidget }) {
  if (!d.trades) return <p className="w__msg">No trades yet in {d.label}.</p>;
  return (
    <div className="tiles">
      <Tile label="P/L" value={signed(d.netPl, '%')} cls={tone(d.netPl)} />
      {d.netAmount !== null && <Tile label="P/L $" value={money(d.netAmount)} cls={tone(d.netAmount)} />}
      <Tile label="Net R" value={signed(d.netR, 'R')} cls={tone(d.netR)} />
      <Tile label="Win rate" value={d.winRate === null ? 'No decided trades' : `${Math.round(d.winRate * 100)}%`} />
      <Tile label="Profit factor" value={d.profitFactor === null ? 'No losses' : d.profitFactor.toFixed(2)} />
      <Tile label="Trades" value={String(d.trades)} />
    </div>
  );
}

/** Clean equity line: no grid, no axes — a soft area, the line and the end value. */
function Equity({ d }: { d: EquityWidget }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (d.points.length < 2) return <p className="w__msg">Not enough trades yet for a curve.</p>;
  const h = 160;
  const pad = { t: 10, b: 6, l: 2, r: 70 };
  const pts = [{ date: d.points[0].date, value: 0 }, ...d.points];
  const vals = pts.map((p) => p.value);
  const min = Math.min(0, ...vals);
  const max = Math.max(0, ...vals);
  const x = (i: number) => pad.l + (i / (pts.length - 1)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * (h - pad.t - pad.b);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const area = `${line}L${x(pts.length - 1).toFixed(1)},${y(min).toFixed(1)}L${x(0).toFixed(1)},${y(min).toFixed(1)}Z`;
  const unit = d.metric === 'r' ? 'R' : '%';
  const last = pts[pts.length - 1];
  return (
    <div ref={wrap}>
      <svg className="eq" width={w} height={h} role="img" aria-label={`Equity ${signed(d.total, unit)}`}>
        <path d={area} fill="var(--w-area)" />
        <line x1={pad.l} x2={w - pad.r} y1={y(0)} y2={y(0)} stroke="var(--w-faint)" strokeDasharray="3 4" />
        <path d={line} fill="none" stroke="var(--w-line)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(pts.length - 1)} cy={y(last.value)} r={3.5} fill="var(--w-line)" />
        <text x={x(pts.length - 1) + 8} y={y(last.value)} dominantBaseline="middle" fontSize={13} fontWeight={600} fill="var(--w-text)">
          {signed(last.value, unit)}
        </text>
      </svg>
      <div className="eq__dates" style={{ marginRight: pad.r }}>
        <span>{dateFmt.format(new Date(`${d.points[0].date}T00:00:00Z`))}</span>
        <span>{dateFmt.format(new Date(`${last.date}T00:00:00Z`))}</span>
      </div>
    </div>
  );
}

function Missed({ d }: { d: MissedWidget }) {
  if (!d.missed) return <p className="w__msg">No missed trades logged in {d.label}.</p>;
  return (
    <>
      <div className="tiles">
        <Tile label="Missed trades" value={String(d.missed)} />
        <Tile label="Left on the table" value={signed(d.leftOnTable, 'R')} cls={tone(d.leftOnTable)} />
        <Tile label="Losses avoided" value={signed(d.avoided, 'R')} />
      </div>
      {d.patterns.length > 0 && (
        <ul className="patterns">
          {d.patterns.map((p) => (
            <li key={p.text}>
              {p.text}
              {p.lowSample && <span className="low">Low sample</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const TITLES: Record<string, (d: WidgetData) => string> = {
  month: (d) => d.label,
  equity: (d) => `Equity curve · ${d.label}`,
  missed: (d) => `Missed trades · ${d.label}`,
};

function Widget() {
  const w = params.get('w') ?? 'month';
  const [state, setState] = useState<{ data?: WidgetData & { updatedAt: string }; error?: string }>({});
  useEffect(() => {
    const q = new URLSearchParams(params);
    q.delete('w');
    q.delete('theme');
    fetch(`/api/embed/${encodeURIComponent(w)}?${q}`)
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error(j?.error?.message ?? 'This widget could not load.');
        setState({ data: j });
      })
      .catch((e: unknown) => setState({ error: e instanceof Error ? e.message : 'This widget could not load.' }));
  }, [w]);

  if (state.error) return <p className="w__msg">{state.error}</p>;
  if (!state.data) return <p className="w__msg">Loading…</p>;
  const d = state.data;
  return (
    <div className="w">
      <div className="w__head">
        <span className="w__title">{TITLES[d.kind]?.(d) ?? ''}</span>
        <span className="w__meta">Tradelens · {ago(d.updatedAt)}</span>
      </div>
      {d.kind === 'month' && <Month d={d} />}
      {d.kind === 'equity' && <Equity d={d} />}
      {d.kind === 'missed' && <Missed d={d} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Widget />
  </StrictMode>,
);

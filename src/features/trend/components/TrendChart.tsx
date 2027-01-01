import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TrendResponse, TrendStats } from '../api';
import type { TrendMetric, TrendMetricDef } from '../trendMetrics';
import { TREND_METRICS, TREND_PANELS } from '../trendMetrics';

// Gauge color-band edges (TemperatureGauge.tsx) drawn faintly on the
// temperature panel so the trend reads the same way as the dashboard.
const TEMP_BAND_LINES = [60, 80];

type Row = { time: number } & Partial<Record<TrendMetric, number | null>> & {
  stats: Partial<Record<TrendMetric, TrendStats>>;
};

// One row per time slot across the whole [from, to] range, including empty
// slots (value null) - so a stretch with no stored readings (gateway
// offline, device off) draws as a gap instead of a straight line across it.
function buildRows(trend: TrendResponse): Row[] {
  const step = trend.bucketSeconds * 1000;
  const byTime = new Map(trend.points.map((p) => [new Date(p.time).getTime(), p.values]));
  const start = Math.floor(new Date(trend.from).getTime() / step) * step;
  const end = new Date(trend.to).getTime();
  const rows: Row[] = [];
  for (let t = start; t <= end; t += step) {
    const values = byTime.get(t) ?? {};
    const row: Row = { time: t, stats: values };
    for (const metric of trend.metrics) row[metric] = values[metric]?.avg ?? null;
    rows.push(row);
  }
  return rows;
}

function formatTick(ms: number, rangeMs: number): string {
  const d = new Date(ms);
  if (rangeMs <= 2 * 24 * 3600 * 1000) {
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function formatFull(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatValue(value: number, unit: string): string {
  const text = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return unit ? `${text} ${unit}` : text;
}

function formatSlot(seconds: number): string {
  if (seconds < 3600) return `${seconds / 60} min`;
  if (seconds < 86400) return `${seconds / 3600} h`;
  return `${seconds / 86400} day`;
}

function Swatch({ def }: { def: TrendMetricDef }) {
  return (
    <svg width={18} height={8} aria-hidden className="shrink-0">
      <line
        x1={1}
        y1={4}
        x2={17}
        y2={4}
        stroke={def.color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={def.dash ?? (def.dashed ? '4 3' : undefined)}
      />
    </svg>
  );
}

interface TrendChartProps {
  trend: TrendResponse;
  // The ticked parameters - only these are drawn (trend holds every metric
  // the device records, so ticking needs no new request).
  visibleMetrics: TrendMetric[];
}

// Selected metrics only, grouped into one panel per unit (all four
// temperatures share the °C panel; a voltage or tap position gets its own
// panel below on the same time axis). Panels share a synced crosshair, and
// one readout row shows every selected value at the hovered time.
export function TrendChart({ trend, visibleMetrics }: TrendChartProps) {
  const rows = useMemo(() => buildRows(trend), [trend]);
  const [hoverTime, setHoverTime] = useState<number | null>(null);

  const selected = TREND_METRICS.filter((m) => trend.metrics.includes(m.key) && visibleMetrics.includes(m.key));
  const panels = TREND_PANELS.map((panel) => ({ ...panel, metrics: selected.filter((m) => m.panel === panel.key) })).filter(
    (panel) => panel.metrics.length > 0
  );
  const from = new Date(trend.from).getTime();
  const to = new Date(trend.to).getTime();
  const hasData = trend.points.length > 0;

  // Readout follows the hover; with no hover it shows the latest slot that
  // has data, so the row is never empty once data loads.
  const latestWithData = [...rows].reverse().find((r) => Object.keys(r.stats).length > 0);
  const readoutRow = (hoverTime !== null ? rows.find((r) => r.time === hoverTime) : undefined) ?? latestWithData;

  if (!hasData) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-sm font-medium text-surface-700">No readings stored in this range</p>
        <p className="text-xs text-surface-500 mt-1">
          Readings are stored every minute while the gateway service is running. Try a different start and end.
        </p>
      </div>
    );
  }

  return (
    <div className="px-4 py-4 space-y-4" onMouseLeave={() => setHoverTime(null)}>
      {/* Readout + legend: every selected metric, its swatch, and its value at the hovered (or latest) time. */}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2" aria-live="polite">
        <div className="min-w-36">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-500">
            {hoverTime !== null ? 'At' : 'Latest'}
          </p>
          <p className="text-sm font-medium text-surface-800 tabular-nums">
            {readoutRow ? formatFull(readoutRow.time) : '—'}
          </p>
        </div>
        {selected.map((def) => {
          const stats = readoutRow?.stats[def.key];
          return (
            <div key={def.key}>
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-surface-500">
                <Swatch def={def} />
                {def.label}
              </p>
              <p className="text-sm font-semibold text-surface-900 tabular-nums">
                {stats ? formatValue(stats.avg, def.unit) : 'No data'}
                {stats && stats.min !== stats.max && (
                  <span className="ml-1.5 text-xs font-normal text-surface-500">
                    ({formatValue(stats.min, '')}–{formatValue(stats.max, '')})
                  </span>
                )}
              </p>
            </div>
          );
        })}
      </div>

      {panels.map((panel, index) => {
        const isLast = index === panels.length - 1;
        return (
          <section key={panel.key} aria-label={`${panel.title} trend`}>
            <p className="text-xs font-semibold text-surface-600 mb-1">
              {panel.title}
              {panel.unit && <span className="font-normal text-surface-400"> ({panel.unit})</span>}
            </p>
            <div style={{ height: isLast ? 220 : 190 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={rows}
                  syncId="trend"
                  margin={{ top: 6, right: 12, bottom: 0, left: 0 }}
                  onMouseMove={(state) => {
                    const label = state?.activeLabel;
                    setHoverTime(typeof label === 'number' ? label : label != null ? Number(label) : null);
                  }}
                >
                  <CartesianGrid stroke="var(--trend-grid)" vertical={false} />
                  <XAxis
                    dataKey="time"
                    type="number"
                    scale="time"
                    domain={[from, to]}
                    tickFormatter={(ms: number) => formatTick(ms, to - from)}
                    tick={{ fontSize: 11, fill: 'var(--color-surface-500)' }}
                    stroke="var(--trend-grid)"
                    hide={!isLast}
                    minTickGap={40}
                  />
                  <YAxis
                    width={48}
                    domain={['auto', 'auto']}
                    allowDecimals={panel.key !== 'tapPosition'}
                    tick={{ fontSize: 11, fill: 'var(--color-surface-500)' }}
                    stroke="var(--trend-grid)"
                  />
                  {/* The 60 / 80 °C bands are the OTI/WTI ones; a 2241B has its own Alarm/Trip setpoints. */}
                  {panel.key === 'temperature' &&
                    trend.deviceType !== 'DEVICE_2241B' &&
                    TEMP_BAND_LINES.map((y) => (
                      <ReferenceLine key={y} y={y} stroke="var(--color-surface-300)" strokeDasharray="2 4" ifOverflow="hidden" />
                    ))}
                  {/* Crosshair only - values are shown in the readout row above. */}
                  <Tooltip content={() => null} cursor={{ stroke: 'var(--color-surface-400)', strokeWidth: 1 }} />
                  {panel.metrics.map((def) => (
                    <Line
                      key={def.key}
                      dataKey={def.key}
                      name={def.label}
                      type="monotone"
                      stroke={def.color}
                      strokeWidth={2}
                      strokeDasharray={def.dash ?? (def.dashed ? '6 4' : undefined)}
                      dot={false}
                      activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--color-surface-0)' }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        );
      })}

      <p className="text-[11px] text-surface-400">
        Each point is the average of {formatSlot(trend.bucketSeconds)} of readings (range shown in brackets). Gaps mean no
        readings were stored.
      </p>
    </div>
  );
}

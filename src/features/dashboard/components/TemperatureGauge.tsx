import { useCountUp } from '../hooks/useCountUp';

// 270° sweep (a gauge dial, not a full ring) starting at 135° and ending at 45°.
const SWEEP_DEG = 270;
const START_ANGLE_DEG = -225; // matches the SVG's -225deg rotation below
const TICK_COUNT = 7; // 8 marks across the sweep, evenly spaced
const TICK_ANGLES = Array.from({ length: TICK_COUNT + 1 }, (_, i) => START_ANGLE_DEG + (SWEEP_DEG * i) / TICK_COUNT);

// Full size for the IRTCC/2243 headline gauges; compact for the 2241B's
// per-channel gauges, where many sit on one page.
function geometry(compact: boolean) {
  const size = compact ? 112 : 180;
  const stroke = compact ? 9 : 14;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return { size, stroke, radius, circumference, arcLength: (circumference * SWEEP_DEG) / 360 };
}

function tickLine(angleDeg: number, g: ReturnType<typeof geometry>) {
  const rad = (angleDeg * Math.PI) / 180;
  const outer = g.radius + g.stroke / 2 + 2;
  const inner = g.radius - g.stroke / 2 - 3;
  const c = g.size / 2;
  return {
    x1: c + inner * Math.cos(rad),
    y1: c + inner * Math.sin(rad),
    x2: c + outer * Math.cos(rad),
    y2: c + outer * Math.sin(rad),
  };
}

// Temperature bands (°C): green up to 60, orange above 60 up to 80, red above 80.
const TEMP_WARN_ABOVE_C = 60;
const TEMP_CRITICAL_ABOVE_C = 80;

type TemperatureBand = 'good' | 'warn' | 'critical';

function temperatureBand(celsius: number): TemperatureBand {
  if (celsius > TEMP_CRITICAL_ABOVE_C) return 'critical';
  if (celsius > TEMP_WARN_ABOVE_C) return 'warn';
  return 'good';
}

// Each gauge card has its own fixed tint (OTI blue, WTI purple) so the two
// are told apart at a glance; only the arc and number change color with the
// temperature band. A translucent mix works on light and dark surfaces.
export type GaugeTone = 'blue' | 'purple';

const TINT_HEX: Record<GaugeTone, string> = {
  blue: '#3b82f6',
  purple: '#8b5cf6',
};

function tintStyle(hex: string) {
  return {
    backgroundColor: `color-mix(in oklab, ${hex} 32%, var(--color-surface-0))`,
    borderColor: `color-mix(in oklab, ${hex} 70%, transparent)`,
  };
}

// Arc/number color per band. Above 60 °C is a true orange (the shared
// status-warn token is a darker amber that reads as brown on the tint).
const BAND_COLOR: Record<'good' | 'warn' | 'critical', string> = {
  good: 'var(--color-status-good)',
  warn: 'var(--gauge-orange)',
  critical: 'var(--color-status-critical)',
};

interface TemperatureGaugeProps {
  label: string;
  value: number | null;
  unit?: string;
  min: number;
  max: number;
  unavailable?: boolean;
  tone?: GaugeTone;
  compact?: boolean;
}

// Animated arc gauge for a live temperature reading - a circular, dial-style
// counterpart to ReadingTile's flat fill-bar, reserved for the two headline
// readings (OTI/WTI) rather than every stat on the page.
export function TemperatureGauge({ label, value, unit, min, max, unavailable, tone, compact = false }: TemperatureGaugeProps) {
  const g = geometry(compact);
  const { size: SIZE, stroke: STROKE, radius: RADIUS, circumference: CIRCUMFERENCE, arcLength: ARC_LENGTH } = g;
  const displayValue = useCountUp(value);
  const percent =
    value !== null ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  const offset = ARC_LENGTH - (ARC_LENGTH * percent) / 100;
  const band = unavailable || value === null ? null : temperatureBand(value);
  const color = band === null ? 'var(--color-surface-300)' : BAND_COLOR[band];

  const rounded = displayValue === null ? null : Math.round(displayValue * 10) / 10;

  return (
    <div className={`relative flex flex-col items-center gap-1 ${compact ? 'px-3 py-2.5' : 'px-4 py-4'} rounded-lg border card-hover ${tone ? '' : 'bg-surface-0 border-surface-200'}`}
      style={tone ? tintStyle(TINT_HEX[tone]) : undefined}
    >
      <span className="relative self-start text-[11px] font-semibold uppercase tracking-wider text-surface-600">
        {label}
      </span>
      <div className="relative" style={{ width: SIZE, height: SIZE }}>
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          <g opacity={unavailable ? 0.4 : 0.8}>
            {TICK_ANGLES.map((angle, i) => {
              const { x1, y1, x2, y2 } = tickLine(angle, g);
              return (
                <line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="var(--color-surface-300)"
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              );
            })}
          </g>
          <g transform={`rotate(-225 ${SIZE / 2} ${SIZE / 2})`}>
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke="var(--color-surface-200)"
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${ARC_LENGTH} ${CIRCUMFERENCE}`}
            />
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke={color}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${ARC_LENGTH} ${CIRCUMFERENCE}`}
              strokeDashoffset={offset}
              style={{ transition: 'stroke-dashoffset 700ms ease-out, stroke 700ms ease-out' }}
            />
          </g>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-mono tabular-nums ${compact ? 'text-2xl' : 'text-4xl'} font-semibold transition-colors duration-300 ${unavailable ? 'text-status-critical/60' : value === null ? 'text-surface-900' : ''}`}
            style={!unavailable && value !== null ? { color } : undefined}
          >
            {rounded === null ? (unavailable ? 'N/A' : '—') : rounded.toFixed(1)}
          </span>
          {rounded !== null && unit && <span className={`${compact ? 'text-xs' : 'text-sm'} font-medium text-surface-400`}>{unit}</span>}
        </div>
      </div>
    </div>
  );
}

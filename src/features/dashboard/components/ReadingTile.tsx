import { memo } from 'react';
import { useValueFlash } from '../hooks/useValueFlash';

// Same 0-150 °C band as the temperature gauges - a visual cue only.
const TEMP_MIN_C = 0;
const TEMP_MAX_C = 150;

// A labelled reading (e.g. OTI Max, CH3 Max) with an optional fill bar and
// Reset button. Shared by the IRTCC and 2241B dashboards.
export const ReadingTile = memo(function ReadingTile({
  label,
  value,
  unit,
  unavailable,
  showFill,
  onReset,
  resetDisabled,
  resetting,
  compact,
}: {
  label: string;
  value: number | null;
  unit?: string;
  unavailable?: boolean;
  showFill?: boolean;
  // Optional Reset button in the tile's top-right (e.g. OTI/WTI Max).
  onReset?: () => void;
  resetDisabled?: boolean;
  resetting?: boolean;
  // Smaller padding and value text (2241B channel tiles).
  compact?: boolean;
}) {
  const flashing = useValueFlash(value);
  const fillPercent =
    showFill && value !== null
      ? Math.max(0, Math.min(100, ((value - TEMP_MIN_C) / (TEMP_MAX_C - TEMP_MIN_C)) * 100))
      : null;

  return (
    <div
      className={`relative flex flex-col ${compact ? 'justify-between gap-2 px-3 py-2.5' : 'gap-1 px-4 py-3'} bg-surface-0 rounded-lg border overflow-hidden ${unavailable ? 'border-status-critical/30' : 'border-surface-200'} ${flashing ? 'animate-value-flash' : ''}`}
    >
      {fillPercent !== null && (
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 bg-primary/10 transition-[height] duration-700 ease-out"
          style={{ height: `${fillPercent}%` }}
        />
      )}
      <div className="relative flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-surface-500">
          {label}
        </span>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            disabled={resetDisabled || resetting}
            aria-label={`Reset ${label}`}
            className="px-2 py-0.5 text-[11px] font-semibold rounded-md border border-surface-300 text-surface-600 hover:bg-surface-100 hover:text-surface-800 transition disabled:opacity-40 disabled:pointer-events-none"
          >
            {resetting ? 'Resetting…' : 'Reset'}
          </button>
        )}
      </div>
      <span
        className={`relative font-mono tabular-nums ${compact ? 'text-xl' : 'text-2xl'} font-semibold transition-colors duration-300 ${unavailable ? 'text-status-critical/60' : 'text-surface-900'}`}
      >
        {value === null ? (unavailable ? 'N/A' : '—') : value}
        {value !== null && unit && (
          <span className="text-base font-medium text-surface-400 ml-0.5">{unit}</span>
        )}
      </span>
    </div>
  );
});

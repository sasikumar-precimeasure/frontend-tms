import { useEffect, useMemo, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import type { DataLogTransformer } from '../../dataLog/slice';
import type { DeviceOption } from '../../dataLog/transformerGroups';
import { buildDeviceOptions, groupTransformers } from '../../dataLog/transformerGroups';
import { fetchTrendAsync, fetchTrendTopologyAsync } from '../api';
import type { TrendResponse } from '../api';
import type { TrendMetric } from '../trendMetrics';
import { DEFAULT_TREND_METRICS, TREND_MAX_RANGE_DAYS, defaultMetricsFor, metricsFor } from '../trendMetrics';
import { TrendChart } from '../components/TrendChart';

// <input type="datetime-local"> works in local time as "YYYY-MM-DDTHH:mm".
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function hoursAgo(hours: number): string {
  return toLocalInput(new Date(Date.now() - hours * 3600 * 1000));
}

const PRESETS = [
  { label: 'Last 24 h', hours: 24 },
  { label: 'Last 7 days', hours: 24 * 7 },
  { label: 'Last 30 days', hours: 24 * 30 },
];

interface Filters {
  start: string;
  end: string;
}

// Returns an error message, or null when the filters can be sent.
function validate(filters: Filters): string | null {
  if (!filters.start || !filters.end) return 'Choose a start and an end';
  const start = new Date(filters.start).getTime();
  const end = new Date(filters.end).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 'Start or end is not a valid date and time';
  if (start >= end) return 'Start must be before end';
  if (end - start > TREND_MAX_RANGE_DAYS * 24 * 3600 * 1000) return `The range can be at most ${TREND_MAX_RANGE_DAYS} days`;
  return null;
}

// Trend - charts of the readings stored every minute, for one device over a
// start/end range. Every parameter the device records is fetched in one
// request, so ticking/unticking a parameter shows/hides its line instantly
// without another call; same-unit ones share a panel (see TrendChart). Device list comes from the backend's
// stored topology, grouped the same way as Data Log.
export function TrendPage() {
  const dispatch = useAppDispatch();
  const configuredTransformers = useAppSelector((state) => state.connectionSettings.transformers);

  const [topology, setTopology] = useState<DataLogTransformer[] | null>(null);
  const [topologyError, setTopologyError] = useState<string | null>(null);
  const [selectedTrKey, setSelectedTrKey] = useState('');
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [start, setStart] = useState(hoursAgo(24));
  const [end, setEnd] = useState(toLocalInput(new Date()));
  const [metrics, setMetrics] = useState<TrendMetric[]>(DEFAULT_TREND_METRICS);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [trend, setTrend] = useState<TrendResponse | null>(null);

  const groups = useMemo(
    () => (topology ? groupTransformers(topology, configuredTransformers.map((tr) => tr.id)) : []),
    [topology, configuredTransformers]
  );
  const selectedGroup = groups.find((g) => g.key === selectedTrKey);
  const deviceOptions = useMemo(() => buildDeviceOptions(selectedGroup), [selectedGroup]);
  const selectedDevice = deviceOptions.find((d) => d.id === selectedDeviceId);
  const availableMetrics = metricsFor(selectedDevice?.deviceType);

  // Takes everything explicitly (not from state) so callers that just set
  // state can load with the new values in the same handler.
  const load = (device: DeviceOption | undefined, filters: Filters) => {
    if (!device) return;
    const error = validate(filters);
    setFormError(error);
    if (error) return;
    setLoading(true);
    setLoadError(null);
    dispatch(
      fetchTrendAsync({
        deviceId: device.id,
        from: new Date(filters.start).toISOString(),
        to: new Date(filters.end).toISOString(),
        metrics: metricsFor(device.deviceType).map((m) => m.key),
      })
    )
      .unwrap()
      .then(setTrend)
      .catch(() => setLoadError('Could not load the trend - is the backend reachable, and do you have the "Trend" permission?'))
      .finally(() => setLoading(false));
  };

  // Keep only parameters the device records; fall back to the defaults.
  const metricsForDevice = (device: DeviceOption | undefined, current: TrendMetric[]): TrendMetric[] => {
    const supported = metricsFor(device?.deviceType).map((m) => m.key);
    const kept = current.filter((m) => supported.includes(m));
    return kept.length > 0 ? kept : defaultMetricsFor(device?.deviceType).filter((m) => supported.includes(m));
  };

  const selectDevice = (device: DeviceOption | undefined) => {
    setSelectedDeviceId(device?.id ?? '');
    setTrend(null);
    const nextMetrics = metricsForDevice(device, metrics);
    setMetrics(nextMetrics);
    load(device, { start, end });
  };

  // Load the device list once; then pick the first transformer/device and
  // chart its last 24 h so the screen isn't empty on first visit.
  useEffect(() => {
    dispatch(fetchTrendTopologyAsync())
      .unwrap()
      .then((transformers) => {
        setTopology(transformers);
        const firstGroup = groupTransformers(transformers, configuredTransformers.map((tr) => tr.id))[0];
        if (!firstGroup) return;
        setSelectedTrKey(firstGroup.key);
        const firstDevice = buildDeviceOptions(firstGroup)[0];
        setSelectedDeviceId(firstDevice?.id ?? '');
        const nextMetrics = metricsForDevice(firstDevice, DEFAULT_TREND_METRICS);
        setMetrics(nextMetrics);
        load(firstDevice, { start: hoursAgo(24), end: toLocalInput(new Date()) });
      })
      .catch(() => setTopologyError('Could not load transformers - is the backend reachable, and do you have the "Trend" permission?'));
    // Runs once on mount: later topology/config changes don't re-pick the device.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const handleTransformerChange = (key: string) => {
    setSelectedTrKey(key);
    selectDevice(buildDeviceOptions(groups.find((g) => g.key === key))[0]);
  };

  const handlePreset = (hours: number) => {
    const nextStart = hoursAgo(hours);
    const nextEnd = toLocalInput(new Date());
    setStart(nextStart);
    setEnd(nextEnd);
    load(selectedDevice, { start: nextStart, end: nextEnd });
  };

  const toggleMetric = (metric: TrendMetric) => {
    setMetrics((current) => (current.includes(metric) ? current.filter((m) => m !== metric) : [...current, metric]));
  };

  const inputClass = 'px-2.5 py-1.5 text-sm border border-surface-300 rounded-md bg-surface-0';

  return (
    <div className="min-h-screen bg-surface-100">
      <header className="px-6 py-5 bg-surface-0 border-b border-surface-200">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-500">Reports</p>
        <h1 className="text-xl font-semibold text-surface-900">Trend</h1>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-6 space-y-4">
        {topologyError && (
          <div className="px-4 py-2.5 rounded-lg bg-status-critical-soft text-status-critical text-sm font-medium">{topologyError}</div>
        )}

        {/* Filters: one row of controls above the chart. */}
        <div className="bg-surface-0 rounded-xl border border-surface-200 shadow-sm p-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">Transformer</span>
              <select value={selectedTrKey} onChange={(e) => handleTransformerChange(e.target.value)} className={`${inputClass} min-w-44`}>
                {groups.length === 0 && <option value="">{topology ? 'No transformers' : 'Loading…'}</option>}
                {groups.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.name}
                    {g.isCurrent ? '' : ' (old)'}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">Device</span>
              <select
                value={selectedDeviceId}
                onChange={(e) => selectDevice(deviceOptions.find((d) => d.id === e.target.value))}
                className={`${inputClass} min-w-44`}
              >
                {deviceOptions.length === 0 && <option value="">No devices</option>}
                {deviceOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.isOld ? ' (old)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">Start</span>
              <input type="datetime-local" value={start} max={end} onChange={(e) => setStart(e.target.value)} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">End</span>
              <input type="datetime-local" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={inputClass} />
            </label>
            <button
              onClick={() => load(selectedDevice, { start, end })}
              disabled={!selectedDevice || loading}
              className="px-4 py-1.5 text-sm font-semibold rounded-md bg-primary text-white hover:bg-primary-700 transition disabled:opacity-50 disabled:pointer-events-none"
            >
              {loading ? 'Loading…' : 'Apply'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-surface-500 mr-1">Quick range</span>
            {PRESETS.map((p) => (
              <button
                key={p.hours}
                onClick={() => handlePreset(p.hours)}
                disabled={!selectedDevice || loading}
                className="px-2.5 py-1 text-xs font-medium rounded-full border border-surface-300 text-surface-600 hover:bg-surface-100 transition disabled:opacity-50"
              >
                {p.label}
              </button>
            ))}
          </div>

          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <legend className="text-xs font-medium text-surface-500 mb-1.5">Parameters</legend>
            {availableMetrics.map((def) => (
              <label key={def.key} className="flex items-center gap-1.5 text-sm text-surface-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={metrics.includes(def.key)}
                  onChange={() => toggleMetric(def.key)}
                  className="w-4 h-4 accent-primary"
                />
                {def.label}
                {def.unit && <span className="text-xs text-surface-400">({def.unit})</span>}
              </label>
            ))}
            {!selectedDevice && <span className="text-sm text-surface-400">Select a device</span>}
          </fieldset>

          {formError && <p className="text-xs text-status-critical">{formError}</p>}
        </div>

        <div className="bg-surface-0 rounded-xl border border-surface-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-surface-50 border-b border-surface-200">
            <p className="text-sm font-semibold text-surface-800">{selectedDevice ? selectedDevice.name : 'Trend'}</p>
            <p className="text-xs text-surface-500 mt-0.5">Only the ticked parameters are drawn. Change Start/End, then Apply.</p>
          </div>
          {loadError && <p className="px-4 py-6 text-sm text-status-critical">{loadError}</p>}
          {!loadError && loading && !trend && <p className="px-4 py-16 text-center text-sm text-surface-500">Loading trend…</p>}
          {!loadError && trend && metrics.length === 0 && (
            <p className="px-4 py-16 text-center text-sm text-surface-500">Tick at least one parameter to see its trend.</p>
          )}
          {!loadError && trend && metrics.length > 0 && (
            <div className={loading ? 'opacity-60 transition-opacity' : undefined}>
              <TrendChart trend={trend} visibleMetrics={metrics} />
            </div>
          )}
          {!loadError && !loading && !trend && (
            <p className="px-4 py-16 text-center text-sm text-surface-500">Pick a device and a range, then Apply.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default TrendPage;

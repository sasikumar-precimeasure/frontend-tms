import { useEffect, useMemo, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import type { DataLogTransformer, PagedDataLog } from '../../dataLog/slice';
import { buildDeviceOptions, groupTransformers } from '../../dataLog/transformerGroups';
import { exportEventLogAsync, fetchEventLogPageAsync, fetchEventLogTopologyAsync } from '../api';
import type { DeviceEventRow, EventLogQuery } from '../api';

const PAGE_SIZE = 50;
const MAX_RANGE_DAYS = 366;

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
  transformerId: string;
  deviceId: string;
  start: string;
  end: string;
}

function validate(filters: Filters): string | null {
  if (!filters.start || !filters.end) return 'Choose a start and an end';
  const start = new Date(filters.start).getTime();
  const end = new Date(filters.end).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 'Start or end is not a valid date and time';
  if (start >= end) return 'Start must be before end';
  if (end - start > MAX_RANGE_DAYS * 24 * 3600 * 1000) return `The range can be at most ${MAX_RANGE_DAYS} days`;
  return null;
}

function toQuery(filters: Filters): EventLogQuery {
  return {
    transformerId: filters.transformerId || undefined,
    deviceId: filters.deviceId || undefined,
    from: new Date(filters.start).toISOString(),
    to: new Date(filters.end).toISOString(),
  };
}

// Signals whose ON means something is wrong - shown in red; any other ON
// (breaker closed, relay operated...) is just a state change.
const ALARM_SIGNALS = new Set(['PT_FAIL', 'CONTROL_FAIL', 'OVER_VOLTAGE', 'UNDER_VOLTAGE', 'HOOTER', 'AFR']);

function stateBadgeClass(row: DeviceEventRow): string {
  if (row.state === 'OFFLINE') return 'bg-status-critical-soft text-status-critical';
  if (row.state === 'ONLINE') return 'bg-status-good-soft text-status-good';
  if (row.state === 'ON' && (row.signal.startsWith('ANN_') || ALARM_SIGNALS.has(row.signal))) {
    return 'bg-status-critical-soft text-status-critical';
  }
  if (row.state === 'ON') return 'bg-primary/10 text-primary';
  return 'bg-surface-100 text-surface-600';
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

// Event Log - every on/off change of a hardware signal (alarms, breakers,
// PT Fail, relays, AVR mode, communication...), recorded by the gateway
// service with the exact time it happened. Newest first, filterable by
// transformer / device and a start-end range, exportable to Excel.
export function EventLogPage() {
  const dispatch = useAppDispatch();
  const configuredTransformers = useAppSelector((state) => state.connectionSettings.transformers);

  const [topology, setTopology] = useState<DataLogTransformer[] | null>(null);
  const [topologyError, setTopologyError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>({ transformerId: '', deviceId: '', start: hoursAgo(24), end: toLocalInput(new Date()) });
  const [applied, setApplied] = useState<Filters | null>(null);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PagedDataLog<DeviceEventRow> | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Only transformers configured here - events are recorded for the
  // devices the gateway polls, which are exactly these.
  const groups = useMemo(
    () =>
      topology
        ? groupTransformers(topology, configuredTransformers.map((tr) => tr.id)).filter((g) => g.isCurrent && g.currentId)
        : [],
    [topology, configuredTransformers]
  );
  const selectedGroup = groups.find((g) => g.currentId === filters.transformerId);
  const deviceOptions = useMemo(() => buildDeviceOptions(selectedGroup).filter((d) => !d.isOld), [selectedGroup]);

  const load = (next: Filters, nextPage: number) => {
    const error = validate(next);
    setFormError(error);
    if (error) return;
    setLoading(true);
    setLoadError(null);
    dispatch(fetchEventLogPageAsync({ ...toQuery(next), page: nextPage, pageSize: PAGE_SIZE }))
      .unwrap()
      .then((data) => {
        setResult(data);
        setApplied(next);
        setPage(nextPage);
      })
      .catch(() => setLoadError('Could not load events - is the backend reachable, and do you have the "Event Log" permission?'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    dispatch(fetchEventLogTopologyAsync())
      .unwrap()
      .then(setTopology)
      .catch(() => setTopologyError('Could not load transformers - is the backend reachable, and do you have the "Event Log" permission?'))
      // Then show the last 24 h of every transformer, so the screen isn't empty.
      .finally(() => load({ transformerId: '', deviceId: '', start: hoursAgo(24), end: toLocalInput(new Date()) }, 1));
    // Runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const handlePreset = (hours: number) => {
    const next = { ...filters, start: hoursAgo(hours), end: toLocalInput(new Date()) };
    setFilters(next);
    load(next, 1);
  };

  const handleExport = () => {
    if (!applied) return;
    setExporting(true);
    dispatch(exportEventLogAsync(toQuery(applied)))
      .unwrap()
      .catch(() => setLoadError('Export failed - please try again.'))
      .finally(() => setExporting(false));
  };

  const inputClass = 'px-2.5 py-1.5 text-sm border border-surface-300 rounded-md bg-surface-0';
  const totalPages = result?.totalPages ?? 0;

  return (
    <div className="min-h-screen bg-surface-100">
      <header className="px-6 py-5 bg-surface-0 border-b border-surface-200">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-500">Reports</p>
        <h1 className="text-xl font-semibold text-surface-900">Event Log</h1>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-6 space-y-4">
        {topologyError && (
          <div className="px-4 py-2.5 rounded-lg bg-status-critical-soft text-status-critical text-sm font-medium">{topologyError}</div>
        )}

        <div className="bg-surface-0 rounded-xl border border-surface-200 shadow-sm p-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">Transformer</span>
              <select
                value={filters.transformerId}
                onChange={(e) => setFilters({ ...filters, transformerId: e.target.value, deviceId: '' })}
                className={`${inputClass} min-w-44`}
              >
                <option value="">All transformers</option>
                {groups.map((g) => (
                  <option key={g.key} value={g.currentId ?? ''}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">Device</span>
              <select
                value={filters.deviceId}
                onChange={(e) => setFilters({ ...filters, deviceId: e.target.value })}
                disabled={!filters.transformerId}
                className={`${inputClass} min-w-44 disabled:opacity-60`}
              >
                <option value="">All devices</option>
                {deviceOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">Start</span>
              <input
                type="datetime-local"
                value={filters.start}
                max={filters.end}
                onChange={(e) => setFilters({ ...filters, start: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-surface-500">End</span>
              <input
                type="datetime-local"
                value={filters.end}
                min={filters.start}
                onChange={(e) => setFilters({ ...filters, end: e.target.value })}
                className={inputClass}
              />
            </label>
            <button
              onClick={() => load(filters, 1)}
              disabled={loading}
              className="px-4 py-1.5 text-sm font-semibold rounded-md bg-primary text-white hover:bg-primary-700 transition disabled:opacity-50 disabled:pointer-events-none"
            >
              {loading ? 'Loading…' : 'Apply'}
            </button>
            <button
              onClick={handleExport}
              disabled={!applied || exporting || !result || result.totalItems === 0}
              className="px-4 py-1.5 text-sm font-semibold rounded-md border border-surface-300 text-surface-700 hover:bg-surface-50 transition disabled:opacity-50 disabled:pointer-events-none"
            >
              {exporting ? 'Exporting…' : 'Export to Excel'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-surface-500 mr-1">Quick range</span>
            {PRESETS.map((p) => (
              <button
                key={p.hours}
                onClick={() => handlePreset(p.hours)}
                disabled={loading}
                className="px-2.5 py-1 text-xs font-medium rounded-full border border-surface-300 text-surface-600 hover:bg-surface-100 transition disabled:opacity-50"
              >
                {p.label}
              </button>
            ))}
          </div>

          {formError && <p className="text-xs text-status-critical">{formError}</p>}
        </div>

        <div className="bg-surface-0 rounded-xl border border-surface-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-surface-50 border-b border-surface-200 flex items-center justify-between flex-wrap gap-2">
            <div>
              <p className="text-sm font-semibold text-surface-800">Events</p>
              <p className="text-xs text-surface-500 mt-0.5">Every on/off change, newest first. Change the filters, then Apply.</p>
            </div>
            {result && <span className="text-xs font-medium text-surface-500">{result.totalItems.toLocaleString()} events</span>}
          </div>

          {loadError && <p className="px-4 py-6 text-sm text-status-critical">{loadError}</p>}
          {!loadError && !result && loading && <p className="px-4 py-16 text-center text-sm text-surface-500">Loading events…</p>}
          {!loadError && result && result.items.length === 0 && (
            <p className="px-4 py-16 text-center text-sm text-surface-500">No on/off changes in this range.</p>
          )}
          {!loadError && result && result.items.length > 0 && (
            <div className={`overflow-x-auto ${loading ? 'opacity-60 transition-opacity' : ''}`}>
              <table className="w-full">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-surface-500 bg-surface-50/60">
                    <th className="py-2 px-4 font-medium whitespace-nowrap">Time</th>
                    <th className="py-2 px-4 font-medium whitespace-nowrap">Transformer</th>
                    <th className="py-2 px-4 font-medium whitespace-nowrap">Device</th>
                    <th className="py-2 px-4 font-medium whitespace-nowrap">Event</th>
                    <th className="py-2 px-4 font-medium whitespace-nowrap">State</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((row) => (
                    <tr key={row.id} className="border-t border-surface-100 hover:bg-surface-50">
                      <td className="py-2.5 px-4 text-sm font-mono tabular-nums text-surface-700 whitespace-nowrap">{formatTime(row.occurredAt)}</td>
                      <td className="py-2.5 px-4 text-sm text-surface-800 whitespace-nowrap">{row.transformerName}</td>
                      <td className="py-2.5 px-4 text-sm text-surface-800 whitespace-nowrap">{row.deviceName}</td>
                      <td className="py-2.5 px-4 text-sm font-medium text-surface-900 whitespace-nowrap">{row.label}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide rounded-full ${stateBadgeClass(row)}`}>
                          {row.state}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {result && totalPages > 1 && applied && (
            <div className="px-4 py-3 border-t border-surface-200 flex items-center justify-between">
              <span className="text-xs text-surface-500">
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => load(applied, page - 1)}
                  disabled={page <= 1 || loading}
                  className="px-3 py-1 text-sm rounded-md border border-surface-300 text-surface-700 hover:bg-surface-50 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  onClick={() => load(applied, page + 1)}
                  disabled={page >= totalPages || loading}
                  className="px-3 py-1 text-sm rounded-md border border-surface-300 text-surface-700 hover:bg-surface-50 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default EventLogPage;

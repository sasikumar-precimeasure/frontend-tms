// The readings the Trend screen can chart - mirrors tms-backend's
// TrendMetric enum exactly (keep in sync by hand, like AuditEventType).
export type TrendMetric =
  | 'OTI_TEMPERATURE'
  | 'OTI_TEMPERATURE_MAX'
  | 'WTI_TEMPERATURE'
  | 'WTI_TEMPERATURE_MAX'
  | 'TAP_POSITION'
  | 'PT_VOLTAGE'
  | 'ACTUAL_PT_VOLTAGE';

export type TrendDeviceType = 'IRTCC' | 'DEVICE_2243';

// Metrics sharing a unit share one chart panel (one y-scale per panel -
// never two scales on one plot); a panel only renders when one of its
// metrics is selected.
export type TrendPanel = 'temperature' | 'ptVoltage' | 'actualPtVoltage' | 'tapPosition';

export interface TrendMetricDef {
  key: TrendMetric;
  label: string;
  unit: string;
  panel: TrendPanel;
  // CSS variable from index.css's --trend-series-* (fixed per metric, so a
  // line keeps its color whatever else is selected).
  color: string;
  dashed?: boolean;
  deviceTypes: TrendDeviceType[];
}

export const TREND_METRICS: TrendMetricDef[] = [
  { key: 'OTI_TEMPERATURE', label: 'OTI Temperature', unit: '°C', panel: 'temperature', color: 'var(--trend-series-1)', deviceTypes: ['IRTCC', 'DEVICE_2243'] },
  { key: 'WTI_TEMPERATURE', label: 'WTI Temperature', unit: '°C', panel: 'temperature', color: 'var(--trend-series-2)', deviceTypes: ['IRTCC', 'DEVICE_2243'] },
  { key: 'OTI_TEMPERATURE_MAX', label: 'OTI Max', unit: '°C', panel: 'temperature', color: 'var(--trend-series-3)', dashed: true, deviceTypes: ['IRTCC'] },
  { key: 'WTI_TEMPERATURE_MAX', label: 'WTI Max', unit: '°C', panel: 'temperature', color: 'var(--trend-series-4)', dashed: true, deviceTypes: ['IRTCC'] },
  { key: 'PT_VOLTAGE', label: 'PT Secondary Voltage', unit: 'V', panel: 'ptVoltage', color: 'var(--trend-series-6)', deviceTypes: ['IRTCC'] },
  { key: 'ACTUAL_PT_VOLTAGE', label: 'Actual PT Voltage', unit: 'kV', panel: 'actualPtVoltage', color: 'var(--trend-series-7)', deviceTypes: ['IRTCC'] },
  { key: 'TAP_POSITION', label: 'Tap Position', unit: '', panel: 'tapPosition', color: 'var(--trend-series-5)', deviceTypes: ['IRTCC'] },
];

export const TREND_PANELS: { key: TrendPanel; title: string; unit: string }[] = [
  { key: 'temperature', title: 'Temperature', unit: '°C' },
  { key: 'ptVoltage', title: 'PT Secondary Voltage', unit: 'V' },
  { key: 'actualPtVoltage', title: 'Actual PT Voltage', unit: 'kV' },
  { key: 'tapPosition', title: 'Tap Position', unit: '' },
];

export const DEFAULT_TREND_METRICS: TrendMetric[] = ['OTI_TEMPERATURE', 'WTI_TEMPERATURE'];

// Same cap as tms-backend's GetTrendUseCase.MAX_RANGE.
export const TREND_MAX_RANGE_DAYS = 90;

export function metricsFor(deviceType: TrendDeviceType | undefined): TrendMetricDef[] {
  return deviceType ? TREND_METRICS.filter((m) => m.deviceTypes.includes(deviceType)) : [];
}

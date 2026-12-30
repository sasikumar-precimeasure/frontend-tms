import { createAsyncThunk } from '@reduxjs/toolkit';
import type { Dependencies } from '../../app/dependencies';
import type { DataLogTransformer, PagedDataLog } from '../dataLog/slice';

// Mirrors tms-backend's DeviceEventDto.EventRow: one on/off (or mode)
// change of a hardware signal, detected by the gateway service.
export interface DeviceEventRow {
  id: number;
  occurredAt: string;
  transformerId: string;
  transformerName: string;
  deviceId: string;
  deviceName: string;
  signal: string;
  label: string;
  state: string;
}

export interface EventLogQuery {
  transformerId?: string;
  deviceId?: string;
  from: string; // ISO instant
  to: string; // ISO instant
}

// Same transformer -> device list as Data Log, behind the "Event Log" permission.
export const fetchEventLogTopologyAsync = createAsyncThunk<DataLogTransformer[], void, { extra: Dependencies }>(
  'eventLog/fetchTopology',
  async (_, { extra }) => {
    const response = await extra.infrastructure.apiClient.get<DataLogTransformer[]>('/tms/api/device-events/topology');
    return response.data;
  }
);

const queryParams = (q: EventLogQuery) => ({
  from: q.from,
  to: q.to,
  ...(q.transformerId ? { transformerId: q.transformerId } : {}),
  ...(q.deviceId ? { deviceId: q.deviceId } : {}),
});

export const fetchEventLogPageAsync = createAsyncThunk<
  PagedDataLog<DeviceEventRow>,
  EventLogQuery & { page: number; pageSize: number },
  { extra: Dependencies }
>('eventLog/fetchPage', async (params, { extra }) => {
  const response = await extra.infrastructure.apiClient.get<PagedDataLog<DeviceEventRow>>('/tms/api/device-events', {
    params: { ...queryParams(params), page: params.page, pageSize: params.pageSize },
  });
  return response.data;
});

// Downloads the whole matching range as .xlsx (no Redux state), same
// approach as exportDataLogAsync.
export const exportEventLogAsync = createAsyncThunk<void, EventLogQuery, { extra: Dependencies }>(
  'eventLog/export',
  async (params, { extra }) => {
    const response = await extra.infrastructure.apiClient.get('/tms/api/device-events/export', {
      params: queryParams(params),
      responseType: 'blob',
    });
    const blob = new Blob([response.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'event-log.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  }
);

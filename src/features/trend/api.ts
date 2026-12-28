import { createAsyncThunk } from '@reduxjs/toolkit';
import type { Dependencies } from '../../app/dependencies';
import type { DataLogTransformer } from '../dataLog/slice';
import type { TrendDeviceType, TrendMetric } from './trendMetrics';

export interface TrendStats {
  avg: number;
  min: number;
  max: number;
}

// Mirrors tms-backend's TrendDto. Each point summarises one time slot of
// `bucketSeconds`; slots with no stored readings are simply absent, and a
// metric with no value in a slot is absent from that point's `values`.
export interface TrendResponse {
  deviceId: string;
  deviceType: TrendDeviceType;
  from: string;
  to: string;
  bucketSeconds: number;
  metrics: TrendMetric[];
  points: { time: string; values: Partial<Record<TrendMetric, TrendStats>> }[];
}

// Same transformer -> device list as Data Log, but behind the "Trend"
// permission (a Trend-only role needn't have Data Log access).
export const fetchTrendTopologyAsync = createAsyncThunk<DataLogTransformer[], void, { extra: Dependencies }>(
  'trend/fetchTopology',
  async (_, { extra }) => {
    const response = await extra.infrastructure.apiClient.get<DataLogTransformer[]>('/tms/api/trends/topology');
    return response.data;
  }
);

export interface FetchTrendParams {
  deviceId: string;
  from: string; // ISO instant
  to: string; // ISO instant
  metrics: TrendMetric[];
}

export const fetchTrendAsync = createAsyncThunk<TrendResponse, FetchTrendParams, { extra: Dependencies }>(
  'trend/fetch',
  async (params, { extra }) => {
    const response = await extra.infrastructure.apiClient.get<TrendResponse>(`/tms/api/trends/${params.deviceId}`, {
      // Comma-joined: Spring binds "A,B" to List<TrendMetric>; axios's
      // default array form ("metrics[]=A") would not bind.
      params: { from: params.from, to: params.to, metrics: params.metrics.join(',') },
    });
    return response.data;
  }
);

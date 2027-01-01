// Event Log: watches every device's latest reading (the poller reads each
// one once a second) and records each on/off change of a hardware signal -
// annunciation alarms, breakers, PT Fail, relays, AVR mode, communication -
// with the time of the reading that showed it. Changes are queued and sent
// to tms-backend every few seconds (same ingest key as the readings push),
// so they are stored even with no browser open. Unlike the 60s readings
// snapshot, a change that comes and goes within a minute is still caught.
//
// The first reading after the service starts (or a device is added /
// re-enabled) only sets the baseline - it isn't logged as a change.
import {
  ANNUNCIATION_TILES,
  mapRegistersToReadings,
  type DashboardReadings,
  type TransformerRegisterConfig,
} from '../../src/domain/entities/TransformerRegisterMap';
import {
  map2241BRegistersToReadings,
  temperatureDivisorOf,
  type Device2241BReadings,
  type Device2241BRegisterConfig,
} from '../../src/domain/entities/Device2241BRegisterMap';
import { allGateways, type DeviceConfig, type TmsConfig } from './config';
import type { Poller } from './poller';
import { logger } from './logger';
import { BACKEND_URL, INGEST_KEY } from './env';

const CHECK_INTERVAL_MS = 1000;
const SEND_INTERVAL_MS = 5000;
const REQUEST_TIMEOUT_MS = 15_000;
// No successful read for this long = communication lost. Matches the
// readings push's notion of a stale reading.
const OFFLINE_AFTER_MS = 10_000;
// Kept while the backend is unreachable; beyond this the oldest are dropped
// (with a warning) so memory can't grow without bound.
const MAX_QUEUED_EVENTS = 20_000;
const MAX_EVENTS_PER_REQUEST = 1000;
// After a failed send, wait 5s, 10s, 20s ... up to 60s before retrying.
const MAX_RETRY_DELAY_MS = 60_000;

export interface DeviceEventOut {
  deviceId: string;
  occurredAt: string;
  signal: string;
  label: string;
  state: string;
}

export interface EventLogStatus {
  queued: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  dropped: number;
}

interface SignalReading {
  signal: string;
  label: string;
  state: string | null; // null = unknown this reading - not compared
}

const onOff = (value: boolean | null) => (value === null ? null : value ? 'ON' : 'OFF');

// Every on/off (or mode) signal the Event Log follows for an IRTCC device.
export function irtccSignals(r: DashboardReadings): SignalReading[] {
  const signals: SignalReading[] = ANNUNCIATION_TILES.map((tile, i) => ({
    signal: `ANN_${tile.word}_${tile.bit}`,
    label: tile.label,
    state: r.annunciation ? onOff(r.annunciation[i] ?? null) : null,
  }));
  signals.push(
    { signal: 'HOOTER', label: 'Hooter', state: onOff(r.hooterActive) },
    { signal: 'LV_BREAKER', label: 'LV Breaker', state: onOff(r.lvBreakerActive) },
    { signal: 'HV_BREAKER', label: 'HV Breaker', state: onOff(r.hvBreakerActive) },
    { signal: 'OLTC', label: 'OLTC', state: r.oltcLocal === null ? null : r.oltcLocal ? 'LOCAL' : 'REMOTE' },
    { signal: 'PT_FAIL', label: 'PT Fail', state: onOff(r.ptFailActive) },
    { signal: 'CONTROL_FAIL', label: 'Control Fail', state: onOff(r.controlFailActive) },
    { signal: 'AFR', label: 'AFR', state: onOff(r.afrActive) },
    { signal: 'RAISE_RELAY', label: 'Raise Relay', state: onOff(r.raiseRelayActive) },
    { signal: 'LOWER_RELAY', label: 'Lower Relay', state: onOff(r.lowerRelayActive) },
    { signal: 'OVER_VOLTAGE', label: 'Over Voltage', state: onOff(r.overVoltActive) },
    { signal: 'UNDER_VOLTAGE', label: 'Under Voltage', state: onOff(r.underVoltActive) },
    { signal: 'AVR_MODE', label: 'AVR Mode', state: r.avrModeIsAuto === null ? null : r.avrModeIsAuto ? 'AUTO' : 'MANUAL' },
    { signal: 'OPERATION_MODE', label: 'Operation Mode', state: r.operationMode ? r.operationMode.toUpperCase() : null }
  );
  return signals;
}

// 2241B: Auto/Manual, each channel's enable checkbox, and each enabled
// channel's raw Status Register value (its meaning isn't documented yet, so
// any change of the number is logged).
export function device2241BSignals(r: Device2241BReadings): SignalReading[] {
  const signals: SignalReading[] = [
    { signal: 'AUTO_MODE', label: 'Mode', state: r.autoMode === null ? null : r.autoMode ? 'AUTO' : 'MANUAL' },
  ];
  for (const ch of r.channels) {
    signals.push({
      signal: `CH${ch.channel}_ENABLED`,
      label: `CH${ch.channel} Channel`,
      state: ch.enabled === null ? null : ch.enabled ? 'ENABLED' : 'DISABLED',
    });
    signals.push({
      signal: `CH${ch.channel}_STATUS`,
      label: `CH${ch.channel} Status`,
      state: ch.enabled && ch.status !== null ? `STATUS ${ch.status}` : null,
    });
  }
  return signals;
}

function signalsFor(device: DeviceConfig, registers: number[]): SignalReading[] | null {
  if (device.deviceType === 'irtcc') {
    const { offsets, scaling } = device.registerConfig as TransformerRegisterConfig;
    return irtccSignals(mapRegistersToReadings(registers, offsets, scaling));
  }
  if (device.deviceType === '2241b') {
    const config = device.registerConfig as Device2241BRegisterConfig;
    return device2241BSignals(map2241BRegistersToReadings(registers, config.offsets, temperatureDivisorOf(config)));
  }
  return null; // 2243: temperatures and setpoints only - communication is still followed
}

interface DeviceState {
  trackedSince: number;
  lastProcessedReadAt: string | null;
  communication: 'ONLINE' | 'OFFLINE' | null;
  signals: Map<string, string>;
}

export class EventLog {
  private readonly devices = new Map<string, DeviceState>();
  private queue: DeviceEventOut[] = [];
  private checkTimer: NodeJS.Timeout | null = null;
  private sendTimer: NodeJS.Timeout | null = null;
  private sending = false;
  private failures = 0;
  private nextAttemptAt = 0;
  readonly status: EventLogStatus = { queued: 0, lastSuccessAt: null, lastError: null, dropped: 0 };

  constructor(private readonly poller: Poller) {}

  start(): void {
    if (this.checkTimer) return;
    this.checkTimer = setInterval(() => this.check(), CHECK_INTERVAL_MS);
    this.sendTimer = setInterval(() => void this.send(), SEND_INTERVAL_MS);
    logger.info('events', 'Event log started', { backend: BACKEND_URL });
  }

  // Sends whatever is still queued before the service exits.
  async stop(): Promise<void> {
    if (this.checkTimer) clearInterval(this.checkTimer);
    if (this.sendTimer) clearInterval(this.sendTimer);
    this.checkTimer = null;
    this.sendTimer = null;
    this.nextAttemptAt = 0;
    await this.send();
  }

  check(now = Date.now()): void {
    const config: TmsConfig = this.poller.currentConfig;
    const watched = new Set<string>();

    for (const { gateway } of allGateways(config)) {
      // A gateway the user disconnected isn't "communication lost" - stop
      // following its devices; they start from a fresh baseline later.
      if (!gateway.autoConnect || gateway.ipAddress.trim() === '') continue;
      for (const device of gateway.subDevices) {
        if (!device.enabled) continue;
        watched.add(device.id);

        let state = this.devices.get(device.id);
        if (!state) {
          state = { trackedSince: now, lastProcessedReadAt: null, communication: null, signals: new Map() };
          this.devices.set(device.id, state);
        }

        const live = this.poller.latestReading(device.id);
        const lastSuccessMs = live?.lastSuccessAt ? Date.parse(live.lastSuccessAt) : null;
        const online = lastSuccessMs !== null && now - lastSuccessMs <= OFFLINE_AFTER_MS;

        // Communication: wait out the first OFFLINE_AFTER_MS before calling
        // a never-answered device offline, so a restart doesn't log it.
        const communication = online ? 'ONLINE' : now - state.trackedSince >= OFFLINE_AFTER_MS ? 'OFFLINE' : null;
        if (communication && communication !== state.communication) {
          if (state.communication !== null) {
            const at = communication === 'ONLINE' && live?.lastSuccessAt ? live.lastSuccessAt : new Date(now).toISOString();
            this.enqueue({ deviceId: device.id, occurredAt: at, signal: 'COMMUNICATION', label: 'Communication', state: communication });
          }
          state.communication = communication;
        }

        if (device.deviceType === '2243' || !online || !live?.registers || !live.lastSuccessAt) continue;
        if (live.lastSuccessAt === state.lastProcessedReadAt) continue; // same reading as last check
        state.lastProcessedReadAt = live.lastSuccessAt;

        for (const { signal, label, state: value } of signalsFor(device, live.registers) ?? []) {
          if (value === null) continue;
          const previous = state.signals.get(signal);
          state.signals.set(signal, value);
          if (previous !== undefined && previous !== value) {
            this.enqueue({ deviceId: device.id, occurredAt: live.lastSuccessAt, signal, label, state: value });
          }
        }
      }
    }

    for (const id of this.devices.keys()) if (!watched.has(id)) this.devices.delete(id);
  }

  private enqueue(event: DeviceEventOut): void {
    this.queue.push(event);
    if (this.queue.length > MAX_QUEUED_EVENTS) {
      const excess = this.queue.length - MAX_QUEUED_EVENTS;
      this.queue.splice(0, excess);
      this.status.dropped += excess;
      logger.warn('events', 'Event queue full - oldest events dropped', { dropped: excess });
    }
    this.status.queued = this.queue.length;
  }

  // Exposed for tests / diagnostics.
  pending(): readonly DeviceEventOut[] {
    return this.queue;
  }

  async send(): Promise<void> {
    if (this.sending || this.queue.length === 0 || Date.now() < this.nextAttemptAt) return;
    this.sending = true;
    try {
      while (this.queue.length > 0) {
        const batch = this.queue.slice(0, MAX_EVENTS_PER_REQUEST);
        const response = await fetch(`${BACKEND_URL}/tms/api/device-events/batch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-ingest-key': INGEST_KEY },
          body: JSON.stringify({ events: batch }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { message?: string } | null;
          throw new Error(`HTTP ${response.status}${body?.message ? `: ${body.message}` : ''}`);
        }
        const result = (await response.json().catch(() => null)) as { stored?: number; skipped?: number } | null;
        // Remove only what was sent - new events may have been queued meanwhile.
        this.queue.splice(0, batch.length);
        this.status.queued = this.queue.length;
        this.status.lastSuccessAt = new Date().toISOString();
        this.status.lastError = null;
        this.failures = 0;
        this.nextAttemptAt = 0;
        logger.info('events', 'Events sent to backend', { sent: batch.length, stored: result?.stored, skipped: result?.skipped });
      }
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      this.status.lastError = `${(error as Error).message}${cause ? ` (${cause})` : ''}`;
      this.failures += 1;
      this.nextAttemptAt = Date.now() + Math.min(MAX_RETRY_DELAY_MS, SEND_INTERVAL_MS * 2 ** (this.failures - 1));
      logger.warn('events', 'Sending events failed - kept for the next attempt', { queued: this.queue.length, error: this.status.lastError });
    } finally {
      this.sending = false;
    }
  }
}

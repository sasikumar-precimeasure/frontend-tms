// Register map for the 2241B multi-channel temperature scanner (16 channel
// slots; the client's unit is the 8-channel model). Taken from the device's
// Modbus map (FC03 holding registers from address 0); the "Reserved"
// registers are left out. Offsets stay user-editable in Settings, same as
// every other device type in this app.
//
//   0 Auto/Manual          13 Scan Speed                     21 Channel Enable/Disable (bit n-1 = CHn)
//   1 Fan                  14 Current Output Channel Select  28 Slave ID
//   2 Fan Differential     15 Fan Relay Delay                29 Baud Rate
//   3 Alarm                16 Alarm Relay Delay              30 CH1 Temperature, 31 CH1 Temp MAX, 32 CH1 Status
//   4 Alarm Differential   17 Trip Relay Delay               33 CH2 ... (3 registers per channel) ... 77 CH16 Status
//   5 Trip
//   6 Trip Differential

export const DEVICE_2241B_CHANNEL_COUNT = 16;
// Registers per channel: Temperature, Temp MAX, Status Register.
export const DEVICE_2241B_CHANNEL_STRIDE = 3;

export interface Device2241BOffsetMap {
  autoManual: number;
  fanSetpoint: number;
  fanDiff: number;
  alarmSetpoint: number;
  alarmDiff: number;
  tripSetpoint: number;
  tripDiff: number;
  scanSpeed: number;
  currentOutputChannel: number;
  fanRelayDelay: number;
  alarmRelayDelay: number;
  tripRelayDelay: number;
  channelEnable: number;
  slaveId: number;
  baudRate: number;
  // CH1 Temperature; CHn's three registers follow at
  // channelBase + (n-1) * DEVICE_2241B_CHANNEL_STRIDE.
  channelBase: number;
}

export interface Device2241BRegisterConfig {
  startAddress: number;
  count: number;
  offsets: Device2241BOffsetMap;
  // Raw channel temperature / temp MAX is divided by this (3251 / 100 =
  // 32.51 °C). Optional so configs saved without it use the default.
  temperatureDivisor?: number;
}

export const DEFAULT_2241B_TEMPERATURE_DIVISOR = 100;

export const DEFAULT_2241B_REGISTER_CONFIG: Device2241BRegisterConfig = {
  startAddress: 0,
  count: 78, // 0..77 - up to CH16 Status
  offsets: {
    autoManual: 0,
    fanSetpoint: 1,
    fanDiff: 2,
    alarmSetpoint: 3,
    alarmDiff: 4,
    tripSetpoint: 5,
    tripDiff: 6,
    scanSpeed: 13,
    currentOutputChannel: 14,
    fanRelayDelay: 15,
    alarmRelayDelay: 16,
    tripRelayDelay: 17,
    channelEnable: 21,
    slaveId: 28,
    baudRate: 29,
    channelBase: 30,
  },
  temperatureDivisor: DEFAULT_2241B_TEMPERATURE_DIVISOR,
};

export function channelOffsets(offsets: Device2241BOffsetMap, channel: number) {
  const base = offsets.channelBase + (channel - 1) * DEVICE_2241B_CHANNEL_STRIDE;
  return { temperature: base, temperatureMax: base + 1, status: base + 2 };
}

export interface Device2241BChannelReading {
  channel: number; // 1..16
  enabled: boolean | null;
  temperature: number | null;
  temperatureMax: number | null;
  // Raw Status Register value - its meaning isn't documented yet, so it is
  // shown as-is.
  status: number | null;
}

export interface Device2241BReadings {
  // 1 = Auto, 0 = Manual (assumed from the device map's sample value 1).
  autoMode: boolean | null;
  fanSetpoint: number | null;
  fanDiff: number | null;
  alarmSetpoint: number | null;
  alarmDiff: number | null;
  tripSetpoint: number | null;
  tripDiff: number | null;
  scanSpeed: number | null;
  currentOutputChannel: number | null;
  fanRelayDelay: number | null;
  alarmRelayDelay: number | null;
  tripRelayDelay: number | null;
  channelEnableMask: number | null;
  slaveIdSetting: number | null;
  baudRate: number | null;
  channels: Device2241BChannelReading[];
}

function toSigned16(raw: number): number {
  return raw >= 32768 ? raw - 65536 : raw;
}

export function temperatureDivisorOf(config: Pick<Device2241BRegisterConfig, 'temperatureDivisor'>): number {
  const d = config.temperatureDivisor;
  return typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : DEFAULT_2241B_TEMPERATURE_DIVISOR;
}

export function map2241BRegistersToReadings(
  registers: number[] | null,
  offsets: Device2241BOffsetMap,
  temperatureDivisor: number = DEFAULT_2241B_TEMPERATURE_DIVISOR
): Device2241BReadings {
  const get = (offset: number): number | null =>
    registers && offset >= 0 && offset < registers.length ? registers[offset] : null;
  const temperature = (raw: number | null) =>
    raw === null ? null : Math.round((toSigned16(raw) / temperatureDivisor) * 100) / 100;

  const mask = get(offsets.channelEnable);
  const autoRaw = get(offsets.autoManual);

  const channels: Device2241BChannelReading[] = Array.from({ length: DEVICE_2241B_CHANNEL_COUNT }, (_, i) => {
    const channel = i + 1;
    const o = channelOffsets(offsets, channel);
    return {
      channel,
      enabled: mask === null ? null : ((mask >> i) & 1) === 1,
      temperature: temperature(get(o.temperature)),
      temperatureMax: temperature(get(o.temperatureMax)),
      status: get(o.status),
    };
  });

  return {
    autoMode: autoRaw === null ? null : autoRaw === 1,
    fanSetpoint: get(offsets.fanSetpoint),
    fanDiff: get(offsets.fanDiff),
    alarmSetpoint: get(offsets.alarmSetpoint),
    alarmDiff: get(offsets.alarmDiff),
    tripSetpoint: get(offsets.tripSetpoint),
    tripDiff: get(offsets.tripDiff),
    scanSpeed: get(offsets.scanSpeed),
    currentOutputChannel: get(offsets.currentOutputChannel),
    fanRelayDelay: get(offsets.fanRelayDelay),
    alarmRelayDelay: get(offsets.alarmRelayDelay),
    tripRelayDelay: get(offsets.tripRelayDelay),
    channelEnableMask: mask,
    slaveIdSetting: get(offsets.slaveId),
    baudRate: get(offsets.baudRate),
    channels,
  };
}

// Writable settings shown on the dashboard (label, unit, range) - drives the
// 2241B panel's setpoint rows. Values are written raw (whole numbers), as
// the device stores them (Fan 50, Alarm 100, Trip 150 °C ...).
export type Device2241BSetpointKey =
  | 'fanSetpoint'
  | 'fanDiff'
  | 'alarmSetpoint'
  | 'alarmDiff'
  | 'tripSetpoint'
  | 'tripDiff'
  | 'fanRelayDelay'
  | 'alarmRelayDelay'
  | 'tripRelayDelay'
  | 'scanSpeed'
  | 'currentOutputChannel';

export interface Device2241BSetpointField {
  key: Device2241BSetpointKey;
  label: string;
  unit: string;
  min: number;
  max: number;
}

export const DEVICE_2241B_SETPOINT_FIELDS: Device2241BSetpointField[] = [
  { key: 'fanSetpoint', label: 'Fan Setpoint', unit: '°C', min: 0, max: 250 },
  { key: 'fanDiff', label: 'Fan Differential', unit: '°C', min: 0, max: 50 },
  { key: 'alarmSetpoint', label: 'Alarm Setpoint', unit: '°C', min: 0, max: 250 },
  { key: 'alarmDiff', label: 'Alarm Differential', unit: '°C', min: 0, max: 50 },
  { key: 'tripSetpoint', label: 'Trip Setpoint', unit: '°C', min: 0, max: 250 },
  { key: 'tripDiff', label: 'Trip Differential', unit: '°C', min: 0, max: 50 },
  { key: 'fanRelayDelay', label: 'Fan Relay Delay', unit: 'Sec.', min: 0, max: 99 },
  { key: 'alarmRelayDelay', label: 'Alarm Relay Delay', unit: 'Sec.', min: 0, max: 99 },
  { key: 'tripRelayDelay', label: 'Trip Relay Delay', unit: 'Sec.', min: 0, max: 99 },
  { key: 'scanSpeed', label: 'Scan Speed', unit: 'Sec.', min: 1, max: 99 },
  { key: 'currentOutputChannel', label: 'Current Output Channel', unit: 'CH', min: 1, max: DEVICE_2241B_CHANNEL_COUNT },
];

import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import type { Device2241BOffsetMap, Device2241BReadings, Device2241BSetpointKey } from '../../../domain/entities/Device2241BRegisterMap';
import { channelOffsets, DEVICE_2241B_CHANNEL_COUNT, DEVICE_2241B_SETPOINT_FIELDS } from '../../../domain/entities/Device2241BRegisterMap';
import { writeRegisterAsync } from '../slice';
import { recordAuditEventAsync } from '../../auditLog/slice';
import { SetpointRow } from './Device2243Panel';
import { ReadingTile } from './ReadingTile';
import { TemperatureGauge } from './TemperatureGauge';

interface Device2241BPanelProps {
  trId: string;
  clientId: number;
  slaveId: number;
  deviceId: string;
  startAddress: number;
  offsets: Device2241BOffsetMap;
  readings: Device2241BReadings;
  unavailable?: boolean;
  canControl: boolean;
  isConnected: boolean;
}

// Dashboard for the 2241B multi-channel temperature scanner: a tile per
// enabled channel (temperature, MAX, raw status), the Channel Enable/Disable
// checkboxes (bit n-1 of the Channel Enable register = CHn), Auto/Manual,
// and the writable setpoints - each written straight to the device.
export function Device2241BPanel({
  trId,
  clientId,
  slaveId,
  deviceId,
  startAddress,
  offsets,
  readings,
  unavailable,
  canControl,
  isConnected,
}: Device2241BPanelProps) {
  const dispatch = useAppDispatch();
  const writesByKey = useAppSelector((state) => state.dashboard.writesByKey);

  const channelKey = `${trId}:${deviceId}:2241b-channels`;
  const modeKey = `${trId}:${deviceId}:2241b-mode`;
  const channelWriting = writesByKey[channelKey]?.isWriting ?? false;
  const modeWriting = writesByKey[modeKey]?.isWriting ?? false;

  const enabledChannels = readings.channels.filter((c) => c.enabled);
  const mask = readings.channelEnableMask;
  const controlsDisabled = !canControl || unavailable || mask === null;

  const handleChannelToggle = (channel: number, enable: boolean) => {
    if (mask === null) return;
    const verb = enable ? 'Enable' : 'Disable';
    if (!window.confirm(`${verb} CH${channel}?`)) return;
    const bit = 1 << (channel - 1);
    const nextMask = enable ? mask | bit : mask & ~bit & 0xffff;
    dispatch(writeRegisterAsync({ key: channelKey, clientId, slaveId, address: startAddress + offsets.channelEnable, value: nextMask }));
    dispatch(
      recordAuditEventAsync({
        eventType: 'DEVICE2241B_CHANNEL_CHANGE',
        deviceId,
        fieldName: `CH${channel}`,
        oldValue: enable ? 'Disabled' : 'Enabled',
        newValue: enable ? 'Enabled' : 'Disabled',
        description: `CH${channel} ${enable ? 'enabled' : 'disabled'}`,
      })
    );
  };

  // Same as the IRTCC OTI/WTI Max reset: write 0 to the channel's Temp MAX
  // register, after a confirmation, and record it in the Audit Log.
  const maxResetKey = (channel: number) => `${trId}:${deviceId}:2241b-ch${channel}-max-reset`;
  const handleMaxReset = (channel: number) => {
    if (!window.confirm(`Are you sure you want to Reset CH${channel} Max Temperature?`)) return;
    dispatch(
      writeRegisterAsync({
        key: maxResetKey(channel),
        clientId,
        slaveId,
        address: startAddress + channelOffsets(offsets, channel).temperatureMax,
        value: 0,
      })
    );
    dispatch(recordAuditEventAsync({ eventType: 'MAX_TEMP_RESET', deviceId, description: `CH${channel} max temperature reset` }));
  };

  const handleModeChange = (auto: boolean) => {
    if (readings.autoMode === auto) return;
    if (!window.confirm(`Switch to ${auto ? 'Auto' : 'Manual'} mode?`)) return;
    dispatch(writeRegisterAsync({ key: modeKey, clientId, slaveId, address: startAddress + offsets.autoManual, value: auto ? 1 : 0 }));
    dispatch(
      recordAuditEventAsync({
        eventType: 'DEVICE2241B_SETPOINT_CHANGE',
        deviceId,
        fieldName: 'Auto / Manual',
        oldValue: readings.autoMode === null ? undefined : readings.autoMode ? 'Auto' : 'Manual',
        newValue: auto ? 'Auto' : 'Manual',
        description: `Mode changed to ${auto ? 'Auto' : 'Manual'}`,
      })
    );
  };

  const handleSetpointWrite = (key: Device2241BSetpointKey, label: string, unit: string, value: number) => {
    dispatch(
      writeRegisterAsync({
        key: `${trId}:${deviceId}:2241b-${key}`,
        clientId,
        slaveId,
        address: startAddress + offsets[key],
        value: Math.round(value),
      })
    );
    dispatch(
      recordAuditEventAsync({
        eventType: 'DEVICE2241B_SETPOINT_CHANGE',
        deviceId,
        fieldName: label,
        oldValue: readings[key]?.toString(),
        newValue: String(Math.round(value)),
        description: `${label} changed to ${Math.round(value)} ${unit}`,
      })
    );
  };

  return (
    <div className="space-y-5">
      {/* Channel temperatures - enabled channels only */}
      <section className="animate-panel-enter stagger-1">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-500">Channel Temperatures</p>
          <span className="text-xs text-surface-500">
            {mask === null ? '—' : `${enabledChannels.length} of ${DEVICE_2241B_CHANNEL_COUNT} channels enabled`}
          </span>
        </div>
        {enabledChannels.length === 0 ? (
          <div className="px-4 py-6 rounded-lg bg-surface-0 border border-surface-200 text-sm text-surface-500 text-center">
            {unavailable || mask === null ? 'No readings yet.' : 'No channels enabled - tick a channel below to start monitoring it.'}
          </div>
        ) : (
          // Same pairing as the IRTCC OTI/WTI row: each channel's gauge
          // followed by its Max tile with a Reset button.
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-3">
            {enabledChannels.flatMap((ch) => [
              <TemperatureGauge
                key={`ch${ch.channel}-temp`}
                label={`CH${ch.channel} Temperature`}
                value={unavailable ? null : ch.temperature}
                unit="°C"
                min={0}
                max={150}
                unavailable={unavailable}
                tone={ch.channel % 2 === 1 ? 'blue' : 'purple'}
                compact
              />,
              <ReadingTile
                key={`ch${ch.channel}-max`}
                label={`CH${ch.channel} Max`}
                value={unavailable ? null : ch.temperatureMax}
                unit="°C"
                unavailable={unavailable}
                showFill
                onReset={() => handleMaxReset(ch.channel)}
                resetDisabled={!canControl || !isConnected || unavailable}
                resetting={writesByKey[maxResetKey(ch.channel)]?.isWriting ?? false}
                compact
              />,
            ])}
          </div>
        )}
        {enabledChannels.length > 0 && !unavailable && (
          <p className="mt-2 text-xs text-surface-500" title="Raw Status Register value per channel">
            <span className="font-semibold">Status register:</span>{' '}
            {enabledChannels.map((ch) => (
              <span key={ch.channel} className="mr-3 font-mono">
                CH{ch.channel} = {ch.status ?? '—'}
              </span>
            ))}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-panel-enter stagger-2">
        <div className="space-y-5">
          {/* Channel Enable / Disable */}
          <section className="bg-surface-0 rounded-lg border border-surface-200 px-4 py-3 card-hover">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-500">Channel Enable / Disable</p>
              {channelWriting && <span className="text-xs text-surface-500">Saving…</span>}
            </div>
            <div className="mt-3 grid grid-cols-4 sm:grid-cols-8 gap-2">
              {readings.channels.map((ch) => (
                <label
                  key={ch.channel}
                  className={`flex flex-col items-center gap-1 py-1.5 rounded-md border text-xs font-semibold cursor-pointer ${
                    ch.enabled ? 'border-primary/40 bg-primary/5 text-primary' : 'border-surface-200 text-surface-500'
                  } ${controlsDisabled || channelWriting ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={ch.enabled === true}
                    disabled={controlsDisabled || channelWriting}
                    onChange={(e) => handleChannelToggle(ch.channel, e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  CH{ch.channel}
                </label>
              ))}
            </div>
            {!canControl && <p className="mt-2 text-[11px] text-surface-400">You need Dashboard write permission to change channels.</p>}
          </section>

          {/* Mode */}
          <section className="bg-surface-0 rounded-lg border border-surface-200 px-4 py-1 card-hover">
            <div className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm text-surface-600">Mode</span>
              <div className="flex rounded-md border border-surface-300 overflow-hidden" role="group" aria-label="Auto or Manual mode">
                {[true, false].map((auto) => {
                  const active = readings.autoMode === auto && !unavailable;
                  return (
                    <button
                      key={String(auto)}
                      onClick={() => handleModeChange(auto)}
                      disabled={!canControl || unavailable || modeWriting}
                      aria-pressed={active}
                      className={`px-3 py-1 text-xs font-semibold transition disabled:opacity-60 ${
                        active ? 'bg-primary text-white' : 'bg-surface-0 text-surface-600 hover:bg-surface-50'
                      }`}
                    >
                      {auto ? 'Auto' : 'Manual'}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Setpoints */}
        <section className="bg-surface-0 rounded-lg border border-surface-200 px-4 py-1 card-hover">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-500 pt-2 pb-1">Settings</p>
          <fieldset disabled={!canControl} className="min-w-0">
            {DEVICE_2241B_SETPOINT_FIELDS.map((field) => (
              <SetpointRow
                key={field.key}
                label={field.label}
                unit={field.unit}
                min={field.min}
                max={field.max}
                currentValue={readings[field.key]}
                unavailable={unavailable}
                isWriting={writesByKey[`${trId}:${deviceId}:2241b-${field.key}`]?.isWriting ?? false}
                onSubmit={(value) => handleSetpointWrite(field.key, field.label, field.unit, value)}
              />
            ))}
          </fieldset>
        </section>
      </div>
    </div>
  );
}

import type { SubDevice } from '../../../domain/entities/ConnectionSettings';
import type { DashboardReadings, TransformerRegisterConfig } from '../../../domain/entities/TransformerRegisterMap';
import { AnnunciationPanel } from './AnnunciationPanel';
import { useCanWrite } from '../../../shared/hooks/usePermissions';

interface DevicePanelSettingsDrawerProps {
  trId: string;
  clientId: number;
  device: SubDevice;
  readings: DashboardReadings;
  unavailable?: boolean;
  onClose: () => void;
}

// Annunciation panel docked to the right of DevicePanel's readings (beside
// them, never over them - below them on narrow screens). Open by default and
// toggled from the bell icon on DevicePanel; when closed the readings take
// the full width.
export function DevicePanelSettingsDrawer({
  trId,
  clientId,
  device,
  readings,
  unavailable,
  onClose,
}: DevicePanelSettingsDrawerProps) {
  // Acknowledge / mute are commands to the device - Dashboard write only.
  const canControl = useCanWrite('Dashboard');
  // This drawer is only rendered from DevicePanel's IRTCC branch (2243 has
  // no annunciation section), so registerConfig is always
  // TransformerRegisterConfig at runtime here - cast since SubDevice's
  // deviceType/registerConfig aren't a true TS discriminated union.
  const irtccConfig = device.registerConfig as TransformerRegisterConfig;

  return (
    <aside
      aria-label={`${device.name} annunciation`}
      className="w-full lg:w-96 shrink-0 lg:sticky lg:top-0 bg-surface-0 rounded-lg border border-surface-200 flex flex-col animate-panel-enter"
    >
      <div className="flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-surface-200">
          <div>
            <p className="text-sm font-semibold text-surface-900">Annunciation</p>
            <p className="text-xs text-surface-500 mt-0.5">{device.name}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close annunciation"
            className="w-8 h-8 flex items-center justify-center rounded-full text-surface-500 hover:bg-surface-100 hover:text-surface-700 transition"
          >
            ✕
          </button>
        </div>

        <div className="px-5 py-4">
          <fieldset disabled={!canControl} className="min-w-0">
          <AnnunciationPanel
            trId={trId}
            deviceId={device.id}
            deviceName={device.name}
            clientId={clientId}
            slaveId={device.slaveId}
            startAddress={irtccConfig.startAddress}
            offsets={irtccConfig.offsets}
            active={readings.annunciation}
            acknowledged={readings.annunciationAck}
            ackWords={readings.annAckWords}
            hooterActive={readings.hooterActive}
            muteVisible={readings.muteVisible}
            unavailable={unavailable}
          />
          </fieldset>
        </div>
      </div>
    </aside>
  );
}

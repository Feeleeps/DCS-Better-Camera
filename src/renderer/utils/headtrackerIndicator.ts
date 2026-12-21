import { getPresetInternalViewType } from '../../shared/defaults';
import {
  CameraPreset,
  DcsTelemetry,
  HeadtrackerSettings,
  HeadtrackerStatus,
} from '../../shared/types';

export type HeadtrackerIndicatorState = 'active' | 'paused' | 'off';

export interface HeadtrackerIndicator {
  state: HeadtrackerIndicatorState;
  label: string;
  compactLabel: string;
  tooltip: string;
  pillClass: string;
  dotClass: string;
}

export function getHeadtrackerIndicator(
  headtracker: HeadtrackerSettings,
  htStatus: HeadtrackerStatus,
  telemetry: DcsTelemetry,
  activePreset: CameraPreset | null
): HeadtrackerIndicator {
  if (telemetry.headtrackerHandoff) {
    return {
      state: 'paused',
      label: 'TrackIR Paused',
      compactLabel: 'Paused',
      tooltip:
        'TrackIR / head tracking paused (Better Camera handed off to DCS). Click to resume.',
      pillClass:
        'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/20',
      dotClass: 'bg-amber-400',
    };
  }

  if (headtracker.enabled && htStatus.receiving) {
    let autoPauseReason: string | null = null;
    if (telemetry.connected) {
      if (!telemetry.overrideActive) {
        autoPauseReason = 'a native DCS view';
      } else if (telemetry.activeMode === 'external') {
        autoPauseReason = 'an external view';
      } else if (
        activePreset &&
        activePreset.mode === 'internal' &&
        getPresetInternalViewType(activePreset) === 'instrument'
      ) {
        autoPauseReason = 'a Fixed panel view';
      }
    }

    if (autoPauseReason) {
      return {
        state: 'paused',
        label: 'TrackIR Paused',
        compactLabel: 'Paused',
        tooltip: `Head tracking is automatically paused on ${autoPauseReason}. Click to toggle manual pause/hand-off.`,
        pillClass:
          'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/20',
        dotClass: 'bg-amber-400',
      };
    }

    return {
      state: 'active',
      label: 'TrackIR Active',
      compactLabel: 'TrackIR',
      tooltip: `OpenTrack UDP active on port ${htStatus.port}. Click to pause/hand off.`,
      pillClass:
        'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/20',
      dotClass: 'bg-emerald-400',
    };
  }

  let offReason = 'Head tracking is turned off in Settings.';
  if (headtracker.enabled) {
    offReason = htStatus.error
      ? `OpenTrack UDP error: ${htStatus.error}`
      : `Not receiving OpenTrack UDP data on port ${htStatus.port}.`;
  }

  return {
    state: 'off',
    label: 'TrackIR Off',
    compactLabel: 'Off',
    tooltip: `${offReason} Click to toggle DCS TrackIR hand-off.`,
    pillClass:
      'bg-[#E5484D]/15 text-red-300 border-[#E5484D]/35 hover:bg-[#E5484D]/20',
    dotClass: 'bg-[#E5484D]',
  };
}

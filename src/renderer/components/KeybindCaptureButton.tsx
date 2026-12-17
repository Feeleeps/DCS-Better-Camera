import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { InputBinding, RecordingTarget } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

interface Props {
  binding: InputBinding | null;
  target: RecordingTarget;
  conflictLabel?: string;
  dcsClashLabel?: string;
  onClear: () => void;
}

export const KeybindCaptureButton: React.FC<Props> = ({
  binding,
  target,
  conflictLabel,
  dcsClashLabel,
  onClear,
}) => {
  const { recordingTarget, startRecording, cancelRecording } = useAppStore();

  const isRecording =
    recordingTarget !== null &&
    recordingTarget.kind === target.kind &&
    (target.kind === 'action'
      ? recordingTarget.kind === 'action' && recordingTarget.action === target.action
      : recordingTarget.kind === 'preset' &&
        recordingTarget.presetId === target.presetId);

  const hasWarning = Boolean(conflictLabel || dcsClashLabel);

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.blur();
          if (isRecording) {
            cancelRecording();
          } else {
            startRecording(target);
          }
        }}
        onKeyDown={(e) => {
          if (isRecording) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className={`px-3 py-1 rounded-[6px] text-xs font-mono-tabular transition-colors duration-150 cursor-pointer border min-w-32 text-center ${
          isRecording
            ? 'bg-sky-500/15 text-sky-300 border-sky-400/70'
            : hasWarning && binding
              ? 'bg-amber-500/10 text-amber-200 border-amber-500/40 hover:border-amber-400/60'
              : binding
                ? 'bg-[#232325] text-[#EDEDED] border-[#EDEDED]/[0.12] hover:border-[#EDEDED]/[0.24]'
                : 'bg-[#141415] text-[#85858B] border-[#EDEDED]/[0.08] hover:text-[#A1A1A6] hover:border-[#EDEDED]/[0.16]'
        }`}
      >
        {isRecording ? 'Press input (Esc)' : binding ? binding.display : 'Unbound'}
      </button>

      {binding && !isRecording && (
        <button
          onClick={onClear}
          title="Clear binding"
          className="p-1 rounded-[6px] text-[#85858B] hover:text-[#E5484D] hover:bg-[#E5484D]/10 transition-colors duration-150 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      )}

      {conflictLabel && (
        <span
          title={`App conflict with: ${conflictLabel}`}
          className="text-amber-400 flex items-center"
        >
          <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.5} />
        </span>
      )}

      {dcsClashLabel && (
        <span
          title={`Clashes with DCS binding: ${dcsClashLabel}`}
          className="px-2 py-0.5 rounded-[6px] bg-amber-500/10 border border-amber-500/30 text-[11px] font-medium text-amber-300 flex items-center gap-1 whitespace-nowrap"
        >
          <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.5} />
          DCS: {dcsClashLabel}
        </span>
      )}
    </div>
  );
};

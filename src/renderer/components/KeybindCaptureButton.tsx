import React from 'react';
import { AlertTriangle, Plus, X } from 'lucide-react';
import { InputBinding, RecordingTarget } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

interface Props {
  bindings: InputBinding[];
  target: RecordingTarget;
  conflictLabel?: string;
  dcsClashLabel?: string;
  onRemoveSlot: (slotIndex: number) => void;
}

export const KeybindCaptureButton: React.FC<Props> = ({
  bindings,
  target,
  conflictLabel,
  dcsClashLabel,
  onRemoveSlot,
}) => {
  const { recordingTarget, startRecording, cancelRecording } = useAppStore();

  const matchesBaseTarget =
    recordingTarget !== null &&
    recordingTarget.kind === target.kind &&
    (target.kind === 'action'
      ? recordingTarget.kind === 'action' && recordingTarget.action === target.action
      : recordingTarget.kind === 'preset' &&
        recordingTarget.presetId === target.presetId);

  const recordingSlot = matchesBaseTarget ? (recordingTarget?.slotIndex ?? 0) : null;
  const isAddingExtra =
    recordingSlot !== null && recordingSlot >= bindings.length && bindings.length > 0;

  const hasWarning = Boolean(conflictLabel || dcsClashLabel);

  const renderSlotButton = (binding: InputBinding | null, slotIndex: number) => {
    const isRecordingSlot = recordingSlot === slotIndex;
    return (
      <div key={`${slotIndex}-${binding?.display ?? 'empty'}`} className="flex items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            if (isRecordingSlot) {
              cancelRecording();
            } else {
              startRecording({ ...target, slotIndex });
            }
          }}
          onKeyDown={(e) => {
            if (isRecordingSlot) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          className={`px-3 py-1 rounded-[6px] text-xs font-mono-tabular transition-colors duration-150 cursor-pointer border min-w-28 text-center ${
            isRecordingSlot
              ? 'bg-sky-500/15 text-sky-300 border-sky-400/70'
              : hasWarning && binding
                ? 'bg-amber-500/10 text-amber-200 border-amber-500/40 hover:border-amber-400/60'
                : binding
                  ? 'bg-[#232325] text-[#EDEDED] border-[#EDEDED]/[0.12] hover:border-[#EDEDED]/[0.24]'
                  : 'bg-[#141415] text-[#85858B] border-[#EDEDED]/[0.08] hover:text-[#A1A1A6] hover:border-[#EDEDED]/[0.16]'
          }`}
        >
          {isRecordingSlot ? 'Press input (Esc)' : binding ? binding.display : 'Unbound'}
        </button>

        {binding && !isRecordingSlot && (
          <button
            type="button"
            onClick={() => onRemoveSlot(slotIndex)}
            title="Remove binding"
            className="p-1 rounded-[6px] text-[#85858B] hover:text-[#E5484D] hover:bg-[#E5484D]/10 transition-colors duration-150 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {bindings.length === 0
        ? renderSlotButton(null, 0)
        : bindings.map((b, idx) => renderSlotButton(b, idx))}

      {isAddingExtra && renderSlotButton(null, bindings.length)}

      {bindings.length > 0 && !isAddingExtra && (
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            startRecording({ ...target, slotIndex: bindings.length });
          }}
          title="Add another keybind for this action"
          className="p-1 rounded-[6px] text-[#85858B] hover:text-[#EDEDED] hover:bg-[#232325] border border-dashed border-[#EDEDED]/[0.12] hover:border-[#EDEDED]/[0.28] transition-colors duration-150 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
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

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
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => (isRecording ? cancelRecording() : startRecording(target))}
        className={`px-2.5 py-1 rounded-md text-xs font-mono-tabular transition-all cursor-pointer border min-w-[130px] text-center ${
          isRecording
            ? 'bg-sky-500/20 text-sky-300 border-sky-400 animate-pulse'
            : hasWarning && binding
              ? 'bg-amber-500/10 text-amber-200 border-amber-500/50 hover:border-amber-400'
              : binding
                ? 'bg-slate-900 text-slate-200 border-slate-700 hover:border-sky-500/60'
                : 'bg-slate-900/50 text-slate-500 border-slate-800 hover:text-slate-300 hover:border-slate-700'
        }`}
      >
        {isRecording ? 'Press input... (Esc)' : binding ? binding.display : 'Unbound'}
      </button>

      {binding && !isRecording && (
        <button
          onClick={onClear}
          title="Clear binding"
          className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {conflictLabel && (
        <span
          title={`App conflict with: ${conflictLabel}`}
          className="text-amber-400 flex items-center"
        >
          <AlertTriangle className="w-3.5 h-3.5" />
        </span>
      )}

      {dcsClashLabel && (
        <span
          title={`Clashes with DCS binding: ${dcsClashLabel}`}
          className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-medium text-amber-300 flex items-center gap-1 whitespace-nowrap"
        >
          <AlertTriangle className="w-3 h-3 shrink-0" />
          DCS: {dcsClashLabel}
        </span>
      )}
    </div>
  );
};

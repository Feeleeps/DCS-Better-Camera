import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { DcsKeyClash } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';

interface Props {
  clashes: DcsKeyClash[];
}

export const DcsClashBanner: React.FC<Props> = ({ clashes }) => {
  const { activeAircraftId, settings, updateSettings } = useAppStore();
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (clashes.length === 0) return null;

  const handleRefresh = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setRefreshing(true);
    try {
      await window.dcsCam.refreshState();
    } finally {
      setTimeout(() => setRefreshing(false), 250);
    }
  };

  return (
    <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl overflow-hidden text-xs">
      <div
        onClick={() => setExpanded((v) => !v)}
        className="px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-amber-500/10 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="font-semibold text-amber-200 truncate">
            {clashes.length} DCS keybind clash{clashes.length > 1 ? 'es' : ''}
          </span>
          <span className="text-[11px] text-amber-300/75 truncate">
            ({activeAircraftId})
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!settings.suppressBoundKeys && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                updateSettings({ suppressBoundKeys: true });
              }}
              className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[11px] font-medium text-amber-200 cursor-pointer"
            >
              Block Keys in DCS
            </button>
          )}
          <button
            onClick={handleRefresh}
            title="Re-scan DCS input files"
            className="p-1 rounded hover:bg-amber-500/20 text-amber-300 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <span className="flex items-center gap-0.5 text-[11px] text-amber-300">
            {expanded ? 'Hide' : 'Details'}
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </span>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-amber-500/20 bg-[#0D121C]/60 px-3 py-2 space-y-1.5">
          {clashes.map((c) => (
            <div
              key={`${c.targetKind}:${c.targetId}`}
              className="flex items-center justify-between gap-3 py-0.5 text-[11px]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-amber-500/40 font-mono-tabular text-amber-200 shrink-0">
                  {c.bindingDisplay}
                </kbd>
                <span className="text-slate-200 font-medium truncate">
                  {c.targetLabel}
                </span>
              </div>
              <span className="text-amber-300/90 truncate shrink-0 max-w-[50%]">
                DCS: {c.dcsActions.join(' / ')}
              </span>
            </div>
          ))}
          <div className="pt-1 border-t border-amber-500/15 text-[11px] text-slate-400">
            {settings.suppressBoundKeys
              ? 'Suppress Bound Keys is ON (DCS will not receive these keys), or unbind them in DCS Controls and click Refresh.'
              : 'Enable "Block Keys in DCS", unbind them in DCS Controls (then click Refresh), or use Setup → Re-apply Unbinds.'}
          </div>
        </div>
      )}
    </div>
  );
};

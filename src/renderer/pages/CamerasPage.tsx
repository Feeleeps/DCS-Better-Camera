import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  GripVertical,
  Keyboard,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Sliders,
  Sparkles,
  Timer,
  Trash2,
  Upload,
} from 'lucide-react';
import { DCS_NATIVE_VIEWS, getPresetInternalViewType } from '../../shared/defaults';
import {
  CameraMode,
  CameraPose,
  CameraPreset,
  EasingType,
  ExternalAttachMode,
  InternalViewType,
} from '../../shared/types';
import { findBindingConflicts } from '../../shared/inputMatcher';
import {
  describeAxisPose,
  describeScale,
  describeTransitionMs,
  ZOOM_LABELS,
} from '../utils/metricFormat';
import { useAppStore } from '../store/useAppStore';
import { CameraSchematicSvg } from '../components/CameraSchematicSvg';
import { DcsClashBanner } from '../components/DcsClashBanner';
import { KeybindCaptureButton } from '../components/KeybindCaptureButton';
import { ShareProfileModal } from '../components/ShareProfileModal';

const ATTACH_DESCRIPTIONS: Record<ExternalAttachMode, string> = {
  rigid: 'Locked to airframe pitch, bank & heading',
  horizon: 'Follows heading while staying level',
  orbit: 'Circles and auto-tracks the aircraft',
  free: 'Independent world-space drone camera',
};

export const CamerasPage: React.FC = () => {
  const {
    profiles,
    activeAircraftId,
    selectedPresetId,
    keybinds,
    settings,
    telemetry,
    dcsClashes,
    selectPreset,
    activatePreset,
    upsertPreset,
    deletePreset,
    duplicatePreset,
    reorderPresets,
    importStarterPresets,
    importSnapViews,
    captureAsNewPreset,
    updatePresetFromCurrent,
    streamLivePose,
    activateDcsView,
    resetCamera,
  } = useAppStore();

  const [filterMode, setFilterMode] = useState<'all' | CameraMode>('all');
  const [search, setSearch] = useState('');
  const [dragState, setDragState] = useState<{
    id: string;
    mode: CameraMode;
    orderedIds: string[];
    initialIds: string[];
  } | null>(null);
  const lastSwapAtRef = useRef(0);
  const dragCommittedRef = useRef(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [shareModal, setShareModal] = useState<'export' | 'import' | null>(null);
  const [snapToast, setSnapToast] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // Collapsible inspector submenus
  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dcs-cam-inspector-collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [showFineTune, setShowFineTune] = useState(false);
  const [showTransitionOpts, setShowTransitionOpts] = useState(false);

  const toggleInspectorCollapsed = (next?: boolean) => {
    setInspectorCollapsed((prev) => {
      const val = typeof next === 'boolean' ? next : !prev;
      try {
        localStorage.setItem('dcs-cam-inspector-collapsed', String(val));
      } catch {
        // Ignore storage errors
      }
      return val;
    });
  };

  const profile = profiles[activeAircraftId];
  const presets = useMemo(() => profile?.presets ?? [], [profile]);

  const conflicts = useMemo(
    () => findBindingConflicts(keybinds, presets),
    [keybinds, presets]
  );

  const conflictMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conflicts) {
      for (const t of c.targets) {
        if (t.kind === 'preset') {
          const others = c.targets
            .filter((o) => o.id !== t.id)
            .map((o) => o.label)
            .join(', ');
          map.set(t.id, others);
        }
      }
    }
    return map;
  }, [conflicts]);

  const dcsClashMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of dcsClashes) {
      if (c.targetKind === 'preset') {
        map.set(c.targetId, c.dcsActions.join(', '));
      }
    }
    return map;
  }, [dcsClashes]);

  const presetClashes = useMemo(
    () => dcsClashes.filter((c) => c.targetKind === 'preset'),
    [dcsClashes]
  );

  const filteredPresets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return presets.filter((p) => {
      if (filterMode !== 'all' && p.mode !== filterMode) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [presets, filterMode, search]);

  const sortPresetsWithDrag = (list: CameraPreset[], mode: CameraMode): CameraPreset[] => {
    const sorted = list.filter((p) => p.mode === mode).sort((a, b) => a.order - b.order);
    if (!dragState || dragState.mode !== mode) return sorted;
    const rank = new Map(dragState.orderedIds.map((id, idx) => [id, idx]));
    return [...sorted].sort((a, b) => (rank.get(a.id) ?? a.order) - (rank.get(b.id) ?? b.order));
  };

  const internalPresets = useMemo(
    () => sortPresetsWithDrag(filteredPresets, 'internal'),
    [filteredPresets, dragState]
  );

  const externalPresets = useMemo(
    () => sortPresetsWithDrag(filteredPresets, 'external'),
    [filteredPresets, dragState]
  );

  const selectedPreset =
    presets.find((p) => p.id === selectedPresetId) ?? presets[0] ?? null;

  const updateSelected = (patch: Partial<CameraPreset>) => {
    if (!selectedPreset) return;
    upsertPreset({ ...selectedPreset, ...patch });
  };

  const updatePoseField = (field: keyof CameraPose, value: number) => {
    if (!selectedPreset) return;
    const nextPose = { ...selectedPreset.pose, [field]: value };
    upsertPreset({ ...selectedPreset, pose: nextPose });
    streamLivePose(
      selectedPreset.mode,
      selectedPreset.attachMode,
      nextPose,
      selectedPreset.mode === 'internal'
        ? getPresetInternalViewType(selectedPreset)
        : undefined
    );
  };

  const startCardDrag = (e: React.DragEvent, preset: CameraPreset) => {
    const initialIds = presets
      .filter((p) => p.mode === preset.mode)
      .sort((a, b) => a.order - b.order)
      .map((p) => p.id);
    dragCommittedRef.current = false;
    lastSwapAtRef.current = 0;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', preset.id);
    setDragState({
      id: preset.id,
      mode: preset.mode,
      orderedIds: initialIds,
      initialIds,
    });
  };

  const hoverCardDuringDrag = (e: React.DragEvent, target: CameraPreset) => {
    e.preventDefault();
    if (!dragState || dragState.mode !== target.mode || dragState.id === target.id) {
      return;
    }
    const now = performance.now();
    if (now - lastSwapAtRef.current < 55) return;

    const fromIdx = dragState.orderedIds.indexOf(dragState.id);
    const toIdx = dragState.orderedIds.indexOf(target.id);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;

    const nextIds = [...dragState.orderedIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    lastSwapAtRef.current = now;
    setDragState((prev) => (prev ? { ...prev, orderedIds: nextIds } : null));
  };

  const commitCardDrag = () => {
    if (!dragState || dragCommittedRef.current) {
      setDragState(null);
      return;
    }
    dragCommittedRef.current = true;
    const { mode, orderedIds, initialIds } = dragState;
    setDragState(null);
    const changed = orderedIds.some((id, idx) => id !== initialIds[idx]);
    if (changed) {
      reorderPresets(mode, orderedIds);
    }
  };

  const handleImportSnapViews = async () => {
    const res = await importSnapViews();
    const msg =
      res.importedCount > 0
        ? `Imported ${res.importedCount} snap views for ${activeAircraftId}`
        : `No SnapViews found for ${activeAircraftId} in SnapViews.lua`;
    setSnapToast(msg);
    setTimeout(() => setSnapToast(null), 3500);
  };

  const commitRename = (preset: CameraPreset) => {
    const trimmed = editingName.trim();
    setEditingId(null);
    if (trimmed && trimmed !== preset.name) {
      upsertPreset({ ...preset, name: trimmed });
    }
  };

  const renderPresetCard = (preset: CameraPreset) => {
    const isSelected = selectedPreset?.id === preset.id;
    const isLive = telemetry.activePresetId === preset.id;
    const isInternal = preset.mode === 'internal';
    const isDragging = dragState?.id === preset.id;
    const isEditing = editingId === preset.id;

    return (
      <div
        key={preset.id}
        draggable={!isEditing}
        onDragStart={(e) => {
          if (isEditing) {
            e.preventDefault();
            return;
          }
          startCardDrag(e, preset);
        }}
        onDragOver={(e) => hoverCardDuringDrag(e, preset)}
        onDrop={(e) => {
          e.preventDefault();
          commitCardDrag();
        }}
        onDragEnd={commitCardDrag}
        onClick={() => {
          if (!isEditing) activatePreset(preset.id);
        }}
        className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-all duration-150 cursor-pointer ${
          isDragging
            ? isInternal
              ? 'opacity-45 border-dashed border-sky-400/70 bg-sky-500/10 scale-[0.98]'
              : 'opacity-45 border-dashed border-amber-400/70 bg-amber-500/10 scale-[0.98]'
            : isSelected
              ? isInternal
                ? 'bg-sky-500/10 border-sky-500/50'
                : 'bg-amber-500/10 border-amber-500/50'
              : 'bg-[#121826] border-slate-800/80 hover:border-slate-700 hover:bg-[#161E2E]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <GripVertical className="w-3.5 h-3.5 text-slate-700 group-hover:text-slate-400 shrink-0 cursor-grab" />
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isLive
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                : isInternal
                  ? 'bg-sky-400/60'
                  : 'bg-amber-400/60'
            }`}
          />
          {isEditing ? (
            <input
              type="text"
              autoFocus
              value={editingName}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => setEditingName(e.target.value)}
              onBlur={() => commitRename(preset)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRename(preset);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingId(null);
                }
              }}
              className="flex-1 min-w-0 bg-slate-900 border border-sky-500/70 rounded px-1.5 py-0.5 text-sm font-medium text-slate-100 focus:outline-none"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingId(preset.id);
                setEditingName(preset.name);
              }}
              title="Double-click to rename"
              className="text-sm font-medium text-slate-100 truncate cursor-text"
            >
              {preset.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isInternal ? (
            <span
              className={`text-[10px] font-medium uppercase px-1.5 py-0.5 rounded group-hover:hidden ${
                getPresetInternalViewType(preset) === 'instrument'
                  ? 'bg-indigo-500/15 text-indigo-300/90'
                  : 'bg-sky-500/10 text-sky-300/85'
              }`}
            >
              {getPresetInternalViewType(preset) === 'instrument' ? 'Mounted' : 'Pilot'}
            </span>
          ) : (
            <span className="text-[10px] font-medium uppercase px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300/90 group-hover:hidden">
              {preset.attachMode}
            </span>
          )}
          {preset.binding && (
            <span
              title={
                dcsClashMap.has(preset.id)
                  ? `Clashes with DCS: ${dcsClashMap.get(preset.id)}`
                  : undefined
              }
              className={`px-2 py-0.5 rounded border text-[11px] font-mono-tabular flex items-center gap-1 ${
                dcsClashMap.has(preset.id)
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                  : 'bg-slate-900 border-slate-700/80 text-slate-300'
              }`}
            >
              {dcsClashMap.has(preset.id) && (
                <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
              )}
              {preset.binding.display}
            </span>
          )}

          <div className="hidden group-hover:flex items-center gap-0.5">
            <button
              onClick={(e) => {
                e.stopPropagation();
                deletePreset(preset.id);
              }}
              title="Delete view"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  const internalPosMax = selectedPreset
    ? Math.max(
        1.5,
        Math.ceil(
          Math.max(
            Math.abs(selectedPreset.pose.x),
            Math.abs(selectedPreset.pose.y),
            Math.abs(selectedPreset.pose.z)
          ) + 1
        )
      )
    : 1.5;

  const rangeLimits =
    selectedPreset?.mode === 'internal'
      ? { pos: internalPosMax, step: internalPosMax > 2 ? 0.1 : 0.01 }
      : { pos: 60, step: 0.25 };

  return (
    <div className="flex-1 flex min-h-0">
      {/* Left / Center: Pinned Toolbar + 2-Column Side-by-Side Preset Library */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Always-Visible Pinned Top Bar */}
        <div className="shrink-0 p-4 pb-3 border-b border-slate-800/70 space-y-3 bg-[#0B0F17]">
          <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-[#121826] border border-slate-800 rounded-lg p-0.5">
              {(['all', 'internal', 'external'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setFilterMode(m)}
                  className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                    filterMode === m
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="bg-[#121826] border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500/60 w-40"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 relative">
            <button
              onClick={() =>
                captureAsNewPreset(telemetry.activeMode, telemetry.attachMode)
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Capture View
            </button>

            <button
              onClick={() =>
                upsertPreset({
                  id: `preset-${Date.now()}`,
                  name: 'New View',
                  mode: filterMode === 'external' ? 'external' : 'internal',
                  ...(filterMode !== 'external' ? { internalViewType: 'pilot' as const } : {}),
                  attachMode: 'rigid',
                  pose:
                    filterMode === 'external'
                      ? { x: -12, y: 3, z: 0, yaw: 0, pitch: -8, roll: 0, fov: 65 }
                      : { x: 0, y: 0, z: 0, yaw: 0, pitch: -8, roll: 0, fov: 75 },
                  transitionDurationMs: settings.defaultTransitionMs,
                  easing: settings.defaultEasing,
                  releaseToHeadtracker: false,
                  includeInCycle: true,
                  binding: null,
                  order: presets.length,
                })
              }
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#121826] hover:bg-slate-800 border border-slate-800 text-xs text-slate-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>

            <button
              onClick={handleImportSnapViews}
              title="Import saved DCS SnapViews.lua presets for this aircraft"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#121826] hover:bg-slate-800 border border-slate-800 text-xs text-sky-300 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Snap Views
            </button>

            <button
              onClick={() => setShareModal('export')}
              title="Share or import camera view profiles"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#121826] hover:bg-slate-800 border border-slate-800 text-xs text-emerald-300 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share / Import
            </button>

            <button
              onClick={resetCamera}
              title="Reset Camera to Preset"
              className="p-1.5 rounded-lg bg-[#121826] hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {/* Submenu for Profile actions */}
            <div className="relative">
              <button
                onClick={() => setProfileMenuOpen((v) => !v)}
                title="Profile Actions"
                className="p-1.5 rounded-lg bg-[#121826] hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>

              {profileMenuOpen && (
                <div
                  onMouseLeave={() => setProfileMenuOpen(false)}
                  className="absolute right-0 top-9 w-48 bg-[#121826] border border-slate-700 rounded-xl shadow-2xl py-1 z-30 text-xs"
                >
                  <button
                    onClick={() => {
                      importStarterPresets();
                      setProfileMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    Add Starter Presets
                  </button>
                  <button
                    onClick={() => {
                      setShareModal('import');
                      setProfileMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-sky-400" />
                    Import Profile...
                  </button>
                  <button
                    onClick={() => {
                      setShareModal('export');
                      setProfileMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-slate-200 hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    Share / Export Profile...
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Native DCS Views (F3, F5-F10) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 pr-1">
            DCS Views
          </span>
          {DCS_NATIVE_VIEWS.map((v) => {
            const isActive =
              !telemetry.overrideActive && telemetry.nativeView === v.id;
            return (
              <button
                key={v.id}
                onClick={() => activateDcsView(v.id)}
                title={`${v.title} (pauses Better Camera override until you click a preset)`}
                className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-[#121826] text-slate-300 border-slate-800 hover:border-slate-700 hover:text-slate-100'
                }`}
              >
                <span className="font-medium">{v.label}</span>
              </button>
            );
          })}
        </div>

        {/* Status / Toast Banners inside pinned header */}
        {telemetry.connected && telemetry.source === 'dcs' && !telemetry.commandsLoaded && (
          <div className="px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200">
            Restart DCS World once to finish loading cockpit 6DOF commands & Snap View offsets.
          </div>
        )}
        {snapToast && (
          <div className="px-3 py-2 rounded-lg bg-sky-500/15 border border-sky-500/30 text-xs text-sky-200">
            {snapToast}
          </div>
        )}
        <DcsClashBanner clashes={presetClashes} />
        </div>

        {/* Preset Columns */}
        <div
          className={`flex-1 min-h-0 p-4 gap-4 grid ${
            filterMode === 'all' ? 'grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {(filterMode === 'all' || filterMode === 'internal') && (
            <section className="flex flex-col min-h-0 bg-[#0E131F]/60 border border-slate-800/60 rounded-xl p-3">
              <h2 className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-sky-400 mb-2.5 px-1 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                Internal ({internalPresets.length})
              </h2>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  commitCardDrag();
                }}
                className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2"
              >
                {internalPresets.map(renderPresetCard)}
                {internalPresets.length === 0 && (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                    No internal views.
                  </div>
                )}
              </div>
            </section>
          )}

          {(filterMode === 'all' || filterMode === 'external') && (
            <section className="flex flex-col min-h-0 bg-[#0E131F]/60 border border-slate-800/60 rounded-xl p-3">
              <h2 className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-amber-400 mb-2.5 px-1 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                External ({externalPresets.length})
              </h2>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  commitCardDrag();
                }}
                className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2"
              >
                {externalPresets.map(renderPresetCard)}
                {externalPresets.length === 0 && (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                    No external views.
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Right: Collapsible Streamlined Preset Inspector / Icon Rail */}
      {inspectorCollapsed ? (
        <aside className="w-12 shrink-0 border-l border-slate-800/80 bg-[#0F1522] py-3 flex flex-col items-center gap-2">
          <button
            onClick={() => toggleInspectorCollapsed(false)}
            title="Expand View Customizer"
            className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-sky-400 cursor-pointer"
          >
            <PanelRightOpen className="w-4 h-4" />
          </button>

          {selectedPreset && (
            <>
              <div className="w-6 h-px bg-slate-800 my-0.5" />
              <button
                onClick={() => activatePreset(selectedPreset.id)}
                title={`Activate "${selectedPreset.name}"`}
                className="p-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
              </button>
              <button
                onClick={() => updatePresetFromCurrent(selectedPreset)}
                title={`Update "${selectedPreset.name}" from current camera`}
                className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-sky-300 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                onClick={() => duplicatePreset(selectedPreset.id)}
                title={`Duplicate "${selectedPreset.name}"`}
                className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
              </button>

              <div className="w-6 h-px bg-slate-800 my-0.5" />
              <button
                onClick={() => {
                  toggleInspectorCollapsed(false);
                }}
                title="Customize Hotkey & Zoom"
                className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-sky-300 cursor-pointer"
              >
                <Keyboard className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setShowFineTune(true);
                  toggleInspectorCollapsed(false);
                }}
                title="Position & Angles (6DOF)"
                className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-sky-300 cursor-pointer"
              >
                <Sliders className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setShowTransitionOpts(true);
                  toggleInspectorCollapsed(false);
                }}
                title="Transition & Behavior"
                className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-sky-300 cursor-pointer"
              >
                <Timer className="w-4 h-4" />
              </button>
            </>
          )}
        </aside>
      ) : (
        <aside className="w-[340px] shrink-0 border-l border-slate-800/80 bg-[#0F1522] p-4 overflow-y-auto flex flex-col gap-3.5">
          <div className="flex items-center justify-between -mt-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              View Customizer
            </span>
            <button
              onClick={() => toggleInspectorCollapsed(true)}
              title="Minimize sidebar to icon rail"
              className="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>
          {selectedPreset ? (
          <>
            {/* Name + Activate */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={selectedPreset.name}
                onChange={(e) => updateSelected({ name: e.target.value })}
                className="bg-[#121826] border border-slate-800 focus:border-sky-500/60 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-slate-100 focus:outline-none flex-1 min-w-0"
              />
              <button
                onClick={() => activatePreset(selectedPreset.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold cursor-pointer shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                Activate
              </button>
            </div>

            {/* Mode + Attach Mode */}
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1 bg-[#121826] p-1 rounded-lg border border-slate-800">
                {(['internal', 'external'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => updateSelected({ mode: m })}
                    className={`py-1 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer ${
                      selectedPreset.mode === m
                        ? m === 'internal'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {selectedPreset.mode === 'internal' ? (
                <div className="space-y-1">
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'pilot', label: 'Pilot (Effects)' },
                        { id: 'instrument', label: 'Hard Mounted' },
                      ] as { id: InternalViewType; label: string }[]
                    ).map((vt) => {
                      const activeType = getPresetInternalViewType(selectedPreset);
                      const isActive = activeType === vt.id;
                      return (
                        <button
                          key={vt.id}
                          onClick={() => {
                            updateSelected({ internalViewType: vt.id });
                            if (telemetry.activePresetId === selectedPreset.id) {
                              streamLivePose(
                                'internal',
                                selectedPreset.attachMode,
                                selectedPreset.pose,
                                vt.id
                              );
                            }
                          }}
                          className={`py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                            isActive
                              ? vt.id === 'instrument'
                                ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                                : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                              : 'bg-[#121826] text-slate-400 border-slate-800 hover:text-slate-200'
                          }`}
                        >
                          {vt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {getPresetInternalViewType(selectedPreset) === 'instrument'
                      ? 'Hard mounted for switches, panels & instruments (no shake/look-ahead)'
                      : 'Dynamic pilot head look-ahead, G-inertia & touchdown shake'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="grid grid-cols-4 gap-1">
                    {(['rigid', 'horizon', 'orbit', 'free'] as const).map((am) => (
                      <button
                        key={am}
                        onClick={() => updateSelected({ attachMode: am })}
                        className={`py-1 rounded-md text-[11px] font-medium capitalize border cursor-pointer ${
                          selectedPreset.attachMode === am
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-[#121826] text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {am}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {ATTACH_DESCRIPTIONS[selectedPreset.attachMode]}
                  </p>
                </div>
              )}
            </div>

            {/* Primary Controls: Hotkey + FOV + Sync */}
            <div className="bg-[#121826] border border-slate-800/80 rounded-xl p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">View Hotkey</span>
                <KeybindCaptureButton
                  binding={selectedPreset.binding}
                  target={{
                    kind: 'preset',
                    aircraftId: activeAircraftId,
                    presetId: selectedPreset.id,
                  }}
                  conflictLabel={conflictMap.get(selectedPreset.id)}
                  onClear={() => updateSelected({ binding: null })}
                />
              </div>

              <div className="space-y-1 pt-2 border-t border-slate-800/80">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Zoom Level</span>
                  <span className="font-mono-tabular text-slate-200">
                    {settings.showExactMetrics
                      ? `${selectedPreset.pose.fov.toFixed(0)}°`
                      : describeScale(selectedPreset.pose.fov, settings.minFov, settings.maxFov, ZOOM_LABELS)}
                  </span>
                </div>
                <input
                  type="range"
                  min={settings.minFov}
                  max={settings.maxFov}
                  step={0.5}
                  value={selectedPreset.pose.fov}
                  onChange={(e) => updatePoseField('fov', parseFloat(e.target.value))}
                  className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                />
                {!settings.showExactMetrics && (
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>Zoomed In</span>
                    <span>Wide</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => updatePresetFromCurrent(selectedPreset)}
                  title="Overwrite this view with your current camera position and zoom"
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-sky-300 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Update from Camera
                </button>
                <button
                  onClick={() => duplicatePreset(selectedPreset.id)}
                  title="Duplicate View"
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Submenu 1: Fine-Tune Position & Angles */}
            <div className="bg-[#121826] border border-slate-800/80 rounded-xl overflow-hidden">
              <button
                onClick={() => setShowFineTune((v) => !v)}
                className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-medium text-slate-200 hover:bg-slate-800/40 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Sliders className="w-3.5 h-3.5 text-sky-400" />
                  Position & Angles (6DOF)
                </span>
                {showFineTune ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {showFineTune && (
                <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-slate-800/70">
                  <CameraSchematicSvg
                    pose={selectedPreset.pose}
                    mode={selectedPreset.mode}
                  />
                  {(
                    [
                      { key: 'x', label: 'Forward (X)', min: -rangeLimits.pos, max: rangeLimits.pos, step: rangeLimits.step, unit: 'm' },
                      { key: 'y', label: 'Vertical (Y)', min: -rangeLimits.pos, max: rangeLimits.pos, step: rangeLimits.step, unit: 'm' },
                      { key: 'z', label: 'Lateral (Z)', min: -rangeLimits.pos, max: rangeLimits.pos, step: rangeLimits.step, unit: 'm' },
                      { key: 'yaw', label: 'Yaw', min: -180, max: 180, step: 0.5, unit: '°' },
                      { key: 'pitch', label: 'Pitch', min: -89, max: 89, step: 0.5, unit: '°' },
                      { key: 'roll', label: 'Roll', min: -180, max: 180, step: 0.5, unit: '°' },
                    ] as const
                  ).map((cfg) => (
                    <div key={cfg.key} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">{cfg.label}</span>
                        <span className="font-mono-tabular text-slate-200">
                          {settings.showExactMetrics
                            ? `${selectedPreset.pose[cfg.key].toFixed(2)}${cfg.unit}`
                            : describeAxisPose(cfg.key, selectedPreset.pose[cfg.key])}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={cfg.min}
                        max={cfg.max}
                        step={cfg.step}
                        value={selectedPreset.pose[cfg.key]}
                        onChange={(e) =>
                          updatePoseField(cfg.key, parseFloat(e.target.value))
                        }
                        className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Submenu 2: Transition & Behavior */}
            <div className="bg-[#121826] border border-slate-800/80 rounded-xl overflow-hidden">
              <button
                onClick={() => setShowTransitionOpts((v) => !v)}
                className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-medium text-slate-200 hover:bg-slate-800/40 cursor-pointer"
              >
                <span>Transition & Behavior</span>
                {showTransitionOpts ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {showTransitionOpts && (
                <div className="px-3 pb-3 pt-2 space-y-3 border-t border-slate-800/70">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">Transition Speed</span>
                      <span className="font-mono-tabular text-slate-200">
                        {settings.showExactMetrics
                          ? `${selectedPreset.transitionDurationMs} ms`
                          : describeTransitionMs(selectedPreset.transitionDurationMs)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3000}
                      step={50}
                      value={selectedPreset.transitionDurationMs}
                      onChange={(e) =>
                        updateSelected({
                          transitionDurationMs: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                    />
                    {!settings.showExactMetrics && (
                      <div className="flex justify-between text-[10px] text-slate-500">
                        <span>Instant</span>
                        <span>Slow</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Easing</span>
                    <select
                      value={selectedPreset.easing}
                      onChange={(e) =>
                        updateSelected({ easing: e.target.value as EasingType })
                      }
                      className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-none"
                    >
                      <option value="linear">Linear</option>
                      <option value="easeInOut">Ease In / Out</option>
                      <option value="smoothDamp">Smooth Damp</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Release to TrackIR on arrival</span>
                    <input
                      type="checkbox"
                      checked={selectedPreset.releaseToHeadtracker}
                      onChange={(e) =>
                        updateSelected({ releaseToHeadtracker: e.target.checked })
                      }
                      className="accent-sky-400 rounded cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                    <span>Include in Next/Prev Cycle</span>
                    <input
                      type="checkbox"
                      checked={selectedPreset.includeInCycle}
                      onChange={(e) =>
                        updateSelected({ includeInCycle: e.target.checked })
                      }
                      className="accent-sky-400 rounded cursor-pointer"
                    />
                  </label>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
            Select a camera preset.
          </div>
        )}
        </aside>
      )}

      <ShareProfileModal
        open={shareModal !== null}
        initialTab={shareModal ?? 'export'}
        activeProfile={
          profile ?? {
            aircraftId: activeAircraftId,
            displayName: activeAircraftId,
            presets: [],
            updatedAt: '',
          }
        }
        onClose={() => setShareModal(null)}
        onImported={(res) => {
          const parts: string[] = [];
          if (res.importedCount > 0) parts.push(`${res.importedCount} added`);
          if (res.updatedCount > 0) parts.push(`${res.updatedCount} updated`);
          const detail = parts.length > 0 ? parts.join(', ') : `${res.totalCount} views`;
          setSnapToast(
            `${res.strategy === 'replace' ? 'Loaded' : 'Merged'} ${detail} into ${res.displayName}.`
          );
          setTimeout(() => setSnapToast(null), 5000);
        }}
      />
    </div>
  );
};

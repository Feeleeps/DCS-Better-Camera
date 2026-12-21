import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  GripVertical,
  Keyboard,
  Layers,
  MapPin,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Sliders,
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
import {
  findBindingConflicts,
  getPresetBindings,
  setPresetBindingAt,
} from '../../shared/inputMatcher';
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
  rigid: 'Locked to airframe pitch, bank and heading',
  horizon: 'Follows heading while staying level',
  orbit: 'Circles and auto-tracks the aircraft',
  free: 'Independent world-space drone camera',
};

const ATTACH_LABELS: Record<ExternalAttachMode, string> = {
  rigid: 'Rigid',
  horizon: 'Horizon',
  orbit: 'Orbit',
  free: 'Free',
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
    dropStaticWorldCam,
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
  const [snapImportedByAircraft, setSnapImportedByAircraft] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('dcs-cam-snap-imported');
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dcs-cam-inspector-collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [showFineTune, setShowFineTune] = useState(false);
  const [showTransitionOpts, setShowTransitionOpts] = useState(false);

  const toggleInspectorCollapsed = (next: boolean) => {
    setInspectorCollapsed(next);
    try {
      localStorage.setItem('dcs-cam-inspector-collapsed', String(next));
    } catch {
      // ignore storage errors
    }
  };

  const profile = profiles[activeAircraftId];
  const presets = useMemo(
    () =>
      [...(profile?.presets ?? [])].sort((a, b) =>
        a.mode === b.mode ? a.order - b.order : a.mode.localeCompare(b.mode)
      ),
    [profile]
  );

  const conflicts = useMemo(
    () => findBindingConflicts(keybinds, presets),
    [keybinds, presets]
  );

  const conflictMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conflicts) {
      for (const t of c.targets) {
        if (t.kind === 'preset') {
          map.set(
            t.id,
            c.targets
              .filter((o) => o.id !== t.id)
              .map((o) => o.label)
              .join(', ')
          );
        }
      }
    }
    return map;
  }, [conflicts]);

  const presetClashes = useMemo(
    () => dcsClashes.filter((c) => c.targetKind === 'preset'),
    [dcsClashes]
  );

  const dcsClashMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of presetClashes) {
      map.set(c.targetId, c.dcsActions.join(', '));
    }
    return map;
  }, [presetClashes]);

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

  const isFreeWorldPreset = Boolean(
    selectedPreset &&
      selectedPreset.mode === 'external' &&
      selectedPreset.attachMode === 'free'
  );
  const isStaticWorldActive = Boolean(
    telemetry.overrideActive &&
      !telemetry.nativeView &&
      telemetry.activeMode === 'external' &&
      telemetry.attachMode === 'free' &&
      !telemetry.activePresetId
  );

  const updateSelected = (patch: Partial<CameraPreset>) => {
    if (!selectedPreset) return;
    upsertPreset({ ...selectedPreset, ...patch });
  };

  const handleAttachModeSelect = async (am: ExternalAttachMode) => {
    if (!selectedPreset || selectedPreset.attachMode === am) return;
    if (
      am === 'free' &&
      telemetry.connected &&
      Math.abs(selectedPreset.pose.x) < 150 &&
      Math.abs(selectedPreset.pose.z) < 150
    ) {
      const worldPose = await window.dcsCam.captureCurrentView('external', 'free');
      await upsertPreset({
        ...selectedPreset,
        attachMode: 'free',
        pose: worldPose,
        transitionDurationMs: 0,
      });
      return;
    }
    updateSelected({
      attachMode: am,
      ...(am === 'free' ? { transitionDurationMs: 0 } : {}),
    });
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
    e.dataTransfer.dropEffect = 'move';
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

  const snapViewsAlreadyImported = Boolean(
    snapImportedByAircraft[activeAircraftId] ||
      presets.some((p) => p.id.startsWith('snap-'))
  );

  const handleImportSnapViews = async () => {
    setSnapImportedByAircraft((prev) => {
      const next = { ...prev, [activeAircraftId]: true };
      try {
        localStorage.setItem('dcs-cam-snap-imported', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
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
        className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-colors duration-150 cursor-pointer ${
          isDragging
            ? 'opacity-50 border-dashed border-[#EDEDED]/30 bg-[#232325]'
            : isSelected
              ? isInternal
                ? 'bg-[#232325] border-sky-400/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                : 'bg-[#232325] border-amber-400/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
              : 'bg-[#19191B] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16] hover:bg-[#232325]/60'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <GripVertical className="w-4 h-4 text-[#85858B]/50 group-hover:text-[#A1A1A6] shrink-0 cursor-grab" strokeWidth={1.5} />
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isLive
                ? 'bg-[#4CC38A]'
                : isInternal
                  ? 'bg-sky-400/75'
                  : 'bg-amber-400/75'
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
              className="flex-1 min-w-0 bg-[#141415] border border-sky-400/60 rounded-[6px] px-2 py-0.5 text-sm font-medium text-[#EDEDED] focus:outline-none"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingId(preset.id);
                setEditingName(preset.name);
              }}
              title="Double-click to rename"
              className="text-[13px] font-medium text-[#EDEDED] truncate cursor-text"
            >
              {preset.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-[#85858B] group-hover:hidden">
            {isInternal
              ? getPresetInternalViewType(preset) === 'instrument'
                ? 'Fixed'
                : 'Pilot'
              : ATTACH_LABELS[preset.attachMode]}
          </span>
          {(() => {
            const presetBinds = getPresetBindings(preset);
            if (presetBinds.length === 0) return null;
            const summary =
              presetBinds.length === 1
                ? presetBinds[0].display
                : `${presetBinds[0].display} +${presetBinds.length - 1}`;
            const fullList = presetBinds.map((b) => b.display).join(', ');
            return (
              <kbd
                title={
                  dcsClashMap.has(preset.id)
                    ? `${fullList} — Clashes with DCS: ${dcsClashMap.get(preset.id)}`
                    : fullList
                }
                className={`px-2 py-0.5 rounded-[4px] border text-[11px] font-mono-tabular flex items-center gap-1 ${
                  dcsClashMap.has(preset.id)
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                    : 'bg-[#141415] border-[#EDEDED]/[0.1] text-[#A1A1A6]'
                }`}
              >
                {dcsClashMap.has(preset.id) && (
                  <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" strokeWidth={1.5} />
                )}
                {summary}
              </kbd>
            );
          })()}

          <div className="hidden group-hover:flex items-center">
            <button
              onClick={(e) => {
                e.stopPropagation();
                deletePreset(preset.id);
              }}
              title="Delete view"
              className="p-1 rounded-[6px] text-[#85858B] hover:text-[#E5484D] hover:bg-[#E5484D]/10 transition-colors duration-150 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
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
      {/* Left / Center: Pinned Toolbar + 2-Column Preset Library */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[#141415]">
        {/* Always-Visible Pinned Top Bar */}
        <div className="shrink-0 p-4 pb-3 border-b border-[#EDEDED]/[0.08] space-y-3 bg-[#141415]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex items-center bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-lg p-1 gap-1">
                {(['all', 'internal', 'external'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setFilterMode(m)}
                    className={`px-3 py-1 rounded-[6px] text-xs font-medium capitalize transition-colors duration-150 cursor-pointer ${
                      filterMode === m
                        ? 'bg-[#232325] text-[#EDEDED]'
                        : 'text-[#85858B] hover:text-[#EDEDED]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#85858B] absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search"
                  className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#EDEDED] placeholder-[#85858B] focus:outline-none focus:border-[#EDEDED]/[0.24] w-40"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 relative">
              <button
                onClick={() =>
                  captureAsNewPreset(telemetry.activeMode, telemetry.attachMode)
                }
                title="Save your current DCS camera angle as a new view preset"
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] font-medium text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-colors duration-150 active:scale-[0.98] cursor-pointer"
              >
                <Camera className="w-4 h-4" strokeWidth={1.5} />
                Save current view
              </button>

              <button
                onClick={dropStaticWorldCam}
                title="Temporary static world camera. Recalls its last spot if within 250 m; press again while active to reset behind the tail."
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer ${
                  isStaticWorldActive
                    ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                    : 'bg-[#232325] hover:bg-[#2A2A2D] border-[#EDEDED]/[0.1] text-[#EDEDED]'
                }`}
              >
                <MapPin className={`w-4 h-4 ${isStaticWorldActive ? 'text-amber-300' : 'text-[#A1A1A6]'}`} strokeWidth={1.5} />
                Temp static cam
              </button>

              <button
                onClick={handleImportSnapViews}
                title={
                  snapViewsAlreadyImported
                    ? 'Snap views imported — click to re-import from DCS SnapViews.lua'
                    : 'One-time import of your existing DCS SnapViews.lua presets for this aircraft'
                }
                className={
                  snapViewsAlreadyImported
                    ? 'relative p-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#85858B] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer'
                    : 'flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-xs font-medium text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer'
                }
              >
                <Upload className="w-4 h-4" strokeWidth={1.5} />
                {snapViewsAlreadyImported ? (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#4CC38A] ring-2 ring-[#141415]" />
                ) : (
                  <span>Import snap views</span>
                )}
              </button>

              <button
                onClick={() => setShareModal('export')}
                title="Export or import aircraft camera profiles"
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-xs font-medium text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <Share2 className="w-4 h-4" strokeWidth={1.5} />
                Share
              </button>

              <button
                onClick={resetCamera}
                title="Return camera to active preset"
                className="p-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" strokeWidth={1.5} />
              </button>

              {/* More library actions */}
              <div className="relative">
                <button
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  title="More view actions"
                  className="p-1.5 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" strokeWidth={1.5} />
                </button>

                {profileMenuOpen && (
                  <div
                    onMouseLeave={() => setProfileMenuOpen(false)}
                    className="absolute right-0 top-10 w-52 bg-[#19191B] border border-[#EDEDED]/[0.12] rounded-xl shadow-2xl py-1 z-30 text-xs"
                  >
                    <button
                      onClick={() => {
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
                        });
                        setProfileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-[#EDEDED] hover:bg-[#232325] flex items-center gap-2 cursor-pointer"
                    >
                      <Plus className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                      Create blank view
                    </button>
                    <button
                      onClick={() => {
                        importStarterPresets();
                        setProfileMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-[#EDEDED] hover:bg-[#232325] flex items-center gap-2 cursor-pointer"
                    >
                      <Layers className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                      Add starter views
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Built-in DCS Views */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#85858B] pr-1">
              Built-in DCS views
            </span>
            {DCS_NATIVE_VIEWS.map((v) => {
              const isActive =
                !telemetry.overrideActive && telemetry.nativeView === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => activateDcsView(v.id)}
                  title={`${v.title} (pauses Better Camera override until you click a preset)`}
                  className={`px-2 py-1 rounded-[6px] text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? 'bg-[#4CC38A]/15 text-[#4CC38A] border-[#4CC38A]/35'
                      : 'bg-[#19191B] text-[#A1A1A6] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16] hover:text-[#EDEDED]'
                  }`}
                >
                  {v.label}
                </button>
              );
            })}
            <button
              onClick={() => activateDcsView('walkaround')}
              title="Pauses Better Camera so DCS controls the view natively (e.g. C-130J walkaround and crew seats 3–5). Better Camera does not trigger walkaround itself — click again to resume."
              className={`px-3 py-1 rounded-[6px] text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                !telemetry.overrideActive && telemetry.nativeView === 'walkaround'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  : 'bg-[#19191B] text-[#A1A1A6] border-[#EDEDED]/[0.08] hover:border-[#EDEDED]/[0.16] hover:text-[#EDEDED]'
              }`}
            >
              {!telemetry.overrideActive && telemetry.nativeView === 'walkaround'
                ? 'Paused for DCS (Resume)'
                : 'Pause for DCS / Walkaround'}
            </button>
          </div>

          {/* Status / Toast Banners inside pinned header */}
          {telemetry.connected && telemetry.source === 'dcs' && !telemetry.commandsLoaded && (
            <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
              Restart DCS World once to finish loading cockpit camera controls and Snap View offsets.
            </div>
          )}
          {snapToast && (
            <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/25 text-xs text-sky-200">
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
            <section className="flex flex-col min-h-0 bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-3">
              <h2 className="shrink-0 text-xs font-medium text-[#A1A1A6] mb-3 px-1 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                  <span className="text-[#EDEDED]">Internal</span>
                </span>
                <span className="font-mono-tabular text-[#85858B]">
                  {internalPresets.length}
                </span>
              </h2>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  commitCardDrag();
                }}
                className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2"
              >
                {internalPresets.map(renderPresetCard)}
                {internalPresets.length === 0 && (
                  <div className="py-6 text-center text-xs text-[#85858B] border border-dashed border-[#EDEDED]/[0.08] rounded-lg">
                    No internal views
                  </div>
                )}
              </div>
            </section>
          )}

          {(filterMode === 'all' || filterMode === 'external') && (
            <section className="flex flex-col min-h-0 bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-3">
              <h2 className="shrink-0 text-xs font-medium text-[#A1A1A6] mb-3 px-1 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  <span className="text-[#EDEDED]">External</span>
                </span>
                <span className="font-mono-tabular text-[#85858B]">
                  {externalPresets.length}
                </span>
              </h2>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  commitCardDrag();
                }}
                className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2"
              >
                {externalPresets.map(renderPresetCard)}
                {externalPresets.length === 0 && (
                  <div className="py-6 text-center text-xs text-[#85858B] border border-dashed border-[#EDEDED]/[0.08] rounded-lg">
                    No external views
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Right: Collapsible Streamlined Preset Inspector / Icon Rail */}
      {inspectorCollapsed ? (
        <aside className="w-12 shrink-0 border-l border-[#EDEDED]/[0.08] bg-[#0F0F10] py-3 flex flex-col items-center gap-2">
          <button
            onClick={() => toggleInspectorCollapsed(false)}
            title="Expand View customizer"
            className="p-2 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
          >
            <PanelRightOpen className="w-4 h-4" strokeWidth={1.5} />
          </button>

          {selectedPreset && (
            <>
              <div className="w-6 h-px bg-[#EDEDED]/[0.08] my-1" />
              <button
                onClick={() => activatePreset(selectedPreset.id)}
                title={`Activate "${selectedPreset.name}"`}
                className="p-2 rounded-lg bg-[#232325] hover:bg-[#2E2E32] border border-[#EDEDED]/[0.12] text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <Eye className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <button
                onClick={() => updatePresetFromCurrent(selectedPreset)}
                title={`Update "${selectedPreset.name}" from current camera`}
                className="p-2 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <button
                onClick={() => duplicatePreset(selectedPreset.id)}
                title={`Duplicate "${selectedPreset.name}"`}
                className="p-2 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <Copy className="w-4 h-4" strokeWidth={1.5} />
              </button>

              <div className="w-6 h-px bg-[#EDEDED]/[0.08] my-1" />
              <button
                onClick={() => toggleInspectorCollapsed(false)}
                title="Customize hotkey and zoom"
                className="p-2 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <Keyboard className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <button
                onClick={() => {
                  setShowFineTune(true);
                  toggleInspectorCollapsed(false);
                }}
                title="Position and angles"
                className="p-2 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <Sliders className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <button
                onClick={() => {
                  setShowTransitionOpts(true);
                  toggleInspectorCollapsed(false);
                }}
                title="Transition and cycling"
                className="p-2 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
              >
                <Timer className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </>
          )}
        </aside>
      ) : (
        <aside className="w-80 shrink-0 border-l border-[#EDEDED]/[0.08] bg-[#0F0F10] p-4 overflow-y-auto flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#85858B]">
              View settings
            </span>
            <button
              onClick={() => toggleInspectorCollapsed(true)}
              title="Minimize sidebar to icon rail"
              className="p-1 rounded-[6px] hover:bg-[#232325] text-[#85858B] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
            >
              <PanelRightClose className="w-4 h-4" strokeWidth={1.5} />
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
                  className="bg-[#19191B] border border-[#EDEDED]/[0.08] focus:border-[#EDEDED]/[0.24] rounded-lg px-3 py-1.5 text-[13px] font-medium text-[#EDEDED] focus:outline-none flex-1 min-w-0"
                />
                <button
                  onClick={() => activatePreset(selectedPreset.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] text-xs font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-colors duration-150 active:scale-[0.98] cursor-pointer shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Activate
                </button>
              </div>

              {/* Mode + Attach Mode */}
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1 bg-[#19191B] p-1 rounded-lg border border-[#EDEDED]/[0.08]">
                  {(['internal', 'external'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => updateSelected({ mode: m })}
                      className={`py-1 rounded-[6px] text-xs font-medium capitalize transition-colors duration-150 cursor-pointer ${
                        selectedPreset.mode === m
                          ? m === 'internal'
                            ? 'bg-[#232325] text-sky-300 border border-sky-400/35'
                            : 'bg-[#232325] text-amber-300 border border-amber-400/35'
                          : 'text-[#85858B] hover:text-[#EDEDED] border border-transparent'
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
                          { id: 'pilot', label: 'Pilot head' },
                          { id: 'instrument', label: 'Fixed panel' },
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
                            className={`py-1.5 rounded-lg text-[11px] font-medium border transition-colors duration-150 cursor-pointer ${
                              isActive
                                ? 'bg-[#232325] text-[#EDEDED] border-sky-400/40'
                                : 'bg-[#19191B] text-[#85858B] border-[#EDEDED]/[0.08] hover:text-[#EDEDED]'
                            }`}
                          >
                            {vt.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-[#85858B] leading-snug">
                      {getPresetInternalViewType(selectedPreset) === 'instrument'
                        ? 'Stays completely steady for clicking switches, panels, and instruments.'
                        : 'Uses pilot head effects (look-ahead, G-inertia, and touchdown shake).'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="grid grid-cols-4 gap-1">
                      {(['rigid', 'horizon', 'orbit', 'free'] as const).map((am) => (
                        <button
                          key={am}
                          onClick={() => handleAttachModeSelect(am)}
                          className={`py-1.5 rounded-lg text-[11px] font-medium border transition-colors duration-150 cursor-pointer ${
                            selectedPreset.attachMode === am
                              ? 'bg-[#232325] text-amber-300 border-amber-400/40'
                              : 'bg-[#19191B] text-[#85858B] border-[#EDEDED]/[0.08] hover:text-[#EDEDED]'
                          }`}
                        >
                          {ATTACH_LABELS[am]}
                        </button>
                      ))}
                    </div>
                    {isFreeWorldPreset && (
                      <p className="text-[11px] text-amber-300/90 leading-snug pt-0.5">
                        World static: pinned in world space and does not move with the aircraft.
                      </p>
                    )}
                    <p className="text-[11px] text-[#85858B] leading-snug">
                      {ATTACH_DESCRIPTIONS[selectedPreset.attachMode]}
                    </p>
                  </div>
                )}
              </div>

              {/* Primary Controls: Hotkey + FOV + Sync */}
              <div className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl p-3 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs text-[#A1A1A6] pt-1 shrink-0">View hotkey</span>
                  <KeybindCaptureButton
                    bindings={getPresetBindings(selectedPreset)}
                    target={{
                      kind: 'preset',
                      aircraftId: activeAircraftId,
                      presetId: selectedPreset.id,
                    }}
                    conflictLabel={conflictMap.get(selectedPreset.id)}
                    onRemoveSlot={(slotIndex) =>
                      updateSelected(setPresetBindingAt(selectedPreset, slotIndex, null))
                    }
                  />
                </div>

                <div className="space-y-1 pt-2 border-t border-[#EDEDED]/[0.08]">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#A1A1A6]">Zoom level</span>
                    <span className="font-mono-tabular text-[#EDEDED]">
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
                    className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
                  />
                  {!settings.showExactMetrics && (
                    <div className="flex justify-between text-[11px] text-[#85858B]">
                      <span>Zoomed in</span>
                      <span>Wide</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => updatePresetFromCurrent(selectedPreset)}
                    title="Overwrite this preset with where your DCS camera is looking right now"
                    className="flex-1 flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-xs font-medium text-[#EDEDED] transition-colors duration-150 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#A1A1A6]" strokeWidth={1.5} />
                    Overwrite from live view
                  </button>
                  <button
                    onClick={() => duplicatePreset(selectedPreset.id)}
                    title="Duplicate view"
                    className="p-2 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-[#A1A1A6] hover:text-[#EDEDED] transition-colors duration-150 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              {/* Submenu 1: Position & Angles (6DOF) */}
              <div className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl overflow-hidden">
                <button
                  onClick={() => setShowFineTune((v) => !v)}
                  className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-[#EDEDED] hover:bg-[#232325]/60 transition-colors duration-150 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                    Position & angles
                  </span>
                  {showFineTune ? (
                    <ChevronDown className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
                  )}
                </button>

                {showFineTune && (
                  <div className="px-3 pb-3 pt-2 space-y-3 border-t border-[#EDEDED]/[0.08]">
                    {!isFreeWorldPreset && (
                      <CameraSchematicSvg
                        pose={selectedPreset.pose}
                        mode={selectedPreset.mode}
                      />
                    )}
                    {isFreeWorldPreset ? (
                      (
                        [
                          { key: 'x', label: 'World north (X)' },
                          { key: 'y', label: 'World altitude (Y)' },
                          { key: 'z', label: 'World east (Z)' },
                        ] as const
                      ).map((cfg) => (
                        <div key={cfg.key} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#A1A1A6]">{cfg.label}</span>
                            <span className="font-mono-tabular text-[#85858B]">
                              {selectedPreset.pose[cfg.key].toFixed(1)}m
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step={1}
                              value={Number(selectedPreset.pose[cfg.key].toFixed(2))}
                              onChange={(e) => {
                                const parsed = parseFloat(e.target.value);
                                if (Number.isFinite(parsed)) {
                                  updatePoseField(cfg.key, parsed);
                                }
                              }}
                              className="flex-1 min-w-0 bg-[#141415] border border-[#EDEDED]/[0.08] rounded-[6px] px-2 py-1 text-xs font-mono-tabular text-[#EDEDED] focus:outline-none focus:border-amber-400/60"
                            />
                            {([-10, -1, 1, 10] as const).map((delta) => (
                              <button
                                key={delta}
                                onClick={() =>
                                  updatePoseField(cfg.key, selectedPreset.pose[cfg.key] + delta)
                                }
                                className="px-1.5 py-1 rounded-[4px] bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.08] text-[11px] font-mono-tabular text-[#A1A1A6] hover:text-[#EDEDED] cursor-pointer"
                              >
                                {delta > 0 ? `+${delta}` : delta}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))
                    ) : (
                      (
                        [
                          { key: 'x', label: 'Forward (X)', min: -rangeLimits.pos, max: rangeLimits.pos, step: rangeLimits.step, unit: 'm' },
                          { key: 'y', label: 'Vertical (Y)', min: -rangeLimits.pos, max: rangeLimits.pos, step: rangeLimits.step, unit: 'm' },
                          { key: 'z', label: 'Lateral (Z)', min: -rangeLimits.pos, max: rangeLimits.pos, step: rangeLimits.step, unit: 'm' },
                        ] as const
                      ).map((cfg) => (
                        <div key={cfg.key} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#A1A1A6]">{cfg.label}</span>
                            <span className="font-mono-tabular text-[#EDEDED]">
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
                            className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
                          />
                        </div>
                      ))
                    )}
                    {(
                      [
                        { key: 'yaw', label: 'Yaw', min: -180, max: 180, step: 0.5, unit: '°' },
                        { key: 'pitch', label: 'Pitch', min: -89, max: 89, step: 0.5, unit: '°' },
                        { key: 'roll', label: 'Roll', min: -180, max: 180, step: 0.5, unit: '°' },
                      ] as const
                    ).map((cfg) => (
                      <div key={cfg.key} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#A1A1A6]">{cfg.label}</span>
                          <span className="font-mono-tabular text-[#EDEDED]">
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
                          className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Submenu 2: Transition & Behavior */}
              <div className="bg-[#19191B] border border-[#EDEDED]/[0.08] rounded-xl overflow-hidden">
                <button
                  onClick={() => setShowTransitionOpts((v) => !v)}
                  className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-[#EDEDED] hover:bg-[#232325]/60 transition-colors duration-150 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Timer className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                    Transition & cycling
                  </span>
                  {showTransitionOpts ? (
                    <ChevronDown className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
                  )}
                </button>

                {showTransitionOpts && (
                  <div className="px-3 pb-3 pt-2 space-y-3 border-t border-[#EDEDED]/[0.08]">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#A1A1A6]">Transition speed</span>
                        <span className="font-mono-tabular text-[#EDEDED]">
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
                        className="w-full accent-sky-400 h-1.5 bg-[#232325] rounded-lg cursor-pointer"
                      />
                      {!settings.showExactMetrics && (
                        <div className="flex justify-between text-[11px] text-[#85858B]">
                          <span>Instant</span>
                          <span>Slow</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#A1A1A6]">Easing</span>
                      <select
                        value={selectedPreset.easing}
                        onChange={(e) =>
                          updateSelected({ easing: e.target.value as EasingType })
                        }
                        className="bg-[#232325] border border-[#EDEDED]/[0.1] rounded-[6px] px-2 py-1 text-xs text-[#EDEDED] focus:outline-none"
                      >
                        <option value="linear">Linear</option>
                        <option value="easeInOut">Ease in / out</option>
                        <option value="smoothDamp">Smooth damp</option>
                      </select>
                    </div>

                    <label className="flex items-center justify-between text-xs text-[#A1A1A6] cursor-pointer">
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

                    <label className="flex items-center justify-between text-xs text-[#A1A1A6] cursor-pointer">
                      <span>Include in Next/Prev cycle</span>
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
            <div className="flex-1 flex items-center justify-center text-xs text-[#85858B]">
              Select a camera preset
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
            `${res.strategy === 'replace' ? 'Loaded' : 'Merged'} ${detail} into ${res.displayName}`
          );
          setTimeout(() => setSnapToast(null), 5000);
        }}
      />
    </div>
  );
};

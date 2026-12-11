import React, { useEffect, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileUp,
  Share2,
  Upload,
  X,
} from 'lucide-react';
import {
  AircraftProfile,
  ProfileImportPreview,
  ProfileImportResult,
  ProfileImportStrategy,
} from '../../shared/types';

interface ShareProfileModalProps {
  open: boolean;
  initialTab: 'export' | 'import';
  activeProfile: AircraftProfile;
  onClose: () => void;
  onImported: (result: ProfileImportResult) => void;
}

export const ShareProfileModal: React.FC<ShareProfileModalProps> = ({
  open,
  initialTab,
  activeProfile,
  onClose,
  onImported,
}) => {
  const [tab, setTab] = useState<'export' | 'import'>(initialTab);

  // Export state
  const [includeBindingsExport, setIncludeBindingsExport] = useState(false);
  const [author, setAuthor] = useState('');
  const [notes, setNotes] = useState('');
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  // Import state
  const [rawInput, setRawInput] = useState('');
  const [preview, setPreview] = useState<ProfileImportPreview | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [targetMode, setTargetMode] = useState<'source' | 'current'>('source');
  const [strategy, setStrategy] = useState<ProfileImportStrategy>('merge');
  const [includeBindingsImport, setIncludeBindingsImport] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setExportFeedback(null);
    setImportError(null);
  }, [open, initialTab]);

  if (!open) return null;

  const internalCount = activeProfile.presets.filter((p) => p.mode === 'internal').length;
  const externalCount = activeProfile.presets.filter((p) => p.mode === 'external').length;

  const exportOptions = {
    includeBindings: includeBindingsExport,
    author: author.trim() || undefined,
    notes: notes.trim() || undefined,
  };

  const handleCopyCode = async () => {
    setExportFeedback(null);
    const { code } = await window.dcsCam.exportProfileCode(
      activeProfile.aircraftId,
      exportOptions
    );
    setExportFeedback(
      `Copied share code to clipboard (${code.length} chars) — paste anywhere to share!`
    );
  };

  const handleSaveFile = async () => {
    setExportFeedback(null);
    const res = await window.dcsCam.exportProfileDialog(
      activeProfile.aircraftId,
      exportOptions
    );
    if (res.saved) {
      setExportFeedback(`Saved ${res.fileName ?? 'profile file'}.`);
    }
  };

  const loadPreviewFromText = async (text: string) => {
    setRawInput(text);
    setImportError(null);
    if (!text.trim()) {
      setPreview(null);
      return;
    }
    const res = await window.dcsCam.parseImportText(text);
    if (res.preview) {
      setPreview(res.preview);
      setTargetMode('source');
      setIncludeBindingsImport(false);
    } else {
      setPreview(null);
      setImportError(res.error ?? 'Invalid profile format.');
    }
  };

  const handlePickFile = async () => {
    setImportError(null);
    const res = await window.dcsCam.pickImportFile();
    if (res.cancelled) return;
    if (res.preview) {
      setPreview(res.preview);
      setRawInput(res.preview.rawText);
      setTargetMode('source');
      setIncludeBindingsImport(false);
    } else if (res.error) {
      setPreview(null);
      setImportError(res.error);
    }
  };

  const handlePasteClipboard = async () => {
    setImportError(null);
    const res = await window.dcsCam.readClipboardPreview();
    if (res.preview) {
      setPreview(res.preview);
      setRawInput(res.preview.rawText);
      setTargetMode('source');
      setIncludeBindingsImport(false);
    } else {
      setPreview(null);
      setImportError(res.error ?? 'Clipboard does not contain a valid profile.');
    }
  };

  const handleApplyImport = async () => {
    if (!preview || busy) return;
    setBusy(true);
    setImportError(null);
    try {
      const targetAircraftId =
        targetMode === 'current' ? activeProfile.aircraftId : preview.aircraftId;
      const result = await window.dcsCam.importApply(preview.rawText, {
        targetAircraftId,
        strategy,
        includeBindings: includeBindingsImport,
      });
      setRawInput('');
      setPreview(null);
      onImported(result);
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import profile.');
    } finally {
      setBusy(false);
    }
  };

  const targetDiffers = preview && preview.aircraftId !== activeProfile.aircraftId;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#0F1522] border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Share & Import Camera Profiles
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
            <button
              onClick={() => setTab('export')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tab === 'export'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              Share / Export
            </button>
            <button
              onClick={() => setTab('import')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tab === 'import'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Import Views
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-3.5 text-xs">
          {tab === 'export' ? (
            <>
              <div className="p-3 rounded-xl bg-[#121826] border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-slate-100 font-semibold">
                    {activeProfile.displayName}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {internalCount} internal · {externalCount} external views
                  </div>
                </div>
                <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                  {activeProfile.aircraftId}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Author (optional)
                  </label>
                  <input
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="Your callsign"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Note (optional)
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Wide HUD + 6DOF pack"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500/60"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#121826] border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeBindingsExport}
                  onChange={(e) => setIncludeBindingsExport(e.target.checked)}
                  className="mt-0.5 accent-sky-400 cursor-pointer"
                />
                <div>
                  <div className="text-slate-200 font-medium">
                    Include preset keybinds & HOTAS bindings
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Leave off when sharing online so other pilots keep their own bindings.
                  </div>
                </div>
              </label>

              {exportFeedback && (
                <div className="px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{exportFeedback}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  onClick={handleCopyCode}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Share Code
                </button>
                <button
                  onClick={handleSaveFile}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#121826] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  Save .dcs-cam.json
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePickFile}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#121826] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5 text-sky-400" />
                  Open Profile File...
                </button>
                <button
                  onClick={handlePasteClipboard}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#121826] hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-amber-400" />
                  Paste from Clipboard
                </button>
              </div>

              <div>
                <textarea
                  rows={3}
                  value={rawInput}
                  onChange={(e) => loadPreviewFromText(e.target.value)}
                  placeholder="Or paste a DCSBC1:... share code or profile JSON here..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 font-mono-tabular text-[11px] text-slate-300 focus:outline-none focus:border-sky-500/60 resize-none"
                />
              </div>

              {importError && (
                <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-200">
                  {importError}
                </div>
              )}

              {preview && (
                <div className="p-3 rounded-xl bg-[#121826] border border-slate-700/80 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-slate-100 font-semibold">
                        {preview.displayName}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {preview.internalCount} internal · {preview.externalCount} external
                        {preview.author ? ` · by ${preview.author}` : ''}
                      </div>
                      {preview.notes && (
                        <div className="text-[11px] text-slate-400 italic mt-0.5">
                          “{preview.notes}”
                        </div>
                      )}
                    </div>
                    <span className="font-mono-tabular text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 shrink-0">
                      {preview.aircraftId}
                    </span>
                  </div>

                  {/* Preview pill list */}
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {preview.presetNames.map((p, idx) => (
                      <span
                        key={`${p.name}-${idx}`}
                        className={`px-2 py-0.5 rounded-md text-[10px] border ${
                          p.mode === 'internal'
                            ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                        }`}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>

                  {/* Target Aircraft */}
                  {targetDiffers && (
                    <div className="space-y-1 pt-1 border-t border-slate-800">
                      <div className="text-[11px] text-slate-400">Import into</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          onClick={() => setTargetMode('source')}
                          className={`py-1.5 px-2 rounded-lg text-[11px] border cursor-pointer truncate ${
                            targetMode === 'source'
                              ? 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                              : 'bg-slate-900 border-slate-800 text-slate-400'
                          }`}
                        >
                          {preview.displayName}
                        </button>
                        <button
                          onClick={() => setTargetMode('current')}
                          className={`py-1.5 px-2 rounded-lg text-[11px] border cursor-pointer truncate ${
                            targetMode === 'current'
                              ? 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                              : 'bg-slate-900 border-slate-800 text-slate-400'
                          }`}
                        >
                          Current ({activeProfile.displayName})
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Strategy */}
                  <div className="space-y-1 pt-1 border-t border-slate-800">
                    <div className="text-[11px] text-slate-400">Import mode</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => setStrategy('merge')}
                        className={`py-1.5 px-2 rounded-lg text-[11px] border cursor-pointer text-left ${
                          strategy === 'merge'
                            ? 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        <div className="font-medium">Merge views</div>
                        <div className="text-[10px] text-slate-500">
                          Keep yours & add/update
                        </div>
                      </button>
                      <button
                        onClick={() => setStrategy('replace')}
                        className={`py-1.5 px-2 rounded-lg text-[11px] border cursor-pointer text-left ${
                          strategy === 'replace'
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        <div className="font-medium">Replace profile</div>
                        <div className="text-[10px] text-slate-500">
                          Overwrite existing views
                        </div>
                      </button>
                    </div>
                  </div>

                  {preview.bindingsCount > 0 && (
                    <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={includeBindingsImport}
                        onChange={(e) => setIncludeBindingsImport(e.target.checked)}
                        className="accent-sky-400 cursor-pointer"
                      />
                      <span>
                        Import preset keybinds ({preview.bindingsCount} included)
                      </span>
                    </label>
                  )}

                  <button
                    disabled={busy}
                    onClick={handleApplyImport}
                    className="w-full py-2 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Import {preview.presetCount} Views
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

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
      `Copied share code to clipboard (${code.length} chars) — paste anywhere to share`
    );
  };

  const handleSaveFile = async () => {
    setExportFeedback(null);
    const res = await window.dcsCam.exportProfileDialog(
      activeProfile.aircraftId,
      exportOptions
    );
    if (res.saved) {
      setExportFeedback(`Saved ${res.fileName ?? 'profile file'}`);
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
      setImportError(res.error ?? 'Invalid profile format');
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
      setImportError(res.error ?? 'Clipboard does not contain a valid profile');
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
      setImportError(err instanceof Error ? err.message : 'Failed to import profile');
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
        className="w-full max-w-lg bg-[#19191B] border border-[#EDEDED]/[0.12] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#0F0F10] border-b border-[#EDEDED]/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
            <h2 className="text-sm font-medium text-[#EDEDED]">
              Share and import camera profiles
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-[6px] text-[#85858B] hover:text-[#EDEDED] hover:bg-[#232325] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08]">
            <button
              onClick={() => setTab('export')}
              className={`flex items-center justify-center gap-2 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors duration-150 ${
                tab === 'export'
                  ? 'bg-[#232325] text-[#EDEDED]'
                  : 'text-[#85858B] hover:text-[#EDEDED]'
              }`}
            >
              <Download className="w-4 h-4" strokeWidth={1.5} />
              Share / export
            </button>
            <button
              onClick={() => setTab('import')}
              className={`flex items-center justify-center gap-2 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors duration-150 ${
                tab === 'import'
                  ? 'bg-[#232325] text-[#EDEDED]'
                  : 'text-[#85858B] hover:text-[#EDEDED]'
              }`}
            >
              <Upload className="w-4 h-4" strokeWidth={1.5} />
              Import views
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {tab === 'export' ? (
            <>
              <div className="p-3 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] flex items-center justify-between">
                <div>
                  <div className="text-[#EDEDED] font-medium">
                    {activeProfile.displayName}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[#85858B] mt-0.5">
                    {internalCount} internal / {externalCount} external views
                  </div>
                </div>
                <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6]">
                  {activeProfile.aircraftId}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#A1A1A6] mb-1">
                    Author (optional)
                  </label>
                  <input
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="Callsign"
                    className="w-full px-3 py-1.5 rounded-lg bg-[#141415] border border-[#EDEDED]/[0.08] text-[#EDEDED] placeholder-[#85858B] focus:outline-none focus:border-[#EDEDED]/[0.24]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A1A1A6] mb-1">
                    Note (optional)
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Wide HUD + 6DOF pack"
                    className="w-full px-3 py-1.5 rounded-lg bg-[#141415] border border-[#EDEDED]/[0.08] text-[#EDEDED] placeholder-[#85858B] focus:outline-none focus:border-[#EDEDED]/[0.24]"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.08] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeBindingsExport}
                  onChange={(e) => setIncludeBindingsExport(e.target.checked)}
                  className="mt-0.5 accent-sky-400 cursor-pointer"
                />
                <div>
                  <div className="text-[#EDEDED] font-medium">
                    Include preset keybinds and HOTAS bindings
                  </div>
                  <div className="text-[11px] text-[#85858B]">
                    Leave off when sharing online so other pilots keep their own bindings.
                  </div>
                </div>
              </label>

              {exportFeedback && (
                <div className="px-3 py-2 rounded-lg bg-[#4CC38A]/10 border border-[#4CC38A]/25 text-[#4CC38A] flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>{exportFeedback}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  onClick={handleCopyCode}
                  className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-colors duration-150 cursor-pointer"
                >
                  <Copy className="w-4 h-4" strokeWidth={1.5} />
                  Copy share code
                </button>
                <button
                  onClick={handleSaveFile}
                  className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-[#EDEDED] font-medium transition-colors duration-150 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                  Save .dcs-cam.json
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePickFile}
                  className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-[#EDEDED] font-medium transition-colors duration-150 cursor-pointer"
                >
                  <FileUp className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                  Open profile file
                </button>
                <button
                  onClick={handlePasteClipboard}
                  className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#232325] hover:bg-[#2C2C30] border border-[#EDEDED]/[0.1] text-[#EDEDED] font-medium transition-colors duration-150 cursor-pointer"
                >
                  <ClipboardPaste className="w-4 h-4 text-[#A1A1A6]" strokeWidth={1.5} />
                  Paste from clipboard
                </button>
              </div>

              <div>
                <textarea
                  rows={3}
                  value={rawInput}
                  onChange={(e) => loadPreviewFromText(e.target.value)}
                  placeholder="Paste DCSBC1: share code or profile JSON"
                  className="w-full px-3 py-2 rounded-lg bg-[#141415] border border-[#EDEDED]/[0.08] font-mono-tabular text-[11px] text-[#EDEDED] placeholder-[#85858B] focus:outline-none focus:border-[#EDEDED]/[0.24] resize-none"
                />
              </div>

              {importError && (
                <div className="px-3 py-2 rounded-lg bg-[#E5484D]/10 border border-[#E5484D]/25 text-[#E5484D]">
                  {importError}
                </div>
              )}

              {preview && (
                <div className="p-3 rounded-xl bg-[#141415] border border-[#EDEDED]/[0.1] space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[#EDEDED] font-medium">
                        {preview.displayName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#85858B]">
                        {preview.internalCount} internal / {preview.externalCount} external
                        {preview.author ? ` · by ${preview.author}` : ''}
                      </div>
                      {preview.notes && (
                        <div className="text-[11px] text-[#A1A1A6] mt-1">
                          “{preview.notes}”
                        </div>
                      )}
                    </div>
                    <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-[4px] bg-[#232325] border border-[#EDEDED]/[0.08] text-[#A1A1A6] shrink-0">
                      {preview.aircraftId}
                    </span>
                  </div>

                  {/* Preview view tags */}
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {preview.presetNames.map((p, idx) => (
                      <span
                        key={`${p.name}-${idx}`}
                        className="px-2 py-0.5 rounded-[4px] text-[11px] border bg-[#232325] border-[#EDEDED]/[0.08] text-[#EDEDED] flex items-center gap-1.5"
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            p.mode === 'internal' ? 'bg-sky-400' : 'bg-amber-400'
                          }`}
                        />
                        {p.name}
                      </span>
                    ))}
                  </div>

                  {/* Target Aircraft */}
                  {targetDiffers && (
                    <div className="space-y-1 pt-2 border-t border-[#EDEDED]/[0.08]">
                      <div className="text-[11px] text-[#A1A1A6]">Import into</div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => setTargetMode('source')}
                          className={`py-1.5 px-2 rounded-lg text-[11px] border cursor-pointer truncate ${
                            targetMode === 'source'
                              ? 'bg-[#232325] border-sky-400/50 text-[#EDEDED]'
                              : 'bg-[#19191B] border-[#EDEDED]/[0.08] text-[#85858B]'
                          }`}
                        >
                          {preview.displayName}
                        </button>
                        <button
                          onClick={() => setTargetMode('current')}
                          className={`py-1.5 px-2 rounded-lg text-[11px] border cursor-pointer truncate ${
                            targetMode === 'current'
                              ? 'bg-[#232325] border-sky-400/50 text-[#EDEDED]'
                              : 'bg-[#19191B] border-[#EDEDED]/[0.08] text-[#85858B]'
                          }`}
                        >
                          Current ({activeProfile.displayName})
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Strategy */}
                  <div className="space-y-1 pt-2 border-t border-[#EDEDED]/[0.08]">
                    <div className="text-[11px] text-[#A1A1A6]">Import mode</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => setStrategy('merge')}
                        className={`py-2 px-3 rounded-lg text-[11px] border cursor-pointer text-left ${
                          strategy === 'merge'
                            ? 'bg-[#232325] border-sky-400/50 text-[#EDEDED]'
                            : 'bg-[#19191B] border-[#EDEDED]/[0.08] text-[#85858B]'
                        }`}
                      >
                        <div className="font-medium">Merge views</div>
                        <div className="text-[11px] text-[#85858B]">
                          Keep yours and add or update
                        </div>
                      </button>
                      <button
                        onClick={() => setStrategy('replace')}
                        className={`py-2 px-3 rounded-lg text-[11px] border cursor-pointer text-left ${
                          strategy === 'replace'
                            ? 'bg-[#232325] border-amber-400/50 text-[#EDEDED]'
                            : 'bg-[#19191B] border-[#EDEDED]/[0.08] text-[#85858B]'
                        }`}
                      >
                        <div className="font-medium">Replace profile</div>
                        <div className="text-[11px] text-[#85858B]">
                          Overwrite existing views
                        </div>
                      </button>
                    </div>
                  </div>

                  {preview.bindingsCount > 0 && (
                    <label className="flex items-center gap-2 text-[11px] text-[#A1A1A6] cursor-pointer pt-1">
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
                    className="w-full py-2 rounded-lg bg-[#EDEDED] hover:bg-white text-[#0F0F10] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-45"
                  >
                    {busy
                      ? 'Importing'
                      : `Import ${preview.presetCount} view${preview.presetCount === 1 ? '' : 's'}`}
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

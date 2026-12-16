import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  FileArchive,
  FilePlus2,
  FileText,
  FolderTree,
  Image as ImageIcon,
  Layers,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useExportTray, ZipExportOutcome } from '../context/ExportTrayContext';
import { formatBytes, triggerBrowserDownload } from '../engines/pdfUtils';

function defaultArchiveName(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `pdfno_export_${y}-${m}-${d}`;
}

export const BatchExportTray: React.FC = () => {
  const {
    items,
    drawerOpen,
    setDrawerOpen,
    addLocalFiles,
    toggleSelect,
    setAllSelected,
    renameItem,
    removeItem,
    clearItems,
    exportSelectedAsZip,
  } = useExportTray();

  const [archiveName, setArchiveName] = useState<string>(() => defaultArchiveName());
  const [groupByType, setGroupByType] = useState<boolean>(false);
  const [unpackNestedZips, setUnpackNestedZips] = useState<boolean>(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(null);
  const [outcome, setOutcome] = useState<ZipExportOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [draggingOver, setDraggingOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, setDrawerOpen]);

  const selectedItems = items.filter((it) => it.selected);
  const selectedTotalBytes = selectedItems.reduce((sum, it) => sum + it.sizeBytes, 0);
  const allTotalBytes = items.reduce((sum, it) => sum + it.sizeBytes, 0);
  const hasNestedZipSelected = selectedItems.some(
    (it) => it.outputKind === 'zip' || it.fileName.toLowerCase().endsWith('.zip')
  );
  const allSelected = items.length > 0 && selectedItems.length === items.length;

  const handleRunExport = async () => {
    if (exporting || selectedItems.length === 0) return;
    setExporting(true);
    setError(null);
    setOutcome(null);
    try {
      const res = await exportSelectedAsZip(
        {
          archiveName,
          groupByType,
          unpackNestedZips,
        },
        (percent, label) => setProgress({ percent, label })
      );
      setOutcome(res);
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to build ZIP archive.');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const handleLocalAdd = async (files: File[]) => {
    if (files.length === 0) return;
    setOutcome(null);
    setError(null);
    await addLocalFiles(files);
  };

  return (
    <>
      {/* Compact Floating Trigger Bar (visible only when >= 1 processed item is staged & drawer closed) */}
      {items.length > 0 && !drawerOpen && (
        <div
          data-testid="floating-zip-tray"
          className="animate-pdfno-sheet mb-safe fixed bottom-3 left-3 right-3 z-40 flex items-center justify-between gap-2 rounded-xl border border-[#E5E8EF] bg-white p-1.5 pl-3.5 shadow-[0_14px_34px_-12px_rgba(24,25,32,0.25)] sm:bottom-4 sm:left-auto sm:right-4 sm:justify-start"
        >
          <button
            type="button"
            data-testid="open-zip-tray-btn"
            onClick={() => {
              setOutcome(null);
              setDrawerOpen(true);
            }}
            className="flex min-h-[44px] items-center gap-2.5 text-left sm:min-h-0"
          >
            <FileArchive className="h-4 w-4 shrink-0 text-[#E5322D]" />
            <div className="leading-tight">
              <div className="font-display text-xs font-bold text-[#181920]">
                ZIP Batch ({items.length})
              </div>
              <div className="font-mono text-[11px] text-[#666B7A] tabular-nums">
                {formatBytes(allTotalBytes)} ready
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setOutcome(null);
              setDrawerOpen(true);
            }}
            className="pdfno-press ml-1 inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3.5 py-2 font-display text-xs font-bold text-white transition-colors hover:bg-[#CC2621] sm:min-h-0 sm:px-3"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export ZIP</span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Sheet / Desktop Slide-Over Batch ZIP Export Drawer */}
      {drawerOpen && (
        <div
          className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-end bg-[#181920]/45 backdrop-blur-[2px] sm:items-stretch"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Batch ZIP Export"
            data-testid="batch-export-drawer"
            onClick={(e) => e.stopPropagation()}
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingOver(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) return;
              setDraggingOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingOver(false);
              const list = Array.from(e.dataTransfer.files);
              handleLocalAdd(list);
            }}
            className="animate-pdfno-sheet-drawer flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-2xl border-t border-[#ECEEF2] bg-white shadow-2xl sm:h-full sm:max-h-none sm:rounded-none sm:border-l sm:border-t-0"
          >
            <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
            {/* Header */}
            <div className="flex items-center justify-between gap-2.5 border-b border-[#ECEEF2] px-4 pb-3.5 pt-3 sm:px-5 sm:py-4">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF1F1] text-[#E5322D]">
                  <FileArchive className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-base font-extrabold text-[#181920]">
                    Batch ZIP Export
                  </h2>
                  <p className="truncate font-mono text-xs text-[#666B7A] tabular-nums">
                    {selectedItems.length} of {items.length} selected ·{' '}
                    {formatBytes(selectedTotalBytes)}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,application/pdf,image/*,.zip,.docx,.csv,.txt"
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    handleLocalAdd(list);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  data-testid="zip-tray-add-files-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="pdfno-press inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-[#FAFBFD] px-2.5 text-xs font-semibold text-[#373A46] transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D] sm:h-auto sm:py-1.5"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>Add files</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close Batch ZIP Export"
                  className="pdfno-press flex h-10 w-10 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F6F7FA] hover:text-[#181920] sm:h-8 sm:w-8"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Bulk Selection Controls */}
            {items.length > 0 && (
              <div className="flex items-center justify-between border-b border-[#F1F3F7] bg-[#FAFBFD] px-4 py-2.5 text-xs sm:px-5">
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 font-semibold text-[#373A46] sm:min-h-0">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => setAllSelected(e.target.checked)}
                    className="h-4 w-4 rounded border-[#CFD4DF] accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                  />
                  <span>{allSelected ? 'Deselect all' : 'Select all'}</span>
                </label>

                <button
                  type="button"
                  data-testid="zip-tray-clear-btn"
                  onClick={() => {
                    clearItems();
                    setOutcome(null);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1 font-medium text-[#666B7A] transition-colors hover:text-[#E5322D] sm:min-h-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear tray</span>
                </button>
              </div>
            )}

            {/* Staged Items List */}
            <div
              className={`flex-1 overflow-y-auto overscroll-contain px-4 py-4 transition-colors sm:px-5 ${
                draggingOver ? 'bg-[#FFF5F5]' : 'bg-white'
              }`}
            >
              {items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#DCE0E8] px-6 py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F6F7FA] text-[#666B7A]">
                    <FileArchive className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 font-display text-base font-bold text-[#181920]">
                    No files staged for ZIP yet
                  </h3>
                  <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#666B7A]">
                    Click &ldquo;Add to ZIP Batch&rdquo; after processing any PDF or image across
                    PDFno — or drop files right here to bundle them into one zipped archive.
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="pdfno-press mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#E5322D] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#CC2621] sm:min-h-0"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    <span>Add PDFs or images</span>
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-[#F1F3F7]" data-testid="zip-tray-list">
                  {items.map((item) => {
                    const isEditing = editingId === item.id;
                    return (
                      <li
                        key={item.id}
                        className="flex items-center gap-3 py-3 first:pt-0"
                      >
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={() => toggleSelect(item.id)}
                          aria-label={`Select ${item.fileName}`}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-[#CFD4DF] accent-[#E5322D] sm:h-4 sm:w-4"
                        />

                        {/* Preview / Kind Icon */}
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.fileName}
                            className="h-10 w-10 shrink-0 rounded-lg border border-[#ECEEF2] bg-checkerboard object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#ECEEF2] bg-[#FAFBFD] text-[#E5322D]">
                            {item.outputKind === 'image' ? (
                              <ImageIcon className="h-4 w-4" />
                            ) : item.outputKind === 'zip' ? (
                              <FileArchive className="h-4 w-4" />
                            ) : (
                              <FileText className="h-4 w-4" />
                            )}
                          </div>
                        )}

                        {/* File Name & Metadata */}
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                renameItem(item.id, editingDraft);
                                setEditingId(null);
                              }}
                              className="flex items-center gap-1"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={editingDraft}
                                onChange={(e) => setEditingDraft(e.target.value)}
                                onBlur={() => {
                                  renameItem(item.id, editingDraft);
                                  setEditingId(null);
                                }}
                                className="w-full rounded border border-[#E5322D] px-2 py-1 font-mono text-base text-[#181920] focus:outline-none sm:py-0.5 sm:text-xs"
                              />
                              <button
                                type="submit"
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-emerald-600 hover:bg-emerald-50 sm:h-7 sm:w-7"
                                aria-label="Save filename"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              title="Click to rename inside archive"
                              onClick={() => {
                                setEditingId(item.id);
                                setEditingDraft(item.fileName);
                              }}
                              className="block max-w-full truncate text-left font-display text-[13px] font-bold text-[#181920] transition-colors hover:text-[#E5322D]"
                            >
                              {item.fileName}
                            </button>
                          )}
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#666B7A]">
                            <span className="font-mono uppercase">{item.outputKind}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatBytes(item.sizeBytes)}
                            </span>
                            {item.sourceLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{item.sourceLabel}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Quick Single Download & Remove */}
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              triggerBrowserDownload(item.bytes, item.fileName, item.mimeType)
                            }
                            title={`Download ${item.fileName} individually`}
                            aria-label={`Download ${item.fileName}`}
                            className="flex h-10 w-10 items-center justify-center rounded-md text-[#666B7A] transition-colors hover:bg-[#F6F7FA] hover:text-[#181920] sm:h-7 sm:w-7"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            title="Remove from ZIP batch"
                            aria-label={`Remove ${item.fileName}`}
                            className="flex h-10 w-10 items-center justify-center rounded-md text-[#8A909E] transition-colors hover:bg-[#FFF1F1] hover:text-[#E5322D] sm:h-7 sm:w-7"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Footer Controls & Archive Builder */}
            <div className="pb-safe border-t border-[#ECEEF2] bg-[#FAFBFD] px-5 pt-4 sm:py-4">
              <div className="space-y-3">
                {/* Archive Filename */}
                <div>
                  <label
                    htmlFor="pdfno-zip-name"
                    className="block text-[11px] font-semibold text-[#525665]"
                  >
                    ZIP archive filename
                  </label>
                  <div className="mt-1 flex items-center overflow-hidden rounded-lg border border-[#DCE0E8] bg-white focus-within:border-[#E5322D]">
                    <input
                      id="pdfno-zip-name"
                      type="text"
                      value={archiveName}
                      onChange={(e) => setArchiveName(e.target.value)}
                      placeholder="pdfno_export"
                      className="w-full px-3 py-2 font-mono text-base text-[#181920] focus:outline-none sm:text-xs"
                    />
                    <span className="border-l border-[#ECEEF2] bg-[#FAFBFD] px-2.5 py-2 font-mono text-xs font-semibold text-[#666B7A]">
                      .zip
                    </span>
                  </div>
                </div>

                {/* Folder Organization Toggle */}
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#ECEEF2]/70 p-1">
                  <button
                    type="button"
                    onClick={() => setGroupByType(false)}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                      !groupByType
                        ? 'bg-white text-[#181920] shadow-xs'
                        : 'text-[#525665] hover:text-[#181920]'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Flat folder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupByType(true)}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                      groupByType
                        ? 'bg-white text-[#181920] shadow-xs'
                        : 'text-[#525665] hover:text-[#181920]'
                    }`}
                  >
                    <FolderTree className="h-3.5 w-3.5" />
                    <span>Group pdfs/ &amp; images/</span>
                  </button>
                </div>

                {/* Unpack Nested ZIP Option */}
                {hasNestedZipSelected && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#373A46]">
                    <input
                      type="checkbox"
                      checked={unpackNestedZips}
                      onChange={(e) => setUnpackNestedZips(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#CFD4DF] accent-[#E5322D]"
                    />
                    <span>Merge contents of nested ZIP outputs into one archive</span>
                  </label>
                )}

                {/* Live JSZip Compression Progress */}
                {progress && (
                  <div className="rounded-lg border border-[#ECEEF2] bg-white p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-[#373A46]">{progress.label}</span>
                      <span className="font-mono font-bold text-[#E5322D] tabular-nums">
                        {progress.percent}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
                      <div
                        className="h-full rounded-full bg-[#E5322D] transition-all duration-150"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Success Outcome Banner */}
                {outcome && (
                  <div
                    role="status"
                    data-testid="zip-export-success"
                    className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <div>
                      <div className="font-semibold">
                        Exported {outcome.archiveName} ({outcome.fileCount}{' '}
                        {outcome.fileCount === 1 ? 'file' : 'files'})
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-emerald-800 tabular-nums">
                        {formatBytes(outcome.zipSizeBytes)} · {outcome.durationMs} ms local · 0 B
                        uploaded
                      </div>
                    </div>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#E5322D]/30 bg-[#FFF1F1] px-3 py-2 text-xs text-[#991B1B]"
                  >
                    {error}
                  </div>
                )}

                {/* Primary Export CTA */}
                <button
                  type="button"
                  data-testid="export-zip-archive-btn"
                  disabled={exporting || selectedItems.length === 0}
                  onClick={handleRunExport}
                  className="pdfno-press flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E5322D] px-5 py-3 font-display text-sm font-bold text-white shadow-[0_6px_18px_-6px_rgba(229,50,45,0.45)] transition-colors hover:bg-[#CC2621] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {exporting
                      ? 'Building ZIP archive...'
                      : selectedItems.length > 0
                        ? `Download ZIP Archive (${selectedItems.length} ${selectedItems.length === 1 ? 'file' : 'files'} · ${formatBytes(selectedTotalBytes)})`
                        : 'Select files to export as ZIP'}
                  </span>
                </button>

                <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#666B7A]">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Zipped locally in memory via JSZip · 0 B uploaded</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

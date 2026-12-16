import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FilePlus2,
  FileText,
  Link2,
  Lock,
  Pencil,
  RotateCcw,
  Share2,
  ShieldCheck,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { useExportTray } from '../context/ExportTrayContext';
import { PDF_HANDOFF_TARGETS, TOOL_MAP } from '../data/tools';
import {
  trackFileDownload,
  trackFileLoaded,
  trackShare,
  trackToolComplete,
} from '../engines/analytics';
import {
  formatBytes,
  sanitizeOutputFileName,
  splitFileNameExt,
  triggerBrowserDownload,
} from '../engines/pdfUtils';
import {
  getCategoryLabel,
  getCategoryPath,
  getHomePath,
  getToolPath,
  getToolShareUrl,
  readToolFromLocation,
} from '../engines/router';
import { useOnlineStatus } from '../hooks/usePWA';
import {
  LoadedFile,
  ProcessingResult,
  ProgressState,
  ToolCategory,
  ToolDefinition,
  ToolId,
} from '../types/pdfno';
import { ToolIcon } from './ToolIcon';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="mb-safe fixed bottom-4 left-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-lg border border-[#181920] bg-[#181920] px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#E5322D]" />
      <span className="truncate">Offline Mode — All local PDFno tools remain ready</span>
    </div>
  );
};

/**
 * Prevents accidental loss of unsaved edits (signatures, redactions, annotations, form entries)
 * if the user refreshes or closes the browser tab before exporting.
 */
export function useUnsavedWorkWarning(hasUnsavedEdits: boolean): void {
  useEffect(() => {
    if (!hasUnsavedEdits) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedEdits]);
}

/**
 * Non-blocking advisory notices for workspaces:
 * 1) Proactive Password-Locked PDF prompt with 1-click in-memory handoff to Unlock PDF.
 * 2) Large file / high page count RAM notice so mobile/lower-RAM users stay informed.
 */
export const LargeFileMemoryNotice: React.FC<{
  files: LoadedFile[];
  pageCount?: number;
  heavyRasterTool?: boolean;
  className?: string;
}> = ({ files, pageCount, heavyRasterTool = false, className = '' }) => {
  const [dismissedSig, setDismissedSig] = useState<string>('');

  const isUnlockRoute = readToolFromLocation() === 'unlock-pdf';
  const lockedFiles = isUnlockRoute ? [] : files.filter((f) => f.kind === 'pdf' && f.isEncrypted);

  const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
  const effectivePages =
    pageCount ?? files.reduce((sum, f) => sum + (f.pageCount || 0), 0);

  const isCompactDevice =
    typeof window !== 'undefined' && window.innerWidth < 768;

  const byteThreshold = heavyRasterTool
    ? isCompactDevice
      ? 30 * 1024 * 1024
      : 50 * 1024 * 1024
    : isCompactDevice
      ? 45 * 1024 * 1024
      : 75 * 1024 * 1024;

  const pageThreshold = heavyRasterTool
    ? isCompactDevice
      ? 50
      : 100
    : isCompactDevice
      ? 100
      : 180;

  const isLargeSize = totalBytes >= byteThreshold;
  const isHighPages = effectivePages >= pageThreshold;
  const signature = `${files.length}:${totalBytes}:${effectivePages}`;
  const showMemoryNotice = (isLargeSize || isHighPages) && dismissedSig !== signature;

  if (lockedFiles.length === 0 && !showMemoryNotice) {
    return null;
  }

  return (
    <div className={`space-y-2.5 ${className}`}>
      {lockedFiles.length > 0 && (
        <div
          role="alert"
          data-testid="encrypted-pdf-notice"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] px-4 py-3 text-left text-xs text-[#7F1D1D]"
        >
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#E5322D]" />
            <div className="leading-relaxed">
              <strong className="font-display font-bold text-[#181920]">
                Password-locked PDF detected (
                {lockedFiles.length === 1
                  ? lockedFiles[0].name
                  : `${lockedFiles.length} encrypted PDFs`}
                )
              </strong>{' '}
              — Encrypted PDFs need to be unlocked locally before merging, editing, compressing, or
              redacting.
            </div>
          </div>
          <button
            type="button"
            data-testid="handoff-to-unlock-btn"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('pdfno:handoff', {
                  detail: { toolId: 'unlock-pdf' as ToolId, files: lockedFiles },
                })
              );
            }}
            className="pdfno-press inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#E5322D] px-3 py-1.5 font-display text-xs font-bold text-white transition-colors hover:bg-[#CC2621]"
          >
            <span>Open in Unlock PDF</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showMemoryNotice && (
        <div
          role="status"
          data-testid="large-file-memory-notice"
          className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-left text-xs text-amber-950"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="leading-relaxed">
              <strong className="font-display font-bold">
                Large local job ({formatBytes(totalBytes)}
                {effectivePages > 0 ? ` · ${effectivePages} pages` : ''})
              </strong>{' '}
              — PDFno processes everything strictly in your browser&apos;s RAM with zero uploads.
              {heavyRasterTool
                ? ' Heavy page-rendering tools may take a moment or hit tab memory limits on phones—splitting into smaller batches keeps performance smooth.'
                : ' On mobile browsers or low-RAM devices, processing in smaller batches avoids tab reloads.'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissedSig(signature)}
            aria-label="Dismiss large file notice"
            className="rounded-md p-1 text-amber-700 transition-colors hover:bg-amber-100 hover:text-amber-950"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

interface WorkspaceErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class WorkspaceErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset: () => void },
  WorkspaceErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; onReset: () => void }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): WorkspaceErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected processing error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-xl border border-[#ECEEF2] bg-white p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#FFF1F1] text-[#E5322D]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-bold text-[#181920]">
            This workspace hit an unexpected file error
          </h2>
          <p className="mt-2 text-sm text-[#666B7A]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              this.props.onReset();
            }}
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#E5322D] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#CC2621]"
          >
            <RotateCcw className="h-4 w-4" />
            Reset Tool
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const WorkspaceBreadcrumb: React.FC<{
  tool: ToolDefinition;
  onGoHome: () => void;
  onSelectCategory?: (category: ToolCategory) => void;
  rightSlot?: React.ReactNode;
}> = ({ tool, onGoHome, onSelectCategory, rightSlot }) => {
  const [copiedUrl, setCopiedUrl] = useState(false);

  const cleanToolPath = getToolPath(tool.id);
  const categoryPath = getCategoryPath(tool.category);
  const categoryLabel = getCategoryLabel(tool.category);
  const showCategoryCrumb = tool.category !== 'automate';

  const handleCopyToolUrl = async () => {
    const cleanUrl = getToolShareUrl(tool.id);
    try {
      await navigator.clipboard.writeText(cleanUrl);
    } catch {
      // Clipboard fallback ignored
    }
    trackShare(tool.id, 'copy-top-bar');
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  return (
    <div className="border-b border-[#ECEEF2] bg-white">
      <div className="animate-pdfno-breadcrumb mx-auto flex max-w-[1320px] items-center justify-between gap-2 px-4 py-2 sm:gap-3 sm:px-6 sm:py-2.5 lg:px-8">
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1.5 text-xs sm:gap-2.5">
            <li className="shrink-0">
              <a
                href={getHomePath()}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    onGoHome();
                  }
                }}
                className="pdfno-press group inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-2.5 font-semibold text-[#373A46] transition-colors duration-150 hover:border-[#E5322D] hover:text-[#E5322D] sm:h-auto sm:py-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-x-0.5" />
                <span className="hidden min-[400px]:inline">All Tools</span>
                <span className="min-[400px]:hidden">Tools</span>
              </a>
            </li>

            {showCategoryCrumb && (
              <>
                <li aria-hidden="true" className="hidden shrink-0 text-[#CBD0DC] sm:block">
                  /
                </li>
                <li className="hidden shrink-0 sm:block">
                  <a
                    href={categoryPath}
                    onClick={(e) => {
                      if (
                        onSelectCategory &&
                        !e.metaKey &&
                        !e.ctrlKey &&
                        !e.shiftKey &&
                        !e.altKey &&
                        e.button === 0
                      ) {
                        e.preventDefault();
                        onSelectCategory(tool.category);
                      }
                    }}
                    className="whitespace-nowrap font-medium text-[#525665] transition-colors duration-150 hover:text-[#E5322D]"
                  >
                    {categoryLabel}
                  </a>
                </li>
              </>
            )}

            <li aria-hidden="true" className="shrink-0 text-[#CBD0DC]">
              /
            </li>

            <li className="flex min-w-0 items-center gap-2">
              <span className="hidden shrink-0 sm:inline-flex">
                <ToolIcon name={tool.iconName} bg={tool.iconBg} size="sm" />
              </span>
              <h1
                aria-current="page"
                className="truncate font-display text-[13.5px] font-bold tracking-[-0.01em] text-[#181920] sm:text-[14.5px]"
              >
                {tool.title}
              </h1>
            </li>
          </ol>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {rightSlot}
          <button
            type="button"
            data-testid="breadcrumb-copy-link-btn"
            onClick={handleCopyToolUrl}
            aria-label={`Copy direct link (${cleanToolPath})`}
            title={`Copy direct link (${cleanToolPath})`}
            className="pdfno-press inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-[#FAFBFD] px-2.5 text-xs font-semibold text-[#373A46] transition-colors hover:border-[#181920] hover:bg-white hover:text-[#181920] sm:h-auto sm:w-auto sm:py-1.5"
          >
            {copiedUrl ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span className="hidden text-emerald-700 sm:inline">Copied</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5 text-[#666B7A]" />
                <span className="hidden font-mono text-[11.5px] font-medium text-[#525665] md:inline">
                  {cleanToolPath}
                </span>
                <span className="hidden sm:inline md:hidden">Copy link</span>
              </>
            )}
          </button>
          <button
            type="button"
            data-testid="breadcrumb-share-btn"
            onClick={() => {
              window.dispatchEvent(new CustomEvent('pdfno:open-share'));
            }}
            className="pdfno-press inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#181920] px-3 text-xs font-bold text-white transition-colors hover:bg-[#E5322D] sm:h-auto sm:py-1.5"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Share</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Clean iLovePDF / PurePDF Centered Oversized Crimson Dropzone + Sample Loader
 */
export const ToolDropzone: React.FC<{
  tool: ToolDefinition;
  onFilesSelected: (files: File[]) => void;
  onLoadSample?: () => void;
  sampleLabel?: string;
  onLoadBulkSample?: () => void;
  bulkSampleLabel?: string;
  error?: string | null;
  secondaryAction?: React.ReactNode;
}> = ({
  tool,
  onFilesSelected,
  onLoadSample,
  sampleLabel,
  onLoadBulkSample,
  bulkSampleLabel,
  error,
  secondaryAction,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const list = Array.from(e.dataTransfer.files);
    if (list.length > 0) {
      const picked = tool.multiple ? list : [list[0]];
      trackFileLoaded(tool.id, picked.length);
      onFilesSelected(picked);
    }
  };

  const ctaLabel =
    tool.inputKind === 'image'
      ? tool.multiple
        ? 'Select images'
        : 'Select image'
      : tool.inputKind === 'mixed'
        ? 'Select PDF or image'
        : tool.multiple
          ? 'Select PDF files'
          : 'Select PDF file';

  return (
    <div className="animate-pdfno-fade-up mx-auto flex min-h-[calc(100dvh-108px)] max-w-3xl flex-col items-center justify-start px-4 pb-8 pt-6 text-center sm:justify-center sm:py-12">
      <ToolIcon name={tool.iconName} bg={tool.iconBg} size="lg" />
      <h2 className="mt-4 font-display text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-[#181920] [text-wrap:balance] sm:mt-5 sm:text-4xl">
        {tool.title}
      </h2>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-[#666B7A] sm:mt-2.5 sm:text-[15px]">
        {tool.longDesc}
      </p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`mt-6 w-full rounded-2xl border-2 border-dashed bg-white px-5 py-9 shadow-[0_8px_30px_-18px_rgba(24,25,32,0.1)] transition-[transform,border-color,background-color] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform sm:mt-8 sm:px-14 sm:py-14 ${
          dragging
            ? 'scale-[1.01] border-[#E5322D] bg-[#FFF5F5]'
            : 'border-[#D5DAE5] hover:border-[#E5322D]/60'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={tool.accept}
          multiple={tool.multiple}
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) {
              trackFileLoaded(tool.id, list.length);
              onFilesSelected(list);
            }
            e.target.value = '';
          }}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="pdfno-press inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#E5322D] px-8 py-3.5 font-display text-[16px] font-bold text-white shadow-[0_6px_18px_-6px_rgba(229,50,45,0.55)] transition-colors duration-150 hover:bg-[#CC2621] sm:min-h-[56px] sm:w-auto sm:gap-3 sm:px-10 sm:py-4 sm:text-[17px]"
        >
          <Upload className="h-5 w-5" />
          {ctaLabel}
        </button>

        <p className="mt-3.5 text-[13px] text-[#666B7A] sm:mt-4 sm:text-sm">
          or drop 1 or multiple {tool.inputKind === 'image' ? 'images' : 'files'} here for single or{' '}
          <strong className="font-semibold text-[#181920]">bulk batch</strong> processing
        </p>

        {(onLoadSample || onLoadBulkSample || secondaryAction) && (
          <div className="mt-5 flex flex-col items-stretch justify-center gap-2 border-t border-[#F1F3F7] pt-5 sm:mt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
            {onLoadSample && (
              <button
                type="button"
                onClick={() => {
                  trackFileLoaded(tool.id, 1);
                  onLoadSample();
                }}
                className="pdfno-press inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#E5E8EF] bg-[#F6F7FA] px-4 py-2 text-xs font-semibold text-[#373A46] transition-colors duration-150 hover:border-[#181920] hover:bg-white hover:text-[#181920] sm:min-h-0 sm:w-auto"
              >
                <FileText className="h-3.5 w-3.5 text-[#666B7A]" />
                {sampleLabel || 'Try with Sample File'}
              </button>
            )}
            {onLoadBulkSample && (
              <button
                type="button"
                onClick={() => {
                  trackFileLoaded(tool.id, 2);
                  onLoadBulkSample();
                }}
                className="pdfno-press inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#E5E8EF] bg-white px-4 py-2 text-xs font-semibold text-[#373A46] transition-colors duration-150 hover:border-[#181920] hover:text-[#181920] sm:min-h-0 sm:w-auto"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-[#666B7A]" />
                {bulkSampleLabel || 'Try Bulk Mode (2 Sample Files)'}
              </button>
            )}
            {secondaryAction}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 flex w-full items-start gap-3 rounded-xl border border-[#E5322D]/30 bg-[#FFF1F1] p-4 text-left text-sm text-[#991B1B]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E5322D]" />
          <span>{error}</span>
        </div>
      )}

      <p className="mt-6 text-xs text-[#666B7A]">
        Zero server uploads · No file limits · No watermarks · Works offline
      </p>
    </div>
  );
};

export const ProgressBarCard: React.FC<{
  progress: ProgressState;
  onCancel?: () => void;
}> = ({ progress, onCancel }) => {
  if (!progress.active) return null;

  return (
    <div className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#181920]/45 p-4 backdrop-blur-[2px]">
      <div className="animate-pdfno-modal w-full max-w-md rounded-2xl border border-[#ECEEF2] bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between gap-4">
          <h3 className="font-display text-base font-bold text-[#181920]">
            Processing locally...
          </h3>
          <span className="font-mono text-sm font-semibold text-[#E5322D] tabular-nums">
            {progress.percent}%
          </span>
        </div>
        <p className="mt-1.5 text-sm text-[#666B7A]">{progress.label}</p>
        <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
          <div
            className="h-full w-full origin-left rounded-full bg-[#E5322D] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform"
            style={{
              transform: `scaleX(${Math.max(4, Math.min(100, progress.percent)) / 100})`,
            }}
          />
        </div>
        {onCancel && (
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E8EF] px-3.5 py-1.5 text-xs font-semibold text-[#373A46] hover:border-[#E5322D] hover:text-[#E5322D]"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * Crisp Completion View with Exact Tabular Byte Delta + Download + Instant Tool Handoff
 */
export const ResultView: React.FC<{
  result: ProcessingResult;
  onStartOver: () => void;
  onHandoffPdf?: (targetTool: ToolId, file: LoadedFile) => void;
}> = ({ result, onStartOver, onHandoffPdf }) => {
  const [copied, setCopied] = useState(false);
  const { stem: initialStem, ext: lockedExt } = splitFileNameExt(result.fileName);
  const [customStem, setCustomStem] = useState(initialStem);
  const { items: trayItems, addResult, hasResult, setDrawerOpen } = useExportTray();
  const inZipTray = hasResult(result.id);

  useEffect(() => {
    setCustomStem(splitFileNameExt(result.fileName).stem);
    trackToolComplete(readToolFromLocation());
  }, [result.id, result.fileName]);

  const effectiveFileName = sanitizeOutputFileName(customStem, lockedExt, result.fileName);

  // Revoke any blob: preview URL cleanly when ResultView unmounts or swaps results
  useEffect(() => {
    const url = result.previewImageUrl;
    return () => {
      if (url && url.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
    };
  }, [result.previewImageUrl]);

  const deltaBytes = result.originalSizeBytes - result.outputSizeBytes;
  const savedPct =
    result.originalSizeBytes > 0
      ? Math.round((deltaBytes / result.originalSizeBytes) * 100)
      : 0;

  const handleShareTool = () => {
    const savingsText =
      savedPct > 0
        ? `Shrank a PDF by ${savedPct}% (${formatBytes(result.originalSizeBytes)} → ${formatBytes(result.outputSizeBytes)}) in my browser with 0 KB uploaded on PDFno.`
        : `Processed a PDF 100% locally in my browser with 0 KB uploaded, zero sign-up, and zero watermarks on PDFno.`;

    window.dispatchEvent(
      new CustomEvent('pdfno:open-share', {
        detail: { message: savingsText },
      })
    );
  };

  const handleHandoff = (targetId: ToolId) => {
    if (!onHandoffPdf || result.outputKind !== 'pdf') return;
    const nextFile: LoadedFile = {
      id: result.id,
      name: effectiveFileName,
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: result.outputSizeBytes,
      bytes: result.bytes.slice(),
      loadedAt: Date.now(),
    };
    onHandoffPdf(targetId, nextFile);
  };

  return (
    <div className="animate-pdfno-fade-up mx-auto max-w-3xl px-4 py-7 sm:py-12">
      <div className="rounded-2xl border border-[#ECEEF2] bg-white p-5 text-center shadow-[0_8px_30px_-18px_rgba(24,25,32,0.08)] sm:p-8">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
          <CheckCircle2 className="h-8 w-8" />
        </div>

        <h2 className="mt-4 font-display text-xl font-extrabold text-[#181920] sm:text-2xl">
          Your file is ready
        </h2>
        <p className="mt-1.5 text-[13.5px] text-[#666B7A] sm:mt-2 sm:text-sm">{result.summaryNote}</p>

        {/* Editable Output Filename + Exact Tabular Byte Comparison */}
        <div className="mt-5 flex flex-col items-center justify-center gap-3">
          <div className="flex min-h-[46px] w-full max-w-md items-center overflow-hidden rounded-xl border border-[#E5E8EF] bg-[#FAFBFD] transition-colors focus-within:border-[#E5322D] focus-within:bg-white sm:min-h-0">
            <span className="pl-3 text-[#8A909E]" aria-hidden="true">
              <Pencil className="h-3.5 w-3.5" />
            </span>
            <input
              type="text"
              data-testid="result-filename-input"
              aria-label="Output file name"
              value={customStem}
              onChange={(e) => setCustomStem(e.target.value)}
              placeholder={initialStem}
              className="w-full min-w-0 bg-transparent px-2.5 py-2 font-mono text-base font-medium text-[#181920] focus:outline-none sm:text-xs"
            />
            {lockedExt && (
              <span className="shrink-0 border-l border-[#E5E8EF] bg-[#F1F3F7] px-2.5 py-3 font-mono text-xs font-semibold text-[#525665] sm:py-2">
                {lockedExt}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-[#666B7A]">
            <span className="font-mono tabular-nums">
              {formatBytes(result.originalSizeBytes)} →{' '}
              <strong className="text-[#181920]">{formatBytes(result.outputSizeBytes)}</strong>
            </span>
            {savedPct > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  -{savedPct}% smaller
                </span>
              </>
            )}
          </div>
        </div>

        <div className="mt-6 flex flex-col items-stretch justify-center gap-2.5 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={() => {
              trackFileDownload(readToolFromLocation(), result.outputKind);
              triggerBrowserDownload(result.bytes, effectiveFileName, result.mimeType);
            }}
            className="pdfno-press inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#E5322D] px-8 py-3.5 font-display text-base font-bold text-white shadow-[0_6px_18px_-6px_rgba(229,50,45,0.5)] transition-colors duration-150 hover:bg-[#CC2621] sm:w-auto"
          >
            <Download className="h-5 w-5" />
            Download {result.outputKind.toUpperCase()}
          </button>

          <div className="grid grid-cols-2 gap-2.5 sm:contents">
            <button
              type="button"
              data-testid="add-to-zip-batch-btn"
              onClick={() => {
                if (inZipTray) {
                  setDrawerOpen(true);
                } else {
                  addResult({ ...result, fileName: effectiveFileName });
                }
              }}
              className={`pdfno-press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-xs font-semibold transition-colors duration-150 sm:min-h-[52px] sm:px-5 sm:py-3.5 sm:text-sm ${
                inZipTray
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-[#E5E8EF] bg-white text-[#373A46] hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]'
              }`}
            >
              {inZipTray ? (
                <>
                  <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="truncate">ZIP ({trayItems.length})</span>
                </>
              ) : (
                <>
                  <FileArchive className="h-4 w-4 shrink-0" />
                  <span className="truncate">Add to ZIP</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onStartOver}
              className="pdfno-press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#E5E8EF] bg-white px-3.5 py-3 text-xs font-semibold text-[#373A46] transition-colors duration-150 hover:border-[#181920] sm:min-h-[52px] sm:px-5 sm:py-3.5 sm:text-sm"
            >
              <FilePlus2 className="h-4 w-4 shrink-0" />
              <span className="truncate">Process Another</span>
            </button>
          </div>
        </div>

        {/* Crisp Local Privacy Proof & 1-Click Share Strip */}
        <div className="mt-6 flex flex-col items-stretch gap-2.5 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] px-4 py-3 text-left text-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-[#4A4E5A]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="font-mono font-semibold text-[#181920] tabular-nums">0 B uploaded</span>
            {result.durationMs !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {result.durationMs >= 1000
                    ? `${(result.durationMs / 1000).toFixed(2)}s local`
                    : `${result.durationMs} ms local`}
                </span>
              </>
            )}
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden text-[#666B7A] sm:inline">Processed strictly in your browser</span>
          </div>
          <button
            type="button"
            data-testid="share-result-btn"
            onClick={handleShareTool}
            className="pdfno-press inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E5E8EF] bg-white px-3 py-1.5 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0 sm:w-auto"
          >
            <Share2 className="h-3.5 w-3.5 text-[#E5322D]" />
            <span>Share PDFno</span>
          </button>
        </div>

        {result.previewImageUrl && (
          <div className="mt-7 overflow-hidden rounded-xl border border-[#ECEEF2] bg-checkerboard p-4">
            <img
              src={result.previewImageUrl}
              alt="Output preview"
              className="mx-auto max-h-72 rounded-lg object-contain shadow-xs"
            />
          </div>
        )}

        {result.extraText !== undefined && (
          <div className="mt-7 text-left">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#666B7A]">Extracted Output Preview</span>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(result.extraText || '');
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E5E8EF] px-2.5 py-1 text-xs font-medium text-[#373A46] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy text'}
              </button>
            </div>
            <pre className="max-h-64 overflow-auto rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-4 font-mono text-xs leading-relaxed text-[#181920] whitespace-pre-wrap">
              {result.extraText || '(No text extracted)'}
            </pre>
          </div>
        )}
      </div>

      {/* Continue in Another Tool Handoff */}
      {result.outputKind === 'pdf' && onHandoffPdf && (
        <div className="mt-6 rounded-2xl border border-[#ECEEF2] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[#181920]">
              Continue with this PDF — zero re-upload
            </h3>
            <span className="text-xs text-[#666B7A]">Instant in-memory handoff</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {PDF_HANDOFF_TARGETS.map((tid, idx) => {
              const target = TOOL_MAP[tid];
              const isOddTrailing =
                idx === PDF_HANDOFF_TARGETS.length - 1 && PDF_HANDOFF_TARGETS.length % 2 === 1;
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => handleHandoff(tid)}
                  className={`pdfno-press group flex min-h-[44px] items-center gap-2 rounded-lg border border-[#ECEEF2] bg-[#F6F7FA] px-3 py-2 text-left text-xs font-semibold text-[#373A46] transition-colors duration-150 hover:border-[#E5322D] hover:bg-[#FFF1F1] hover:text-[#E5322D] sm:min-h-0 ${
                    isOddTrailing ? 'col-span-2 sm:col-span-1' : ''
                  }`}
                >
                  <ToolIcon name={target.iconName} bg={target.iconBg} size="sm" />
                  <span className="truncate">{target.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const PrimaryActionButton: React.FC<{
  label: string;
  onClick: () => void;
  disabled?: boolean;
}> = ({ label, onClick, disabled }) => (
  <button
    type="button"
    data-pdfno-primary-action="true"
    disabled={disabled}
    onClick={onClick}
    className="pdfno-press group flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#E5322D] px-6 py-3.5 font-display text-base font-bold text-white shadow-[0_6px_18px_-6px_rgba(229,50,45,0.45)] transition-colors duration-150 hover:bg-[#CC2621] disabled:cursor-not-allowed disabled:opacity-45"
  >
    <span>{label}</span>
    <ArrowRight className="h-5 w-5 transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0.5" />
  </button>
);

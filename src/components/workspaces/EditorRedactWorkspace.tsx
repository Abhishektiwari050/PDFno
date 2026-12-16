import React, { useEffect, useRef, useState } from 'react';
import {
  EyeOff,
  FileSignature,
  Highlighter,
  PenLine,
  Plus,
  ScanSearch,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { applyAnnotationsAndRedactions } from '../../engines/pdfCore';
import {
  destroyPdfJsDocument,
  loadPdfJsDocument,
  renderPageToCanvas,
  scanPdfForPiiMatches,
} from '../../engines/pdfRender';
import {
  bundleResultsToZip,
  fileToLoadedFile,
  formatBytes,
  generateSamplePdf,
  makeId,
} from '../../engines/pdfUtils';
import {
  AnnotationKind,
  CanvasAnnotation,
  LoadedFile,
  PiiMatch,
  ProcessingResult,
  ProgressState,
  ToolDefinition,
  ToolId,
} from '../../types/pdfno';
import {
  LargeFileMemoryNotice,
  PrimaryActionButton,
  ProgressBarCard,
  ResultView,
  ToolDropzone,
  useUnsavedWorkWarning,
} from '../WorkspaceChrome';

interface EditorRedactWorkspaceProps {
  tool: ToolDefinition;
  initialFiles: LoadedFile[];
  onHandoffPdf: (targetTool: ToolId, file: LoadedFile) => void;
}

export const EditorRedactWorkspace: React.FC<EditorRedactWorkspaceProps> = ({
  tool,
  initialFiles,
  onHandoffPdf,
}) => {
  const [files, setFiles] = useState<LoadedFile[]>(initialFiles);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const file = files[Math.min(activeFileIdx, Math.max(0, files.length - 1))] || null;
  const addMoreRef = useRef<HTMLInputElement>(null);
  const [pageCount, setPageCount] = useState(1);
  const [currentPage, setCurrentPage] = useState(0);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [pageAspect, setPageAspect] = useState(0.707);

  useEffect(() => {
    if (activeFileIdx >= files.length && files.length > 0) {
      setActiveFileIdx(files.length - 1);
    }
  }, [files.length, activeFileIdx]);

  const defaultMode: AnnotationKind =
    tool.id === 'redact-pdf' ? 'redact' : tool.id === 'sign-pdf' ? 'signature' : 'text';
  const [activeKind, setActiveKind] = useState<AnnotationKind>(defaultMode);
  const [color, setColor] = useState(tool.id === 'redact-pdf' ? '#000000' : '#E5322D');
  const [textInput, setTextInput] = useState('Reviewed & Approved');
  const [stampText, setStampText] = useState('CONFIDENTIAL');
  const [fontSize, setFontSize] = useState(16);
  const [annotations, setAnnotations] = useState<CanvasAnnotation[]>([]);

  // Drawing / dragging box state
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [draftPath, setDraftPath] = useState<Array<{ x: number; y: number }>>([]);
  const startPtRef = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  // Signature Pad Modal
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [sigTab, setSigTab] = useState<'draw' | 'type'>('draw');
  const [typedSig, setTypedSig] = useState('Alex Rivera');
  const [savedSigUrl, setSavedSigUrl] = useState<string | null>(null);
  const [hasDrawnSig, setHasDrawnSig] = useState(false);
  const [sigError, setSigError] = useState<string | null>(null);
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const sigDrawingRef = useRef(false);

  // Keyboard shortcuts: Escape closes signature modal, Cmd/Ctrl+Z undoes last annotation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sigModalOpen) {
        setSigModalOpen(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !sigModalOpen) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        setAnnotations((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sigModalOpen]);

  useEffect(() => {
    if (sigModalOpen) {
      setHasDrawnSig(false);
      setSigError(null);
    }
  }, [sigModalOpen]);

  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ active: false, percent: 0, label: '' });

  // Warn before closing/reloading tab if user has unsaved annotations, signatures, or redactions
  useUnsavedWorkWarning(Boolean(file && !result && annotations.length > 0));

  // Smart PII Auto-Redaction Scanner state
  const [piiMatches, setPiiMatches] = useState<PiiMatch[]>([]);
  const [piiScanned, setPiiScanned] = useState(false);
  const [piiScanning, setPiiScanning] = useState(false);
  const [customKeyword, setCustomKeyword] = useState('');

  const handleScanPii = async () => {
    if (!file) return;
    setError(null);
    setPiiScanning(true);
    try {
      const found = await scanPdfForPiiMatches(file.bytes, customKeyword);
      setPiiMatches(found);
      setPiiScanned(true);
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Unable to scan PDF text layer for PII.');
    } finally {
      setPiiScanning(false);
    }
  };

  const applyCheckedPiiToMask = () => {
    const chosen = piiMatches.filter((m) => m.selected);
    if (chosen.length === 0) return;
    const newBoxes: CanvasAnnotation[] = chosen.map((m) => ({
      id: makeId('redact_pii'),
      pageIndex: m.pageIndex,
      kind: 'redact',
      x: m.x,
      y: m.y,
      width: m.width,
      height: m.height,
      color: '#000000',
      strokeWidth: 2,
    }));
    setAnnotations((prev) => [...prev, ...newBoxes]);
  };

  // Render active page to crisp image
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    (async () => {
      try {
        const pdfDoc = await loadPdfJsDocument(file.bytes);
        if (cancelled) {
          await destroyPdfJsDocument(pdfDoc);
          return;
        }
        setPageCount(pdfDoc.numPages);
        const safePage = Math.min(currentPage + 1, pdfDoc.numPages);
        const { canvas, width, height } = await renderPageToCanvas(pdfDoc, safePage, 1.5);
        const url = canvas.toDataURL('image/jpeg', 0.92);
        canvas.width = 0;
        canvas.height = 0;
        await destroyPdfJsDocument(pdfDoc);
        if (!cancelled) {
          setPageUrl(url);
          setPageAspect(width / Math.max(1, height));
        }
      } catch (err: unknown) {
        if (!cancelled) setError((err as Error)?.message || 'Failed to load PDF page.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file, currentPage]);

  const handleSelectFiles = async (raw: File[]) => {
    setError(null);
    try {
      const loadedAll = await Promise.all(raw.map(fileToLoadedFile));
      const pdfs = loadedAll.filter((f) => f.kind === 'pdf');
      if (pdfs.length === 0) throw new Error('Please choose valid PDF files.');
      const wasEmpty = files.length === 0;
      setFiles((prev) => [...prev, ...pdfs]);
      if (wasEmpty) {
        setActiveFileIdx(0);
        setCurrentPage(0);
        setAnnotations([]);
        if (tool.id === 'sign-pdf' && !savedSigUrl) {
          setSigModalOpen(true);
        }
      }
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to read PDF.');
    }
  };

  const handleLoadSample = async () => {
    const sample = await generateSamplePdf('confidential');
    setFiles([sample]);
    setActiveFileIdx(0);
    setCurrentPage(0);
    setAnnotations([]);
    if (tool.id === 'sign-pdf' && !savedSigUrl) {
      setSigModalOpen(true);
    }
  };

  const handleLoadBulkSample = async () => {
    const [s1, s2] = await Promise.all([
      generateSamplePdf('confidential'),
      generateSamplePdf('report-v1'),
    ]);
    setFiles([s1, s2]);
    setActiveFileIdx(0);
    setCurrentPage(0);
    setAnnotations([]);
    if (tool.id === 'sign-pdf' && !savedSigUrl) {
      setSigModalOpen(true);
    }
  };

  const getNormalizedPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    const pt = getNormalizedPoint(e);

    if (activeKind === 'text') {
      if (!textInput.trim()) return;
      setAnnotations((prev) => [
        ...prev,
        {
          id: makeId('ann'),
          pageIndex: currentPage,
          kind: 'text',
          x: pt.x,
          y: pt.y,
          width: 0.35,
          height: 0.04,
          color,
          strokeWidth: 2,
          text: textInput.trim(),
          fontSize,
        },
      ]);
      return;
    }

    if (activeKind === 'stamp') {
      setAnnotations((prev) => [
        ...prev,
        {
          id: makeId('ann'),
          pageIndex: currentPage,
          kind: 'stamp',
          x: pt.x,
          y: pt.y,
          width: 0.3,
          height: 0.05,
          color: '#E5322D',
          strokeWidth: 2,
          text: stampText,
          fontSize: 20,
        },
      ]);
      return;
    }

    if (activeKind === 'signature') {
      if (!savedSigUrl) {
        setSigModalOpen(true);
        return;
      }
      setAnnotations((prev) => [
        ...prev,
        {
          id: makeId('ann'),
          pageIndex: currentPage,
          kind: 'signature',
          x: Math.max(0, pt.x - 0.14),
          y: Math.max(0, pt.y - 0.04),
          width: 0.28,
          height: 0.085,
          color: '#181920',
          strokeWidth: 2,
          imageDataUrl: savedSigUrl,
        },
      ]);
      return;
    }

    startPtRef.current = pt;
    if (activeKind === 'draw') {
      setDraftPath([pt]);
    } else {
      setDraftBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startPtRef.current || !stageRef.current) return;
    const pt = getNormalizedPoint(e);
    if (activeKind === 'draw') {
      setDraftPath((prev) => [...prev, pt]);
    } else {
      const sx = startPtRef.current.x;
      const sy = startPtRef.current.y;
      setDraftBox({
        x: Math.min(sx, pt.x),
        y: Math.min(sy, pt.y),
        w: Math.abs(pt.x - sx),
        h: Math.abs(pt.y - sy),
      });
    }
  };

  const handlePointerUp = () => {
    if (!startPtRef.current) return;
    if (activeKind === 'draw' && draftPath.length > 1) {
      setAnnotations((prev) => [
        ...prev,
        {
          id: makeId('ann'),
          pageIndex: currentPage,
          kind: 'draw',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          color,
          strokeWidth: 2.5,
          points: draftPath,
        },
      ]);
    } else if (draftBox && draftBox.w > 0.01 && draftBox.h > 0.008) {
      setAnnotations((prev) => [
        ...prev,
        {
          id: makeId('ann'),
          pageIndex: currentPage,
          kind: activeKind,
          x: draftBox.x,
          y: draftBox.y,
          width: draftBox.w,
          height: draftBox.h,
          color: activeKind === 'redact' ? '#000000' : activeKind === 'highlight' ? '#FACC15' : color,
          strokeWidth: 2,
        },
      ]);
    }
    startPtRef.current = null;
    setDraftBox(null);
    setDraftPath([]);
  };

  const handleSaveSignatureFromPad = () => {
    if (sigTab === 'draw') {
      if (!hasDrawnSig || !sigCanvasRef.current) {
        setSigError('Draw your signature on the pad first, or switch to Type Signature.');
        return;
      }
      setSavedSigUrl(sigCanvasRef.current.toDataURL('image/png'));
    } else {
      const c = document.createElement('canvas');
      c.width = 560;
      c.height = 170;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#111827';
      ctx.font = 'italic 600 62px Georgia, "Times New Roman", serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(typedSig.trim() || 'Signature', 24, 90);
      setSavedSigUrl(c.toDataURL('image/png'));
      c.width = 0;
      c.height = 0;
    }
    setSigError(null);
    setActiveKind('signature');
    setSigModalOpen(false);
  };

  const handleExport = async () => {
    if (!file || files.length === 0) return;

    // In Bulk Redact mode, allow 1-click Auto-Scan & Burn across every queued PDF even before drawing manually
    const isBulkRedact = tool.id === 'redact-pdf' && files.length > 1;
    if (!isBulkRedact && annotations.length === 0) {
      setError('Add at least one redaction, signature, text, or mark on the page before exporting.');
      return;
    }

    setError(null);
    const t0 = performance.now();
    setProgress({
      active: true,
      percent: 12,
      label:
        files.length > 1
          ? `Running bulk ${tool.title} across ${files.length} PDFs...`
          : 'Baking edits into PDF locally...',
    });

    try {
      if (files.length === 1) {
        const res = await applyAnnotationsAndRedactions(file, annotations, (percent, label) =>
          setProgress({ active: true, percent, label })
        );
        setResult({ ...res, durationMs: Math.max(1, Math.round(performance.now() - t0)) });
      } else {
        const outputs: ProcessingResult[] = [];
        for (let i = 0; i < files.length; i++) {
          const target = files[i];
          const basePct = (i / files.length) * 90;
          const span = 90 / files.length;
          let targetAnnots: CanvasAnnotation[] = [...annotations];

          if (tool.id === 'redact-pdf') {
            setProgress({
              active: true,
              percent: Math.round(basePct + 4),
              label: `File ${i + 1}/${files.length}: Scanning ${target.name} for sensitive PII...`,
            });
            const pii = await scanPdfForPiiMatches(target.bytes, customKeyword);
            const autoBoxes: CanvasAnnotation[] = pii.map((m) => ({
              id: makeId('bulk_pii'),
              pageIndex: m.pageIndex,
              kind: 'redact',
              x: m.x,
              y: m.y,
              width: m.width,
              height: m.height,
              color: '#000000',
              strokeWidth: 2,
            }));
            targetAnnots =
              target.id === file.id
                ? [...annotations, ...autoBoxes]
                : [...annotations.filter((a) => a.kind !== 'redact'), ...autoBoxes];
          }

          const single = await applyAnnotationsAndRedactions(
            target,
            targetAnnots,
            (p, label) =>
              setProgress({
                active: true,
                percent: Math.min(95, Math.round(basePct + (p / 100) * span)),
                label: `File ${i + 1}/${files.length} (${target.name}): ${label}`,
              })
          );
          outputs.push(single);
        }
        const bundled = await bundleResultsToZip(outputs, tool.id);
        setResult({ ...bundled, durationMs: Math.max(1, Math.round(performance.now() - t0)) });
      }
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to save edited PDF.');
    } finally {
      setProgress({ active: false, percent: 0, label: '' });
    }
  };

  if (result) {
    return (
      <ResultView
        result={result}
        onStartOver={() => {
          setResult(null);
          setFiles([]);
          setActiveFileIdx(0);
          setAnnotations([]);
        }}
        onHandoffPdf={onHandoffPdf}
      />
    );
  }

  if (!file) {
    return (
      <ToolDropzone
        tool={tool}
        onFilesSelected={handleSelectFiles}
        onLoadSample={handleLoadSample}
        onLoadBulkSample={handleLoadBulkSample}
        sampleLabel="Try with Sample Confidential Agreement"
        error={error}
      />
    );
  }

  const pageAnnots = annotations.filter((a) => a.pageIndex === currentPage);
  const redactionCount = annotations.filter((a) => a.kind === 'redact').length;

  const toolButtons: Array<{ id: AnnotationKind; label: string; icon: React.ReactNode }> = [
    { id: 'redact', label: 'True Redact', icon: <EyeOff className="h-4 w-4" /> },
    { id: 'text', label: 'Text', icon: <Type className="h-4 w-4" /> },
    { id: 'signature', label: 'Sign', icon: <FileSignature className="h-4 w-4" /> },
    { id: 'highlight', label: 'Highlight', icon: <Highlighter className="h-4 w-4" /> },
    { id: 'rect', label: 'Box', icon: <Square className="h-4 w-4" /> },
    { id: 'draw', label: 'Draw', icon: <PenLine className="h-4 w-4" /> },
    { id: 'stamp', label: 'Stamp', icon: <Stamp className="h-4 w-4" /> },
  ];

  return (
    <div className="flex min-h-[calc(100dvh-108px)] flex-col lg:flex-row">
      <ProgressBarCard progress={progress} />
      <input
        ref={addMoreRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const list = e.target.files ? Array.from(e.target.files) : [];
          if (list.length > 0) handleSelectFiles(list);
          e.target.value = '';
        }}
      />

      {/* Interactive Canvas Stage */}
      <div className="flex flex-1 flex-col items-center bg-[#F6F7FA] p-4 sm:p-6">
        {/* Bulk Batch Queue Bar */}
        <div className="mb-3 w-full max-w-4xl rounded-xl border border-[#ECEEF2] bg-white px-3.5 py-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 flex-1 truncate font-display text-xs font-bold text-[#181920]">
              {files.length > 1
                ? `Bulk Queue (${files.length} PDFs → ZIP)`
                : `Editing: ${file.name}`}
            </span>
            <button
              type="button"
              onClick={() => addMoreRef.current?.click()}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="sm:hidden">Add PDFs</span>
              <span className="hidden sm:inline">Add More PDFs (Bulk)</span>
            </button>
          </div>
          {files.length > 1 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {files.map((f, idx) => (
                <div
                  key={f.id}
                  onClick={() => {
                    setActiveFileIdx(idx);
                    setCurrentPage(0);
                    setPiiScanned(false);
                    setPiiMatches([]);
                  }}
                  className={`flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs sm:min-h-0 ${
                    idx === Math.min(activeFileIdx, files.length - 1)
                      ? 'border-[#E5322D] bg-[#FFF5F5] font-semibold text-[#181920]'
                      : 'border-[#ECEEF2] bg-[#FAFBFD] text-[#666B7A]'
                  }`}
                >
                  <span className="max-w-[160px] truncate">
                    {idx + 1}. {f.name} ({formatBytes(f.sizeBytes)})
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFiles((prev) => prev.filter((x) => x.id !== f.id));
                    }}
                    className="p-1 hover:text-[#E5322D] sm:p-0"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <LargeFileMemoryNotice
          files={files}
          pageCount={pageCount}
          heavyRasterTool={tool.id === 'redact-pdf'}
          className="mb-3 w-full max-w-4xl"
        />

        {/* Compact Toolbar Above Canvas */}
        <div className="mb-4 flex w-full max-w-4xl flex-col gap-2 rounded-xl border border-[#ECEEF2] bg-white px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-wrap sm:gap-1 sm:overflow-visible">
            {toolButtons.map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => {
                  setActiveKind(tb.id);
                  if (tb.id === 'signature' && !savedSigUrl) setSigModalOpen(true);
                }}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                  activeKind === tb.id
                    ? tb.id === 'redact'
                      ? 'bg-[#181920] text-white'
                      : 'bg-[#E5322D] text-white'
                    : 'text-[#33333B] hover:bg-[#F6F7FA]'
                }`}
              >
                {tb.icon}
                <span>{tb.label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-[#F1F3F7] pt-2 sm:flex sm:items-center sm:justify-end sm:gap-1.5 sm:border-t-0 sm:pt-0">
            <button
              type="button"
              disabled={annotations.length === 0}
              onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-[#ECEEF2] px-2.5 py-1.5 text-xs font-medium text-[#33333B] hover:border-[#E5322D] disabled:opacity-40 sm:min-h-0"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo
            </button>
            <button
              type="button"
              disabled={pageAnnots.length === 0}
              onClick={() => setAnnotations((prev) => prev.filter((a) => a.pageIndex !== currentPage))}
              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-[#ECEEF2] px-2.5 py-1.5 text-xs font-medium text-[#666B7A] hover:border-[#E5322D] hover:text-[#E5322D] disabled:opacity-40 sm:min-h-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Page
            </button>
          </div>
        </div>

        {/* Page Navigation */}
        {pageCount > 1 && (
          <div className="mb-3 flex items-center gap-3">
            <button
              type="button"
              disabled={currentPage === 0}
              onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
              className="min-h-[40px] rounded-lg border border-[#ECEEF2] bg-white px-3 py-1 text-xs font-semibold text-[#33333B] disabled:opacity-40 sm:min-h-0"
            >
              Prev
            </button>
            <span className="font-mono text-xs text-[#666B7A] tabular-nums">
              Page {currentPage + 1} / {pageCount}
            </span>
            <button
              type="button"
              disabled={currentPage >= pageCount - 1}
              onClick={() => setCurrentPage((p) => Math.min(pageCount - 1, p + 1))}
              className="min-h-[40px] rounded-lg border border-[#ECEEF2] bg-white px-3 py-1 text-xs font-semibold text-[#33333B] disabled:opacity-40 sm:min-h-0"
            >
              Next
            </button>
          </div>
        )}

        {/* Interactive Layered PDF Canvas */}
        {pageUrl && (
          <div
            ref={stageRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="relative w-full max-w-[680px] touch-none select-none overflow-hidden rounded-xl border border-[#D5D6E0] bg-white shadow-sm"
            style={{
              aspectRatio: String(pageAspect),
              cursor:
                activeKind === 'text' || activeKind === 'stamp' || activeKind === 'signature'
                  ? 'copy'
                  : 'crosshair',
            }}
          >
            <img
              src={pageUrl}
              alt={`PDF page ${currentPage + 1}`}
              draggable={false}
              className="pointer-events-none h-full w-full object-contain"
            />

            {/* Rendered Annotations Overlay */}
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {pageAnnots.map((a) => {
                if (a.kind === 'draw' && a.points && a.points.length > 1) {
                  const d = a.points
                    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x * 1000} ${pt.y * 1000}`)
                    .join(' ');
                  return (
                    <path
                      key={a.id}
                      d={d}
                      fill="none"
                      stroke={a.color}
                      strokeWidth={a.strokeWidth * 1.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                }
                return null;
              })}
              {draftPath.length > 1 && (
                <path
                  d={draftPath
                    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x * 1000} ${pt.y * 1000}`)
                    .join(' ')}
                  fill="none"
                  stroke={color}
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>

            {pageAnnots.map((a) => {
              if (a.kind === 'draw') return null;
              if (a.kind === 'redact') {
                return (
                  <div
                    key={a.id}
                    className="pointer-events-none absolute bg-black"
                    style={{
                      left: `${a.x * 100}%`,
                      top: `${a.y * 100}%`,
                      width: `${a.width * 100}%`,
                      height: `${a.height * 100}%`,
                    }}
                  />
                );
              }
              if (a.kind === 'highlight') {
                return (
                  <div
                    key={a.id}
                    className="pointer-events-none absolute opacity-35"
                    style={{
                      left: `${a.x * 100}%`,
                      top: `${a.y * 100}%`,
                      width: `${a.width * 100}%`,
                      height: `${a.height * 100}%`,
                      backgroundColor: a.color,
                    }}
                  />
                );
              }
              if (a.kind === 'rect') {
                return (
                  <div
                    key={a.id}
                    className="pointer-events-none absolute border-2"
                    style={{
                      left: `${a.x * 100}%`,
                      top: `${a.y * 100}%`,
                      width: `${a.width * 100}%`,
                      height: `${a.height * 100}%`,
                      borderColor: a.color,
                    }}
                  />
                );
              }
              if (a.kind === 'signature' && a.imageDataUrl) {
                return (
                  <img
                    key={a.id}
                    src={a.imageDataUrl}
                    alt="Signature"
                    className="pointer-events-none absolute object-contain"
                    style={{
                      left: `${a.x * 100}%`,
                      top: `${a.y * 100}%`,
                      width: `${a.width * 100}%`,
                      height: `${a.height * 100}%`,
                    }}
                  />
                );
              }
              return (
                <div
                  key={a.id}
                  className={`pointer-events-none absolute font-display font-bold leading-none ${
                    a.kind === 'stamp' ? 'rounded border-2 px-2 py-1' : ''
                  }`}
                  style={{
                    left: `${a.x * 100}%`,
                    top: `${a.y * 100}%`,
                    color: a.color,
                    borderColor: a.color,
                    fontSize: `${a.fontSize || 16}px`,
                  }}
                >
                  {a.text}
                </div>
              );
            })}

            {/* Live Draft Drag Box */}
            {draftBox && (
              <div
                className="pointer-events-none absolute border-2 border-dashed"
                style={{
                  left: `${draftBox.x * 100}%`,
                  top: `${draftBox.y * 100}%`,
                  width: `${draftBox.w * 100}%`,
                  height: `${draftBox.h * 100}%`,
                  borderColor: activeKind === 'redact' ? '#000000' : color,
                  backgroundColor:
                    activeKind === 'redact'
                      ? 'rgba(0,0,0,0.75)'
                      : activeKind === 'highlight'
                        ? 'rgba(250,204,21,0.35)'
                        : 'transparent',
                }}
              />
            )}
          </div>
        )}
      </div>

      {/* Right Sidebar */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-t border-[#ECEEF2] bg-white px-4 pt-4 pb-0 sm:px-6 sm:pt-6 lg:w-[340px] lg:border-l lg:border-t-0 lg:pb-6">
        <div>
          <h2 className="font-display text-lg font-extrabold text-[#181920]">{tool.title}</h2>
          <p className="mt-1 text-xs text-[#666B7A]">
            {activeKind === 'redact'
              ? 'Drag over sensitive text to place permanent black redaction boxes.'
              : activeKind === 'text'
                ? 'Type text below, then click anywhere on the PDF page to place it.'
                : activeKind === 'signature'
                  ? 'Click anywhere on the page to stamp your signature.'
                  : activeKind === 'stamp'
                    ? 'Click anywhere on the page to place a bold stamp.'
                    : 'Click and drag directly on the page preview.'}
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3 text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          <div className="mt-5 space-y-4">
            {activeKind === 'text' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Text to place</label>
                  <input
                    type="text"
                    value={textInput}
                    onChange={(e) => setTextInput(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#33333B]">Font size</span>
                    <span className="font-mono text-[#E5322D] tabular-nums">{fontSize} pt</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={36}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    className="mt-1.5 h-6 w-full accent-[#E5322D]"
                  />
                </div>
              </>
            )}

            {activeKind === 'stamp' && (
              <div>
                <label className="block text-xs font-semibold text-[#33333B]">Stamp preset</label>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {['CONFIDENTIAL', 'APPROVED', 'DRAFT', 'VOID'].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setStampText(s)}
                      className={`min-h-[42px] rounded-lg border py-2 text-xs font-bold sm:min-h-0 ${
                        stampText === s
                          ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                          : 'border-[#ECEEF2] text-[#33333B]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeKind === 'signature' && (
              <div className="rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-3.5">
                {savedSigUrl ? (
                  <>
                    <img
                      src={savedSigUrl}
                      alt="Saved signature"
                      className="h-14 w-full rounded bg-white object-contain p-1"
                    />
                    <button
                      type="button"
                      onClick={() => setSigModalOpen(true)}
                      className="mt-2.5 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] bg-white py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      Edit / Redraw Signature
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSigModalOpen(true)}
                    className="min-h-[44px] w-full rounded-lg bg-[#E5322D] py-2 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
                  >
                    Create Signature
                  </button>
                )}
              </div>
            )}

            {activeKind !== 'redact' && activeKind !== 'signature' && (
              <div>
                <label className="block text-xs font-semibold text-[#33333B]">Ink color</label>
                <div className="mt-2 flex items-center gap-2.5 sm:gap-2">
                  {['#E5322D', '#181920', '#2563EB', '#059669', '#FACC15'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-label={`Color ${c}`}
                      className={`h-9 w-9 rounded-full border-2 sm:h-7 sm:w-7 ${
                        color === c ? 'scale-110 border-[#181920]' : 'border-white shadow-xs'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            )}

            {activeKind === 'redact' && (
              <div className="space-y-3 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3.5">
                <div className="flex items-center gap-2">
                  <ScanSearch className="h-4 w-4 shrink-0 text-[#E5322D]" />
                  <span className="font-display text-xs font-bold text-[#181920]">
                    PII Pattern Scanner
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-[#666B7A]">
                  Automatically find emails, phone numbers, SSNs, account numbers, salaries, or any
                  custom phrase across all pages.
                </p>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={customKeyword}
                    onChange={(e) => setCustomKeyword(e.target.value)}
                    placeholder="Optional keyword (e.g. Rivera)"
                    aria-label="Custom keyword to redact"
                    className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-[#ECEEF2] bg-white px-2.5 py-1.5 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleScanPii}
                    disabled={piiScanning}
                    className="min-h-[42px] shrink-0 rounded-lg bg-[#181920] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#33333B] disabled:opacity-50 sm:min-h-0"
                  >
                    {piiScanning ? 'Scanning...' : 'Scan for PII'}
                  </button>
                </div>

                {piiScanned && (
                  <div className="space-y-2 border-t border-[#ECEEF2] pt-2.5">
                    {piiMatches.length === 0 ? (
                      <p className="text-[11px] text-[#666B7A]">
                        No selectable PII patterns found. You can still drag boxes manually on the page.
                      </p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-[#181920]">
                            Found {piiMatches.length} sensitive item{piiMatches.length === 1 ? '' : 's'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const allSel = piiMatches.every((m) => m.selected);
                              setPiiMatches((prev) => prev.map((m) => ({ ...m, selected: !allSel })));
                            }}
                            className="py-1 font-semibold text-[#E5322D] hover:underline sm:py-0"
                          >
                            {piiMatches.every((m) => m.selected) ? 'Uncheck all' : 'Check all'}
                          </button>
                        </div>
                        <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                          {piiMatches.map((m) => (
                            <label
                              key={m.id}
                              className="flex min-h-[42px] cursor-pointer items-start gap-2 rounded-lg border border-[#ECEEF2] bg-white px-2.5 py-2 text-[11px] hover:border-[#E5322D]/50 sm:min-h-0 sm:py-1.5"
                            >
                              <input
                                type="checkbox"
                                checked={m.selected}
                                onChange={(e) =>
                                  setPiiMatches((prev) =>
                                    prev.map((x) =>
                                      x.id === m.id ? { ...x, selected: e.target.checked } : x
                                    )
                                  )
                                }
                                className="mt-0.5 h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-mono font-semibold text-[#181920]">
                                  {m.text}
                                </div>
                                <div className="text-[10px] text-[#666B7A]">
                                  {m.label} · Page {m.pageIndex + 1}
                                </div>
                              </div>
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={applyCheckedPiiToMask}
                          disabled={piiMatches.filter((m) => m.selected).length === 0}
                          className="min-h-[44px] w-full rounded-lg bg-[#E5322D] py-2 font-display text-xs font-bold text-white transition-colors hover:bg-[#C8231E] disabled:opacity-40 sm:min-h-0"
                        >
                          Mask {piiMatches.filter((m) => m.selected).length} Checked Item
                          {piiMatches.filter((m) => m.selected).length === 1 ? '' : 's'} on PDF
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {redactionCount > 0 && (
              <div className="rounded-xl border border-[#181920]/15 bg-[#F6F7FA] p-3.5 text-xs leading-relaxed text-[#181920]">
                <strong className="font-display">Permanent redaction:</strong>{' '}
                {redactionCount} redaction zone{redactionCount === 1 ? '' : 's'} will be permanently
                rasterized into pixels so hidden text cannot be selected or recovered.
              </div>
            )}

            <div className="border-t border-[#EFEFF5] pt-3 text-xs text-[#666B7A]">
              <span className="font-mono font-semibold text-[#181920] tabular-nums">
                {annotations.length}
              </span>{' '}
              total edit{annotations.length === 1 ? '' : 's'} staged across document
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5 lg:mt-8">
          <button
            type="button"
            onClick={() => {
              setFiles([]);
              setActiveFileIdx(0);
              setAnnotations([]);
            }}
            className="order-1 min-h-[42px] w-full rounded-lg py-2 text-xs font-medium text-[#666B7A] hover:text-[#181920] lg:order-2 sm:min-h-0"
          >
            Choose different PDF{files.length > 1 ? 's' : ''}
          </button>
          <div className="sticky bottom-0 z-20 order-2 -mx-4 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:order-1 lg:mx-0 lg:border-t-0 lg:bg-transparent lg:p-0">
            <PrimaryActionButton
              label={
                files.length > 1
                  ? tool.id === 'redact-pdf'
                    ? `Bulk Auto-Redact All ${files.length} PDFs (ZIP)`
                    : `Bulk Apply to All ${files.length} PDFs (ZIP)`
                  : redactionCount > 0
                    ? 'Burn Redactions & Export'
                    : 'Save Edited PDF'
              }
              onClick={handleExport}
            />
          </div>
        </div>
      </aside>

      {/* Signature Creator Modal (Bottom Sheet on Mobile) */}
      {sigModalOpen && (
        <div
          onClick={() => setSigModalOpen(false)}
          className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-pdfno-sheet max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[#ECEEF2] bg-white p-5 pb-safe shadow-2xl sm:rounded-2xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#181920]">Create Signature</h3>
              <button
                type="button"
                aria-label="Close signature modal"
                onClick={() => setSigModalOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#666B7A] hover:bg-[#F6F7FA] sm:min-h-0 sm:min-w-0 sm:p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
              <button
                type="button"
                onClick={() => {
                  setSigTab('draw');
                  setSigError(null);
                }}
                className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold sm:min-h-0 ${
                  sigTab === 'draw' ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                }`}
              >
                Draw with Mouse/Touch
              </button>
              <button
                type="button"
                onClick={() => {
                  setSigTab('type');
                  setSigError(null);
                }}
                className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold sm:min-h-0 ${
                  sigTab === 'type' ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                }`}
              >
                Type Signature
              </button>
            </div>

            {sigTab === 'draw' ? (
              <div className="mt-4">
                <canvas
                  ref={sigCanvasRef}
                  width={420}
                  height={160}
                  onPointerDown={(e) => {
                    sigDrawingRef.current = true;
                    setHasDrawnSig(true);
                    setSigError(null);
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ctx = e.currentTarget.getContext('2d')!;
                    ctx.strokeStyle = '#111827';
                    ctx.lineWidth = 3;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(
                      ((e.clientX - rect.left) / rect.width) * 420,
                      ((e.clientY - rect.top) / rect.height) * 160
                    );
                  }}
                  onPointerMove={(e) => {
                    if (!sigDrawingRef.current) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ctx = e.currentTarget.getContext('2d')!;
                    ctx.lineTo(
                      ((e.clientX - rect.left) / rect.width) * 420,
                      ((e.clientY - rect.top) / rect.height) * 160
                    );
                    ctx.stroke();
                  }}
                  onPointerUp={() => {
                    sigDrawingRef.current = false;
                  }}
                  onPointerLeave={() => {
                    sigDrawingRef.current = false;
                  }}
                  className="w-full touch-none rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFD]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const ctx = sigCanvasRef.current?.getContext('2d');
                    ctx?.clearRect(0, 0, 420, 160);
                    setHasDrawnSig(false);
                  }}
                  className="mt-2 min-h-[38px] px-1 text-xs font-medium text-[#666B7A] hover:text-[#E5322D] sm:min-h-0"
                >
                  Clear pad
                </button>
              </div>
            ) : (
              <div className="mt-4">
                <input
                  type="text"
                  value={typedSig}
                  onChange={(e) => setTypedSig(e.target.value)}
                  className="w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-base text-[#181920] sm:text-sm"
                />
                <div className="mt-3 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-5 text-center font-serif text-3xl italic text-[#111827]">
                  {typedSig || 'Signature'}
                </div>
              </div>
            )}

            {sigError && (
              <p className="mt-3 text-xs font-medium text-[#E5322D]">{sigError}</p>
            )}

            <button
              type="button"
              onClick={handleSaveSignatureFromPad}
              className="pdfno-press mt-5 min-h-[48px] w-full rounded-xl bg-[#E5322D] py-2.5 text-sm font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
            >
              Use Signature
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

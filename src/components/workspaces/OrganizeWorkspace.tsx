import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Copy,
  FilePlus,
  FileText,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import {
  assemblePagesFromDescriptors,
  cropPdf,
  mergePdfs,
  splitPdf,
} from '../../engines/pdfCore';
import {
  destroyPdfJsDocument,
  LazyThumbnailSession,
  loadPdfJsDocument,
  renderPageToCanvas,
} from '../../engines/pdfRender';
import {
  bundleResultsToZip,
  fileToLoadedFile,
  formatBytes,
  generateSamplePdf,
  makeId,
  parsePageRange,
} from '../../engines/pdfUtils';
import {
  LoadedFile,
  PageDescriptor,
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
} from '../WorkspaceChrome';

interface OrganizeWorkspaceProps {
  tool: ToolDefinition;
  initialFiles: LoadedFile[];
  onHandoffPdf: (targetTool: ToolId, file: LoadedFile) => void;
}

/**
 * Viewport-driven lazy PDF page preview: only decodes when scrolled within 380px of viewport,
 * keeping 50–500 page PDFs instant to open and locked at 60/120fps.
 */
const LazyPageThumbnail: React.FC<{
  session: LazyThumbnailSession | null;
  fileId: string;
  pageIndex: number;
  fallbackUrl: string;
  rotation: number;
  alt: string;
}> = React.memo(({ session, fileId, pageIndex, fallbackUrl, rotation, alt }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string>(
    () => fallbackUrl || session?.getCached(fileId, pageIndex) || ''
  );

  useEffect(() => {
    if (fallbackUrl) {
      setSrc(fallbackUrl);
      return;
    }
    if (!session) return;
    const cached = session.getCached(fileId, pageIndex);
    if (cached) {
      setSrc(cached);
      return;
    }
    const el = hostRef.current;
    if (!el) return;

    let cancelRequest: (() => void) | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          cancelRequest = session.request(fileId, pageIndex, (url) => {
            setSrc(url);
          });
        }
      },
      { rootMargin: '380px 0px' }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelRequest?.();
    };
  }, [fallbackUrl, fileId, pageIndex, session]);

  return (
    <div ref={hostRef} className="flex h-full w-full items-center justify-center">
      {src ? (
        <img
          src={src}
          alt={alt}
          decoding="async"
          loading="lazy"
          className="max-h-full max-w-full object-contain transition-transform duration-150"
          style={{ transform: `rotate(${rotation}deg)` }}
        />
      ) : (
        <div className="h-full w-full animate-pulse rounded bg-[#ECEEF2]/80" aria-hidden="true" />
      )}
    </div>
  );
});

export const OrganizeWorkspace: React.FC<OrganizeWorkspaceProps> = ({
  tool,
  initialFiles,
  onHandoffPdf,
}) => {
  const [files, setFiles] = useState<LoadedFile[]>(initialFiles);
  const [pages, setPages] = useState<PageDescriptor[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ active: false, percent: 0, label: '' });

  // Split options
  const [splitMode, setSplitMode] = useState<'ranges' | 'interval' | 'single'>('ranges');
  const [splitRangeText, setSplitRangeText] = useState('1-2');
  const [splitInterval, setSplitInterval] = useState(1);

  // Crop options (normalized margins 0..0.42)
  const [cropMargins, setCropMargins] = useState({ top: 0.06, right: 0.06, bottom: 0.06, left: 0.06 });
  const [cropApplyTo, setCropApplyTo] = useState<'all' | 'current'>('all');
  const [cropPreviewUrl, setCropPreviewUrl] = useState<string | null>(null);
  const [cropPageIdx, setCropPageIdx] = useState(0);
  const [cropFileIdx, setCropFileIdx] = useState(0);

  // Drag-reorder state
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const addMoreRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [thumbSession, setThumbSession] = useState<LazyThumbnailSession | null>(null);

  const needsThumbnails =
    tool.id === 'organize-pdf' ||
    tool.id === 'split-pdf' ||
    tool.id === 'extract-pages' ||
    tool.id === 'remove-pages' ||
    tool.id === 'rotate-pdf';

  // Open instant lazy thumbnail session when files change for page-based tools
  useEffect(() => {
    if (!needsThumbnails || files.length === 0) return;
    let cancelled = false;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const session = new LazyThumbnailSession();

    (async () => {
      setError(null);
      setProgress({ active: true, percent: 25, label: 'Preparing page grid locally...' });
      try {
        const descs = await session.init(files, ctrl.signal);
        if (cancelled) {
          await session.destroy();
          return;
        }
        // Pre-select first 2 pages in Extract mode so user has instant clarity
        if (tool.id === 'extract-pages') {
          descs.forEach((d, idx) => {
            d.selected = idx < Math.min(2, descs.length);
          });
        }
        setThumbSession(session);
        setPages(descs);
        if (descs.length > 1) {
          setSplitRangeText(`1-${Math.min(2, descs.length)}`);
        } else {
          setSplitRangeText('1');
        }
      } catch (err: unknown) {
        await session.destroy();
        if (!cancelled) setError((err as Error)?.message || 'Failed to load PDF pages.');
      } finally {
        if (!cancelled) setProgress({ active: false, percent: 0, label: '' });
      }
    })();

    return () => {
      cancelled = true;
      ctrl.abort();
      void session.destroy();
    };
  }, [files, needsThumbnails, tool.id]);

  useEffect(() => {
    if (cropFileIdx >= files.length && files.length > 0) {
      setCropFileIdx(files.length - 1);
    }
  }, [files.length, cropFileIdx]);

  // Render high-res preview for Crop PDF
  useEffect(() => {
    if (tool.id !== 'crop-pdf' || files.length === 0) return;
    const activeCropFile = files[Math.min(cropFileIdx, files.length - 1)];
    let cancelled = false;
    (async () => {
      try {
        const pdfDoc = await loadPdfJsDocument(activeCropFile.bytes);
        const safePage = Math.min(cropPageIdx + 1, pdfDoc.numPages);
        const { canvas } = await renderPageToCanvas(pdfDoc, safePage, 1.35);
        const url = canvas.toDataURL('image/jpeg', 0.9);
        canvas.width = 0;
        canvas.height = 0;
        await destroyPdfJsDocument(pdfDoc);
        if (!cancelled) setCropPreviewUrl(url);
      } catch (err: unknown) {
        if (!cancelled) setError((err as Error)?.message || 'Could not preview PDF page.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tool.id, files, cropFileIdx, cropPageIdx]);

  const handleAddFiles = async (rawFiles: File[]) => {
    setError(null);
    try {
      const loaded = await Promise.all(rawFiles.map(fileToLoadedFile));
      const pdfOnly = loaded.filter((f) => f.kind === 'pdf');
      if (pdfOnly.length === 0) {
        setError('Please select valid PDF files.');
        return;
      }
      setFiles((prev) => (tool.multiple ? [...prev, ...pdfOnly] : [pdfOnly[0]]));
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Unable to load file.');
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    setCropFileIdx(0);
    if (tool.id === 'merge-pdf' || tool.id === 'organize-pdf') {
      const [s1, s2] = await Promise.all([
        generateSamplePdf('report-v1'),
        generateSamplePdf('confidential'),
      ]);
      setFiles([s1, s2]);
    } else {
      const s1 = await generateSamplePdf('report-v1');
      setFiles([s1]);
    }
  };

  const handleLoadBulkSample = async () => {
    setError(null);
    setCropFileIdx(0);
    const [s1, s2] = await Promise.all([
      generateSamplePdf('report-v1'),
      generateSamplePdf('confidential'),
    ]);
    setFiles([s1, s2]);
  };

  const movePage = (from: number, to: number) => {
    if (to < 0 || to >= pages.length || from === to) return;
    setPages((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const rotatePage = (idx: number, delta: 90 | 270) => {
    setPages((prev) =>
      prev.map((p, i) =>
        i === idx ? { ...p, rotation: ((p.rotation + delta) % 360) as 0 | 90 | 180 | 270 } : p
      )
    );
  };

  const rotateAllPages = (delta: 90 | 270) => {
    setPages((prev) =>
      prev.map((p) => ({ ...p, rotation: ((p.rotation + delta) % 360) as 0 | 90 | 180 | 270 }))
    );
  };

  const duplicatePage = (idx: number) => {
    setPages((prev) => {
      const copy = { ...prev[idx], id: makeId('pg_dup') };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const insertBlankAfter = (idx: number) => {
    const blank: PageDescriptor = {
      id: makeId('pg_blank'),
      sourceFileId: 'blank',
      sourceFileName: 'Blank A4 Sheet',
      sourcePageIndex: -1,
      rotation: 0,
      thumbnailUrl: '',
      selected: false,
      isBlank: true,
    };
    setPages((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, blank);
      return next;
    });
  };

  const togglePageSelection = (idx: number) => {
    setPages((prev) => prev.map((p, i) => (i === idx ? { ...p, selected: !p.selected } : p)));
  };

  const handleExecute = async () => {
    setError(null);
    const t0 = performance.now();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setProgress({ active: true, percent: 15, label: `Running ${tool.title}...` });

    try {
      let res: ProcessingResult;
      const onProg = (percent: number, label: string) => setProgress({ active: true, percent, label });

      if (tool.id === 'merge-pdf') {
        if (files.length < 2) throw new Error('Add at least 2 PDF files to merge.');
        res = await mergePdfs(files, onProg, ctrl.signal);
      } else if (tool.id === 'split-pdf') {
        const outputs: ProcessingResult[] = [];
        for (let i = 0; i < files.length; i++) {
          if (ctrl.signal.aborted) throw new Error('Operation cancelled.');
          const f = files[i];
          const base = (i / files.length) * 90;
          const span = 90 / files.length;
          // In bulk mode, if a shorter PDF has no pages in the requested range, gracefully clamp to its available range
          let effectiveRange = splitRangeText;
          if (splitMode === 'ranges' && files.length > 1 && f.pageCount) {
            const matched = parsePageRange(splitRangeText, f.pageCount);
            if (matched.length === 0) {
              effectiveRange = `1-${f.pageCount}`;
            }
          }
          const single = await splitPdf(
            f,
            splitMode,
            { rangeText: effectiveRange, interval: splitInterval },
            (p, label) =>
              onProg(
                Math.round(base + (p / 100) * span),
                files.length > 1 ? `File ${i + 1}/${files.length} (${f.name}): ${label}` : label
              )
          );
          outputs.push(single);
        }
        res = await bundleResultsToZip(outputs, 'split-pdf');
      } else if (tool.id === 'crop-pdf') {
        const outputs: ProcessingResult[] = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          onProg(
            Math.round(((i + 0.5) / files.length) * 90),
            files.length > 1 ? `Cropping ${i + 1}/${files.length}: ${f.name}...` : 'Cropping PDF...'
          );
          outputs.push(await cropPdf(f, cropMargins, cropApplyTo, cropPageIdx));
        }
        res = await bundleResultsToZip(outputs, 'crop-pdf');
      } else if (tool.id === 'extract-pages') {
        const picked = pages.filter((p) => p.selected);
        if (picked.length === 0) throw new Error('Click at least one page to extract.');
        if (files.length === 1) {
          res = await assemblePagesFromDescriptors(
            files,
            picked,
            files[0].name.replace(/\.pdf$/i, '') + '_extracted.pdf',
            onProg
          );
        } else {
          const outputs: ProcessingResult[] = [];
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            const perFilePicked = picked.filter((p) => p.sourceFileId === f.id);
            if (perFilePicked.length === 0) continue;
            outputs.push(
              await assemblePagesFromDescriptors(
                [f],
                perFilePicked,
                f.name.replace(/\.pdf$/i, '') + '_extracted.pdf',
                onProg
              )
            );
          }
          res = await bundleResultsToZip(outputs, 'extract-pages');
        }
      } else if (tool.id === 'remove-pages') {
        const kept = pages.filter((p) => !p.selected);
        if (kept.length === 0) throw new Error('You cannot remove every page in the PDF.');
        if (files.length === 1) {
          res = await assemblePagesFromDescriptors(
            files,
            kept,
            files[0].name.replace(/\.pdf$/i, '') + '_trimmed.pdf',
            onProg
          );
        } else {
          const outputs: ProcessingResult[] = [];
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            const perFileKept = kept.filter((p) => p.sourceFileId === f.id);
            if (perFileKept.length === 0) continue;
            outputs.push(
              await assemblePagesFromDescriptors(
                [f],
                perFileKept,
                f.name.replace(/\.pdf$/i, '') + '_trimmed.pdf',
                onProg
              )
            );
          }
          res = await bundleResultsToZip(outputs, 'remove-pages');
        }
      } else if (tool.id === 'rotate-pdf' && files.length > 1) {
        const outputs: ProcessingResult[] = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const perFilePages = pages.filter((p) => p.sourceFileId === f.id);
          if (perFilePages.length === 0) continue;
          onProg(Math.round(((i + 0.5) / files.length) * 90), `Rotating ${i + 1}/${files.length}: ${f.name}...`);
          outputs.push(
            await assemblePagesFromDescriptors(
              [f],
              perFilePages,
              f.name.replace(/\.pdf$/i, '') + '_rotated.pdf',
              onProg
            )
          );
        }
        res = await bundleResultsToZip(outputs, 'rotate-pdf');
      } else {
        // organize-pdf or single-file rotate-pdf
        res = await assemblePagesFromDescriptors(
          files,
          pages,
          tool.id === 'rotate-pdf'
            ? files[0].name.replace(/\.pdf$/i, '') + '_rotated.pdf'
            : 'PDFno_Mixed_Pages.pdf',
          onProg
        );
      }
      setResult({ ...res, durationMs: Math.max(1, Math.round(performance.now() - t0)) });
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Processing failed.');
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
          setPages([]);
          setCropFileIdx(0);
        }}
        onHandoffPdf={onHandoffPdf}
      />
    );
  }

  if (files.length === 0) {
    return (
      <ToolDropzone
        tool={tool}
        onFilesSelected={handleAddFiles}
        onLoadSample={handleLoadSample}
        onLoadBulkSample={
          tool.id !== 'merge-pdf' && tool.id !== 'organize-pdf' ? handleLoadBulkSample : undefined
        }
        sampleLabel={
          tool.id === 'merge-pdf' || tool.id === 'organize-pdf'
            ? 'Try with 2 Sample PDFs'
            : 'Try with Sample 3-Page PDF'
        }
        error={error}
      />
    );
  }

  const selectedCount = pages.filter((p) => p.selected).length;

  return (
    <div className="flex min-h-[calc(100dvh-108px)] flex-col lg:flex-row">
      <ProgressBarCard progress={progress} onCancel={() => abortRef.current?.abort()} />

      <input
        ref={addMoreRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={(e) => {
          const list = e.target.files ? Array.from(e.target.files) : [];
          if (list.length > 0) handleAddFiles(list);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Left/Center Canvas Stage */}
      <div className="flex-1 bg-[#F6F7FA] p-4 sm:p-8">
        <LargeFileMemoryNotice
          files={files}
          pageCount={pages.length || files.reduce((s, f) => s + (f.pageCount || 0), 0)}
          className="mb-4"
        />
        {error && (
          <div className="mb-5 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3.5 text-sm text-[#991B1B]">
            {error}
          </div>
        )}

        {/* MERGE PDF FILE CARDS */}
        {tool.id === 'merge-pdf' && (
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-[#666B7A]">
                Drag or use arrows to set the exact merge order ({files.length} files ·{' '}
                <span className="font-mono tabular-nums">
                  {files.reduce((s, f) => s + (f.pageCount || 0), 0)} pages
                </span>
                )
              </p>
              <button
                type="button"
                onClick={() => addMoreRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#E5322D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
              >
                <Plus className="h-4 w-4" />
                Add more PDFs
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {files.map((f, idx) => (
                <div
                  key={f.id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex === null || dragIndex === idx) return;
                    setFiles((prev) => {
                      const next = [...prev];
                      const [moved] = next.splice(dragIndex, 1);
                      next.splice(idx, 0, moved);
                      return next;
                    });
                    setDragIndex(null);
                  }}
                  className="flex flex-col justify-between rounded-xl border border-[#ECEEF2] bg-white p-5 transition-colors hover:border-[#E5322D]"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFF5F5] text-[#E5322D]">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-bold text-[#181920]">
                        {idx + 1}. {f.name}
                      </p>
                      <p className="mt-1 font-mono text-xs text-[#666B7A] tabular-nums">
                        {f.pageCount ? `${f.pageCount} pages · ` : ''}
                        {formatBytes(f.sizeBytes)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[#EFEFF5] pt-3">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                          setFiles((prev) => {
                            const next = [...prev];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            return next;
                          });
                        }}
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-[#ECEEF2] p-1.5 text-[#33333B] hover:border-[#E5322D] disabled:opacity-35 sm:min-h-0 sm:min-w-0"
                        aria-label="Move earlier"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === files.length - 1}
                        onClick={() => {
                          setFiles((prev) => {
                            const next = [...prev];
                            [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                            return next;
                          });
                        }}
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-[#ECEEF2] p-1.5 text-[#33333B] hover:border-[#E5322D] disabled:opacity-35 sm:min-h-0 sm:min-w-0"
                        aria-label="Move later"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#666B7A] hover:bg-[#FFF5F5] hover:text-[#E5322D] sm:min-h-0 sm:px-2"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* CROP PDF LIVE STAGE */}
        {tool.id === 'crop-pdf' && (() => {
          const activeCropFile = files[Math.min(cropFileIdx, files.length - 1)];
          return (
            <div className="mx-auto flex max-w-2xl flex-col items-center">
              {/* Bulk PDF Queue Bar for Crop */}
              <div className="mb-4 w-full rounded-xl border border-[#ECEEF2] bg-white p-3.5 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate font-display text-xs font-bold text-[#181920]">
                    {files.length > 1
                      ? `Bulk Crop Queue (${files.length} PDFs → ZIP)`
                      : `Cropping: ${activeCropFile.name}`}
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
                          setCropFileIdx(idx);
                          setCropPageIdx(0);
                        }}
                        className={`flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs sm:min-h-0 ${
                          idx === Math.min(cropFileIdx, files.length - 1)
                            ? 'border-[#E5322D] bg-[#FFF5F5] font-semibold text-[#181920]'
                            : 'border-[#ECEEF2] bg-[#FAFBFD] text-[#666B7A]'
                        }`}
                      >
                        <span className="max-w-[160px] truncate">{f.name}</span>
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

              <div className="mb-4 flex items-center gap-3">
                <button
                  type="button"
                  disabled={cropPageIdx === 0}
                  onClick={() => setCropPageIdx((p) => Math.max(0, p - 1))}
                  className="min-h-[40px] rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] disabled:opacity-40 sm:min-h-0"
                >
                  Prev Page
                </button>
                <span className="font-mono text-xs text-[#666B7A] tabular-nums">
                  Page {cropPageIdx + 1} of {activeCropFile.pageCount || 1}
                </span>
                <button
                  type="button"
                  disabled={cropPageIdx >= (activeCropFile.pageCount || 1) - 1}
                  onClick={() => setCropPageIdx((p) => p + 1)}
                  className="min-h-[40px] rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] disabled:opacity-40 sm:min-h-0"
                >
                  Next Page
                </button>
              </div>

            {cropPreviewUrl && (
              <div className="relative inline-block overflow-hidden rounded-xl border border-[#ECEEF2] bg-white shadow-sm">
                <img
                  src={cropPreviewUrl}
                  alt="Crop preview"
                  className="block max-h-[65vh] w-auto select-none"
                />
                {/* Shaded cropped-out margin masks */}
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 bg-[#181920]/40"
                  style={{ height: `${cropMargins.top * 100}%` }}
                />
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#181920]/40"
                  style={{ height: `${cropMargins.bottom * 100}%` }}
                />
                <div
                  className="pointer-events-none absolute left-0 bg-[#181920]/40"
                  style={{
                    top: `${cropMargins.top * 100}%`,
                    bottom: `${cropMargins.bottom * 100}%`,
                    width: `${cropMargins.left * 100}%`,
                  }}
                />
                <div
                  className="pointer-events-none absolute right-0 bg-[#181920]/40"
                  style={{
                    top: `${cropMargins.top * 100}%`,
                    bottom: `${cropMargins.bottom * 100}%`,
                    width: `${cropMargins.right * 100}%`,
                  }}
                />
                {/* Crisp Crimson Crop Frame */}
                <div
                  className="pointer-events-none absolute border-2 border-dashed border-[#E5322D]"
                  style={{
                    top: `${cropMargins.top * 100}%`,
                    right: `${cropMargins.right * 100}%`,
                    bottom: `${cropMargins.bottom * 100}%`,
                    left: `${cropMargins.left * 100}%`,
                  }}
                />
              </div>
            )}
          </div>
          );
        })()}

        {/* PAGE THUMBNAIL GRID (Mixer, Split, Extract, Remove, Rotate) */}
        {needsThumbnails && (
          <div>
            <div className="mb-4 flex flex-col items-stretch gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => addMoreRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {tool.id === 'organize-pdf' ? 'Add Another PDF' : 'Add More PDFs (Bulk)'}
                </button>
                {tool.id === 'organize-pdf' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPages((prev) => [...prev].reverse())}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      <ArrowUpDown className="h-3.5 w-3.5" />
                      Reverse Order
                    </button>
                    <button
                      type="button"
                      onClick={() => insertBlankAfter(pages.length - 1)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      <FilePlus className="h-3.5 w-3.5" />
                      Insert Blank Page
                    </button>
                  </>
                )}

                {(tool.id === 'extract-pages' || tool.id === 'remove-pages') && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPages((p) => p.map((x, i) => ({ ...x, selected: i % 2 === 0 })))}
                      className="min-h-[40px] rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      Select Odd
                    </button>
                    <button
                      type="button"
                      onClick={() => setPages((p) => p.map((x, i) => ({ ...x, selected: i % 2 === 1 })))}
                      className="min-h-[40px] rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      Select Even
                    </button>
                    <button
                      type="button"
                      onClick={() => setPages((p) => p.map((x) => ({ ...x, selected: false })))}
                      className="min-h-[40px] rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      Clear Selection
                    </button>
                  </>
                )}

                {tool.id === 'rotate-pdf' && (
                  <>
                    <button
                      type="button"
                      onClick={() => rotateAllPages(270)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Rotate All Left
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateAllPages(90)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      Rotate All Right
                    </button>
                  </>
                )}
              </div>

              <span className="shrink-0 font-mono text-xs text-[#666B7A] tabular-nums">
                {pages.length} total pages
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-5">
              {pages.map((pg, idx) => {
                const selectable = tool.id === 'extract-pages' || tool.id === 'remove-pages';
                const isMarkedRemove = tool.id === 'remove-pages' && pg.selected;
                const isMarkedExtract = tool.id === 'extract-pages' && pg.selected;
                const sourceFile = files.find((f) => f.id === pg.sourceFileId);
                const splitMatchedSet =
                  tool.id === 'split-pdf' && splitMode === 'ranges'
                    ? new Set(parsePageRange(splitRangeText, sourceFile?.pageCount || pages.length))
                    : null;
                const isMarkedSplit =
                  splitMatchedSet !== null && splitMatchedSet.has(pg.sourcePageIndex);

                return (
                  <div
                    key={pg.id}
                    draggable={tool.id === 'organize-pdf'}
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null) movePage(dragIndex, idx);
                      setDragIndex(null);
                    }}
                    onClick={() => selectable && togglePageSelection(idx)}
                    className={`pdfno-thumb-card group relative flex flex-col overflow-hidden rounded-xl border bg-white p-2.5 transition-[border-color,background-color,opacity,box-shadow] duration-150 sm:p-3 ${
                      selectable ? 'cursor-pointer' : ''
                    } ${
                      isMarkedRemove
                        ? 'border-[#E5322D] bg-[#FFF5F5] opacity-75'
                        : isMarkedExtract || isMarkedSplit
                          ? 'border-emerald-600 ring-2 ring-emerald-500/20'
                          : 'border-[#ECEEF2] hover:border-[#E5322D]/60'
                    }`}
                  >
                    <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-[#F6F7FA]">
                      {pg.isBlank ? (
                        <span className="text-xs font-semibold text-[#94A3B8]">Blank A4</span>
                      ) : (
                        <LazyPageThumbnail
                          session={thumbSession}
                          fileId={pg.sourceFileId}
                          pageIndex={pg.sourcePageIndex}
                          fallbackUrl={pg.thumbnailUrl}
                          rotation={pg.rotation}
                          alt={`Page ${idx + 1}`}
                        />
                      )}
                      {isMarkedRemove && (
                        <div className="absolute inset-0 flex items-center justify-center bg-[#E5322D]/20">
                          <span className="rounded-md bg-[#E5322D] px-2 py-0.5 text-[11px] font-bold text-white">
                            Remove
                          </span>
                        </div>
                      )}
                      {isMarkedExtract && (
                        <div className="absolute right-1.5 top-1.5 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                          Extract
                        </div>
                      )}
                      {isMarkedSplit && (
                        <div
                          data-testid="split-match-badge"
                          className="absolute right-1.5 top-1.5 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white"
                        >
                          Included
                        </div>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-1">
                      <span className="truncate font-mono text-[11px] font-semibold text-[#181920] tabular-nums">
                        P{idx + 1}
                        {pg.rotation > 0 ? ` · ${pg.rotation}°` : ''}
                      </span>
                      <span className="truncate text-[10px] text-[#666B7A]">
                        {pg.sourceFileName}
                      </span>
                    </div>

                    {/* Per-page controls for Mixer & Rotate */}
                    {(tool.id === 'organize-pdf' || tool.id === 'rotate-pdf') && (
                      <div className="mt-2 flex items-center justify-between gap-1 border-t border-[#EFEFF5] pt-2">
                        <div className="flex items-center gap-0.5 sm:gap-1">
                          {tool.id === 'organize-pdf' && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  movePage(idx, idx - 1);
                                }}
                                className="rounded px-1.5 py-2 text-[#666B7A] hover:bg-[#F6F7FA] hover:text-[#181920] disabled:opacity-30 sm:p-1"
                                aria-label="Move left"
                              >
                                <ArrowLeft className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === pages.length - 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  movePage(idx, idx + 1);
                                }}
                                className="rounded px-1.5 py-2 text-[#666B7A] hover:bg-[#F6F7FA] hover:text-[#181920] disabled:opacity-30 sm:p-1"
                                aria-label="Move right"
                              >
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              rotatePage(idx, 90);
                            }}
                            className="rounded px-1.5 py-2 text-[#666B7A] hover:bg-[#F6F7FA] hover:text-[#E5322D] sm:p-1"
                            aria-label="Rotate 90 degrees"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {tool.id === 'organize-pdf' && (
                          <div className="flex items-center gap-0.5 sm:gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                duplicatePage(idx);
                              }}
                              className="rounded px-1.5 py-2 text-[#666B7A] hover:bg-[#F6F7FA] hover:text-[#181920] sm:p-1"
                              aria-label="Duplicate page"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPages((prev) => prev.filter((_, i) => i !== idx));
                              }}
                              className="rounded px-1.5 py-2 text-[#666B7A] hover:bg-[#FFF5F5] hover:text-[#E5322D] sm:p-1"
                              aria-label="Delete page"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Right Configuration Rail (340px, iLovePDF Signature Pinned Crimson CTA) */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-t border-[#ECEEF2] bg-white px-4 pt-4 pb-0 sm:px-6 sm:pt-6 lg:w-[340px] lg:border-l lg:border-t-0 lg:pb-6">
        <div>
          <h2 className="font-display text-lg font-extrabold text-[#181920]">{tool.title}</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#666B7A]">{tool.longDesc}</p>

          <div className="mt-6 space-y-4">
            {tool.id === 'split-pdf' && (
              <>
                <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
                  {(['ranges', 'interval', 'single'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSplitMode(m)}
                      className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold capitalize transition-colors sm:min-h-0 ${
                        splitMode === m ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                {splitMode === 'ranges' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#33333B]">
                      Page ranges (e.g. 1-2, 4, odd, even)
                    </label>
                    <input
                      type="text"
                      value={splitRangeText}
                      onChange={(e) => setSplitRangeText(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 font-mono text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:text-sm"
                    />
                  </div>
                )}

                {splitMode === 'interval' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#33333B]">
                      Split every N pages (exports ZIP)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, pages.length)}
                      value={splitInterval}
                      onChange={(e) => setSplitInterval(Math.max(1, Number(e.target.value)))}
                      className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 font-mono text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:text-sm"
                    />
                  </div>
                )}

                {splitMode === 'single' && (
                  <p className="rounded-lg bg-[#F6F7FA] p-3 text-xs text-[#666B7A]">
                    Every page ({pages.length} total) will be exported as its own PDF inside one ZIP download.
                  </p>
                )}
              </>
            )}

            {tool.id === 'crop-pdf' && (
              <div className="space-y-4">
                {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                  <div key={side}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold capitalize text-[#33333B]">{side} margin</span>
                      <span className="font-mono text-[#E5322D] tabular-nums">
                        {Math.round(cropMargins[side] * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={Math.round(cropMargins[side] * 100)}
                      onChange={(e) =>
                        setCropMargins((prev) => ({ ...prev, [side]: Number(e.target.value) / 100 }))
                      }
                      className="mt-1.5 h-6 w-full accent-[#E5322D]"
                    />
                  </div>
                ))}

                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Apply crop to</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
                    {(['all', 'current'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setCropApplyTo(opt)}
                        className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold sm:min-h-0 ${
                          cropApplyTo === opt ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                        }`}
                      >
                        {opt === 'all' ? 'All pages' : `Page ${cropPageIdx + 1} only`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tool.id === 'extract-pages' && (
              <p className="rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-3.5 text-xs text-[#33333B]">
                Click pages on the left to toggle extraction.{' '}
                <strong className="font-mono text-emerald-700 tabular-nums">{selectedCount}</strong>{' '}
                page{selectedCount === 1 ? '' : 's'} selected.
              </p>
            )}

            {tool.id === 'remove-pages' && (
              <p className="rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-3.5 text-xs text-[#33333B]">
                Click pages on the left to mark for removal.{' '}
                <strong className="font-mono text-[#E5322D] tabular-nums">{selectedCount}</strong>{' '}
                marked for removal ·{' '}
                <strong className="font-mono tabular-nums">{pages.length - selectedCount}</strong>{' '}
                will remain.
              </p>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5 lg:mt-8">
          <button
            type="button"
            onClick={() => {
              setFiles([]);
              setPages([]);
              setError(null);
            }}
            className="order-1 min-h-[42px] w-full rounded-lg py-2 text-xs font-medium text-[#666B7A] hover:text-[#181920] lg:order-2 sm:min-h-0"
          >
            Choose different file
          </button>
          <div className="sticky bottom-0 z-20 order-2 -mx-4 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:order-1 lg:mx-0 lg:border-t-0 lg:bg-transparent lg:p-0">
            <PrimaryActionButton
              label={
                tool.id === 'merge-pdf'
                  ? `Merge ${files.length} PDFs`
                  : tool.id === 'split-pdf'
                    ? files.length > 1
                      ? `Bulk Split ${files.length} PDFs (ZIP)`
                      : 'Split PDF'
                    : tool.id === 'crop-pdf'
                      ? files.length > 1
                        ? `Bulk Crop ${files.length} PDFs (ZIP)`
                        : 'Crop PDF'
                      : tool.id === 'extract-pages'
                        ? files.length > 1
                          ? `Bulk Extract from ${files.length} PDFs (ZIP)`
                          : `Extract ${selectedCount} Page${selectedCount === 1 ? '' : 's'}`
                        : tool.id === 'remove-pages'
                          ? files.length > 1
                            ? `Bulk Trim ${files.length} PDFs (ZIP)`
                            : `Remove ${selectedCount} Page${selectedCount === 1 ? '' : 's'}`
                          : tool.id === 'rotate-pdf'
                            ? files.length > 1
                              ? `Bulk Save ${files.length} Rotated PDFs (ZIP)`
                              : 'Save Rotated PDF'
                            : 'Export Mixed PDF'
              }
              disabled={tool.id === 'merge-pdf' && files.length < 2}
              onClick={handleExecute}
            />
          </div>
        </div>
      </aside>
    </div>
  );
};

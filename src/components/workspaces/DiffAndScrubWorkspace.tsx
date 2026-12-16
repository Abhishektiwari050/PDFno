import React, { useEffect, useRef, useState } from 'react';
import { FileCheck2, Plus, ShieldAlert, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { buildForensicLeakReport, inspectPdfMetadata, scrubPdfMetadata } from '../../engines/pdfCore';
import { compareTwoPdfs, scanPdfForPiiMatches } from '../../engines/pdfRender';
import {
  bundleResultsToZip,
  fileToLoadedFile,
  formatBytes,
  generateSamplePdf,
} from '../../engines/pdfUtils';
import {
  DiffPageResult,
  ForensicLeakItem,
  LoadedFile,
  PdfMetadataInfo,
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

interface DiffAndScrubWorkspaceProps {
  tool: ToolDefinition;
  initialFiles: LoadedFile[];
  onHandoffPdf: (targetTool: ToolId, file: LoadedFile) => void;
}

export const DiffAndScrubWorkspace: React.FC<DiffAndScrubWorkspaceProps> = ({
  tool,
  initialFiles,
  onHandoffPdf,
}) => {
  // ===== METADATA SCRUBBER STATE (Single + Bulk Queue) =====
  const [scrubFiles, setScrubFiles] = useState<LoadedFile[]>(
    tool.id === 'scrub-metadata' ? initialFiles : []
  );
  const [activeScrubIdx, setActiveScrubIdx] = useState(0);
  const scrubFile = scrubFiles[Math.min(activeScrubIdx, Math.max(0, scrubFiles.length - 1))] || null;
  const [meta, setMeta] = useState<PdfMetadataInfo | null>(null);
  const [leaks, setLeaks] = useState<ForensicLeakItem[]>([]);
  const [detectedPiiCount, setDetectedPiiCount] = useState(0);
  const [piiScanning, setPiiScanning] = useState(false);
  const [result, setResult] = useState<ProcessingResult | null>(null);

  // ===== VISUAL PDF DIFF STATE =====
  const [fileA, setFileA] = useState<LoadedFile | null>(
    tool.id === 'compare-pdf' ? initialFiles[0] || null : null
  );
  const [fileB, setFileB] = useState<LoadedFile | null>(
    tool.id === 'compare-pdf' ? initialFiles[1] || null : null
  );
  const [diffPages, setDiffPages] = useState<DiffPageResult[]>([]);
  const [activeDiffIdx, setActiveDiffIdx] = useState(0);
  const [diffViewMode, setDiffViewMode] = useState<'3-up' | 'heatmap'>('3-up');

  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ active: false, percent: 0, label: '' });
  const abortRef = useRef<AbortController | null>(null);
  const diffUrlsRef = useRef<string[]>([]);
  const inputARef = useRef<HTMLInputElement>(null);
  const inputBRef = useRef<HTMLInputElement>(null);
  const addScrubRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeScrubIdx >= scrubFiles.length && scrubFiles.length > 0) {
      setActiveScrubIdx(scrubFiles.length - 1);
    }
  }, [scrubFiles.length, activeScrubIdx]);

  useEffect(() => {
    return () => {
      diffUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  // Inspect metadata immediately, then scan text layer for sensitive PII leaks
  useEffect(() => {
    if (tool.id !== 'scrub-metadata' || !scrubFile) return;
    let cancelled = false;
    setMeta(null);
    setLeaks([]);
    setDetectedPiiCount(0);
    setPiiScanning(true);

    (async () => {
      setError(null);
      try {
        const info = await inspectPdfMetadata(scrubFile);
        if (cancelled) return;
        setMeta(info);
        setLeaks(buildForensicLeakReport(info, 0));

        const piiFound = await scanPdfForPiiMatches(scrubFile.bytes).catch(() => []);
        if (cancelled) return;
        setDetectedPiiCount(piiFound.length);
        setLeaks(buildForensicLeakReport(info, piiFound.length));
      } catch (err: unknown) {
        if (!cancelled) setError((err as Error)?.message || 'Unable to inspect metadata.');
      } finally {
        if (!cancelled) setPiiScanning(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tool.id, scrubFile]);

  // Auto-run diff whenever both A and B are loaded
  useEffect(() => {
    if (tool.id !== 'compare-pdf' || !fileA || !fileB) return;
    let cancelled = false;
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    (async () => {
      setError(null);
      setProgress({ active: true, percent: 10, label: 'Computing pixel & text differences locally...' });
      try {
        const pages = await compareTwoPdfs(
          fileA,
          fileB,
          (percent, label) => {
            if (!cancelled) setProgress({ active: true, percent, label });
          },
          ctrl.signal
        );
        if (cancelled) return;
        diffUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
        diffUrlsRef.current = pages.flatMap((p) => [p.leftUrl, p.rightUrl, p.diffUrl]).filter((u) => u.startsWith('blob:'));
        setDiffPages(pages);
        setActiveDiffIdx(0);
      } catch (err: unknown) {
        if (!cancelled) setError((err as Error)?.message || 'Comparison failed.');
      } finally {
        if (!cancelled) setProgress({ active: false, percent: 0, label: '' });
      }
    })();

    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [tool.id, fileA, fileB]);

  if (result) {
    return (
      <ResultView
        result={result}
        onStartOver={() => {
          setResult(null);
          setScrubFiles([]);
          setActiveScrubIdx(0);
          setMeta(null);
        }}
        onHandoffPdf={onHandoffPdf}
      />
    );
  }

  // ==================== METADATA SCRUBBER VIEW ====================
  if (tool.id === 'scrub-metadata') {
    const handleAddScrubFiles = async (raw: File[]) => {
      setError(null);
      try {
        const loaded = await Promise.all(raw.map(fileToLoadedFile));
        const pdfs = loaded.filter((f) => f.kind === 'pdf');
        if (pdfs.length === 0) throw new Error('Please choose valid PDF files.');
        setScrubFiles((prev) => [...prev, ...pdfs]);
      } catch (err: unknown) {
        setError((err as Error)?.message || 'Failed to open file.');
      }
    };

    if (!scrubFile) {
      return (
        <ToolDropzone
          tool={tool}
          onFilesSelected={handleAddScrubFiles}
          onLoadSample={async () => {
            const sample = await generateSamplePdf('confidential');
            setScrubFiles([sample]);
            setActiveScrubIdx(0);
          }}
          onLoadBulkSample={async () => {
            const [s1, s2] = await Promise.all([
              generateSamplePdf('confidential'),
              generateSamplePdf('report-v1'),
            ]);
            setScrubFiles([s1, s2]);
            setActiveScrubIdx(0);
          }}
          sampleLabel="Try with Sample PDF Containing Hidden Metadata"
          error={error}
        />
      );
    }

    const rows = meta
      ? [
          { key: 'Title', val: meta.title },
          { key: 'Author', val: meta.author },
          { key: 'Subject', val: meta.subject },
          { key: 'Keywords', val: meta.keywords },
          { key: 'Creator Software', val: meta.creator },
          { key: 'PDF Producer', val: meta.producer },
          { key: 'Creation Date', val: meta.creationDate },
          { key: 'Modified Date', val: meta.modificationDate },
        ]
      : [];
    const exposedCount = rows.filter((r) => r.val.trim().length > 0).length;

    return (
      <div className="flex min-h-[calc(100dvh-108px)] flex-col lg:flex-row">
        <ProgressBarCard progress={progress} />
        <input
          ref={addScrubRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) handleAddScrubFiles(list);
            e.target.value = '';
          }}
        />

        <div className="flex-1 space-y-5 bg-[#F6F7FA] p-4 sm:p-8">
          <LargeFileMemoryNotice files={scrubFiles} className="mx-auto max-w-3xl" />
          {/* Bulk Queue Bar */}
          <div className="mx-auto max-w-3xl rounded-xl border border-[#ECEEF2] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 truncate font-display text-xs font-bold text-[#181920]">
                {scrubFiles.length > 1
                  ? `Bulk Metadata Scrub Queue (${scrubFiles.length} PDFs → ZIP)`
                  : 'Auditing 1 PDF'}
              </span>
              <button
                type="button"
                onClick={() => addScrubRef.current?.click()}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="sm:hidden">Add PDFs</span>
                <span className="hidden sm:inline">Add More PDFs (Bulk)</span>
              </button>
            </div>
            {scrubFiles.length > 1 && (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {scrubFiles.map((f, idx) => (
                  <div
                    key={f.id}
                    onClick={() => setActiveScrubIdx(idx)}
                    className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs sm:min-h-0 ${
                      idx === Math.min(activeScrubIdx, scrubFiles.length - 1)
                        ? 'border-[#E5322D] bg-[#FFF5F5]'
                        : 'border-[#ECEEF2] bg-[#FAFBFD] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#181920]">
                        {idx + 1}. {f.name}
                      </p>
                      <p className="font-mono text-[10px] text-[#666B7A]">{formatBytes(f.sizeBytes)}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${f.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setScrubFiles((prev) => prev.filter((x) => x.id !== f.id));
                      }}
                      className="p-2 text-[#666B7A] hover:text-[#E5322D] sm:p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mx-auto max-w-3xl rounded-2xl border border-[#ECEEF2] bg-white p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEFF5] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#181920]">
                  Forensic Metadata Audit — {scrubFile.name}
                </h2>
                <p className="mt-0.5 font-mono text-xs text-[#666B7A] tabular-nums">
                  {meta?.pageCount || '?'} pages · {formatBytes(scrubFile.sizeBytes)}
                </p>
              </div>
              <div
                className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                  !meta ? 'text-[#666B7A]' : exposedCount > 0 ? 'text-[#E5322D]' : 'text-emerald-700'
                }`}
              >
                {!meta ? (
                  <span>Auditing metadata &amp; text leaks...</span>
                ) : exposedCount > 0 ? (
                  <>
                    <ShieldAlert className="h-4 w-4" />
                    <span>{exposedCount} metadata fields exposed</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    <span>Clean — 0 metadata fields detected</span>
                  </>
                )}
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#ECEEF2] text-xs text-[#666B7A]">
                    <th className="py-2.5 pr-4 font-semibold">Metadata Field</th>
                    <th className="py-2.5 pr-4 font-semibold">Detected Value</th>
                    <th className="py-2.5 text-right font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFF5]">
                  {rows.map((r) => (
                    <tr key={r.key} className="hover:bg-[#FAFBFD]">
                      <td className="py-3 pr-4 font-medium text-[#181920]">{r.key}</td>
                      <td className="py-3 pr-4 font-mono text-xs text-[#33333B] break-all">
                        {r.val || '— (empty)'}
                      </td>
                      <td className="py-3 text-right text-xs font-semibold">
                        {r.val ? (
                          <span className="text-[#E5322D]">Exposed</span>
                        ) : (
                          <span className="text-emerald-700">Clean</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Forensic Privacy Leak Findings */}
            {(leaks.length > 0 || piiScanning) && (
              <div className="mt-6 border-t border-[#EFEFF5] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-[#181920]">
                    Forensic Privacy Leak Report ({leaks.length} finding{leaks.length === 1 ? '' : 's'})
                    {piiScanning && (
                      <span className="ml-2 font-sans text-xs font-medium text-[#666B7A]">
                        · Scanning text layer for PII...
                      </span>
                    )}
                  </h3>
                  {detectedPiiCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onHandoffPdf('redact-pdf', scrubFile)}
                      className="text-xs font-bold text-[#E5322D] hover:underline"
                    >
                      Open in Redact PDF →
                    </button>
                  )}
                </div>
                <div className="mt-3 space-y-2">
                  {leaks.map((lk) => (
                    <div
                      key={lk.field}
                      className="flex items-start justify-between gap-4 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-bold text-[#181920]">
                          <span>{lk.field}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              lk.severity === 'high'
                                ? 'text-[#E5322D]'
                                : lk.severity === 'medium'
                                  ? 'text-amber-700'
                                  : 'text-[#666B7A]'
                            }
                          >
                            {lk.severity === 'high'
                              ? 'High Exposure'
                              : lk.severity === 'medium'
                                ? 'Medium Exposure'
                                : 'Info'}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-[#33333B] break-all">
                          {lk.value}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#666B7A]">{lk.explanation}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <aside className="flex w-full shrink-0 flex-col justify-between border-t border-[#ECEEF2] bg-white px-4 pt-4 pb-0 sm:px-6 sm:pt-6 lg:w-[340px] lg:border-l lg:border-t-0 lg:pb-6">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#181920]">
              Scrub All Metadata
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#666B7A]">
              PDFno clones your pages into a brand-new clean PDF container and wipes Author, Title,
              Subject, Keywords, Creator software, Producer, and hidden timestamps locally.
            </p>
            {error && (
              <div className="mt-4 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3 text-xs text-[#991B1B]">
                {error}
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-col gap-2.5 lg:mt-8">
            <button
              type="button"
              onClick={() => {
                setScrubFiles([]);
                setActiveScrubIdx(0);
                setMeta(null);
              }}
              className="order-1 min-h-[42px] w-full rounded-lg py-2 text-xs font-medium text-[#666B7A] hover:text-[#181920] lg:order-2 sm:min-h-0"
            >
              Choose different PDF{scrubFiles.length > 1 ? 's' : ''}
            </button>
            <div className="sticky bottom-0 z-20 order-2 -mx-4 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:order-1 lg:mx-0 lg:border-t-0 lg:bg-transparent lg:p-0">
              <PrimaryActionButton
                label={
                  scrubFiles.length > 1
                    ? `Bulk Scrub All ${scrubFiles.length} PDFs (ZIP)`
                    : 'Scrub All Metadata'
                }
                onClick={async () => {
                  setError(null);
                  setProgress({
                    active: true,
                    percent: 15,
                    label:
                      scrubFiles.length > 1
                        ? `Stripping hidden metadata across ${scrubFiles.length} PDFs...`
                        : 'Stripping hidden PDF metadata...',
                  });
                  try {
                    const outputs: ProcessingResult[] = [];
                    for (let i = 0; i < scrubFiles.length; i++) {
                      const target = scrubFiles[i];
                      setProgress({
                        active: true,
                        percent: Math.round(((i + 0.5) / scrubFiles.length) * 90),
                        label: `Scrubbing ${i + 1}/${scrubFiles.length}: ${target.name}...`,
                      });
                      outputs.push(await scrubPdfMetadata(target));
                    }
                    const res = await bundleResultsToZip(outputs, 'scrub-metadata');
                    setResult(res);
                  } catch (err: unknown) {
                    setError((err as Error)?.message || 'Failed to scrub metadata.');
                  } finally {
                    setProgress({ active: false, percent: 0, label: '' });
                  }
                }}
              />
            </div>
          </div>
        </aside>
      </div>
    );
  }

  // ==================== VISUAL SIDE-BY-SIDE PDF DIFF VIEW ====================
  const activePage = diffPages[activeDiffIdx];

  return (
    <div className="min-h-[calc(100dvh-108px)] bg-[#F6F7FA] p-4 sm:p-8">
      <ProgressBarCard progress={progress} onCancel={() => abortRef.current?.abort()} />

      <div className="mx-auto max-w-[1400px]">
        <LargeFileMemoryNotice
          files={[fileA, fileB].filter((f): f is LoadedFile => Boolean(f))}
          heavyRasterTool
          className="mb-4"
        />
        {/* Dual Dropzone Header */}
        <div className="grid grid-cols-1 gap-3.5 sm:gap-4 md:grid-cols-2">
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#ECEEF2] bg-white p-4 sm:flex-row sm:items-center sm:gap-4">
            <input
              ref={inputARef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  setFileA(await fileToLoadedFile(f));
                } catch (err: unknown) {
                  setError((err as Error)?.message || 'Invalid PDF');
                }
                e.target.value = '';
              }}
            />
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#666B7A]">Original PDF (Version A)</span>
              <p className="mt-0.5 truncate font-display text-sm font-bold text-[#181920]">
                {fileA ? fileA.name : 'No file selected'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => inputARef.current?.click()}
              className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#E5322D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0 sm:w-auto"
            >
              <Upload className="h-3.5 w-3.5" />
              {fileA ? 'Replace A' : 'Select PDF A'}
            </button>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#ECEEF2] bg-white p-4 sm:flex-row sm:items-center sm:gap-4">
            <input
              ref={inputBRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  setFileB(await fileToLoadedFile(f));
                } catch (err: unknown) {
                  setError((err as Error)?.message || 'Invalid PDF');
                }
                e.target.value = '';
              }}
            />
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#666B7A]">Revised PDF (Version B)</span>
              <p className="mt-0.5 truncate font-display text-sm font-bold text-[#181920]">
                {fileB ? fileB.name : 'No file selected'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => inputBRef.current?.click()}
              className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#E5322D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0 sm:w-auto"
            >
              <Upload className="h-3.5 w-3.5" />
              {fileB ? 'Replace B' : 'Select PDF B'}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3.5 text-sm text-[#991B1B]">
            {error}
          </div>
        )}

        {(!fileA || !fileB) && (
          <div className="mt-6 rounded-2xl border border-[#ECEEF2] bg-white p-6 text-center sm:mt-8 sm:p-10">
            <h2 className="font-display text-lg font-extrabold text-[#181920] sm:text-xl">
              Visual Side-by-Side PDF Diff
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-[13.5px] text-[#666B7A] sm:text-sm">
              Select both Version A and Version B above to highlight pixel-level changes in bright
              crimson alongside line-by-line text differences—100% locally.
            </p>
            <button
              type="button"
              onClick={async () => {
                const [v1, v2] = await Promise.all([
                  generateSamplePdf('report-v1'),
                  generateSamplePdf('report-v2'),
                ]);
                setFileA(v1);
                setFileB(v2);
              }}
              className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E5322D] px-6 py-3 font-display text-sm font-bold text-white hover:bg-[#C8231E] sm:mt-6 sm:w-auto"
            >
              <FileCheck2 className="h-4 w-4" />
              Try with Sample v1 vs v2 Reports
            </button>
          </div>
        )}

        {activePage && (
          <div className="mt-6 space-y-5">
            {/* Page Selector + Diff Summary Strip */}
            <div className="flex flex-col gap-3 rounded-xl border border-[#ECEEF2] bg-white px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible">
                {diffPages.map((dp, idx) => (
                  <button
                    key={dp.pageNumber}
                    type="button"
                    onClick={() => setActiveDiffIdx(idx)}
                    className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors sm:min-h-0 ${
                      idx === activeDiffIdx
                        ? 'bg-[#E5322D] text-white'
                        : 'bg-[#F6F7FA] text-[#33333B] hover:bg-[#EFEFF5]'
                    }`}
                  >
                    Page {dp.pageNumber} ({dp.changedPercent}%)
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                <span className="font-mono text-xs font-semibold text-[#181920] tabular-nums">
                  {activePage.changedPercent > 0 ? (
                    <span className="text-[#E5322D]">{activePage.changedPercent}% pixels changed</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <FileCheck2 className="h-3.5 w-3.5" />
                      Identical page
                    </span>
                  )}
                </span>
                <div className="flex rounded-lg bg-[#F6F7FA] p-1">
                  <button
                    type="button"
                    onClick={() => setDiffViewMode('3-up')}
                    className={`min-h-[38px] rounded-md px-2.5 py-1 text-xs font-semibold sm:min-h-0 ${
                      diffViewMode === '3-up' ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                    }`}
                  >
                    Side-by-Side
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffViewMode('heatmap')}
                    className={`min-h-[38px] rounded-md px-2.5 py-1 text-xs font-semibold sm:min-h-0 ${
                      diffViewMode === 'heatmap' ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                    }`}
                  >
                    Focus Heatmap
                  </button>
                </div>
              </div>
            </div>

            {/* Visual Canvases */}
            {diffViewMode === '3-up' ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {[
                  { label: 'Original (Version A)', url: activePage.leftUrl },
                  { label: 'Crimson Pixel Diff Heatmap', url: activePage.diffUrl, highlight: true },
                  { label: 'Revised (Version B)', url: activePage.rightUrl },
                ].map((pane) => (
                  <div
                    key={pane.label}
                    className={`overflow-hidden rounded-xl border bg-white ${
                      pane.highlight ? 'border-[#E5322D]' : 'border-[#ECEEF2]'
                    }`}
                  >
                    <div className="border-b border-[#EFEFF5] px-4 py-2.5 text-xs font-bold text-[#181920]">
                      {pane.label}
                    </div>
                    <div className="p-3">
                      <img src={pane.url} alt={pane.label} className="w-full rounded border border-[#EFEFF5]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mx-auto max-w-2xl overflow-hidden rounded-xl border border-[#E5322D] bg-white p-4">
                <img src={activePage.diffUrl} alt="Diff Heatmap" className="w-full rounded" />
              </div>
            )}

            {/* Synchronized Text Line Diff */}
            <div className="rounded-xl border border-[#ECEEF2] bg-white p-5">
              <h3 className="font-display text-sm font-bold text-[#181920]">
                Text Changes Detected on Page {activePage.pageNumber}
              </h3>
              {activePage.addedLines.length === 0 && activePage.removedLines.length === 0 ? (
                <p className="mt-2 text-xs text-[#666B7A]">No text line differences found on this page.</p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold text-[#E5322D]">
                      Removed / Changed from Version A ({activePage.removedLines.length})
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {activePage.removedLines.map((line, i) => (
                        <div
                          key={i}
                          className="rounded-lg bg-[#FFF5F5] px-3 py-1.5 font-mono text-xs text-[#991B1B]"
                        >
                          − {line}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-emerald-700">
                      Added / Updated in Version B ({activePage.addedLines.length})
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {activePage.addedLines.map((line, i) => (
                        <div
                          key={i}
                          className="rounded-lg bg-emerald-50 px-3 py-1.5 font-mono text-xs text-emerald-900"
                        >
                          + {line}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

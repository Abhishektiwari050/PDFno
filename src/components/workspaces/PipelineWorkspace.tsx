import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Check,
  FileText,
  Link2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { BUILTIN_RECIPES, encodeRecipeForUrl } from '../../data/pipelineRecipes';
import { trackShare } from '../../engines/analytics';
import { runBatchPipeline } from '../../engines/pdfCore';
import { fileToLoadedFile, formatBytes, generateSamplePdf, makeId } from '../../engines/pdfUtils';
import { getToolPath, getToolShareUrl, replaceCleanPath } from '../../engines/router';
import {
  LoadedFile,
  PipelineRecipe,
  PipelineStep,
  PipelineStepType,
  ProcessingResult,
  ProgressState,
  ToolDefinition,
  ToolId,
} from '../../types/pdfno';
import { LargeFileMemoryNotice, PrimaryActionButton, ProgressBarCard, ResultView } from '../WorkspaceChrome';

const STORAGE_KEY = 'pdfno_saved_pipelines_v1';

const STEP_LIBRARY: Array<{
  type: PipelineStepType;
  label: string;
  desc: string;
  defaultConfig: Record<string, string | number | boolean>;
}> = [
  { type: 'merge', label: 'Merge All PDFs', desc: 'Combine all dropped PDFs in order', defaultConfig: {} },
  { type: 'rotate', label: 'Rotate Pages', desc: 'Rotate every page clockwise', defaultConfig: { angle: 90 } },
  {
    type: 'watermark',
    label: 'Add Watermark',
    desc: 'Diagonal or tiled text stamp',
    defaultConfig: { text: 'CONFIDENTIAL', opacity: 0.25, fontSize: 42, color: '#E5322D', layout: 'diagonal' },
  },
  {
    type: 'page-numbers',
    label: 'Page Numbers',
    desc: 'Stamp footer page numbers',
    defaultConfig: { position: 'bottom-center', prefix: 'Page ', startNumber: 1, includeTotal: true },
  },
  {
    type: 'invert-grayscale',
    label: 'Invert / Grayscale',
    desc: 'Make dark slides printable or B&W',
    defaultConfig: { mode: 'grayscale' },
  },
  {
    type: 'nup-handout',
    label: 'N-Up / Booklet',
    desc: '2-Up, 4-Up, or saddle-stitch booklet',
    defaultConfig: { pagesPerSheet: 2, orientation: 'landscape', booklet: false, borders: true },
  },
  { type: 'scrub-metadata', label: 'Scrub Metadata', desc: 'Wipe Author, Creator & timestamps', defaultConfig: {} },
  {
    type: 'compress',
    label: 'Compress PDF',
    desc: 'Shrink by preset or exact KB/MB cap',
    defaultConfig: { mode: 'preset', level: 'recommended', targetKb: 500 },
  },
];

function loadSavedRecipes(): PipelineRecipe[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecipesSafe(recipes: PipelineRecipe[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recipes));
    return true;
  } catch {
    return false;
  }
}

function decodeRecipeFromUrl(): { name: string; steps: PipelineStep[] } | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search || '').get('recipe');
  if (!raw) return null;
  try {
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      n?: string;
      s?: Array<{ t: PipelineStepType; e?: number; c?: Record<string, string | number | boolean> }>;
    };
    if (!Array.isArray(parsed.s) || parsed.s.length === 0) return null;
    const validTypes = new Set(STEP_LIBRARY.map((x) => x.type));
    const decodedSteps: PipelineStep[] = parsed.s
      .filter((item) => validTypes.has(item.t))
      .map((item) => ({
        id: makeId('step'),
        type: item.t,
        enabled: item.e !== 0,
        config: item.c && typeof item.c === 'object' ? item.c : {},
      }));
    if (decodedSteps.length === 0) return null;
    return { name: String(parsed.n || 'Shared PDFno Workflow'), steps: decodedSteps };
  } catch {
    return null;
  }
}

export const PipelineWorkspace: React.FC<{
  tool: ToolDefinition;
  initialFiles: LoadedFile[];
  onHandoffPdf: (targetTool: ToolId, file: LoadedFile) => void;
}> = ({ initialFiles, onHandoffPdf }) => {
  const initialShared = decodeRecipeFromUrl();
  const [files, setFiles] = useState<LoadedFile[]>(initialFiles);
  const [steps, setSteps] = useState<PipelineStep[]>(
    initialShared ? initialShared.steps : BUILTIN_RECIPES[0].steps
  );
  const [sharedBannerName, setSharedBannerName] = useState<string | null>(
    initialShared ? initialShared.name : null
  );
  const [savedRecipes, setSavedRecipes] = useState<PipelineRecipe[]>(() => loadSavedRecipes());
  const [recipeName, setRecipeName] = useState(initialShared ? initialShared.name : '');
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [copiedShareUrl, setCopiedShareUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ active: false, percent: 0, label: '' });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (storageNotice) {
      const t = setTimeout(() => setStorageNotice(null), 3500);
      return () => clearTimeout(t);
    }
  }, [storageNotice]);

  const handleCopyShareLink = async (customName?: string, customSteps?: PipelineStep[]) => {
    const targetName = customName ?? (recipeName.trim() || 'PDFno Custom Workflow');
    const targetSteps = customSteps ?? steps;
    const token = encodeRecipeForUrl(targetName, targetSteps);
    const nextPath = getToolPath('batch-pipeline', `recipe=${token}`);
    const shareUrl = getToolShareUrl('batch-pipeline', `recipe=${token}`);
    replaceCleanPath(nextPath);
    setCopiedShareUrl(shareUrl);
    trackShare('batch-pipeline', 'pipeline-recipe-link');
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStorageNotice(`Copied direct link for "${targetName}".`);
    } catch {
      setStorageNotice('Shareable workflow link ready below.');
    }
  };

  const handleAddFiles = async (raw: File[]) => {
    setError(null);
    try {
      const loaded = await Promise.all(raw.map(fileToLoadedFile));
      const pdfs = loaded.filter((f) => f.kind === 'pdf');
      if (pdfs.length === 0) throw new Error('Drop PDF files to run through this pipeline.');
      setFiles((prev) => [...prev, ...pdfs]);
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to read PDF.');
    }
  };

  const addStep = (type: PipelineStepType) => {
    const def = STEP_LIBRARY.find((s) => s.type === type)!;
    setSteps((prev) => [
      ...prev,
      { id: makeId('step'), type, enabled: true, config: { ...def.defaultConfig } },
    ]);
  };

  const moveStep = (idx: number, delta: -1 | 1) => {
    const to = idx + delta;
    if (to < 0 || to >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      [next[idx], next[to]] = [next[to], next[idx]];
      return next;
    });
  };

  const updateStepConfig = (id: string, key: string, value: string | number | boolean) => {
    setSteps((prev) =>
      prev.map((s) => (s.id === id ? { ...s, config: { ...s.config, [key]: value } } : s))
    );
  };

  const handleSaveRecipe = () => {
    const trimmed = recipeName.trim();
    if (!trimmed) return;
    const recipe: PipelineRecipe = {
      id: makeId('rcp'),
      name: trimmed,
      description: steps
        .filter((s) => s.enabled)
        .map((s) => STEP_LIBRARY.find((x) => x.type === s.type)?.label || s.type)
        .join(' → '),
      steps: steps.map((s) => ({ ...s, config: { ...s.config } })),
      createdAt: Date.now(),
    };
    const next = [recipe, ...savedRecipes];
    setSavedRecipes(next);
    const persisted = saveRecipesSafe(next);
    setRecipeName('');
    setStorageNotice(
      persisted
        ? `Saved "${trimmed}" locally in your browser.`
        : `Saved "${trimmed}" for this session (browser storage restricted).`
    );
  };

  const handleRun = async () => {
    setError(null);
    const t0 = performance.now();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setProgress({ active: true, percent: 5, label: 'Starting local batch pipeline...' });
    try {
      const res = await runBatchPipeline(
        files,
        steps,
        (percent, label) => setProgress({ active: true, percent, label }),
        ctrl.signal
      );
      setResult({ ...res, durationMs: Math.max(1, Math.round(performance.now() - t0)) });
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Pipeline execution failed.');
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
        }}
        onHandoffPdf={onHandoffPdf}
      />
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-108px)] flex-col lg:flex-row">
      <ProgressBarCard progress={progress} onCancel={() => abortRef.current?.abort()} />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const list = e.target.files ? Array.from(e.target.files) : [];
          if (list.length > 0) handleAddFiles(list);
          e.target.value = '';
        }}
      />

      {/* Main Pipeline Canvas */}
      <div className="flex-1 bg-[#F6F7FA] p-4 sm:p-8">
        <div className="mx-auto max-w-4xl space-y-6">
          {sharedBannerName && (
            <div className="animate-pdfno-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE0E8] bg-white px-5 py-3.5 text-xs text-[#181920] shadow-[0_1px_2px_rgba(24,25,32,0.04)]">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 shrink-0 text-[#E5322D]" />
                <span>
                  Loaded shared workflow: <strong className="font-display">{sharedBannerName}</strong> ({steps.length} steps) — drop your PDFs below to run it.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSharedBannerName(null)}
                className="font-semibold text-[#525665] hover:text-[#181920] hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          <LargeFileMemoryNotice files={files} heavyRasterTool />

          {/* Input Files Bar */}
          <div className="rounded-2xl border border-[#ECEEF2] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#181920]">
                  1. Input PDF Files ({files.length})
                </h2>
                <p className="text-xs text-[#666B7A]">
                  Drop one or more PDFs to run sequentially through your pipeline below.
                </p>
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={async () => {
                    const [s1, s2] = await Promise.all([
                      generateSamplePdf('report-v1'),
                      generateSamplePdf('confidential'),
                    ]);
                    setFiles([s1, s2]);
                  }}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#ECEEF2] bg-[#F6F7FA] px-3 py-2 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0 sm:flex-initial"
                >
                  <FileText className="h-3.5 w-3.5 text-[#666B7A]" />
                  Load 2 Sample PDFs
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E5322D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0 sm:flex-initial"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Select PDFs
                </button>
              </div>
            </div>

            {files.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {files.map((f) => (
                  <div
                    key={f.id}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#ECEEF2] bg-[#F6F7FA] px-3 py-1.5 text-xs sm:min-h-0"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#E5322D]" />
                    <span className="max-w-[160px] truncate font-semibold text-[#181920] sm:max-w-[180px]">{f.name}</span>
                    <span className="font-mono text-[11px] text-[#666B7A] tabular-nums">
                      {formatBytes(f.sizeBytes)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="p-1 text-[#666B7A] hover:text-[#E5322D] sm:p-0"
                      aria-label="Remove file"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Ordered Pipeline Steps */}
          <div className="rounded-2xl border border-[#ECEEF2] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#181920]">
                2. Ordered Pipeline Steps ({steps.filter((s) => s.enabled).length} active)
              </h2>
              <span className="text-xs text-[#666B7A]">Output of each step feeds straight into the next</span>
            </div>

            <div className="mt-4 space-y-3">
              {steps.map((step, idx) => {
                const meta = STEP_LIBRARY.find((x) => x.type === step.type)!;
                return (
                  <div
                    key={step.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      step.enabled
                        ? 'border-[#ECEEF2] bg-[#FAFBFD]'
                        : 'border-[#EFEFF5] bg-white opacity-55'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={step.enabled}
                          onChange={(e) =>
                            setSteps((prev) =>
                              prev.map((s) => (s.id === step.id ? { ...s, enabled: e.target.checked } : s))
                            )
                          }
                          className="accent-[#E5322D]"
                        />
                        <span className="font-mono text-xs font-bold text-[#E5322D] tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-display text-sm font-bold text-[#181920]">
                          {meta.label}
                        </span>
                        <span className="hidden text-xs text-[#666B7A] sm:inline">· {meta.desc}</span>
                      </label>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveStep(idx, -1)}
                          className="rounded p-2 text-[#666B7A] hover:bg-white hover:text-[#181920] disabled:opacity-30 sm:p-1"
                          aria-label="Move step up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === steps.length - 1}
                          onClick={() => moveStep(idx, 1)}
                          className="rounded p-2 text-[#666B7A] hover:bg-white hover:text-[#181920] disabled:opacity-30 sm:p-1"
                          aria-label="Move step down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSteps((prev) => prev.filter((s) => s.id !== step.id))}
                          className="rounded p-2 text-[#666B7A] hover:bg-[#FFF5F5] hover:text-[#E5322D] sm:p-1"
                          aria-label="Remove step"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Step-Specific Inline Controls */}
                    {step.enabled && step.type === 'rotate' && (
                      <div className="mt-3 flex items-center gap-2 pl-2 sm:pl-7">
                        {[90, 180, 270].map((a) => (
                          <button
                            key={a}
                            type="button"
                            onClick={() => updateStepConfig(step.id, 'angle', a)}
                            className={`min-h-[38px] rounded-md border px-3 py-1 font-mono text-xs font-semibold sm:min-h-0 sm:px-2.5 ${
                              Number(step.config.angle) === a
                                ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                                : 'border-[#ECEEF2] bg-white text-[#33333B]'
                            }`}
                          >
                            {a}°
                          </button>
                        ))}
                      </div>
                    )}

                    {step.enabled && step.type === 'watermark' && (
                      <div className="mt-3 grid grid-cols-1 gap-2 pl-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5 sm:pl-7">
                        <input
                          type="text"
                          value={String(step.config.text || '')}
                          onChange={(e) => updateStepConfig(step.id, 'text', e.target.value)}
                          placeholder="Watermark text"
                          className="min-h-[40px] w-full rounded-lg border border-[#ECEEF2] bg-white px-2.5 py-1 text-base sm:min-h-0 sm:w-auto sm:text-xs"
                        />
                        <select
                          value={String(step.config.layout || 'diagonal')}
                          onChange={(e) => updateStepConfig(step.id, 'layout', e.target.value)}
                          className="min-h-[40px] w-full rounded-lg border border-[#ECEEF2] bg-white px-2.5 py-1 text-base sm:min-h-0 sm:w-auto sm:text-xs"
                        >
                          <option value="diagonal">Diagonal</option>
                          <option value="tiled">Tiled</option>
                        </select>
                      </div>
                    )}

                    {step.enabled && step.type === 'page-numbers' && (
                      <div className="mt-3 grid grid-cols-1 gap-2 pl-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5 sm:pl-7">
                        <input
                          type="text"
                          value={String(step.config.prefix || '')}
                          onChange={(e) => updateStepConfig(step.id, 'prefix', e.target.value)}
                          placeholder="Prefix (e.g. Page )"
                          className="min-h-[40px] w-full rounded-lg border border-[#ECEEF2] bg-white px-2.5 py-1 text-base sm:min-h-0 sm:w-auto sm:text-xs"
                        />
                        <select
                          value={String(step.config.position || 'bottom-center')}
                          onChange={(e) => updateStepConfig(step.id, 'position', e.target.value)}
                          className="min-h-[40px] w-full rounded-lg border border-[#ECEEF2] bg-white px-2.5 py-1 text-base sm:min-h-0 sm:w-auto sm:text-xs"
                        >
                          <option value="bottom-center">Bottom Center</option>
                          <option value="bottom-right">Bottom Right</option>
                        </select>
                      </div>
                    )}

                    {step.enabled && step.type === 'invert-grayscale' && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 pl-2 sm:pl-7">
                        {[
                          { id: 'invert', label: 'Invert Dark Slides' },
                          { id: 'grayscale', label: 'Grayscale' },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => updateStepConfig(step.id, 'mode', m.id)}
                            className={`min-h-[38px] rounded-md border px-2.5 py-1 text-xs font-semibold sm:min-h-0 ${
                              step.config.mode === m.id
                                ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                                : 'border-[#ECEEF2] bg-white text-[#33333B]'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {step.enabled && step.type === 'nup-handout' && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 pl-2 sm:pl-7">
                        {[
                          { label: '2-Up', pagesPerSheet: 2, booklet: false },
                          { label: '4-Up', pagesPerSheet: 4, booklet: false },
                          { label: 'Booklet', pagesPerSheet: 2, booklet: true },
                        ].map((opt) => {
                          const isSelected =
                            Boolean(step.config.booklet) === opt.booklet &&
                            (opt.booklet || Number(step.config.pagesPerSheet || 2) === opt.pagesPerSheet);
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => {
                                setSteps((prev) =>
                                  prev.map((s) =>
                                    s.id === step.id
                                      ? {
                                          ...s,
                                          config: {
                                            ...s.config,
                                            pagesPerSheet: opt.pagesPerSheet,
                                            booklet: opt.booklet,
                                          },
                                        }
                                      : s
                                  )
                                );
                              }}
                              className={`min-h-[38px] rounded-md border px-2.5 py-1 text-xs font-semibold sm:min-h-0 ${
                                isSelected
                                  ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                                  : 'border-[#ECEEF2] bg-white text-[#33333B]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {step.enabled && step.type === 'compress' && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 pl-2 sm:pl-7">
                        <button
                          type="button"
                          onClick={() => updateStepConfig(step.id, 'mode', 'preset')}
                          className={`min-h-[38px] rounded-md border px-2.5 py-1 text-xs font-semibold sm:min-h-0 ${
                            (step.config.mode || 'preset') === 'preset'
                              ? 'border-[#181920] bg-[#181920] text-white'
                              : 'border-[#ECEEF2] bg-white text-[#666B7A]'
                          }`}
                        >
                          Preset
                        </button>
                        <button
                          type="button"
                          onClick={() => updateStepConfig(step.id, 'mode', 'target')}
                          className={`min-h-[38px] rounded-md border px-2.5 py-1 text-xs font-semibold sm:min-h-0 ${
                            step.config.mode === 'target'
                              ? 'border-[#181920] bg-[#181920] text-white'
                              : 'border-[#ECEEF2] bg-white text-[#666B7A]'
                          }`}
                        >
                          Exact Cap
                        </button>

                        {step.config.mode === 'target' ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[
                              { label: '200 KB', kb: 200 },
                              { label: '500 KB', kb: 500 },
                              { label: '1 MB', kb: 1024 },
                              { label: '2 MB', kb: 2048 },
                            ].map((cap) => (
                              <button
                                key={cap.label}
                                type="button"
                                onClick={() => updateStepConfig(step.id, 'targetKb', cap.kb)}
                                className={`min-h-[36px] rounded-md border px-2 py-1 font-mono text-[11px] font-semibold sm:min-h-0 ${
                                  Number(step.config.targetKb || 500) === cap.kb
                                    ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                                    : 'border-[#ECEEF2] bg-white text-[#33333B]'
                                }`}
                              >
                                ≤ {cap.label}
                              </button>
                            ))}
                          </div>
                        ) : (
                          (['extreme', 'recommended', 'light'] as const).map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => updateStepConfig(step.id, 'level', lvl)}
                              className={`min-h-[38px] rounded-md border px-2.5 py-1 text-xs font-semibold capitalize sm:min-h-0 ${
                                step.config.level === lvl
                                  ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                                  : 'border-[#ECEEF2] bg-white text-[#33333B]'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Add Step Palette */}
            <div className="mt-5 border-t border-[#EFEFF5] pt-4">
              <p className="text-xs font-semibold text-[#666B7A]">Add another step to chain:</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {STEP_LIBRARY.map((s) => (
                  <button
                    key={s.type}
                    type="button"
                    onClick={() => addStep(s.type)}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#E5322D]" />
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Rail: Saved Recipes & Run Button */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-t border-[#ECEEF2] bg-white px-4 pt-4 pb-0 sm:px-6 sm:pt-6 lg:w-[340px] lg:border-l lg:border-t-0 lg:pb-6">
        <div className="space-y-6">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#181920]">Batch Pipelines</h2>
            <p className="mt-1 text-xs text-[#666B7A]">
              Save reusable workflows locally in your browser — zero account required.
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3 text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          {storageNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              {storageNotice}
            </div>
          )}

          {/* Save & Share Current Recipe */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#33333B]">Save or share this workflow</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={recipeName}
                onChange={(e) => setRecipeName(e.target.value)}
                placeholder="e.g. Monthly Invoice Prep"
                className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-[#ECEEF2] px-3 py-1.5 text-base sm:min-h-0 sm:text-xs"
              />
              <button
                type="button"
                onClick={handleSaveRecipe}
                disabled={!recipeName.trim()}
                className="inline-flex min-h-[42px] shrink-0 items-center gap-1 rounded-lg border border-[#ECEEF2] bg-[#F6F7FA] px-3.5 py-1.5 text-xs font-semibold text-[#181920] hover:border-[#E5322D] disabled:opacity-40 sm:min-h-0 sm:px-3"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-[#E5322D]" />
                Save
              </button>
            </div>
            <button
              type="button"
              onClick={() => handleCopyShareLink()}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#DCE0E8] bg-[#FAFBFD] px-3 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#181920] hover:bg-white sm:min-h-0"
            >
              {copiedShareUrl ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  Shareable Link Copied
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5 text-[#525665]" />
                  Copy Direct Workflow Link
                </>
              )}
            </button>
            {copiedShareUrl && (
              <input
                type="text"
                readOnly
                value={copiedShareUrl}
                aria-label="Shareable workflow URL"
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-lg border border-[#ECEEF2] bg-[#FAFBFD] px-2.5 py-1.5 font-mono text-base text-[#33333B] sm:text-[10px]"
              />
            )}
          </div>

          {/* Preset Recipes */}
          <div>
            <h3 className="text-xs font-bold text-[#33333B]">Quick Starter &amp; Saved Recipes</h3>
            <div className="mt-2.5 space-y-2">
              {[...savedRecipes, ...BUILTIN_RECIPES].map((rcp) => {
                const isCustom = !rcp.id.startsWith('builtin_');
                return (
                  <div
                    key={rcp.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3 transition-colors hover:border-[#E5322D]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSteps(rcp.steps.map((s) => ({ ...s, id: makeId('step'), config: { ...s.config } })));
                        setRecipeName(rcp.name);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="font-display text-xs font-bold text-[#181920]">{rcp.name}</div>
                      <div className="mt-0.5 text-[11px] leading-snug text-[#666B7A]">
                        {rcp.description}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => handleCopyShareLink(rcp.name, rcp.steps)}
                        className="rounded p-2 text-[#666B7A] hover:bg-white hover:text-[#181920] sm:p-1"
                        title="Copy direct workflow link"
                        aria-label={`Copy share link for ${rcp.name}`}
                      >
                        <Link2 className="h-3.5 w-3.5" />
                      </button>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = savedRecipes.filter((x) => x.id !== rcp.id);
                            setSavedRecipes(next);
                            saveRecipesSafe(next);
                          }}
                          className="rounded p-2 text-[#666B7A] hover:bg-white hover:text-[#E5322D] sm:p-1"
                          aria-label="Delete recipe"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:mt-8 lg:border-t-0 lg:bg-transparent lg:p-0">
          <PrimaryActionButton
            label={`Run ${steps.filter((s) => s.enabled).length}-Step Pipeline`}
            disabled={files.length === 0 || steps.filter((s) => s.enabled).length === 0}
            onClick={handleRun}
          />
        </div>
      </aside>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Plus,
  Trash2,
  Type,
  UserCheck,
} from 'lucide-react';
import { fillPdfFormFields, inspectPdfFormFields } from '../../engines/pdfCore';
import { destroyPdfJsDocument, loadPdfJsDocument, renderPageToCanvas } from '../../engines/pdfRender';
import {
  bundleResultsToZip,
  fileToLoadedFile,
  formatBytes,
  generateSamplePdf,
  makeId,
} from '../../engines/pdfUtils';
import {
  AutofillVaultProfile,
  LoadedFile,
  PdfFormFieldInfo,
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

const VAULT_STORAGE_KEY = 'pdfno_autofill_vault_v1';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const DEFAULT_VAULT: AutofillVaultProfile = {
  fullName: 'Alex Rivera',
  email: 'alex.rivera@example.com',
  phone: '+1 (415) 555-0194',
  address: '742 Evergreen Terrace, Apt 4B',
  cityStateZip: 'San Francisco, CA 94107',
  company: 'Horizon Studio',
  title: 'Product Engineer',
  dateToday: todayIso(),
};

function loadVault(): AutofillVaultProfile {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VAULT, dateToday: todayIso() };
    const parsed = JSON.parse(raw) as Partial<AutofillVaultProfile>;
    return {
      ...DEFAULT_VAULT,
      ...parsed,
      dateToday: parsed.dateToday || todayIso(),
    };
  } catch {
    return { ...DEFAULT_VAULT, dateToday: todayIso() };
  }
}

function saveVaultSafe(profile: AutofillVaultProfile): boolean {
  try {
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

function matchVaultToFields(
  detected: PdfFormFieldInfo[],
  vault: AutofillVaultProfile,
  baseValues: Record<string, string | boolean> = {}
): { next: Record<string, string | boolean>; matched: number } {
  const next = { ...baseValues };
  let matched = 0;

  for (const f of detected) {
    if (!(f.name in next)) {
      next[f.name] = f.value;
    }
    if (f.type !== 'text' || f.readOnly) continue;
    const key = f.name.toLowerCase();
    let candidate = '';
    if (key.includes('name')) candidate = vault.fullName;
    else if (key.includes('email') || key.includes('mail')) candidate = vault.email;
    else if (key.includes('phone') || key.includes('mobile') || key.includes('tel')) candidate = vault.phone;
    else if (key.includes('city') || key.includes('state') || key.includes('zip') || key.includes('postal'))
      candidate = vault.cityStateZip;
    else if (key.includes('address') || key.includes('street')) candidate = vault.address;
    else if (key.includes('company') || key.includes('org') || key.includes('employer') || key.includes('school'))
      candidate = vault.company;
    else if (key.includes('title') || key.includes('role') || key.includes('position'))
      candidate = vault.title;
    else if (key.includes('date')) candidate = vault.dateToday || todayIso();

    if (candidate) {
      next[f.name] = candidate;
      matched++;
    }
  }

  return { next, matched };
}

interface FreeformOverlay {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  text: string;
  fontSize: number;
}

interface FormFillerWorkspaceProps {
  tool: ToolDefinition;
  initialFiles: LoadedFile[];
  onHandoffPdf: (targetTool: ToolId, file: LoadedFile) => void;
}

export const FormFillerWorkspace: React.FC<FormFillerWorkspaceProps> = ({
  tool,
  initialFiles,
  onHandoffPdf,
}) => {
  const [files, setFiles] = useState<LoadedFile[]>(initialFiles);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const file = files[Math.min(activeFileIdx, Math.max(0, files.length - 1))] || null;
  const addMoreRef = useRef<HTMLInputElement>(null);
  const [fields, setFields] = useState<PdfFormFieldInfo[]>([]);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [overlays, setOverlays] = useState<FreeformOverlay[]>([]);
  const [flattenForm, setFlattenForm] = useState(true);

  useEffect(() => {
    if (activeFileIdx >= files.length && files.length > 0) {
      setActiveFileIdx(files.length - 1);
    }
  }, [files.length, activeFileIdx]);

  const [pageCount, setPageCount] = useState(1);
  const [currentPage, setCurrentPage] = useState(0);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [pageAspect, setPageAspect] = useState(0.707);

  // Local-only "My Info" Autofill Vault
  const [vault, setVault] = useState<AutofillVaultProfile>(() => loadVault());
  const [sidebarTab, setSidebarTab] = useState<'fields' | 'vault'>('fields');
  const [stampText, setStampText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ active: false, percent: 0, label: '' });

  const hasModifiedFormFields = fields.some((f) => values[f.name] !== f.value);
  useUnsavedWorkWarning(Boolean(file && !result && (overlays.length > 0 || hasModifiedFormFields)));

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  // Inspect AcroForm fields when file loads
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    (async () => {
      setError(null);
      try {
        const detected = await inspectPdfFormFields(file);
        if (cancelled) return;
        setFields(detected);
        const initVals: Record<string, string | boolean> = {};
        detected.forEach((f) => {
          initVals[f.name] = f.value;
        });
        setValues(initVals);
      } catch (err: unknown) {
        if (!cancelled) setError((err as Error)?.message || 'Failed to inspect PDF form fields.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  // Render active page preview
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
        const { canvas, width, height } = await renderPageToCanvas(pdfDoc, safePage, 1.45);
        const url = canvas.toDataURL('image/jpeg', 0.92);
        canvas.width = 0;
        canvas.height = 0;
        await destroyPdfJsDocument(pdfDoc);
        if (!cancelled) {
          setPageUrl(url);
          setPageAspect(width / Math.max(1, height));
        }
      } catch (err: unknown) {
        if (!cancelled) setError((err as Error)?.message || 'Failed to render PDF preview.');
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
        setOverlays([]);
        setCurrentPage(0);
      }
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Unable to load PDF.');
    }
  };

  const handleAutofillFromVault = () => {
    const { next, matched } = matchVaultToFields(fields, vault, values);
    setValues(next);
    setSidebarTab('fields');
    setNotice(
      matched > 0
        ? `Auto-filled ${matched} matching form field${matched === 1 ? '' : 's'} from your local vault.`
        : 'No matching AcroForm names found — click any vault snippet to place it on the page.'
    );
  };

  const handleSaveVault = () => {
    const ok = saveVaultSafe(vault);
    setNotice(
      ok
        ? 'Saved "My Info" locally in this browser (never leaves your device).'
        : 'Saved for this session (browser local storage restricted).'
    );
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const textToPlace = stampText.trim();
    if (!textToPlace) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0.02, Math.min(0.92, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.02, Math.min(0.94, (e.clientY - rect.top) / rect.height));
    setOverlays((prev) => [
      ...prev,
      {
        id: makeId('ov'),
        pageIndex: currentPage,
        x,
        y,
        text: textToPlace,
        fontSize: 12,
      },
    ]);
  };

  const handleExport = async () => {
    if (!file || files.length === 0) return;
    setError(null);
    setProgress({
      active: true,
      percent: 20,
      label:
        files.length > 1
          ? `Bulk auto-filling ${files.length} PDF forms locally...`
          : 'Writing form answers into PDF locally...',
    });
    try {
      if (files.length === 1) {
        const res = await fillPdfFormFields(file, values, overlays, flattenForm);
        setResult(res);
      } else {
        const outputs: ProcessingResult[] = [];
        for (let i = 0; i < files.length; i++) {
          const target = files[i];
          setProgress({
            active: true,
            percent: Math.round(((i + 0.5) / files.length) * 90),
            label: `Filling form ${i + 1}/${files.length}: ${target.name}...`,
          });
          const detected = await inspectPdfFormFields(target);
          const { next: autoVals } = matchVaultToFields(detected, vault);
          const mergedVals = target.id === file.id ? { ...autoVals, ...values } : autoVals;
          outputs.push(await fillPdfFormFields(target, mergedVals, overlays, flattenForm));
        }
        const bundled = await bundleResultsToZip(outputs, 'fill-forms');
        setResult(bundled);
      }
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to save filled PDF.');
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
          setFields([]);
          setValues({});
          setOverlays([]);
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
        onLoadSample={async () => {
          const sample = await generateSamplePdf('fillable-form');
          setFiles([sample]);
          setActiveFileIdx(0);
        }}
        onLoadBulkSample={async () => {
          const [f1, f2] = await Promise.all([
            generateSamplePdf('fillable-form'),
            generateSamplePdf('fillable-form'),
          ]);
          setFiles([
            { ...f1, id: makeId('form'), name: 'Client_Intake_Form_01.pdf' },
            { ...f2, id: makeId('form'), name: 'Contractor_Onboarding_02.pdf' },
          ]);
          setActiveFileIdx(0);
        }}
        sampleLabel="Try with Sample Interactive Intake Form (AcroForm)"
        error={error}
      />
    );
  }

  const pageOverlays = overlays.filter((o) => o.pageIndex === currentPage);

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

      {/* Left Interactive Page Preview */}
      <div className="flex flex-1 flex-col items-center bg-[#F6F7FA] p-4 sm:p-6">
        <LargeFileMemoryNotice
          files={files}
          pageCount={pageCount}
          className="mb-3 w-full max-w-3xl"
        />
        {/* Bulk Forms Queue Bar */}
        <div className="mb-3 w-full max-w-3xl rounded-xl border border-[#ECEEF2] bg-white px-4 py-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 flex-1 truncate font-display text-xs font-bold text-[#181920]">
              {files.length > 1
                ? `Bulk Forms Queue (${files.length} Forms → Auto-Fill ZIP)`
                : `Active Form: ${file.name}`}
            </span>
            <button
              type="button"
              onClick={() => addMoreRef.current?.click()}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="sm:hidden">Add Forms</span>
              <span className="hidden sm:inline">Add More Forms (Bulk)</span>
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
                  }}
                  className={`flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs sm:min-h-0 ${
                    idx === Math.min(activeFileIdx, files.length - 1)
                      ? 'border-[#E5322D] bg-[#FFF5F5] font-semibold text-[#181920]'
                      : 'border-[#ECEEF2] bg-[#FAFBFD] text-[#666B7A]'
                  }`}
                >
                  <span className="max-w-[170px] truncate">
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

        <div className="mb-4 flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ECEEF2] bg-white px-4 py-2.5 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-[#33333B]">
            <ClipboardCheck className="h-4 w-4 shrink-0 text-[#E5322D]" />
            <span className="font-semibold">
              {fields.length > 0
                ? `${fields.length} interactive AcroForm fields detected`
                : 'Flat PDF detected — type text below and click anywhere on the page'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {pageCount > 1 && (
              <div className="flex items-center gap-1.5 text-xs">
                <button
                  type="button"
                  disabled={currentPage === 0}
                  onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                  className="min-h-[38px] rounded-md border border-[#ECEEF2] px-2.5 py-1 font-semibold disabled:opacity-40 sm:min-h-0 sm:px-2"
                >
                  Prev
                </button>
                <span className="font-mono text-[#666B7A] tabular-nums">
                  {currentPage + 1}/{pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= pageCount - 1}
                  onClick={() => setCurrentPage((p) => Math.min(pageCount - 1, p + 1))}
                  className="min-h-[38px] rounded-md border border-[#ECEEF2] px-2.5 py-1 font-semibold disabled:opacity-40 sm:min-h-0 sm:px-2"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Click-to-place snippet bar for flat PDFs */}
        <div className="mb-4 flex min-h-[44px] w-full max-w-3xl flex-wrap items-center gap-2 rounded-xl border border-[#ECEEF2] bg-white px-3.5 py-2 text-xs sm:min-h-0">
          <Type className="h-3.5 w-3.5 shrink-0 text-[#E5322D]" />
          <input
            type="text"
            value={stampText}
            onChange={(e) => setStampText(e.target.value)}
            placeholder="Click-to-place text on flat PDF (or pick from Vault)..."
            className="min-w-[180px] flex-1 bg-transparent text-base text-[#181920] focus:outline-none sm:text-xs"
          />
          {stampText && (
            <span className="text-[11px] font-semibold text-[#E5322D]">
              Tap anywhere on page to place
            </span>
          )}
        </div>

        {pageUrl && (
          <div
            onClick={handleStageClick}
            className={`relative w-full max-w-2xl select-none overflow-hidden rounded-xl border border-[#ECEEF2] bg-white shadow-md ${
              stampText.trim() ? 'cursor-crosshair' : 'cursor-default'
            }`}
            style={{ aspectRatio: String(pageAspect) }}
          >
            <img
              src={pageUrl}
              alt={`PDF form page ${currentPage + 1}`}
              draggable={false}
              className="pointer-events-none h-full w-full object-contain"
            />
            {pageOverlays.map((ov) => (
              <div
                key={ov.id}
                style={{ left: `${ov.x * 100}%`, top: `${ov.y * 100}%` }}
                className="group absolute flex items-center gap-1 rounded bg-[#FFF5F5]/90 px-1.5 py-0.5 font-sans text-xs font-semibold text-[#181920] ring-1 ring-[#E5322D]/50"
              >
                <span>{ov.text}</span>
                <button
                  type="button"
                  aria-label="Remove placed text"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOverlays((prev) => prev.filter((x) => x.id !== ov.id));
                  }}
                  className="text-[#E5322D] hover:text-[#991B1B]"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Form Fields & Local Autofill Vault Sidebar */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-t border-[#ECEEF2] bg-white px-4 pt-4 pb-0 sm:px-6 sm:pt-6 lg:w-[390px] lg:border-l lg:border-t-0 lg:pb-6">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-[#181920]">Fill PDF Forms</h2>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
              <Lock className="h-3 w-3" />
              Local-only
            </span>
          </div>

          {/* 1-Click Auto-Fill CTA */}
          {fields.length > 0 && (
            <button
              type="button"
              onClick={handleAutofillFromVault}
              className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] px-4 py-2.5 font-display text-xs font-bold text-[#E5322D] transition-all hover:bg-[#FEE2E2] sm:min-h-0"
            >
              <Check className="h-4 w-4" />
              Auto-Fill Matching Fields from My Vault
            </button>
          )}

          {/* Tabs: Form Fields vs My Info Vault */}
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-[#F6F7FA] p-1">
            <button
              type="button"
              onClick={() => setSidebarTab('fields')}
              className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold transition-all sm:min-h-0 ${
                sidebarTab === 'fields'
                  ? 'bg-white text-[#E5322D] shadow-xs'
                  : 'text-[#666B7A] hover:text-[#181920]'
              }`}
            >
              Form Fields ({fields.length})
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('vault')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-all sm:min-h-0 ${
                sidebarTab === 'vault'
                  ? 'bg-white text-[#E5322D] shadow-xs'
                  : 'text-[#666B7A] hover:text-[#181920]'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              My Info Vault
            </button>
          </div>

          {notice && (
            <div className="animate-pdfno-fade-up mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="mt-3 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3 text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          {sidebarTab === 'fields' ? (
            <div className="mt-4 space-y-3 lg:max-h-[46vh] lg:overflow-y-auto lg:pr-1">
              {fields.length === 0 ? (
                <div className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-4 text-xs leading-relaxed text-[#666B7A]">
                  This PDF has no embedded AcroForm fields. Switch to{' '}
                  <strong className="text-[#181920]">My Info Vault</strong> or type in the bar above
                  the page preview, then click anywhere on the document to place text.
                </div>
              ) : (
                fields.map((f) => (
                  <div key={f.name}>
                    {f.type === 'checkbox' ? (
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-[#ECEEF2] bg-[#FAFBFD] px-3 py-2 text-xs font-medium text-[#181920] sm:min-h-0">
                        <input
                          type="checkbox"
                          checked={Boolean(values[f.name])}
                          disabled={f.readOnly}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [f.name]: e.target.checked }))
                          }
                          className="h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                        />
                        <span>{f.name}</span>
                      </label>
                    ) : f.type === 'dropdown' || f.type === 'radio' ? (
                      <>
                        <label className="block text-xs font-semibold text-[#33333B]">
                          {f.name}
                        </label>
                        <select
                          value={String(values[f.name] ?? '')}
                          disabled={f.readOnly}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [f.name]: e.target.value }))
                          }
                          className="mt-1 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] bg-white px-3 py-2 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-xs"
                        >
                          <option value="">Select...</option>
                          {(f.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : f.multiline ? (
                      <>
                        <label className="block text-xs font-semibold text-[#33333B]">
                          {f.name}
                        </label>
                        <textarea
                          rows={2}
                          value={String(values[f.name] ?? '')}
                          disabled={f.readOnly}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [f.name]: e.target.value }))
                          }
                          className="mt-1 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:py-1.5 sm:text-xs"
                        />
                      </>
                    ) : (
                      <>
                        <label className="block text-xs font-semibold text-[#33333B]">
                          {f.name}
                        </label>
                        <input
                          type="text"
                          value={String(values[f.name] ?? '')}
                          disabled={f.readOnly}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [f.name]: e.target.value }))
                          }
                          className="mt-1 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-3 py-1.5 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-xs"
                        />
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-2.5 lg:max-h-[46vh] lg:overflow-y-auto lg:pr-1">
              <p className="text-[11px] leading-relaxed text-[#666B7A]">
                Stored strictly in your browser&apos;s local storage — zero cloud sync. Click{' '}
                <strong className="text-[#181920]">Stamp</strong> on any field to place it on a flat
                PDF.
              </p>
              {(
                [
                  { k: 'fullName', label: 'Full Name' },
                  { k: 'email', label: 'Email' },
                  { k: 'phone', label: 'Phone' },
                  { k: 'address', label: 'Street Address' },
                  { k: 'cityStateZip', label: 'City / State / ZIP' },
                  { k: 'company', label: 'Company / School' },
                  { k: 'dateToday', label: 'Date' },
                ] as const
              ).map((item) => (
                <div key={item.k}>
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-[#33333B]">{item.label}</label>
                    <button
                      type="button"
                      onClick={() => setStampText(vault[item.k])}
                      className="py-1 text-[11px] font-bold text-[#E5322D] hover:underline sm:py-0 sm:text-[10px]"
                    >
                      Use as stamp
                    </button>
                  </div>
                  <input
                    type="text"
                    value={vault[item.k]}
                    onChange={(e) => setVault((prev) => ({ ...prev, [item.k]: e.target.value }))}
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-2.5 py-1.5 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-xs"
                  />
                </div>
              ))}
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleSaveVault}
                  className="min-h-[44px] flex-1 rounded-lg bg-[#181920] py-2 text-xs font-bold text-white hover:bg-[#33333B] sm:min-h-0"
                >
                  Save Local Vault
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(VAULT_STORAGE_KEY);
                    setVault({
                      fullName: '',
                      email: '',
                      phone: '',
                      address: '',
                      cityStateZip: '',
                      company: '',
                      title: '',
                      dateToday: todayIso(),
                    });
                    setNotice('Cleared local autofill vault.');
                  }}
                  aria-label="Clear vault"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#ECEEF2] px-3 py-2 text-xs text-[#666B7A] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0 sm:min-w-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <label className="mt-5 flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-3 text-xs text-[#33333B]">
            <input
              type="checkbox"
              checked={flattenForm}
              onChange={(e) => setFlattenForm(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
            />
            <span>
              <strong className="font-semibold text-[#181920]">Lock &amp; Flatten Answers:</strong>{' '}
              Permanently bake filled answers into the PDF so recipients cannot accidentally alter
              them.
            </span>
          </label>
        </div>

        <div className="mt-5 flex flex-col gap-2.5 lg:mt-6">
          <button
            type="button"
            onClick={() => {
              setFiles([]);
              setActiveFileIdx(0);
              setFields([]);
              setOverlays([]);
            }}
            className="order-1 min-h-[42px] w-full rounded-lg py-2 text-xs font-medium text-[#666B7A] hover:text-[#181920] lg:order-2 sm:min-h-0"
          >
            Choose different PDF{files.length > 1 ? 's' : ''}
          </button>
          <div className="sticky bottom-0 z-20 order-2 -mx-4 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:order-1 lg:mx-0 lg:border-t-0 lg:bg-transparent lg:p-0">
            <PrimaryActionButton
              label={
                files.length > 1
                  ? `Bulk Auto-Fill All ${files.length} Forms (ZIP)`
                  : 'Save Filled PDF'
              }
              onClick={handleExport}
            />
          </div>
        </div>
      </aside>
    </div>
  );
};

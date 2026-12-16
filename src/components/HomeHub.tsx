import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Check,
  FileOutput,
  FilePlus2,
  GraduationCap,
  Image as ImageIcon,
  LayoutGrid,
  Layers,
  Link2,
  Search,
  ShieldCheck,
  Upload,
  Workflow,
  X,
} from 'lucide-react';
import { BUILTIN_RECIPES, encodeRecipeForUrl } from '../data/pipelineRecipes';
import { HOME_TAB_SHORTCUTS, isEditableTarget } from '../data/shortcuts';
import { CATEGORY_META, MOST_USED_TOOLS, TOOL_MAP, TOOLS } from '../data/tools';
import {
  getAbsoluteUrl,
  getCategoryPath,
  getToolPath,
  pushCleanPath,
} from '../engines/router';
import { ToolCategory, ToolDefinition, ToolId } from '../types/pdfno';
import { ToolIcon } from './ToolIcon';

interface HomeHubProps {
  recentTools?: ToolId[];
  activeCategory?: 'all' | ToolCategory;
  onSelectCategory?: (category: 'all' | ToolCategory) => void;
  onSelectTool: (id: ToolId) => void;
  onPrefetchTool?: (id: ToolId) => void;
  onDropFilesForQuickLaunch: (files: File[]) => void;
  onOpenShortcuts?: () => void;
  onOpenPrivacyProof?: () => void;
}

const FILTER_TABS: Array<{
  id: 'all' | ToolCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'all', label: 'All', icon: LayoutGrid },
  { id: 'organize', label: 'Organize & Fill', icon: Layers },
  { id: 'optimize-secure', label: 'Optimize & Privacy', icon: ShieldCheck },
  { id: 'convert-to', label: 'Convert to PDF', icon: FilePlus2 },
  { id: 'convert-from', label: 'Convert & OCR', icon: FileOutput },
  { id: 'image-studio', label: 'Image Studio', icon: ImageIcon },
];

interface AudienceWorkflow {
  id: string;
  toolId: ToolId;
  recipeId?: string;
  categoryLabel: string;
  title: string;
  summary: string;
  ctaLabel: string;
}

const AUDIENCE_WORKFLOWS: Record<'students' | 'business', AudienceWorkflow[]> = {
  students: [
    {
      id: 'stu_dark_slides',
      toolId: 'batch-pipeline',
      recipeId: 'builtin_student',
      categoryLabel: 'Save ~80% Printer Ink',
      title: 'Invert dark lecture slides into printable 2-Up handouts',
      summary: 'Runs Invert Dark Slides, 2-Up landscape layout, page numbers, and compression in one pass.',
      ctaLabel: 'Run workflow',
    },
    {
      id: 'stu_portal_cap',
      toolId: 'batch-pipeline',
      recipeId: 'builtin_campus',
      categoryLabel: 'Canvas & Moodle Limit',
      title: 'Merge & compress assignments strictly under 2 MB',
      summary: 'Combines multiple PDFs, adds page numbers, and auto-tunes quality under your portal upload cap.',
      ctaLabel: 'Run workflow',
    },
    {
      id: 'stu_scan',
      toolId: 'scan-to-pdf',
      categoryLabel: 'Handwritten Notes',
      title: 'Turn phone photos of notes & whiteboards into clean PDFs',
      summary: 'Applies a crisp high-contrast scan filter to whiten shadows and bundle pages into one PDF.',
      ctaLabel: 'Open tool',
    },
    {
      id: 'stu_ocr',
      toolId: 'ocr-pdf',
      categoryLabel: 'Exam Prep Search',
      title: 'Make scanned textbook chapters Ctrl+F searchable offline',
      summary: 'Embeds an invisible word-aligned text layer locally so you can search and copy quotes fast.',
      ctaLabel: 'Open tool',
    },
  ],
  business: [
    {
      id: 'biz_redact',
      toolId: 'redact-pdf',
      categoryLabel: 'True PII Redaction',
      title: 'Auto-detect & permanently burn out SSNs, emails & phone numbers',
      summary: 'Destroys underlying PDF text bytes locally instead of drawing removable black bars.',
      ctaLabel: 'Open tool',
    },
    {
      id: 'biz_protect',
      toolId: 'protect-pdf',
      categoryLabel: 'HR & Payroll Lock',
      title: 'Password-encrypt offer letters, payroll & tax PDFs offline',
      summary: 'Applies 128-bit password protection plus print, copy, and edit restrictions — zero uploads.',
      ctaLabel: 'Open tool',
    },
    {
      id: 'biz_compare',
      toolId: 'compare-pdf',
      categoryLabel: 'Contract Redlines',
      title: 'Compare two contract versions side-by-side in your browser',
      summary: 'Highlights added and removed clauses locally without sending NDAs to third-party servers.',
      ctaLabel: 'Open tool',
    },
    {
      id: 'biz_safe_share',
      toolId: 'batch-pipeline',
      recipeId: 'builtin_legal',
      categoryLabel: 'Team SOP Link',
      title: 'Client-Safe Delivery: Scrub Metadata + Watermark + Compress',
      summary: 'Standardize client deliverables and pin the 1-click recipe link in Slack or Teams.',
      ctaLabel: 'Run workflow',
    },
  ],
};

const isPlainLeftClick = (e: React.MouseEvent<HTMLAnchorElement>) =>
  !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0;

const ToolTile: React.FC<{
  tool: ToolDefinition;
  onClick: () => void;
  onPrefetch?: (id: ToolId) => void;
}> = React.memo(({ tool, onClick, onPrefetch }) => (
  <a
    href={getToolPath(tool.id)}
    onClick={(e) => {
      if (isPlainLeftClick(e)) {
        e.preventDefault();
        onClick();
      }
    }}
    onMouseEnter={() => onPrefetch?.(tool.id)}
    onFocus={() => onPrefetch?.(tool.id)}
    className="pdfno-press group flex min-h-[112px] flex-col items-start bg-white px-3.5 py-4 text-left transition-colors duration-150 hover:bg-[#FAFBFD] focus-visible:z-10 sm:min-h-0 sm:px-5 sm:py-5"
  >
    <ToolIcon name={tool.iconName} bg={tool.iconBg} size="md" />
    <h3 className="mt-3 font-display text-[13.5px] font-bold leading-snug tracking-[-0.01em] text-[#181920] transition-[color,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-[1.5px] group-hover:text-[#E5322D] sm:mt-3.5 sm:text-[14.5px]">
      {tool.title}
    </h3>
    <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-[#666B7A] sm:text-[12.5px]">
      {tool.shortDesc}
    </p>
  </a>
));

export const HomeHub: React.FC<HomeHubProps> = ({
  recentTools = [],
  activeCategory: controlledCategory,
  onSelectCategory,
  onSelectTool,
  onPrefetchTool,
  onDropFilesForQuickLaunch,
  onOpenShortcuts,
  onOpenPrivacyProof,
}) => {
  const [localCategory, setLocalCategory] = useState<'all' | ToolCategory>('all');
  const activeCategory = controlledCategory ?? localCategory;
  const setActiveCategory = useCallback(
    (next: 'all' | ToolCategory) => {
      if (onSelectCategory) {
        onSelectCategory(next);
      } else {
        setLocalCategory(next);
      }
    },
    [onSelectCategory]
  );
  const [audienceTab, setAudienceTab] = useState<'students' | 'business'>('students');
  const [copiedWorkflowId, setCopiedWorkflowId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [pageDragging, setPageDragging] = useState(false);

  const getWorkflowHref = (wf: AudienceWorkflow): string => {
    if (wf.recipeId) {
      const rcp = BUILTIN_RECIPES.find((r) => r.id === wf.recipeId);
      if (rcp) {
        return getToolPath('batch-pipeline', `recipe=${encodeRecipeForUrl(rcp.name, rcp.steps)}`);
      }
    }
    return getToolPath(wf.toolId);
  };

  const launchAudienceWorkflow = (wf: AudienceWorkflow) => {
    if (wf.recipeId) {
      const rcp = BUILTIN_RECIPES.find((r) => r.id === wf.recipeId);
      if (rcp) {
        const token = encodeRecipeForUrl(rcp.name, rcp.steps);
        pushCleanPath(getToolPath('batch-pipeline', `recipe=${token}`));
        window.dispatchEvent(new PopStateEvent('popstate'));
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        return;
      }
    }
    onSelectTool(wf.toolId);
  };

  const copyWorkflowShareLink = async (wf: AudienceWorkflow) => {
    const url = getAbsoluteUrl(getWorkflowHref(wf));
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard fallback ignored cleanly
    }
    setCopiedWorkflowId(wf.id);
    setTimeout(() => setCopiedWorkflowId(null), 2000);
  };

  // Number keys 1-6 switch Home category tabs cleanly when not typing in an input or modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const match = HOME_TAB_SHORTCUTS.find((item) => item.digit === e.key);
      if (match) {
        e.preventDefault();
        setQuery('');
        setActiveCategory(match.category);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setActiveCategory]);

  const tabStripRef = useRef<HTMLDivElement>(null);
  const tabBtnRefs = useRef<Partial<Record<'all' | ToolCategory, HTMLAnchorElement | null>>>({});
  const [tabBar, setTabBar] = useState<{ x: number; w: number; visible: boolean }>({
    x: 0,
    w: 0,
    visible: false,
  });

  const syncTabBar = useCallback(() => {
    const btn = tabBtnRefs.current[activeCategory];
    if (!btn) {
      setTabBar((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const inset = 8;
    setTabBar({
      x: btn.offsetLeft + inset,
      w: Math.max(0, btn.offsetWidth - inset * 2),
      visible: true,
    });
  }, [activeCategory]);

  useLayoutEffect(() => {
    syncTabBar();
    const btn = tabBtnRefs.current[activeCategory];
    if (btn && tabStripRef.current && tabStripRef.current.scrollWidth > tabStripRef.current.clientWidth) {
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [activeCategory, syncTabBar]);

  useEffect(() => {
    window.addEventListener('resize', syncTabBar);
    let active = true;
    document.fonts?.ready.then(() => {
      if (active) syncTabBar();
    });
    return () => {
      active = false;
      window.removeEventListener('resize', syncTabBar);
    };
  }, [syncTabBar]);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredTools = useMemo(() => {
    if (!normalizedQuery) return [];
    return TOOLS.filter(
      (t) =>
        t.title.toLowerCase().includes(normalizedQuery) ||
        t.shortDesc.toLowerCase().includes(normalizedQuery) ||
        t.keywords.some((k) => k.toLowerCase().includes(normalizedQuery))
    );
  }, [normalizedQuery]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!pageDragging) setPageDragging(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setPageDragging(false);
    const dropped = Array.from(e.dataTransfer.files);
    if (dropped.length > 0) {
      onDropFilesForQuickLaunch(dropped);
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setPageDragging(false);
      }}
      onDrop={handleDrop}
      className="relative bg-white"
    >
      {/* Full-window Drop Overlay */}
      {pageDragging && (
        <div className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#181920]/50 p-6 backdrop-blur-[2px]">
          <div className="animate-pdfno-modal flex max-w-md flex-col items-center rounded-2xl border-2 border-dashed border-[#E5322D] bg-white px-10 py-12 text-center shadow-2xl">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF1F1] text-[#E5322D]">
              <Upload className="h-7 w-7" />
            </div>
            <h2 className="mt-4 font-display text-2xl font-extrabold text-[#181920]">
              Drop files anywhere
            </h2>
            <p className="mt-2 text-sm text-[#666B7A]">
              PDFno matches your PDFs or images with the right local tool right away.
            </p>
          </div>
        </div>
      )}

      {/* Main Pure-White Studio Container (Faithful PurePDF rhythm + official PDFno crimson) */}
      <main className="mx-auto max-w-[1320px] px-4 pb-14 pt-5 sm:px-6 sm:pb-16 sm:pt-8 lg:px-8">
        {/* Crisp Compact Hero Header */}
        <section>
          <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end md:gap-4">
            <div className="max-w-2xl">
              <h1 className="font-display text-[25px] font-extrabold leading-[1.18] tracking-[-0.025em] text-[#181920] [text-wrap:balance] sm:text-[34px] sm:leading-[1.15]">
                Free Online PDF &amp; Image Tools
              </h1>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#666B7A] sm:text-[14.5px]">
                Merge, compress to exact KB limits, auto-redact PII, fill forms, OCR, and convert.
                Every tool runs 100% inside your browser — no uploads, no accounts, no watermarks.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#666B7A]">
              {onOpenPrivacyProof ? (
                <button
                  type="button"
                  data-testid="hero-verify-privacy-btn"
                  onClick={onOpenPrivacyProof}
                  className="inline-flex min-h-[32px] items-center gap-1 font-mono font-semibold text-[#181920] tabular-nums transition-colors hover:text-[#E5322D]"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>0 KB uploaded</span>
                  <span className="font-sans font-medium text-[#666B7A] underline decoration-[#CBD0DC] underline-offset-2">
                    Verify
                  </span>
                </button>
              ) : (
                <span className="font-mono font-semibold text-[#181920] tabular-nums">
                  0 KB uploaded
                </span>
              )}
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">Drop or paste (Ctrl+V) anywhere</span>
              {onOpenShortcuts && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">·</span>
                  <button
                    type="button"
                    onClick={onOpenShortcuts}
                    className="hidden items-center gap-1 font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:inline-flex"
                  >
                    <span>Shortcuts</span>
                    <kbd className="rounded border border-[#E5E8EF] bg-[#FAFBFD] px-1 font-mono text-[10px] font-semibold text-[#666B7A]">
                      ?
                    </kbd>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* PurePDF-Style Filter Strip with Icons + Standout Batch Pipelines CTA + Search */}
          <div className="mt-5 flex flex-col gap-3 pb-1 sm:mt-6 lg:flex-row lg:items-center lg:justify-between lg:border-b lg:border-[#ECEEF2] lg:pb-3.5">
            <div
              ref={tabStripRef}
              className="no-scrollbar relative -mx-4 flex snap-x items-center gap-1 overflow-x-auto border-b border-[#ECEEF2] px-4 pb-2 sm:mx-0 sm:px-0 lg:overflow-visible lg:border-b-0 lg:pb-0"
            >
              {FILTER_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeCategory === tab.id;
                return (
                  <a
                    key={tab.id}
                    ref={(el) => {
                      tabBtnRefs.current[tab.id] = el;
                    }}
                    href={getCategoryPath(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        setActiveCategory(tab.id);
                      }
                    }}
                    className={`pdfno-press relative inline-flex min-h-[42px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors duration-150 sm:min-h-[40px] ${
                      active
                        ? 'text-[#E5322D]'
                        : 'text-[#525665] hover:bg-[#F6F7FA] hover:text-[#181920]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </a>
                );
              })}

              {/* GPU-composited sliding active category underline */}
              <span
                aria-hidden="true"
                data-testid="home-tab-indicator"
                className="pdfno-glide-bar pointer-events-none absolute bottom-0 left-0 h-[2px] w-px rounded-full bg-[#E5322D] lg:-bottom-[15px]"
                style={{
                  transform: `translate3d(${tabBar.x}px, 0, 0) scaleX(${tabBar.w})`,
                  opacity: tabBar.visible && tabBar.w > 0 ? 1 : 0,
                }}
              />

              {/* Standout Signature Action Tab */}
              <a
                href={getToolPath('batch-pipeline')}
                onClick={(e) => {
                  if (isPlainLeftClick(e)) {
                    e.preventDefault();
                    onSelectTool('batch-pipeline');
                  }
                }}
                onMouseEnter={() => onPrefetchTool?.('batch-pipeline')}
                onFocus={() => onPrefetchTool?.('batch-pipeline')}
                className="pdfno-press ml-1 inline-flex min-h-[44px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3.5 py-2 text-[12.5px] font-bold text-white shadow-[0_2px_8px_rgba(229,50,45,0.22)] transition-colors duration-150 hover:bg-[#CC2621] sm:min-h-[40px]"
              >
                <Workflow className="h-3.5 w-3.5" />
                <span>Batch Pipelines</span>
              </a>
            </div>

            <div className="relative w-full lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A909E] sm:h-3.5 sm:w-3.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search tools..."
                aria-label="Search tools"
                className="min-h-[44px] w-full rounded-lg border border-[#E5E8EF] bg-white py-2 pl-9 pr-9 text-[16px] text-[#181920] placeholder-[#8A909E] transition-colors focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:py-1.5 sm:pl-8 sm:pr-8 sm:text-[13px]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#8A909E] hover:text-[#181920]"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Tool Grids */}
        <div className="mt-6 space-y-8 sm:mt-8 sm:space-y-11">
          {normalizedQuery ? (
            <section className="animate-pdfno-fade-up">
              <div className="mb-3.5 flex items-baseline justify-between">
                <h2 className="font-display text-[19px] font-bold text-[#181920]">
                  Search results for &ldquo;{query}&rdquo;
                </h2>
                <span className="font-mono text-xs text-[#666B7A] tabular-nums">
                  {filteredTools.length} {filteredTools.length === 1 ? 'tool' : 'tools'}
                </span>
              </div>
              {filteredTools.length === 0 ? (
                <div className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-10 text-center">
                  <p className="text-sm text-[#666B7A]">
                    No tools matched &ldquo;{query}&rdquo;. Try merge, compress, form, redact, ocr, diff, or invert.
                  </p>
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="mt-4 rounded-lg bg-[#E5322D] px-4 py-2 text-xs font-bold text-white hover:bg-[#CC2621]"
                  >
                    Show all {TOOLS.length} tools
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#ECEEF2] md:grid-cols-3 lg:grid-cols-5">
                  {filteredTools.map((tool) => (
                    <ToolTile
                      key={tool.id}
                      tool={tool}
                      onClick={() => onSelectTool(tool.id)}
                      onPrefetch={onPrefetchTool}
                    />
                  ))}
                  {filteredTools.length % 2 === 1 && (
                    <div aria-hidden="true" className="bg-white md:hidden" />
                  )}
                  {Array.from({
                    length: (5 - (filteredTools.length % 5)) % 5,
                  }).map((_, i) => (
                    <div key={`search-fill-${i}`} aria-hidden="true" className="hidden bg-white lg:block" />
                  ))}
                </div>
              )}
            </section>
          ) : (
            <div key={activeCategory} className="animate-pdfno-fade-up space-y-8 sm:space-y-11">
              {/* Compact Local Recent Tools Strip (Only visible once user has opened ≥1 tool) */}
              {activeCategory === 'all' && recentTools.length > 0 && (
                <section
                  aria-label="Recently used tools"
                  className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
                >
                  <span className="shrink-0 text-xs font-semibold text-[#666B7A]">Recent:</span>
                  {recentTools.map((tid) => {
                    const t = TOOL_MAP[tid];
                    if (!t) return null;
                    return (
                      <a
                        key={tid}
                        href={getToolPath(tid)}
                        onClick={(e) => {
                          if (isPlainLeftClick(e)) {
                            e.preventDefault();
                            onSelectTool(tid);
                          }
                        }}
                        onMouseEnter={() => onPrefetchTool?.(tid)}
                        onFocus={() => onPrefetchTool?.(tid)}
                        className="pdfno-press group inline-flex min-h-[38px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[#ECEEF2] bg-[#FAFBFD] px-2.5 py-1.5 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]"
                      >
                        <ToolIcon name={t.iconName} bg={t.iconBg} size="sm" />
                        <span>{t.title}</span>
                      </a>
                    );
                  })}
                </section>
              )}

              {/* Most Used Tools — Crisp 2-Col Mobile / 6-Col Desktop Balanced Spotlight */}
              {activeCategory === 'all' && (
                <section>
                  <div className="mb-3 flex items-baseline justify-between sm:mb-3.5">
                    <h2 className="font-display text-[17px] font-bold text-[#181920] sm:text-[18px]">
                      Most used tools
                    </h2>
                    <span className="hidden text-xs text-[#8A909E] sm:inline">
                      12 essentials · 100% browser-based
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#ECEEF2] md:grid-cols-3 lg:grid-cols-6">
                    {MOST_USED_TOOLS.map((tool) => (
                      <ToolTile
                        key={tool.id}
                        tool={tool}
                        onClick={() => onSelectTool(tool.id)}
                        onPrefetch={onPrefetchTool}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Categorized 2-Col Mobile / 5-Col Desktop Tool Grids with Clean White Filler Cells */}
              {CATEGORY_META.filter(
                (c) =>
                  c.id !== 'automate' &&
                  (activeCategory === 'all' || c.id === activeCategory)
              ).map((cat) => {
                const catTools = TOOLS.filter((t) => t.category === cat.id);
                const remainder = (5 - (catTools.length % 5)) % 5;

                return (
                  <section key={cat.id} className="pdfno-cv-section">
                    <div className="mb-3 sm:mb-3.5">
                      <h2 className="font-display text-[17px] font-bold text-[#181920] sm:text-[18px]">
                        {cat.label}
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[#666B7A] sm:text-[13px]">{cat.subtitle}</p>
                    </div>
                    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#ECEEF2] md:grid-cols-3 lg:grid-cols-5">
                      {catTools.map((tool) => (
                        <ToolTile
                          key={tool.id}
                          tool={tool}
                          onClick={() => onSelectTool(tool.id)}
                          onPrefetch={onPrefetchTool}
                        />
                      ))}
                      {catTools.length % 2 === 1 && (
                        <div aria-hidden="true" className="bg-white md:hidden" />
                      )}
                      {Array.from({ length: remainder }).map((_, emptyIdx) => (
                        <div
                          key={`fill-${cat.id}-${emptyIdx}`}
                          aria-hidden="true"
                          className="hidden bg-white lg:block"
                        />
                      ))}
                    </div>
                  </section>
                );
              })}

              {/* Swiss Architectural Batch Pipelines Feature Strip (Zero Gradients, Real Tool Tokens) */}
              {activeCategory === 'all' && (
                <section className="pdfno-cv-section overflow-hidden rounded-2xl border border-[#242630] bg-[#181920] px-5 py-6 text-white sm:px-8 sm:py-7">
                  <div className="flex flex-col items-stretch justify-between gap-5 lg:flex-row lg:items-center lg:gap-6">
                    <div className="max-w-2xl">
                      <h2 className="font-display text-[19px] font-extrabold tracking-[-0.02em] text-white [text-wrap:balance] sm:text-2xl">
                        Chain repeat PDF steps into one shareable link
                      </h2>
                      <p className="mt-2 text-[13.5px] leading-relaxed text-[#B4B9C6]">
                        Combine Merge, Invert Dark Slides, Page Numbers, Metadata Scrub, and
                        Compress into a 1-click workflow URL you can share with your class or team.
                      </p>

                      {/* Real 3-step pipeline preview using actual tool tokens */}
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        {(['merge-pdf', 'scrub-metadata', 'compress-pdf'] as ToolId[]).map(
                          (stepId, stepIdx) => {
                            const stepTool = TOOL_MAP[stepId];
                            if (!stepTool) return null;
                            return (
                              <React.Fragment key={stepId}>
                                <span className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-xs font-semibold text-[#F1F3F7]">
                                  <ToolIcon
                                    name={stepTool.iconName}
                                    bg={stepTool.iconBg}
                                    size="sm"
                                  />
                                  <span>{stepTool.title}</span>
                                </span>
                                {stepIdx < 2 && (
                                  <ArrowRight
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5 shrink-0 text-[#666B7A]"
                                  />
                                )}
                              </React.Fragment>
                            );
                          }
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-3">
                      <a
                        href={getToolPath('batch-pipeline')}
                        onClick={(e) => {
                          if (isPlainLeftClick(e)) {
                            e.preventDefault();
                            onSelectTool('batch-pipeline');
                          }
                        }}
                        onMouseEnter={() => onPrefetchTool?.('batch-pipeline')}
                        onFocus={() => onPrefetchTool?.('batch-pipeline')}
                        className="pdfno-press group inline-flex min-h-[48px] w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#E5322D] px-5 py-3 font-display text-[14px] font-bold text-white transition-colors duration-150 hover:bg-[#CC2621] sm:min-h-0 sm:w-auto sm:rounded-lg sm:text-[13.5px]"
                      >
                        <span>Build a Pipeline</span>
                        <ArrowRight className="h-4 w-4 transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0.5" />
                      </a>
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* Why Choose PDFno? — Architectural Hairline Proof Grid */}
          <section className="pdfno-cv-section border-t border-[#ECEEF2] pt-9 sm:pt-11">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-[#181920] [text-wrap:balance] sm:text-2xl">
                Why Choose PDFno?
              </h2>
              <span className="font-mono text-xs text-[#666B7A] tabular-nums">
                {TOOLS.length} browser-local tools · 0 B uploaded
              </span>
            </div>
            <div className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#ECEEF2] sm:mt-6 md:grid-cols-3">
              <div className="bg-white p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#E5322D] tabular-nums">01</span>
                  <span className="font-mono text-[11px] font-medium text-[#666B7A] tabular-nums">
                    0 bytes uploaded
                  </span>
                </div>
                <h3 className="mt-3 font-display text-[15.5px] font-bold text-[#181920]">
                  Private by Design
                </h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-[#666B7A]">
                  Every PDF, form, and photo runs inside your local browser memory via WebAssembly
                  and Canvas. Files never touch a remote server.
                </p>
              </div>
              <div className="bg-white p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#E5322D] tabular-nums">02</span>
                  <span className="font-mono text-[11px] font-medium text-[#666B7A] tabular-nums">
                    Exact KB &amp; True Redact
                  </span>
                </div>
                <h3 className="mt-3 font-display text-[15.5px] font-bold text-[#181920]">
                  Built for Real Bottlenecks
                </h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-[#666B7A]">
                  Hit strict KB/MB portal limits, permanently rasterize redacted PII, fill AcroForms
                  from a local vault, and run searchable offline OCR.
                </p>
              </div>
              <div className="bg-white p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#E5322D] tabular-nums">03</span>
                  <span className="font-mono text-[11px] font-medium text-[#666B7A] tabular-nums">
                    Runs in Airplane Mode
                  </span>
                </div>
                <h3 className="mt-3 font-display text-[15.5px] font-bold text-[#181920]">
                  Free &amp; Offline Ready
                </h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-[#666B7A]">
                  No signup, no hourly task limits, no watermarks, and no banner ads. Install PDFno
                  as a desktop or mobile PWA and work offline anytime.
                </p>
              </div>
            </div>
          </section>

          {/* Built for College Students & Businesses — 1-Click Role Workflows + Share Links */}
          <section className="pdfno-cv-section border-t border-[#ECEEF2] pt-9 sm:pt-11" data-testid="audience-workflows-section">
            <div className="mb-5 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-[#181920] sm:text-2xl">
                  Built for students &amp; businesses
                </h2>
                <p className="mt-1 text-[13px] text-[#666B7A]">
                  Jump straight into high-frequency campus or workplace workflows — or copy a 1-click link for your class or team.
                </p>
              </div>

              <div className="grid w-full shrink-0 grid-cols-2 items-center gap-1 rounded-xl bg-[#F1F3F7] p-1 sm:inline-flex sm:w-auto sm:rounded-lg">
                <button
                  type="button"
                  data-testid="audience-tab-students"
                  onClick={() => setAudienceTab('students')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11.5px] font-semibold transition-colors sm:min-h-0 sm:rounded-md sm:px-3.5 sm:text-xs ${
                    audienceTab === 'students'
                      ? 'bg-white text-[#181920] shadow-xs'
                      : 'text-[#525665] hover:text-[#181920]'
                  }`}
                >
                  <GraduationCap className="h-3.5 w-3.5 shrink-0 text-[#E5322D]" />
                  <span>College Students</span>
                </button>
                <button
                  type="button"
                  data-testid="audience-tab-business"
                  onClick={() => setAudienceTab('business')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11.5px] font-semibold transition-colors sm:min-h-0 sm:rounded-md sm:px-3.5 sm:text-xs ${
                    audienceTab === 'business'
                      ? 'bg-white text-[#181920] shadow-xs'
                      : 'text-[#525665] hover:text-[#181920]'
                  }`}
                >
                  <Briefcase className="h-3.5 w-3.5 shrink-0 text-[#E5322D]" />
                  <span>Businesses &amp; Teams</span>
                </button>
              </div>
            </div>

            <div
              key={audienceTab}
              className="animate-pdfno-fade-up grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4"
            >
              {AUDIENCE_WORKFLOWS[audienceTab].map((wf) => (
                <div
                  key={wf.id}
                  onMouseEnter={() => onPrefetchTool?.(wf.toolId)}
                  className="group flex flex-col justify-between rounded-xl border border-[#ECEEF2] bg-white p-4 text-left transition-[transform,border-color,background-color,box-shadow] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:border-[#D7DCE6] hover:bg-[#FAFBFD] hover:shadow-[0_8px_24px_-14px_rgba(24,25,32,0.14)] sm:p-5"
                >
                  <div>
                    <span className="font-display text-[11px] font-bold text-[#E5322D]">
                      {wf.categoryLabel}
                    </span>
                    <h3 className="mt-1.5 font-display text-[14.5px] font-bold leading-snug text-[#181920]">
                      {wf.title}
                    </h3>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-[#666B7A]">
                      {wf.summary}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#F1F3F7] pt-2.5 sm:pt-3">
                    <a
                      href={getWorkflowHref(wf)}
                      onClick={(e) => {
                        if (isPlainLeftClick(e)) {
                          e.preventDefault();
                          launchAudienceWorkflow(wf);
                        }
                      }}
                      onFocus={() => onPrefetchTool?.(wf.toolId)}
                      className="pdfno-press inline-flex min-h-[44px] items-center gap-1 font-display text-xs font-bold text-[#181920] transition-colors hover:text-[#E5322D] sm:min-h-0"
                    >
                      <span>{wf.ctaLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => copyWorkflowShareLink(wf)}
                      title={
                        audienceTab === 'students'
                          ? 'Copy 1-click link for classmates'
                          : 'Copy 1-click link for Slack / Teams'
                      }
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-[#666B7A] transition-colors hover:bg-white hover:text-[#E5322D] sm:min-h-0 sm:px-2"
                    >
                      {copiedWorkflowId === wf.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3 w-3" />
                          <span>Share link</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

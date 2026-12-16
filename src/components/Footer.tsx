import React from 'react';
import {
  ArrowUp,
  Code2,
  Download,
  FileArchive,
  Keyboard,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useExportTray } from '../context/ExportTrayContext';
import { PROJECT_INFO } from '../data/project';
import { isMacPlatform } from '../data/shortcuts';
import { TOOL_MAP, TOOLS } from '../data/tools';
import { getHomePath, getToolPath } from '../engines/router';
import { usePWAInstall } from '../hooks/usePWA';
import { ToolId } from '../types/pdfno';
import { InfoCenterTab } from './InfoCenterModal';
import { PdfnoBrandMark } from './ToolIcon';

interface FooterProps {
  variant: 'full' | 'compact';
  activeToolId: ToolId | null;
  hasRecentTools?: boolean;
  onGoHome: () => void;
  onSelectTool: (id: ToolId) => void;
  onPrefetchTool?: (id: ToolId) => void;
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
  onOpenPrivacyProof?: () => void;
  onOpenInfoTab?: (tab: InfoCenterTab) => void;
  onOpenShare?: () => void;
  onOpenInsights?: () => void;
  onClearRecent?: () => void;
}

/**
 * Complete, balanced 5-column directory covering all 38 PDFno tools (7 + 7 + 8 + 8 + 8 = 38).
 */
const FOOTER_COLUMNS: Array<{
  heading: string;
  ids: ToolId[];
}> = [
  {
    heading: 'Organize Pages',
    ids: [
      'merge-pdf',
      'organize-pdf',
      'split-pdf',
      'extract-pages',
      'remove-pages',
      'rotate-pdf',
      'crop-pdf',
    ],
  },
  {
    heading: 'Edit, Sign & Diff',
    ids: [
      'edit-pdf',
      'fill-forms',
      'sign-pdf',
      'page-numbers',
      'watermark-pdf',
      'redact-pdf',
      'compare-pdf',
    ],
  },
  {
    heading: 'Convert & OCR',
    ids: [
      'pdf-to-word',
      'pdf-to-jpg',
      'pdf-to-png',
      'pdf-to-csv',
      'pdf-to-text',
      'extract-images',
      'ocr-pdf',
      'jpg-to-pdf',
    ],
  },
  {
    heading: 'Create & Optimize',
    ids: [
      'scan-to-pdf',
      'html-md-to-pdf',
      'csv-to-pdf',
      'compress-pdf',
      'protect-pdf',
      'unlock-pdf',
      'scrub-metadata',
      'flatten-repair',
    ],
  },
  {
    heading: 'Print, Batch & Images',
    ids: [
      'nup-handout',
      'invert-grayscale',
      'batch-pipeline',
      'compress-image',
      'resize-image',
      'convert-image',
      'remove-bg',
      'exif-scrubber',
    ],
  },
];

const isPlainLeftClick = (e: React.MouseEvent<HTMLAnchorElement>) =>
  !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0;

export const Footer: React.FC<FooterProps> = ({
  variant,
  activeToolId,
  hasRecentTools = false,
  onGoHome,
  onSelectTool,
  onPrefetchTool,
  onOpenSearch,
  onOpenShortcuts,
  onOpenPrivacyProof,
  onOpenInfoTab,
  onOpenShare,
  onOpenInsights,
  onClearRecent,
}) => {
  const { isInstallable, install } = usePWAInstall();
  const { items: zipItems, setDrawerOpen: setZipDrawerOpen } = useExportTray();
  const modKey = isMacPlatform() ? '⌘K' : 'Ctrl+K';

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (variant === 'compact') {
    return (
      <footer
        data-testid="pdfno-footer"
        className="pb-safe mt-auto border-t border-[#ECEEF2] bg-white"
      >
        <div className="mx-auto flex max-w-[1320px] flex-col items-stretch justify-between gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#666B7A]">
            <a
              href={getHomePath()}
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onGoHome();
                }
              }}
              className="group inline-flex items-center gap-1.5 font-display font-extrabold text-[#181920] transition-colors hover:text-[#E5322D]"
            >
              <PdfnoBrandMark className="h-5 w-5" />
              <span>PDFno</span>
            </a>
            <span aria-hidden="true" className="text-[#CBD0DC]">·</span>
            <span className="font-mono tabular-nums">{TOOLS.length} local tools</span>
            <span aria-hidden="true" className="text-[#CBD0DC]">·</span>
            <span className="font-mono tabular-nums">0 B uploaded</span>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <button
                type="button"
                onClick={onOpenSearch}
                className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[#525665] transition-colors hover:text-[#181920] sm:min-h-0"
              >
                <Search className="h-3.5 w-3.5 text-[#8A909E]" />
                <span>Jump</span>
                <kbd className="hidden rounded border border-[#E5E8EF] bg-[#FAFBFD] px-1 font-mono text-[10px] font-semibold text-[#666B7A] sm:inline">
                  {modKey}
                </kbd>
              </button>

              <button
                type="button"
                data-testid="footer-zip-batch-btn"
                onClick={() => setZipDrawerOpen(true)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 font-medium transition-colors sm:min-h-0 ${
                  zipItems.length > 0
                    ? 'font-semibold text-[#E5322D]'
                    : 'text-[#525665] hover:text-[#181920]'
                }`}
              >
                <FileArchive className="h-3.5 w-3.5" />
                <span>ZIP Batch{zipItems.length > 0 ? ` (${zipItems.length})` : ''}</span>
              </button>

              <button
                type="button"
                data-testid="footer-shortcuts-btn"
                onClick={onOpenShortcuts}
                className="inline-flex min-h-[36px] items-center gap-1 font-medium text-[#525665] transition-colors hover:text-[#181920] sm:min-h-0"
              >
                <span>Shortcuts</span>
                <kbd className="hidden rounded border border-[#E5E8EF] bg-[#FAFBFD] px-1 font-mono text-[10px] font-semibold text-[#666B7A] sm:inline">
                  ?
                </kbd>
              </button>

              {onOpenPrivacyProof && (
                <button
                  type="button"
                  data-testid="footer-privacy-btn"
                  onClick={onOpenPrivacyProof}
                  className="inline-flex min-h-[36px] items-center gap-1 font-medium text-[#525665] transition-colors hover:text-[#181920] sm:min-h-0"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Verify Privacy</span>
                </button>
              )}

              {onOpenInfoTab && (
                <button
                  type="button"
                  data-testid="footer-feedback-btn"
                  onClick={() => onOpenInfoTab('feedback')}
                  className="inline-flex min-h-[36px] items-center font-medium text-[#525665] transition-colors hover:text-[#181920] sm:min-h-0"
                >
                  Feedback
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#F1F3F7] pt-2 text-xs sm:justify-start sm:gap-3 sm:border-t-0 sm:pt-0">
              {onOpenShare && (
                <button
                  type="button"
                  data-testid="footer-share-btn"
                  onClick={onOpenShare}
                  className="pdfno-press inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-3 py-1.5 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0 sm:px-2.5"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#E5322D]" />
                  <span>Share Tool</span>
                </button>
              )}

              <button
                type="button"
                onClick={scrollToTop}
                aria-label="Back to top"
                className="ml-auto inline-flex h-9 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-[#666B7A] transition-colors hover:bg-[#F6F7FA] hover:text-[#181920] sm:ml-0 sm:h-7 sm:w-7 sm:justify-center sm:px-0"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                <span className="sm:hidden">Top</span>
              </button>
            </div>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer
      data-testid="pdfno-footer"
      className="pdfno-cv-section pb-safe border-t border-[#ECEEF2] bg-[#FAFBFD]"
    >
      <div className="mx-auto max-w-[1320px] px-4 py-9 sm:px-6 sm:py-12 lg:px-8">
        {/* Top Row: Brand Identity + Clean Utility Bar (Calm, Zero Button Clutter) */}
        <div className="flex flex-col items-start justify-between gap-6 border-b border-[#ECEEF2] pb-9 lg:flex-row lg:items-center">
          <div className="max-w-lg">
            <a
              href={getHomePath()}
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  scrollToTop();
                }
              }}
              className="group inline-flex items-center gap-2.5 text-left"
            >
              <PdfnoBrandMark className="h-8 w-8 transition-transform duration-150 group-hover:scale-[1.03]" />
              <span className="font-display text-xl font-extrabold tracking-[-0.025em] text-[#E5322D]">
                PDFno
              </span>
            </a>
            <p className="mt-2.5 text-[13px] leading-relaxed text-[#525665]">
              Open-source, browser-local PDF &amp; image studio by{' '}
              <a
                href={PROJECT_INFO.githubProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#181920] transition-colors hover:text-[#E5322D]"
              >
                {PROJECT_INFO.maintainerName}
              </a>
              . Every tool runs strictly in your browser memory — zero uploads, zero signups, free
              forever.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <a
                href={PROJECT_INFO.githubRepoUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="footer-github-btn"
                className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#181920] transition-colors hover:text-[#E5322D] sm:min-h-0"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>GitHub Repository</span>
              </a>
              {onOpenPrivacyProof && (
                <button
                  type="button"
                  data-testid="footer-privacy-btn"
                  onClick={onOpenPrivacyProof}
                  className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:min-h-0"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Verify Privacy &amp; IT PDF</span>
                </button>
              )}
              <button
                type="button"
                data-testid="footer-shortcuts-btn"
                onClick={onOpenShortcuts}
                className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:min-h-0"
              >
                <Keyboard className="h-3.5 w-3.5 text-[#8A909E]" />
                <span>Shortcuts</span>
                <kbd className="hidden rounded border border-[#E5E8EF] bg-white px-1 font-mono text-[10px] font-semibold text-[#666B7A] sm:inline">
                  ?
                </kbd>
              </button>
            </div>
          </div>

          <div className="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={onOpenSearch}
              className="pdfno-press inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#CFD4DF] hover:bg-[#F6F7FA] sm:min-h-0 sm:justify-start"
            >
              <Search className="h-3.5 w-3.5 text-[#666B7A]" />
              <span>Quick Jump</span>
              <kbd className="hidden rounded border border-[#E5E8EF] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#666B7A] sm:inline">
                {modKey}
              </kbd>
            </button>

            <button
              type="button"
              data-testid="footer-zip-batch-btn"
              onClick={() => setZipDrawerOpen(true)}
              className={`pdfno-press inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors sm:min-h-0 sm:justify-start ${
                zipItems.length > 0
                  ? 'border-[#E5322D]/35 bg-[#FFF5F5] text-[#E5322D]'
                  : 'border-[#E5E8EF] bg-white text-[#181920] hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]'
              }`}
            >
              <FileArchive className="h-3.5 w-3.5 text-[#E5322D]" />
              <span>ZIP Batch{zipItems.length > 0 ? ` (${zipItems.length})` : ''}</span>
            </button>

            {onOpenShare && (
              <button
                type="button"
                data-testid="footer-share-btn"
                onClick={onOpenShare}
                className={`pdfno-press inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#181920] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#2B2D38] sm:min-h-0 sm:justify-start ${
                  !isInstallable ? 'col-span-2 sm:col-span-1' : ''
                }`}
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Share PDFno</span>
              </button>
            )}

            {isInstallable && (
              <button
                type="button"
                onClick={install}
                className="pdfno-press inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#E5322D] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#CC2621] sm:min-h-0 sm:justify-start"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install App</span>
              </button>
            )}
          </div>
        </div>

        {/* Complete 5-Column Semantic Link Directory of All 38 Tools */}
        <nav
          aria-label="Complete PDFno tool directory"
          className="mt-9 grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5"
        >
          {FOOTER_COLUMNS.map((col, colIdx) => {
            const isTrailingCol = colIdx === FOOTER_COLUMNS.length - 1;
            return (
              <div
                key={col.heading}
                className={isTrailingCol ? 'col-span-2 sm:col-span-1' : undefined}
              >
                <h3 className="font-display text-[13px] font-bold text-[#181920]">
                  {col.heading}
                </h3>
                <ul
                  className={`mt-3 sm:mt-3.5 sm:space-y-2.5 ${
                    isTrailingCol
                      ? 'grid grid-cols-2 gap-x-6 gap-y-1 sm:block sm:gap-0'
                      : 'space-y-1'
                  }`}
                >
                  {col.ids.map((tid) => {
                    const t = TOOL_MAP[tid];
                    if (!t) return null;
                    const isActive = activeToolId === tid;
                    return (
                      <li key={tid}>
                        <a
                          href={getToolPath(tid)}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={(e) => {
                            if (isPlainLeftClick(e)) {
                              e.preventDefault();
                              onSelectTool(tid);
                            }
                          }}
                          onMouseEnter={() => onPrefetchTool?.(tid)}
                          onFocus={() => onPrefetchTool?.(tid)}
                          className={`group inline-flex min-h-[36px] items-center gap-1.5 text-left text-[13px] transition-colors duration-150 sm:min-h-0 sm:text-[12.5px] ${
                            isActive
                              ? 'font-semibold text-[#E5322D]'
                              : 'text-[#525665] hover:text-[#E5322D]'
                          }`}
                        >
                          <span className="transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0.5">
                            {t.title}
                          </span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* Bottom Quiet Meta & Legal/Help Bar */}
        <div className="mt-11 flex flex-col items-start justify-between gap-3 border-t border-[#ECEEF2] pt-6 text-xs text-[#666B7A] sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>© {new Date().getFullYear()} PDFno</span>
            <span aria-hidden="true">·</span>
            <span>{PROJECT_INFO.license} Open Source</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{TOOLS.length} browser-local tools</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">0 B uploaded</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {onOpenInfoTab && (
              <>
                <button
                  type="button"
                  data-testid="footer-faq-btn"
                  onClick={() => onOpenInfoTab('faq')}
                  className="inline-flex min-h-[36px] items-center font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:min-h-0"
                >
                  FAQ
                </button>
                <button
                  type="button"
                  data-testid="footer-privacy-policy-btn"
                  onClick={() => onOpenInfoTab('privacy')}
                  className="inline-flex min-h-[36px] items-center font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:min-h-0"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  data-testid="footer-terms-btn"
                  onClick={() => onOpenInfoTab('terms')}
                  className="inline-flex min-h-[36px] items-center font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:min-h-0"
                >
                  Terms &amp; License
                </button>
                <button
                  type="button"
                  data-testid="footer-feedback-btn"
                  onClick={() => onOpenInfoTab('feedback')}
                  className="inline-flex min-h-[36px] items-center font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:min-h-0"
                >
                  Feedback &amp; Contact
                </button>
              </>
            )}
            {onOpenInsights && (
              <button
                type="button"
                data-testid="footer-insights-btn"
                onClick={onOpenInsights}
                className="inline-flex min-h-[36px] items-center font-medium text-[#525665] transition-colors hover:text-[#E5322D] sm:min-h-0"
              >
                Cookies &amp; Insights
              </button>
            )}
            {hasRecentTools && onClearRecent && (
              <button
                type="button"
                onClick={onClearRecent}
                className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-[#666B7A] transition-colors hover:text-[#E5322D] sm:min-h-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear recent</span>
              </button>
            )}
            <button
              type="button"
              onClick={scrollToTop}
              className="group inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-[#373A46] transition-colors hover:text-[#E5322D] sm:min-h-0"
            >
              <span>Back to top</span>
              <ArrowUp className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-y-0.5" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};

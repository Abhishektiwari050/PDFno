import React, { useState } from 'react';
import {
  ArrowUp,
  Check,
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
  onClearRecent,
}) => {
  const { isInstallable, install } = usePWAInstall();
  const { items: zipItems, setDrawerOpen: setZipDrawerOpen } = useExportTray();
  const [shareState, setShareState] = useState<'idle' | 'copied'>('idle');
  const modKey = isMacPlatform() ? '⌘K' : 'Ctrl+K';

  const handleShare = async () => {
    const activeTool = activeToolId ? TOOL_MAP[activeToolId] : null;
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    const shareUrl = activeTool ? `${baseUrl}#${activeTool.id}` : baseUrl;
    const shareTitle = activeTool
      ? `PDFno — ${activeTool.title}`
      : 'PDFno — Free Offline PDF & Image Studio';
    const shareText = activeTool
      ? `${activeTool.title} right in your browser with 0 KB uploaded, zero sign-up, and zero watermarks on PDFno.`
      : 'Merge, compress to exact KB/MB caps, password-protect, redact PII, fill forms, OCR & convert PDFs 100% locally in your browser (zero uploads).';

    try {
      if (navigator.share) {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        return;
      }
    } catch {
      // Fall through to clipboard if cancelled or unavailable
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareState('copied');
      setTimeout(() => setShareState('idle'), 2200);
    } catch {
      setShareState('copied');
      setTimeout(() => setShareState('idle'), 2200);
    }
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (variant === 'compact') {
    return (
      <footer
        data-testid="pdfno-footer"
        className="mt-auto border-t border-[#ECEEF2] bg-white"
      >
        <div className="mx-auto flex max-w-[1320px] flex-col items-start justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#666B7A]">
            <button
              type="button"
              onClick={onGoHome}
              className="group inline-flex items-center gap-1.5 font-display font-extrabold text-[#181920] transition-colors hover:text-[#E5322D]"
            >
              <PdfnoBrandMark className="h-5 w-5" />
              <span>PDFno</span>
            </button>
            <span aria-hidden="true" className="text-[#CBD0DC]">·</span>
            <span className="font-mono tabular-nums">{TOOLS.length} local tools</span>
            <span aria-hidden="true" className="text-[#CBD0DC]">·</span>
            <span>0 B uploaded</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenSearch}
              className="pdfno-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-[#FAFBFD] px-2.5 py-1.5 text-xs font-medium text-[#373A46] transition-colors hover:border-[#CFD4DF] hover:bg-white hover:text-[#181920]"
            >
              <Search className="h-3.5 w-3.5 text-[#666B7A]" />
              <span>Jump</span>
              <kbd className="rounded border border-[#E5E8EF] bg-white px-1 font-mono text-[10px] font-semibold text-[#666B7A]">
                {modKey}
              </kbd>
            </button>

            <button
              type="button"
              data-testid="footer-zip-batch-btn"
              onClick={() => setZipDrawerOpen(true)}
              className={`pdfno-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                zipItems.length > 0
                  ? 'border-[#E5322D]/35 bg-[#FFF5F5] text-[#E5322D]'
                  : 'border-[#E5E8EF] bg-[#FAFBFD] text-[#373A46] hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]'
              }`}
            >
              <FileArchive className="h-3.5 w-3.5" />
              <span>ZIP Batch{zipItems.length > 0 ? ` (${zipItems.length})` : ''}</span>
            </button>

            <button
              type="button"
              data-testid="footer-shortcuts-btn"
              onClick={onOpenShortcuts}
              className="pdfno-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-[#FAFBFD] px-2.5 py-1.5 text-xs font-medium text-[#373A46] transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]"
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Shortcuts</span>
              <kbd className="rounded border border-[#E5E8EF] bg-white px-1 font-mono text-[10px] font-semibold text-[#666B7A]">
                ?
              </kbd>
            </button>

            {onOpenPrivacyProof && (
              <button
                type="button"
                data-testid="footer-privacy-btn"
                onClick={onOpenPrivacyProof}
                className="pdfno-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-[#FAFBFD] px-2.5 py-1.5 text-xs font-medium text-[#373A46] transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]"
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
                className="pdfno-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-[#FAFBFD] px-2.5 py-1.5 text-xs font-medium text-[#373A46] transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]"
              >
                <span>Feedback</span>
              </button>
            )}

            <button
              type="button"
              data-testid="footer-share-btn"
              onClick={handleShare}
              className="pdfno-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#373A46] transition-colors hover:border-[#E5322D] hover:text-[#E5322D]"
            >
              {shareState === 'copied' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Tool link copied</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-[#E5322D]" />
                  <span>Share Tool</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={scrollToTop}
              aria-label="Back to top"
              className="pdfno-press inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#525665] transition-colors hover:border-[#CFD4DF] hover:text-[#181920]"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Top</span>
            </button>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer
      data-testid="pdfno-footer"
      className="pdfno-cv-section border-t border-[#ECEEF2] bg-[#FAFBFD]"
    >
      <div className="mx-auto max-w-[1320px] px-4 py-12 sm:px-6 lg:px-8">
        {/* Top Row: Brand Identity + Real Utility Actions */}
        <div className="flex flex-col items-start justify-between gap-6 border-b border-[#ECEEF2] pb-9 lg:flex-row lg:items-center">
          <div className="max-w-md">
            <button
              type="button"
              onClick={scrollToTop}
              className="group inline-flex items-center gap-2.5 text-left"
            >
              <PdfnoBrandMark className="h-8 w-8 transition-transform duration-150 group-hover:scale-[1.03]" />
              <span className="font-display text-xl font-extrabold tracking-[-0.025em] text-[#E5322D]">
                PDFno
              </span>
            </button>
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
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenSearch}
              className="pdfno-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#CFD4DF] hover:bg-[#F6F7FA]"
            >
              <Search className="h-3.5 w-3.5 text-[#666B7A]" />
              <span>Quick Jump</span>
              <kbd className="rounded border border-[#E5E8EF] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#666B7A]">
                {modKey}
              </kbd>
            </button>

            <button
              type="button"
              data-testid="footer-zip-batch-btn"
              onClick={() => setZipDrawerOpen(true)}
              className={`pdfno-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                zipItems.length > 0
                  ? 'border-[#E5322D]/35 bg-[#FFF5F5] text-[#E5322D]'
                  : 'border-[#E5E8EF] bg-white text-[#181920] hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]'
              }`}
            >
              <FileArchive className="h-3.5 w-3.5 text-[#E5322D]" />
              <span>Batch ZIP Export{zipItems.length > 0 ? ` (${zipItems.length})` : ''}</span>
              <kbd className="rounded border border-[#E5E8EF] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#666B7A]">
                G Z
              </kbd>
            </button>

            <button
              type="button"
              data-testid="footer-shortcuts-btn"
              onClick={onOpenShortcuts}
              className="pdfno-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]"
            >
              <Keyboard className="h-3.5 w-3.5 text-[#E5322D]" />
              <span>Keyboard Shortcuts</span>
              <kbd className="rounded border border-[#E5E8EF] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#666B7A]">
                ?
              </kbd>
            </button>

            {onOpenPrivacyProof && (
              <button
                type="button"
                data-testid="footer-privacy-btn"
                onClick={onOpenPrivacyProof}
                className="pdfno-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5] hover:text-[#E5322D]"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>Verify Privacy &amp; IT PDF</span>
              </button>
            )}

            <a
              href={PROJECT_INFO.githubProfileUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-github-btn"
              className="pdfno-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#181920] hover:bg-[#181920] hover:text-white"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>GitHub Open Source</span>
            </a>

            <button
              type="button"
              data-testid="footer-share-btn"
              onClick={handleShare}
              className="pdfno-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:text-[#E5322D]"
            >
              {shareState === 'copied' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Link copied</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-[#E5322D]" />
                  <span>Share PDFno</span>
                </>
              )}
            </button>

            {isInstallable && (
              <button
                type="button"
                onClick={install}
                className="pdfno-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#E5322D] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#CC2621]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install Offline App</span>
              </button>
            )}
          </div>
        </div>

        {/* Complete 5-Column Directory of All 37 Tools */}
        <nav
          aria-label="Complete PDFno tool directory"
          className="mt-9 grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5"
        >
          {FOOTER_COLUMNS.map((col) => (
            <div key={col.heading}>
              <h3 className="font-display text-[13px] font-bold text-[#181920]">
                {col.heading}
              </h3>
              <ul className="mt-3.5 space-y-2.5">
                {col.ids.map((tid) => {
                  const t = TOOL_MAP[tid];
                  if (!t) return null;
                  const isActive = activeToolId === tid;
                  return (
                    <li key={tid}>
                      <button
                        type="button"
                        onClick={() => onSelectTool(tid)}
                        onMouseEnter={() => onPrefetchTool?.(tid)}
                        onFocus={() => onPrefetchTool?.(tid)}
                        className={`group inline-flex items-center gap-1.5 text-left text-[12.5px] transition-colors duration-150 ${
                          isActive
                            ? 'font-semibold text-[#E5322D]'
                            : 'text-[#525665] hover:text-[#E5322D]'
                        }`}
                      >
                        <span className="transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0.5">
                          {t.title}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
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
            <span>0 B uploaded</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {onOpenInfoTab && (
              <>
                <button
                  type="button"
                  data-testid="footer-faq-btn"
                  onClick={() => onOpenInfoTab('faq')}
                  className="font-medium text-[#525665] transition-colors hover:text-[#E5322D]"
                >
                  FAQ
                </button>
                <button
                  type="button"
                  data-testid="footer-privacy-policy-btn"
                  onClick={() => onOpenInfoTab('privacy')}
                  className="font-medium text-[#525665] transition-colors hover:text-[#E5322D]"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  data-testid="footer-terms-btn"
                  onClick={() => onOpenInfoTab('terms')}
                  className="font-medium text-[#525665] transition-colors hover:text-[#E5322D]"
                >
                  Terms &amp; License
                </button>
                <button
                  type="button"
                  data-testid="footer-feedback-btn"
                  onClick={() => onOpenInfoTab('feedback')}
                  className="font-medium text-[#525665] transition-colors hover:text-[#E5322D]"
                >
                  Feedback &amp; Contact
                </button>
              </>
            )}
            {hasRecentTools && onClearRecent && (
              <button
                type="button"
                onClick={onClearRecent}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#666B7A] transition-colors hover:text-[#E5322D]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear recent</span>
              </button>
            )}
            <button
              type="button"
              onClick={scrollToTop}
              className="group inline-flex items-center gap-1 text-xs font-semibold text-[#373A46] transition-colors hover:text-[#E5322D]"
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

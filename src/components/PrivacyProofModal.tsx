import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Download,
  Lock,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { PROJECT_INFO } from '../data/project';
import { triggerBrowserDownload } from '../engines/pdfUtils';
import { useOnlineStatus } from '../hooks/usePWA';

interface PrivacyProofModalProps {
  open: boolean;
  onClose: () => void;
}

const LOCAL_KEYS = [
  { key: 'pdfno_recent_tools_v1', label: 'Recent tools list' },
  { key: 'pdfno_palette_search_history_v1', label: 'Command search history' },
  { key: 'pdfno_saved_pipelines_v1', label: 'Saved batch workflows' },
  { key: 'pdfno_autofill_vault_v1', label: 'My Info form autofill vault' },
];

export const PrivacyProofModal: React.FC<PrivacyProofModalProps> = ({ open, onClose }) => {
  const isOnline = useOnlineStatus();
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadedPdf, setDownloadedPdf] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeStorageCount = LOCAL_KEYS.filter((k) => {
    try {
      return Boolean(localStorage.getItem(k.key));
    } catch {
      return false;
    }
  }).length;

  const handleDownloadSecuritySheet = async () => {
    setDownloadingPdf(true);
    try {
      const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([612, 792]);
      const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);

      // Clean crimson top accent line
      page.drawRectangle({ x: 0, y: 786, width: 612, height: 6, color: rgb(0.898, 0.196, 0.176) });

      let y = 740;
      page.drawText('PDFno — Zero-Upload Privacy & Architecture Summary', {
        x: 50,
        y,
        size: 18,
        font: bold,
        color: rgb(0.094, 0.098, 0.125),
      });
      y -= 22;
      page.drawText(
        `Generated locally inside your browser on ${new Date().toISOString().slice(0, 10)} · 0 bytes uploaded`,
        { x: 50, y, size: 10, font: regular, color: rgb(0.4, 0.42, 0.48) }
      );

      y -= 34;
      const sections: Array<{ heading: string; lines: string[] }> = [
        {
          heading: '1. Data Flow & Zero-Upload Architecture',
          lines: [
            '- Every PDF, form, image, and password is processed strictly in local browser memory (RAM).',
            '- No user documents are transmitted to, logged by, or stored on any external server.',
            '- Powered by client-side engines: pdf-lib, Mozilla PDF.js, Tesseract.js WASM, JSZip, and HTML5 Canvas.',
            '- Closing or refreshing the browser tab immediately clears all loaded file buffers from memory.',
          ],
        },
        {
          heading: '2. Security Features for Businesses, Legal & HR Teams',
          lines: [
            '- True PII Redaction rasterizes redacted pages so underlying text bytes are permanently destroyed.',
            '- Protect PDF applies 128-bit password encryption & print/copy/edit restrictions locally.',
            '- Metadata Scrubber strips hidden Author, Creator, Producer, and timestamp fields before external sharing.',
            '- Local Form Vault stores reusable form fields solely in the user browser localStorage (never synced).',
          ],
        },
        {
          heading: '3. How Your IT / InfoSec Team Can Verify in 10 Seconds',
          lines: [
            'Step 1: Open browser Developer Tools (F12) and select the Network tab (filter: Fetch/XHR).',
            'Step 2: Load any PDF and run Compress, True Redact, Protect PDF, or Merge.',
            'Step 3: Confirm zero outbound file upload requests appear in the Network log.',
            'Step 4: Enable Airplane Mode or disconnect Wi-Fi — all core PDFno tools continue working offline.',
          ],
        },
        {
          heading: '4. Open-Source Transparency & Maintainer Contact',
          lines: [
            `- PDFno is open source (${PROJECT_INFO.license} License) — inspect or self-host via github.com/${PROJECT_INFO.githubUsername}/pdfno.`,
            '- Zero third-party tracking cookies, ad scripts, or user account databases.',
            '- Optional convenience data (recent tools, saved workflows, form vault) stays in browser localStorage.',
            `- Maintainer: ${PROJECT_INFO.maintainerName} | Email: ${PROJECT_INFO.contactEmail} | Phone: ${PROJECT_INFO.contactPhone}`,
          ],
        },
      ];

      for (const sec of sections) {
        page.drawText(sec.heading, {
          x: 50,
          y,
          size: 12,
          font: bold,
          color: rgb(0.898, 0.196, 0.176),
        });
        y -= 18;
        for (const line of sec.lines) {
          page.drawText(line, {
            x: 56,
            y,
            size: 10,
            font: regular,
            color: rgb(0.2, 0.22, 0.27),
          });
          y -= 15;
        }
        y -= 14;
      }

      page.drawLine({
        start: { x: 50, y: 66 },
        end: { x: 562, y: 66 },
        thickness: 0.75,
        color: rgb(0.9, 0.91, 0.94),
      });
      page.drawText(
        `PDFno — Open-Source (${PROJECT_INFO.license}) Browser-Local PDF & Image Studio · github.com/${PROJECT_INFO.githubUsername}/pdfno`,
        {
          x: 50,
          y: 48,
          size: 9,
          font: regular,
          color: rgb(0.45, 0.47, 0.54),
        }
      );

      const pdfBytes = await pdfDoc.save();
      triggerBrowserDownload(
        pdfBytes,
        'PDFno_Zero_Upload_Security_Summary.pdf',
        'application/pdf'
      );
      setDownloadedPdf(true);
      setTimeout(() => setDownloadedPdf(false), 3000);
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div
      className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[#181920]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Verify zero-upload privacy"
        data-testid="privacy-proof-modal"
        className="animate-pdfno-sheet pb-safe flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#ECEEF2] bg-white shadow-2xl sm:rounded-2xl sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#ECEEF2] px-5 pb-3.5 pt-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-[#181920]">
                Verify Zero-Upload Privacy
              </h2>
              <p className="text-xs text-[#666B7A]">
                Built for confidential contracts, HR docs, and exams — verifiable in 10 seconds
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy verification"
            className="pdfno-press flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F6F7FA] hover:text-[#181920] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-5 sm:p-6">
          {/* Factual Session Summary Row (Zero Fake Telemetry) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3.5">
              <div className="text-[11px] font-semibold text-[#666B7A]">Document Uploads</div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#181920] tabular-nums">
                0 Bytes
              </div>
              <div className="mt-0.5 text-[11px] text-[#666B7A]">No upload endpoint exists</div>
            </div>

            <div className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3.5">
              <div className="text-[11px] font-semibold text-[#666B7A]">Offline Readiness</div>
              <div className="mt-1 flex items-center gap-1.5 font-display text-sm font-bold text-[#181920]">
                {isOnline ? (
                  <>
                    <Wifi className="h-4 w-4 text-emerald-600" />
                    <span>Online (PWA Ready)</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-4 w-4 text-[#E5322D]" />
                    <span>Offline Mode Active</span>
                  </>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-[#666B7A]">
                Works even in Airplane Mode
              </div>
            </div>

            <div className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3.5">
              <div className="text-[11px] font-semibold text-[#666B7A]">Browser-Only Storage</div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#181920] tabular-nums">
                {activeStorageCount} / {LOCAL_KEYS.length} keys
              </div>
              <div className="mt-0.5 text-[11px] text-[#666B7A]">
                Zero ad trackers or logins
              </div>
            </div>
          </div>

          {/* 3-Step Self-Verification Guide */}
          <div>
            <h3 className="font-display text-sm font-bold text-[#181920]">
              How to verify it yourself (or show your IT team)
            </h3>
            <ol className="mt-3 space-y-2.5 text-[13px] text-[#373A46]">
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#FFF1F1] font-mono text-[11px] font-bold text-[#E5322D]">
                  1
                </span>
                <span>
                  Open browser DevTools (<kbd className="rounded border border-[#DCE0E8] bg-[#F6F7FA] px-1 font-mono text-[11px]">F12</kbd>) and switch to the{' '}
                  <strong className="font-semibold text-[#181920]">Network</strong> tab.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#FFF1F1] font-mono text-[11px] font-bold text-[#E5322D]">
                  2
                </span>
                <span>
                  Process any PDF or photo (Compress, True Redact, Protect PDF, or OCR) and confirm{' '}
                  <strong className="font-semibold text-[#181920]">zero file upload requests</strong> leave your device.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#FFF1F1] font-mono text-[11px] font-bold text-[#E5322D]">
                  3
                </span>
                <span>
                  Disconnect Wi-Fi or turn on{' '}
                  <strong className="font-semibold text-[#181920]">Airplane Mode</strong> — every local PDF and image tool keeps working immediately.
                </span>
              </li>
            </ol>
          </div>

          {/* Open Source Audit Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ECEEF2] bg-white px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-[#373A46]">
              <Code2 className="h-4 w-4 shrink-0 text-[#181920]" />
              <span>
                <strong className="font-semibold text-[#181920]">
                  {PROJECT_INFO.license} Open Source
                </strong>{' '}
                by {PROJECT_INFO.maintainerName} — audit or self-host anytime
              </span>
            </div>
            <a
              href={PROJECT_INFO.githubRepoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono font-semibold text-[#E5322D] hover:underline"
            >
              github.com/{PROJECT_INFO.githubUsername}/pdfno
            </a>
          </div>

          {/* Business IT Security Sheet PDF Download */}
          <div className="flex flex-col items-stretch justify-between gap-4 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#E5322D]" />
              <div>
                <div className="font-display text-xs font-bold text-[#181920]">
                  Need approval from your workplace IT or Legal team?
                </div>
                <p className="mt-0.5 text-xs text-[#666B7A]">
                  Generate a crisp 1-page PDF security &amp; architecture summary right in your
                  browser to share internally.
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="download-it-security-pdf-btn"
              disabled={downloadingPdf}
              onClick={handleDownloadSecuritySheet}
              className="pdfno-press inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3.5 py-2 font-display text-xs font-bold text-white transition-colors hover:bg-[#CC2621] disabled:opacity-50 sm:min-h-0"
            >
              {downloadedPdf ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Summary PDF Downloaded</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>{downloadingPdf ? 'Generating...' : 'Download IT Summary PDF'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  HelpCircle,
  Mail,
  MessageSquarePlus,
  Phone,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PROJECT_INFO } from '../data/project';
import { TOOL_MAP, TOOLS } from '../data/tools';
import { ToolId } from '../types/pdfno';

export type InfoCenterTab = 'faq' | 'privacy' | 'terms' | 'feedback';

interface InfoCenterModalProps {
  tab: InfoCenterTab | null;
  activeToolId: ToolId | null;
  onChangeTab: (tab: InfoCenterTab) => void;
  onClose: () => void;
  onOpenPrivacyProof: () => void;
}

const FAQ_ITEMS: Array<{ q: string; a: string }> = [
  {
    q: 'Does PDFno upload my files to a server?',
    a: 'Never. Every PDF and image tool runs strictly inside your browser memory using client-side JavaScript, WebAssembly, and Web Workers. You can turn on Airplane Mode or inspect your browser DevTools Network tab while running any tool and verify 0 bytes are uploaded.',
  },
  {
    q: 'Is PDFno open source and really free forever?',
    a: `Yes! PDFno is an open-source project released under the ${PROJECT_INFO.license} License by ${PROJECT_INFO.maintainerName} (@${PROJECT_INFO.githubUsername} on GitHub). Because your own device does the processing, there are no server fees, no paywalls, no accounts, and no watermarks.`,
  },
  {
    q: 'What is the file size or page limit?',
    a: 'PDFno sets no artificial file limits. Practical capacity depends only on your device RAM: desktop laptops and workstations comfortably handle large multi-file batches, while mobile browsers perform best under ~50–100 MB per file.',
  },
  {
    q: 'Does Redact PDF permanently erase hidden sensitive text?',
    a: 'Yes. Unlike superficial black-box overlays, True Redact flattens and rasterizes redacted pages before saving so underlying SSNs, account numbers, or confidential text cannot be selected, copied, or extracted.',
  },
  {
    q: 'Does it work offline and on Mac, Windows, Chromebook, iPhone, and Android?',
    a: 'Yes. PDFno is an installable Progressive Web App (PWA). Once loaded or installed from your browser address bar, you can keep using local tools even without Wi-Fi across macOS, Windows, Linux, ChromeOS, iOS, and Android.',
  },
  {
    q: 'Why does Offline OCR take a few extra seconds the first time?',
    a: 'The very first time you run Offline OCR, your browser downloads and caches the open-source English text-recognition model (~10 MB) locally. Your PDF or image is never sent anywhere, and every OCR run afterward uses that cached model offline.',
  },
];

const TABS: Array<{ id: InfoCenterTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'faq', label: 'FAQ', icon: HelpCircle },
  { id: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
  { id: 'terms', label: 'Terms & MIT License', icon: Scale },
  { id: 'feedback', label: 'Open Source & Feedback', icon: MessageSquarePlus },
];

export const InfoCenterModal: React.FC<InfoCenterModalProps> = ({
  tab,
  activeToolId,
  onChangeTab,
  onClose,
  onOpenPrivacyProof,
}) => {
  const [openFaqIdx, setOpenFaqIdx] = useState<number>(0);
  const [reportType, setReportType] = useState<'bug' | 'feature' | 'team'>('bug');
  const [selectedTool, setSelectedTool] = useState<string>(activeToolId || 'general');
  const [message, setMessage] = useState('');
  const [copiedReport, setCopiedReport] = useState(false);

  useEffect(() => {
    setSelectedTool(activeToolId || 'general');
  }, [activeToolId, tab]);

  useEffect(() => {
    if (!tab) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, onClose]);

  if (!tab) return null;

  const toolLabel =
    selectedTool !== 'general' && selectedTool in TOOL_MAP
      ? TOOL_MAP[selectedTool as ToolId].title
      : 'General / Homepage';

  const typeLabel =
    reportType === 'bug'
      ? 'Bug Report'
      : reportType === 'feature'
        ? 'Tool / Feature Request'
        : 'Contribution / Team Question';

  const buildReportText = () => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown';
    const viewport =
      typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'Unknown';
    return [
      `PDFno ${typeLabel}`,
      `Tool: ${toolLabel}`,
      `Viewport: ${viewport}`,
      `Browser: ${ua}`,
      '',
      'Details:',
      message.trim() || '(Describe what happened or what you would like added)',
    ].join('\n');
  };

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(buildReportText());
    } catch {
      // Clipboard fallback ignored cleanly
    }
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2400);
  };

  const mailtoHref = `mailto:${PROJECT_INFO.contactEmail}?subject=${encodeURIComponent(
    `[PDFno ${typeLabel}] ${toolLabel}`
  )}&body=${encodeURIComponent(buildReportText())}`;

  const githubIssueHref = `${PROJECT_INFO.githubIssuesUrl}?title=${encodeURIComponent(
    `[${typeLabel}] ${toolLabel}`
  )}&body=${encodeURIComponent(buildReportText())}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PDFno Help, Open Source & Contact"
      data-testid="info-center-modal"
      onClick={onClose}
      className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[#181920]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-pdfno-sheet pb-safe flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#ECEEF2] bg-white shadow-2xl sm:max-h-[88dvh] sm:rounded-2xl sm:pb-0"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#ECEEF2] px-5 pb-3.5 pt-3 sm:gap-4 sm:px-6 sm:py-4">
          <div>
            <h2 className="font-display text-base font-extrabold tracking-[-0.02em] text-[#181920] sm:text-lg">
              Open Source, Help &amp; Contact
            </h2>
            <p className="mt-0.5 text-xs text-[#666B7A]">
              {PROJECT_INFO.license} open-source project maintained by {PROJECT_INFO.maintainerName}{' '}
              — open for feedback, bug reports &amp; contributions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F3F4F8] hover:text-[#181920] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Help, legal, and open source sections"
          className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto border-b border-[#ECEEF2] bg-[#FAFBFD] px-5 py-2 sm:flex-wrap sm:px-6 sm:py-2.5"
        >
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`info-tab-${id}`}
                onClick={() => onChangeTab(id)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                  active
                    ? 'bg-[#181920] text-white'
                    : 'text-[#525665] hover:bg-white hover:text-[#181920]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 text-sm leading-relaxed text-[#373A46] sm:px-6 sm:py-5">
          {tab === 'faq' && (
            <div className="space-y-2.5">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div
                    key={item.q}
                    className="overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#FAFBFD]"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqIdx(isOpen ? -1 : idx)}
                      aria-expanded={isOpen}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left sm:min-h-0"
                    >
                      <span className="font-display text-[13.5px] font-bold text-[#181920]">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#666B7A] transition-transform duration-150 ${
                          isOpen ? 'rotate-180 text-[#E5322D]' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="border-t border-[#ECEEF2] bg-white px-4 py-3 text-[13px] leading-relaxed text-[#525665]">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-emerald-950">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>Need proof for your school or company IT team?</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacyProof();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Open Privacy Proof &amp; IT PDF
                </button>
              </div>
            </div>
          )}

          {tab === 'privacy' && (
            <div className="space-y-4 text-[13.5px] text-[#4A4E5A]">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                <strong className="font-display text-[13px] font-bold">
                  Short version: Your documents never leave your device.
                </strong>{' '}
                PDFno is an open-source ({PROJECT_INFO.license}) web app with no file-upload
                backend, no document storage, no user accounts, and no advertising trackers.
              </div>

              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  1. Document &amp; Image Processing
                </h3>
                <p className="mt-1">
                  All {TOOLS.length} tools process files exclusively inside your local browser tab
                  memory (JavaScript, Canvas, WebAssembly, and Web Workers). When you close or
                  refresh the tab, in-memory file buffers are discarded by your browser.
                </p>
              </section>

              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  2. Lightweight First-Party Cookies &amp; Local Storage
                </h3>
                <p className="mt-1">
                  PDFno uses minimal first-party cookies (<code className="rounded bg-[#F3F4F8] px-1 py-0.5 font-mono text-xs">pdfno_consent</code>,{' '}
                  <code className="rounded bg-[#F3F4F8] px-1 py-0.5 font-mono text-xs">pdfno_sid</code>, and{' '}
                  <code className="rounded bg-[#F3F4F8] px-1 py-0.5 font-mono text-xs">pdfno_visits</code>) only to remember your cookie choice and—if you opt in—measure anonymous tool usage and journey steps (such as which tools are opened and completed). Filenames, document contents, and personal details are never recorded. Browser{' '}
                  <code className="rounded bg-[#F3F4F8] px-1 py-0.5 font-mono text-xs">
                    localStorage
                  </code>{' '}
                  stores your recent tools, custom batch recipes, and optional Form Autofill Vault locally on your device, and you can inspect or clear everything anytime via <strong>Cookies &amp; Insights</strong> in the footer.
                </p>
              </section>

              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  3. Optional One-Time OCR Language Download
                </h3>
                <p className="mt-1">
                  If you use the Offline OCR tool, your browser fetches the open-source English
                  Tesseract recognition model (~10 MB) once and caches it locally for offline use.
                  Your document images and text are never sent during or after that download.
                </p>
              </section>

              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  4. Open-Source Transparency &amp; Contact
                </h3>
                <p className="mt-1">
                  PDFno does not require registration, does not display third-party ads, and never
                  loads heavy ad-tech or cross-site tracking scripts. Questions or security reports can be sent directly to{' '}
                  <a
                    href={`mailto:${PROJECT_INFO.contactEmail}`}
                    className="font-semibold text-[#E5322D] hover:underline"
                  >
                    {PROJECT_INFO.contactEmail}
                  </a>{' '}
                  or via the GitHub repository (
                  <a
                    href={PROJECT_INFO.githubRepoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#E5322D] hover:underline"
                  >
                    github.com/{PROJECT_INFO.githubUsername}/pdfno
                  </a>
                  ).
                </p>
              </section>
            </div>
          )}

          {tab === 'terms' && (
            <div className="space-y-4 text-[13.5px] text-[#4A4E5A]">
              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  1. Open Source ({PROJECT_INFO.license} License)
                </h3>
                <p className="mt-1">
                  PDFno is open-source software maintained by {PROJECT_INFO.maintainerName} (
                  <a
                    href={PROJECT_INFO.githubRepoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#E5322D] hover:underline"
                  >
                    github.com/{PROJECT_INFO.githubUsername}/pdfno
                  </a>
                  ). You are free to use, study, self-host, modify, and share PDFno for personal,
                  academic, and commercial workflows without attribution or watermarks under the MIT
                  License.
                </p>
              </section>

              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  2. You Keep 100% Ownership of Your Files
                </h3>
                <p className="mt-1">
                  Because PDFno never receives or stores your files, you retain full ownership,
                  confidentiality, and intellectual property rights over every file you process.
                </p>
              </section>

              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  3. Verify Outputs &amp; Keep Backups
                </h3>
                <p className="mt-1">
                  In accordance with the MIT License, PDFno is provided &ldquo;as is&rdquo; without
                  warranties of any kind. Always keep copies of original legal, tax, medical, or
                  academic files and visually verify exported documents—especially after
                  compression, password encryption, form flattening, or permanent redaction.
                </p>
              </section>

              <section>
                <h3 className="font-display text-sm font-bold text-[#181920]">
                  4. Responsible Use
                </h3>
                <p className="mt-1">
                  You are responsible for ensuring you have the right to edit, unlock, or convert
                  any documents you open in PDFno in compliance with applicable laws and
                  organizational policies.
                </p>
              </section>
            </div>
          )}

          {tab === 'feedback' && (
            <div className="space-y-4">
              {/* Direct Open-Source Maintainer & Contact Card */}
              <div className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="font-display text-xs font-extrabold text-[#181920]">
                      Open Source ({PROJECT_INFO.license} License) · Maintained by {PROJECT_INFO.maintainerName}
                    </div>
                    <p className="mt-0.5 text-xs text-[#666B7A]">
                      Open for feedback, bug reports, feature ideas, and open-source contributions.
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <a
                    href={PROJECT_INFO.githubRepoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="contact-github-link"
                    className="flex items-center gap-2 rounded-lg border border-[#E5E8EF] bg-white px-3 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:text-[#E5322D]"
                  >
                    <Code2 className="h-3.5 w-3.5 shrink-0 text-[#E5322D]" />
                    <span className="truncate">{PROJECT_INFO.githubUsername}/pdfno</span>
                    <ExternalLink className="ml-auto h-3 w-3 shrink-0 text-[#8A909E]" />
                  </a>

                  <a
                    href={`mailto:${PROJECT_INFO.contactEmail}`}
                    data-testid="contact-email-link"
                    className="flex items-center gap-2 rounded-lg border border-[#E5E8EF] bg-white px-3 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:text-[#E5322D]"
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0 text-[#E5322D]" />
                    <span className="truncate">{PROJECT_INFO.contactEmail}</span>
                  </a>

                  <a
                    href={`tel:${PROJECT_INFO.contactPhone}`}
                    data-testid="contact-phone-link"
                    className="flex items-center gap-2 rounded-lg border border-[#E5E8EF] bg-white px-3 py-2 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:text-[#E5322D]"
                  >
                    <Phone className="h-3.5 w-3.5 shrink-0 text-[#E5322D]" />
                    <span className="font-mono tabular-nums">{PROJECT_INFO.contactPhone}</span>
                  </a>
                </div>
              </div>

              <p className="text-[13px] text-[#525665]">
                Spotted an edge-case PDF, a layout bug, or a tool you wish PDFno had? Draft your
                feedback below (please don&apos;t include confidential personal data):
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    { id: 'bug', label: 'Bug Report' },
                    { id: 'feature', label: 'Request Tool' },
                    { id: 'team', label: 'Contribute / Team' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setReportType(opt.id)}
                    className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors sm:min-h-0 ${
                      reportType === opt.id
                        ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                        : 'border-[#E5E8EF] bg-[#FAFBFD] text-[#4A4E5A] hover:border-[#CBD0DC]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div>
                <label
                  htmlFor="pdfno-feedback-tool"
                  className="block text-xs font-semibold text-[#181920]"
                >
                  Related tool
                </label>
                <select
                  id="pdfno-feedback-tool"
                  value={selectedTool}
                  onChange={(e) => setSelectedTool(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E5E8EF] bg-white px-3 py-2 text-base font-medium text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-xs"
                >
                  <option value="general">General / Homepage</option>
                  {TOOLS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pdfno-feedback-msg"
                  className="block text-xs font-semibold text-[#181920]"
                >
                  What happened or what would help?
                </label>
                <textarea
                  id="pdfno-feedback-msg"
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Example: A 40-page scanned PDF took long to compress on iPhone Safari, or I'd love a tool to add Bates numbering..."
                  className="mt-1.5 w-full rounded-xl border border-[#E5E8EF] bg-white px-3.5 py-2.5 text-base leading-relaxed text-[#181920] placeholder:text-[#989EAA] focus:border-[#E5322D] focus:outline-none sm:text-xs"
                />
              </div>

              <div className="flex flex-col flex-wrap items-stretch gap-2.5 pt-1 sm:flex-row sm:items-center">
                <a
                  href={mailtoHref}
                  data-testid="send-feedback-email-btn"
                  className="pdfno-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#E5322D] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#CC2621] sm:min-h-0"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Email Abhishek
                </a>
                <a
                  href={githubIssueHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pdfno-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#181920] bg-[#181920] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#2B2D38] sm:min-h-0"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  Open GitHub Issue
                </a>
                <button
                  type="button"
                  data-testid="copy-feedback-report-btn"
                  onClick={handleCopyReport}
                  className="pdfno-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#E5E8EF] bg-white px-4 py-2.5 text-xs font-semibold text-[#181920] transition-colors hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0"
                >
                  {copiedReport ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Diagnostic report copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Report</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

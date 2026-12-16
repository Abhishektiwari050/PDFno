import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Share2, X } from 'lucide-react';
import { TOOL_MAP } from '../data/tools';
import { trackShare } from '../engines/analytics';
import { getToolShareUrl } from '../engines/router';
import { ToolId } from '../types/pdfno';

interface ShareSheetModalProps {
  open: boolean;
  toolId: ToolId | null;
  customMessage?: string;
  onClose: () => void;
}

export const ShareSheetModal: React.FC<ShareSheetModalProps> = ({
  open,
  toolId,
  customMessage,
  onClose,
}) => {
  const [scope, setScope] = useState<'tool' | 'home'>(toolId ? 'tool' : 'home');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPost, setCopiedPost] = useState(false);

  useEffect(() => {
    setScope(toolId ? 'tool' : 'home');
  }, [toolId, open]);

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

  const activeTool = toolId ? TOOL_MAP[toolId] : null;
  const shareUrl = getToolShareUrl(scope === 'tool' && activeTool ? activeTool.id : null);

  const shareTitle =
    scope === 'tool' && activeTool
      ? `PDFno — ${activeTool.title} (100% Browser-Local, Zero Uploads)`
      : 'PDFno — 38 Private PDF & Image Tools (Zero Uploads, Free Forever)';

  const shareText =
    customMessage && scope === 'tool'
      ? customMessage
      : scope === 'tool' && activeTool
        ? `Just used ${activeTool.title} on PDFno — runs 100% locally in your browser with 0 KB uploaded, no sign-up, and no watermarks.`
        : 'Found PDFno: 38 PDF & image tools (Compress to exact KB, True Redact, OCR, Sign, Watermark, Merge) running 100% offline in your browser with zero uploads.';

  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedText = encodeURIComponent(shareText);
  const encodedTitle = encodeURIComponent(shareTitle);

  const channels = [
    {
      id: 'x',
      label: 'Post on X',
      sublabel: 'Share with followers',
      href: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
    },
    {
      id: 'reddit',
      label: 'Share on Reddit',
      sublabel: 'r/webdev, r/privacy, r/productivity',
      href: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`,
    },
    {
      id: 'linkedin',
      label: 'Post on LinkedIn',
      sublabel: 'Share with your team',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    },
    {
      id: 'whatsapp',
      label: 'Send on WhatsApp',
      sublabel: 'Classmates or colleagues',
      href: `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`,
    },
    {
      id: 'hn',
      label: 'Submit to Hacker News',
      sublabel: 'Show HN / community',
      href: `https://news.ycombinator.com/submitlink?u=${encodedUrl}&t=${encodedTitle}`,
    },
  ];

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // Clipboard fallback ignored cleanly
    }
    trackShare(scope === 'tool' ? toolId : null, 'copy-link');
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2200);
  };

  const handleCopyPostText = async () => {
    try {
      await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
    } catch {
      // Clipboard fallback ignored cleanly
    }
    trackShare(scope === 'tool' ? toolId : null, 'copy-caption');
    setCopiedPost(true);
    setTimeout(() => setCopiedPost(false), 2200);
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
    try {
      trackShare(scope === 'tool' ? toolId : null, 'native-share');
      await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
    } catch {
      // Dismissed by user
    }
  };

  const supportsNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share PDFno"
      data-testid="share-sheet-modal"
      onClick={onClose}
      className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[#181920]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-pdfno-sheet pb-safe flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[#ECEEF2] bg-white shadow-2xl sm:rounded-2xl sm:pb-0"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3 border-b border-[#ECEEF2] px-5 pb-3.5 pt-3 sm:gap-4 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF1F1] text-[#E5322D]">
              <Share2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold tracking-[-0.015em] text-[#181920]">
                Share PDFno
              </h2>
              <p className="text-xs text-[#666B7A]">
                Copy a direct link or share with your class, team, or community.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F3F4F8] hover:text-[#181920] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain p-5 sm:p-6">
          {activeTool && (
            <div className="inline-flex w-full rounded-lg bg-[#F1F3F7] p-1">
              <button
                type="button"
                onClick={() => setScope('tool')}
                className={`min-h-[40px] flex-1 truncate rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                  scope === 'tool'
                    ? 'bg-white text-[#181920] shadow-xs'
                    : 'text-[#525665] hover:text-[#181920]'
                }`}
              >
                This tool ({activeTool.title})
              </button>
              <button
                type="button"
                onClick={() => setScope('home')}
                className={`min-h-[40px] flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                  scope === 'home'
                    ? 'bg-white text-[#181920] shadow-xs'
                    : 'text-[#525665] hover:text-[#181920]'
                }`}
              >
                All 38 Tools (Home)
              </button>
            </div>
          )}

          {/* Direct Link Box */}
          <div>
            <label
              htmlFor="pdfno-share-url-input"
              className="block text-xs font-semibold text-[#181920]"
            >
              Direct link
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#E5E8EF] bg-[#FAFBFD] px-3 py-2 sm:min-h-0">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[#8A909E]" />
                <input
                  id="pdfno-share-url-input"
                  type="text"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full min-w-0 bg-transparent font-mono text-base text-[#181920] focus:outline-none sm:text-xs"
                />
              </div>
              <button
                type="button"
                data-testid="share-copy-link-btn"
                onClick={handleCopyLink}
                className="pdfno-press inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#E5322D] px-4 py-2 font-display text-xs font-bold text-white transition-colors hover:bg-[#CC2621] sm:min-h-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Ready-to-Share Social Channels */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#181920]">Share directly</span>
              <button
                type="button"
                onClick={handleCopyPostText}
                className="inline-flex min-h-[36px] items-center gap-1 text-[11.5px] font-semibold text-[#666B7A] transition-colors hover:text-[#E5322D] sm:min-h-0"
              >
                {copiedPost ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span className="text-emerald-700">Caption + link copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy caption + link</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {channels.map((ch) => (
                <a
                  key={ch.id}
                  href={ch.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackShare(scope === 'tool' ? toolId : null, ch.id)}
                  className="group flex min-h-[50px] items-center justify-between gap-2 rounded-xl border border-[#ECEEF2] bg-white px-3.5 py-2.5 text-left transition-colors hover:border-[#E5322D] hover:bg-[#FFF8F8] sm:min-h-0"
                >
                  <div className="min-w-0">
                    <div className="font-display text-xs font-bold text-[#181920] group-hover:text-[#E5322D]">
                      {ch.label}
                    </div>
                    <div className="truncate text-[11px] text-[#666B7A]">{ch.sublabel}</div>
                  </div>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#989EAA] transition-colors group-hover:text-[#E5322D]" />
                </a>
              ))}

              {supportsNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="group flex min-h-[50px] items-center justify-between gap-2 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] px-3.5 py-2.5 text-left transition-colors hover:border-[#181920] sm:min-h-0"
                >
                  <div className="min-w-0">
                    <div className="font-display text-xs font-bold text-[#181920]">
                      Device Share Menu
                    </div>
                    <div className="truncate text-[11px] text-[#666B7A]">
                      AirDrop, Messages, Mail
                    </div>
                  </div>
                  <Share2 className="h-3.5 w-3.5 shrink-0 text-[#666B7A] group-hover:text-[#181920]" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

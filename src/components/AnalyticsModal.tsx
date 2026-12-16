import React, { useEffect, useState } from 'react';
import { BarChart3, Cookie, Download, RotateCcw, X } from 'lucide-react';
import { TOOL_MAP } from '../data/tools';
import {
  AnalyticsStore,
  CookieConsentChoice,
  FunnelEventType,
  getActiveCookies,
  getAnalyticsSnapshot,
  getCookieConsent,
  resetAnalytics,
  setCookieConsent,
} from '../engines/analytics';
import { triggerBrowserDownload } from '../engines/pdfUtils';
import { ToolId } from '../types/pdfno';

interface AnalyticsModalProps {
  open: boolean;
  onClose: () => void;
}

const EVENT_LABELS: Record<FunnelEventType, string> = {
  landing: 'Landed on site',
  tool_open: 'Opened tool',
  file_loaded: 'Loaded file',
  tool_complete: 'Processed output',
  file_download: 'Downloaded result',
  share: 'Shared link',
};

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

export const AnalyticsModal: React.FC<AnalyticsModalProps> = ({ open, onClose }) => {
  const [snapshot, setSnapshot] = useState<AnalyticsStore>(() => getAnalyticsSnapshot());
  const [consent, setConsent] = useState<CookieConsentChoice | null>(() => getCookieConsent());
  const [cookies, setCookies] = useState(() => getActiveCookies());

  const refresh = () => {
    setSnapshot(getAnalyticsSnapshot());
    setConsent(getCookieConsent());
    setCookies(getActiveCookies());
  };

  useEffect(() => {
    if (!open) return;
    refresh();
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

  const totalResponses = snapshot.consentStats.accepted + snapshot.consentStats.declined;
  const acceptRate =
    totalResponses > 0 ? Math.round((snapshot.consentStats.accepted / totalResponses) * 100) : 0;

  const rankedTools = Object.entries(snapshot.tools)
    .map(([id, m]) => ({
      id: id as ToolId,
      title: TOOL_MAP[id as ToolId]?.title || id,
      ...m!,
    }))
    .sort((a, b) => b.opens + b.completions * 2 - (a.opens + a.completions * 2))
    .slice(0, 8);

  const topScore = rankedTools[0] ? Math.max(1, rankedTools[0].opens) : 1;

  const funnelSteps = [
    { label: 'Landed', count: snapshot.funnel.landings },
    { label: 'Opened tool', count: snapshot.funnel.toolOpens },
    { label: 'Loaded file', count: snapshot.funnel.filesLoaded },
    { label: 'Processed', count: snapshot.funnel.completions },
    { label: 'Downloaded', count: snapshot.funnel.downloads },
    { label: 'Shared', count: snapshot.funnel.shares },
  ];

  const handleExportJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        consentChoice: consent,
        activeCookies: cookies,
        metrics: snapshot,
      },
      null,
      2
    );
    triggerBrowserDownload(
      new TextEncoder().encode(payload),
      `pdfno-insights-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cookies and Site Insights"
      data-testid="analytics-modal"
      onClick={onClose}
      className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[#181920]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-pdfno-sheet pb-safe flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#ECEEF2] bg-white shadow-2xl sm:rounded-2xl sm:pb-0"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#ECEEF2] px-5 pb-3.5 pt-3 sm:gap-4 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF1F1] text-[#E5322D]">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-[#181920]">
                Cookies &amp; Usage Insights
              </h2>
              <p className="text-xs text-[#666B7A]">
                Lightweight first-party analytics — tracks tool popularity and funnel steps, never
                your document contents.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close insights"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F3F4F8] hover:text-[#181920] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
          {/* Cookie Preference & Acceptance Summary */}
          <section className="rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Cookie className="h-4 w-4 text-[#E5322D]" />
                <span className="font-display text-xs font-bold text-[#181920]">
                  Cookie Consent Status:{' '}
                  <span className="font-mono text-[#E5322D]">
                    {consent === 'accepted'
                      ? 'Accepted'
                      : consent === 'declined' || consent === 'essential'
                        ? 'Declined'
                        : 'Not Set'}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCookieConsent('declined');
                    refresh();
                  }}
                  className={`min-h-[38px] rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors sm:min-h-0 ${
                    consent === 'declined' || consent === 'essential'
                      ? 'border-[#181920] bg-[#181920] text-white'
                      : 'border-[#DCE0E8] bg-white text-[#525665] hover:border-[#181920]'
                  }`}
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCookieConsent('accepted');
                    refresh();
                  }}
                  className={`min-h-[38px] rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors sm:min-h-0 ${
                    consent === 'accepted'
                      ? 'border-[#E5322D] bg-[#E5322D] text-white'
                      : 'border-[#DCE0E8] bg-white text-[#525665] hover:border-[#E5322D]'
                  }`}
                >
                  Accept Analytics
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#ECEEF2] pt-3">
              <div>
                <div className="text-[11px] text-[#666B7A]">Acceptance rate</div>
                <div className="font-mono text-base font-bold text-[#181920] tabular-nums">
                  {totalResponses > 0 ? `${acceptRate}%` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#666B7A]">Accepted / Declined</div>
                <div className="font-mono text-base font-bold text-[#181920] tabular-nums">
                  {snapshot.consentStats.accepted} / {snapshot.consentStats.declined}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#666B7A]">Active cookies</div>
                <div className="font-mono text-base font-bold text-[#181920] tabular-nums">
                  {cookies.length}
                </div>
              </div>
            </div>

            {cookies.length > 0 && (
              <div className="mt-3 space-y-1 border-t border-[#ECEEF2] pt-2.5">
                {cookies.map((c) => (
                  <div
                    key={c.name}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-mono font-semibold text-[#181920]">
                      {c.name}={c.value}
                    </span>
                    <span className="text-[#666B7A]">{c.purpose}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* User Journey Funnel */}
          <section>
            <h3 className="font-display text-xs font-bold text-[#181920]">
              User Journey Funnel
            </h3>
            <div className="mt-2.5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#ECEEF2] bg-[#ECEEF2] sm:grid-cols-6">
              {funnelSteps.map((step) => (
                <div key={step.label} className="bg-white p-3">
                  <div className="font-mono text-lg font-extrabold text-[#181920] tabular-nums">
                    {step.count}
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-[#666B7A]">{step.label}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Top Used Tools */}
          <section>
            <div className="flex items-baseline justify-between">
              <h3 className="font-display text-xs font-bold text-[#181920]">Most Used Tools</h3>
              <span className="text-[11px] text-[#666B7A]">Opens · Processed · Downloads</span>
            </div>
            {rankedTools.length === 0 ? (
              <p className="mt-2 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-4 text-xs text-[#666B7A]">
                No tool activity recorded yet. Accept analytics cookies and use any tool to see
                top-used rankings and completion rates here.
              </p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {rankedTools.map((item) => {
                  const widthPct = Math.max(8, Math.round((item.opens / topScore) * 100));
                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-[#ECEEF2] bg-white px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-display font-bold text-[#181920]">{item.title}</span>
                        <span className="font-mono text-[11px] text-[#525665] tabular-nums">
                          {item.opens} opens · {item.completions} done · {item.downloads} saved
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F1F3F7]">
                        <div
                          className="h-full rounded-full bg-[#E5322D]"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent Journey Flow */}
          <section>
            <h3 className="font-display text-xs font-bold text-[#181920]">
              Recent Navigation &amp; Funnel Steps
            </h3>
            {snapshot.journey.length === 0 ? (
              <p className="mt-2 text-xs text-[#666B7A]">
                No recent journey steps recorded yet.
              </p>
            ) : (
              <div className="mt-2 max-h-40 divide-y divide-[#F1F3F7] overflow-y-auto rounded-xl border border-[#ECEEF2] bg-white">
                {snapshot.journey.slice(0, 12).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-[#181920]">{EVENT_LABELS[ev.type]}</span>
                      <span className="ml-2 font-mono text-[11px] text-[#666B7A]">{ev.path}</span>
                      {ev.detail && (
                        <span className="ml-1.5 text-[11px] text-[#8A909E]">({ev.detail})</span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[#8A909E] tabular-nums">
                      {formatRelativeTime(ev.at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEEF2] bg-[#FAFBFD] px-5 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              resetAnalytics();
              refresh();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-[#666B7A] transition-colors hover:text-[#E5322D] sm:min-h-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset metrics</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="pdfno-press inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#181920] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#2B2D38] sm:min-h-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Insights JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
};

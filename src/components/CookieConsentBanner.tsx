import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cookie } from 'lucide-react';
import { useExportTray } from '../context/ExportTrayContext';
import {
  getCookieConsent,
  markConsentPromptShown,
  setCookieConsent,
  trackLanding,
} from '../engines/analytics';

interface CookieConsentBannerProps {
  onOpenInsights: () => void;
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({ onOpenInsights }) => {
  const [visible, setVisible] = useState(false);
  const { items: zipTrayItems, drawerOpen: zipDrawerOpen } = useExportTray();

  useEffect(() => {
    if (getCookieConsent() === null) {
      markConsentPromptShown();
      setVisible(true);
    }
    const onConsentChange = () => {
      if (getCookieConsent() !== null) {
        setVisible(false);
      }
    };
    window.addEventListener('pdfno:consent-change', onConsentChange);
    return () => window.removeEventListener('pdfno:consent-change', onConsentChange);
  }, []);

  if (!visible || typeof document === 'undefined') return null;

  const hasFloatingTray = zipTrayItems.length > 0 && !zipDrawerOpen;

  return createPortal(
    <aside
      role="region"
      aria-label="Cookie preferences"
      data-testid="cookie-consent-banner"
      className={`animate-pdfno-fade-up fixed top-auto left-auto right-3 z-50 w-[min(21rem,calc(100vw-1.5rem))] rounded-xl border border-[#DCE0E8] bg-white p-3.5 shadow-[0_14px_34px_-12px_rgba(24,25,32,0.22)] sm:right-4 sm:w-[23rem] sm:p-4 ${
        hasFloatingTray
          ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:bottom-[calc(5.25rem+env(safe-area-inset-bottom))]'
          : 'bottom-[max(0.75rem,env(safe-area-inset-bottom))] sm:bottom-[max(1rem,env(safe-area-inset-bottom))]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <Cookie className="mt-0.5 h-4 w-4 shrink-0 text-[#E5322D]" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-xs font-extrabold text-[#181920]">
            Lightweight site cookies
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-[#525665] sm:mt-1 sm:text-[11.5px] sm:leading-relaxed">
            Your files never leave your device. Optional cookies measure tool usage — zero ads or
            third-party trackers.
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenInsights}
          className="min-h-[40px] shrink-0 whitespace-nowrap text-[11px] font-semibold text-[#666B7A] underline decoration-[#CBD0DC] underline-offset-2 transition-colors hover:text-[#181920] sm:min-h-0"
        >
          Inspect cookies
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            data-testid="cookie-decline-btn"
            onClick={() => {
              setCookieConsent('declined');
              setVisible(false);
            }}
            className="pdfno-press min-h-[40px] shrink-0 whitespace-nowrap rounded-lg border border-[#DCE0E8] bg-white px-3.5 py-2 text-xs font-semibold text-[#373A46] transition-colors hover:border-[#181920] hover:text-[#181920] sm:min-h-0 sm:py-1.5"
          >
            Decline
          </button>
          <button
            type="button"
            data-testid="cookie-accept-btn"
            onClick={() => {
              setCookieConsent('accepted');
              trackLanding();
              setVisible(false);
            }}
            className="pdfno-press min-h-[40px] shrink-0 whitespace-nowrap rounded-lg bg-[#181920] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#E5322D] sm:min-h-0 sm:py-1.5"
          >
            Accept
          </button>
        </div>
      </div>
    </aside>,
    document.body
  );
};

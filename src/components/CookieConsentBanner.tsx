import React, { useEffect, useState } from 'react';
import { Cookie } from 'lucide-react';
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

  if (!visible) return null;

  return (
    <aside
      role="region"
      aria-label="Cookie preferences"
      data-testid="cookie-consent-banner"
      className="animate-pdfno-fade-up fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-[#DCE0E8] bg-white p-4 shadow-[0_12px_32px_-12px_rgba(24,25,32,0.18)]"
    >
      <div className="flex items-start gap-2.5">
        <Cookie className="mt-0.5 h-4 w-4 shrink-0 text-[#E5322D]" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-xs font-extrabold text-[#181920]">
            Lightweight site cookies
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#525665]">
            Your files stay 100% on your device. Optional first-party cookies help measure which
            tools people use most and where they drop off — zero ads or third-party trackers.
          </p>
        </div>
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenInsights}
          className="text-[11px] font-semibold text-[#666B7A] underline decoration-[#CBD0DC] underline-offset-2 transition-colors hover:text-[#181920]"
        >
          Inspect cookies
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="cookie-essential-btn"
            onClick={() => {
              setCookieConsent('essential');
              setVisible(false);
            }}
            className="pdfno-press rounded-lg border border-[#E5E8EF] bg-white px-3 py-1.5 text-xs font-semibold text-[#373A46] transition-colors hover:border-[#181920] hover:text-[#181920]"
          >
            Essential Only
          </button>
          <button
            type="button"
            data-testid="cookie-accept-btn"
            onClick={() => {
              setCookieConsent('accepted');
              trackLanding();
              setVisible(false);
            }}
            className="pdfno-press rounded-lg bg-[#181920] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#E5322D]"
          >
            Accept
          </button>
        </div>
      </div>
    </aside>
  );
};

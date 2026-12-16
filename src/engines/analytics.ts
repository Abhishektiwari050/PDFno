import { ToolId } from '../types/pdfno';

export type CookieConsentChoice = 'accepted' | 'declined' | 'essential';
export type FunnelEventType =
  | 'landing'
  | 'tool_open'
  | 'file_loaded'
  | 'tool_complete'
  | 'file_download'
  | 'share';

export interface ToolMetric {
  opens: number;
  filesLoaded: number;
  completions: number;
  downloads: number;
  shares: number;
  lastUsedAt: number;
}

export interface JourneyEvent {
  id: string;
  type: FunnelEventType;
  path: string;
  toolId?: ToolId | null;
  detail?: string;
  at: number;
}

export interface AnalyticsStore {
  consentStats: {
    promptsShown: number;
    accepted: number;
    declined: number;
  };
  funnel: {
    landings: number;
    toolOpens: number;
    filesLoaded: number;
    completions: number;
    downloads: number;
    shares: number;
  };
  tools: Partial<Record<ToolId, ToolMetric>>;
  journey: JourneyEvent[];
  updatedAt: number;
}

const CONSENT_COOKIE = 'pdfno_consent';
const SESSION_COOKIE = 'pdfno_sid';
const VISITS_COOKIE = 'pdfno_visits';
const STORE_KEY = 'pdfno_site_analytics_v1';
const MAX_JOURNEY_EVENTS = 30;

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  const parts = document.cookie ? document.cookie.split('; ') : [];
  for (const part of parts) {
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

function writeCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === 'undefined') return;
  const secure =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax${secure}`;
}

function deleteCookie(name: string): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
}

function defaultStore(): AnalyticsStore {
  return {
    consentStats: { promptsShown: 0, accepted: 0, declined: 0 },
    funnel: {
      landings: 0,
      toolOpens: 0,
      filesLoaded: 0,
      completions: 0,
      downloads: 0,
      shares: 0,
    },
    tools: {},
    journey: [],
    updatedAt: Date.now(),
  };
}

function loadStore(): AnalyticsStore {
  if (typeof window === 'undefined') return defaultStore();
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultStore();
    const parsed = JSON.parse(raw) as Partial<AnalyticsStore> & {
      consentStats?: {
        promptsShown?: number;
        accepted?: number;
        declined?: number;
        essential?: number;
      };
    };
    const declinedCount =
      parsed.consentStats?.declined !== undefined
        ? parsed.consentStats.declined
        : (parsed.consentStats?.essential ?? 0);
    return {
      consentStats: {
        promptsShown: parsed.consentStats?.promptsShown ?? 0,
        accepted: parsed.consentStats?.accepted ?? 0,
        declined: declinedCount,
      },
      funnel: {
        landings: parsed.funnel?.landings ?? 0,
        toolOpens: parsed.funnel?.toolOpens ?? 0,
        filesLoaded: parsed.funnel?.filesLoaded ?? 0,
        completions: parsed.funnel?.completions ?? 0,
        downloads: parsed.funnel?.downloads ?? 0,
        shares: parsed.funnel?.shares ?? 0,
      },
      tools: parsed.tools ?? {},
      journey: Array.isArray(parsed.journey) ? parsed.journey.slice(0, MAX_JOURNEY_EVENTS) : [],
      updatedAt: parsed.updatedAt ?? Date.now(),
    };
  } catch {
    return defaultStore();
  }
}

function saveStore(store: AnalyticsStore): void {
  if (typeof window === 'undefined') return;
  store.updatedAt = Date.now();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota restrictions
  }
}

function ensureSessionCookies(): void {
  let sid = readCookie(SESSION_COOKIE);
  if (!sid) {
    sid = `s_${Math.random().toString(36).slice(2, 10)}`;
    const prevVisits = Number(readCookie(VISITS_COOKIE) || '0') || 0;
    writeCookie(VISITS_COOKIE, String(prevVisits + 1), 60 * 60 * 24 * 180);
  }
  // Rolling 30-minute anonymous session cookie
  writeCookie(SESSION_COOKIE, sid, 60 * 30);
}

function sendOptionalBeacon(event: FunnelEventType, payload: Record<string, unknown>): void {
  const endpoint = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_ANALYTICS_ENDPOINT;
  if (!endpoint || typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') {
    return;
  }
  try {
    const body = JSON.stringify({
      event,
      sid: readCookie(SESSION_COOKIE),
      ts: Date.now(),
      ...payload,
    });
    navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }));
  } catch {
    // Never interrupt UX on beacon errors
  }
}

export function getCookieConsent(): CookieConsentChoice | null {
  const val = readCookie(CONSENT_COOKIE);
  if (val === 'accepted' || val === 'declined' || val === 'essential') return val;
  return null;
}

export function markConsentPromptShown(): void {
  const store = loadStore();
  store.consentStats.promptsShown += 1;
  saveStore(store);
}

export function setCookieConsent(choice: CookieConsentChoice): void {
  writeCookie(CONSENT_COOKIE, choice, 60 * 60 * 24 * 180);
  const store = loadStore();
  if (choice === 'accepted') {
    store.consentStats.accepted += 1;
    ensureSessionCookies();
    saveStore(store);
    sendOptionalBeacon('landing', { consentChoice: choice });
  } else {
    store.consentStats.declined += 1;
    deleteCookie(SESSION_COOKIE);
    deleteCookie(VISITS_COOKIE);
    saveStore(store);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pdfno:consent-change', { detail: { choice } }));
  }
}

export function getActiveCookies(): Array<{ name: string; value: string; purpose: string }> {
  const rows: Array<{ name: string; value: string; purpose: string }> = [];
  const consent = readCookie(CONSENT_COOKIE);
  if (consent) {
    rows.push({
      name: CONSENT_COOKIE,
      value: consent,
      purpose:
        consent === 'accepted'
          ? 'Remembers your cookie consent (180 days)'
          : 'Remembers that you declined optional cookies (180 days)',
    });
  }
  const sid = readCookie(SESSION_COOKIE);
  if (sid) {
    rows.push({
      name: SESSION_COOKIE,
      value: sid,
      purpose: 'Anonymous 30-min session ID for funnel steps',
    });
  }
  const visits = readCookie(VISITS_COOKIE);
  if (visits) {
    rows.push({
      name: VISITS_COOKIE,
      value: visits,
      purpose: 'Anonymous visit counter on this browser',
    });
  }
  return rows;
}

function recordEvent(type: FunnelEventType, toolId?: ToolId | null, detail?: string): void {
  if (getCookieConsent() !== 'accepted') return;
  ensureSessionCookies();

  const store = loadStore();
  if (type === 'landing') store.funnel.landings += 1;
  if (type === 'tool_open') store.funnel.toolOpens += 1;
  if (type === 'file_loaded') store.funnel.filesLoaded += 1;
  if (type === 'tool_complete') store.funnel.completions += 1;
  if (type === 'file_download') store.funnel.downloads += 1;
  if (type === 'share') store.funnel.shares += 1;

  if (toolId) {
    const prev = store.tools[toolId] ?? {
      opens: 0,
      filesLoaded: 0,
      completions: 0,
      downloads: 0,
      shares: 0,
      lastUsedAt: Date.now(),
    };
    if (type === 'tool_open') prev.opens += 1;
    if (type === 'file_loaded') prev.filesLoaded += 1;
    if (type === 'tool_complete') prev.completions += 1;
    if (type === 'file_download') prev.downloads += 1;
    if (type === 'share') prev.shares += 1;
    prev.lastUsedAt = Date.now();
    store.tools[toolId] = prev;
  }

  const path =
    typeof window !== 'undefined' ? window.location.pathname || '/' : toolId ? `/${toolId}` : '/';

  store.journey.unshift({
    id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    path,
    toolId: toolId ?? null,
    detail,
    at: Date.now(),
  });
  if (store.journey.length > MAX_JOURNEY_EVENTS) {
    store.journey.length = MAX_JOURNEY_EVENTS;
  }

  saveStore(store);
  sendOptionalBeacon(type, { path, toolId: toolId ?? null, detail });
}

export function trackLanding(path?: string): void {
  recordEvent('landing', null, path || (typeof window !== 'undefined' ? window.location.pathname : '/'));
}

export function trackToolOpen(toolId: ToolId): void {
  recordEvent('tool_open', toolId);
}

export function trackFileLoaded(toolId: ToolId, count = 1): void {
  recordEvent('file_loaded', toolId, count > 1 ? `${count} files` : '1 file');
}

export function trackToolComplete(toolId: ToolId | null): void {
  recordEvent('tool_complete', toolId);
}

export function trackFileDownload(toolId: ToolId | null, kind?: string): void {
  recordEvent('file_download', toolId, kind);
}

export function trackShare(toolId: ToolId | null, channel: string): void {
  recordEvent('share', toolId, channel);
}

export function getAnalyticsSnapshot(): AnalyticsStore {
  return loadStore();
}

export function resetAnalytics(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    // Ignore
  }
}

import { TOOL_MAP } from '../data/tools';
import { ToolId } from '../types/pdfno';

/**
 * Clean, viral-ready URL path helpers using HTML5 History API:
 *   Homepage -> /
 *   Tool     -> /compress-pdf, /redact-pdf, /merge-pdf, /batch-pipeline?recipe=...
 * Also reads and transparently upgrades legacy #tool-id hash links so old links never break.
 */
export function getToolPath(toolId?: ToolId | null, query?: string): string {
  const base = toolId ? `/${toolId}` : '/';
  if (!query) return base;
  const cleanQuery = query.startsWith('?') ? query.slice(1) : query;
  return cleanQuery ? `${base}?${cleanQuery}` : base;
}

export function getToolShareUrl(toolId?: ToolId | null, query?: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${getToolPath(toolId, query)}`;
}

export function readToolFromLocation(): ToolId | null {
  if (typeof window === 'undefined') return null;

  // 1. Primary: clean viral path (/compress-pdf)
  const cleanSegment = window.location.pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')[0]
    .trim();
  if (cleanSegment && cleanSegment in TOOL_MAP) {
    return cleanSegment as ToolId;
  }

  // 2. Backwards compatibility: legacy hash links (#compress-pdf or #batch-pipeline?recipe=...)
  const rawHash = window.location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  if (rawHash && rawHash in TOOL_MAP) {
    return rawHash as ToolId;
  }

  return null;
}

/**
 * Upgrades legacy #tool-id?query URLs in the browser address bar to clean /tool-id?query paths.
 */
export function normalizeLegacyHashUrl(): void {
  if (typeof window === 'undefined' || !window.location.hash) return;
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return;
  const qIdx = raw.indexOf('?');
  const slug = (qIdx === -1 ? raw : raw.slice(0, qIdx)).trim();
  const query = qIdx === -1 ? '' : raw.slice(qIdx + 1);
  if (slug && slug in TOOL_MAP) {
    window.history.replaceState(null, '', getToolPath(slug as ToolId, query));
  }
}

import { CATEGORY_META, TOOL_MAP } from '../data/tools';
import { ToolCategory, ToolId } from '../types/pdfno';

/**
 * Pure HTML5 History clean-path router for PDFno.
 * Produces absolute, viral-ready URLs with zero hash fragments:
 *   Homepage -> /
 *   Category -> /organize, /optimize, /convert-to-pdf, /convert-from-pdf, /image-studio
 *   Tool     -> /compress-pdf, /redact-pdf, /merge-pdf, /batch-pipeline?recipe=...
 */

const CATEGORY_SLUGS: Record<ToolCategory, string> = {
  organize: 'organize',
  'optimize-secure': 'optimize',
  'convert-to': 'convert-to-pdf',
  'convert-from': 'convert-from-pdf',
  'image-studio': 'image-studio',
  automate: 'batch-pipeline',
};

const SLUG_TO_CATEGORY: Record<string, ToolCategory> = {
  organize: 'organize',
  optimize: 'optimize-secure',
  'convert-to-pdf': 'convert-to',
  'convert-from-pdf': 'convert-from',
  'image-studio': 'image-studio',
};

export function getHomePath(): string {
  return '/';
}

export function getCategoryPath(category: 'all' | ToolCategory): string {
  if (category === 'all') return '/';
  const slug = CATEGORY_SLUGS[category];
  return slug ? `/${slug}` : '/';
}

export function getCategoryLabel(category: ToolCategory): string {
  return CATEGORY_META.find((c) => c.id === category)?.shortLabel || 'All Tools';
}

export function getToolPath(toolId?: ToolId | null, query?: string): string {
  const base = toolId ? `/${toolId}` : '/';
  if (!query) return base;
  const cleanQuery = query.replace(/^\?+/, '').split('#')[0].trim();
  return cleanQuery ? `${base}?${cleanQuery}` : base;
}

export function getAbsoluteUrl(path: string): string {
  const cleanPath = normalizeCleanPath(path);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${cleanPath}`;
}

export function getToolShareUrl(toolId?: ToolId | null, query?: string): string {
  return getAbsoluteUrl(getToolPath(toolId, query));
}

export function normalizeCleanPath(rawPath: string): string {
  const withoutHash = rawPath.split('#')[0];
  const qIdx = withoutHash.indexOf('?');
  const pathPart = qIdx === -1 ? withoutHash : withoutHash.slice(0, qIdx);
  const queryPart = qIdx === -1 ? '' : withoutHash.slice(qIdx + 1).trim();

  const trimmed = pathPart.replace(/^\/+|\/+$/g, '');
  const normalizedPath = trimmed ? `/${trimmed}` : '/';
  return queryPart ? `${normalizedPath}?${queryPart}` : normalizedPath;
}

export function readToolFromLocation(): ToolId | null {
  if (typeof window === 'undefined') return null;
  const cleanSegment = window.location.pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')[0]
    .trim()
    .toLowerCase();
  if (cleanSegment && cleanSegment in TOOL_MAP) {
    return cleanSegment as ToolId;
  }
  return null;
}

export function readCategoryFromLocation(): ToolCategory | null {
  if (typeof window === 'undefined') return null;
  const cleanSegment = window.location.pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')[0]
    .trim()
    .toLowerCase();
  return SLUG_TO_CATEGORY[cleanSegment] ?? null;
}

/**
 * Ensures the browser address bar always holds an absolute clean path with
 * no trailing slash (except root `/`) and no stray `#` hash fragment.
 */
export function sanitizeLocationPath(): void {
  if (typeof window === 'undefined') return;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const clean = normalizeCleanPath(`${window.location.pathname}${window.location.search}`);
  if (current !== clean) {
    window.history.replaceState(null, '', clean);
  }
}

export function pushCleanPath(path: string): void {
  if (typeof window === 'undefined') return;
  const clean = normalizeCleanPath(path);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (current !== clean) {
    window.history.pushState(null, '', clean);
  }
}

export function replaceCleanPath(path: string): void {
  if (typeof window === 'undefined') return;
  const clean = normalizeCleanPath(path);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (current !== clean) {
    window.history.replaceState(null, '', clean);
  }
}

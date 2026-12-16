import { ToolCategory, ToolId } from '../types/pdfno';

export interface ToolChordShortcut {
  key: string; // lowercase single letter after 'g'
  label: string;
  toolId: ToolId;
}

export const TOOL_CHORD_SHORTCUTS: ToolChordShortcut[] = [
  { key: 'm', label: 'Merge PDF', toolId: 'merge-pdf' },
  { key: 'c', label: 'Compress PDF', toolId: 'compress-pdf' },
  { key: 's', label: 'Split PDF', toolId: 'split-pdf' },
  { key: 'e', label: 'Edit PDF', toolId: 'edit-pdf' },
  { key: 'r', label: 'Smart PII Redact', toolId: 'redact-pdf' },
  { key: 'f', label: 'Fill PDF Forms', toolId: 'fill-forms' },
  { key: 'o', label: 'Offline OCR PDF', toolId: 'ocr-pdf' },
  { key: 'l', label: 'Protect PDF', toolId: 'protect-pdf' },
  { key: 'u', label: 'Unlock PDF', toolId: 'unlock-pdf' },
  { key: 'p', label: 'Batch Pipelines', toolId: 'batch-pipeline' },
];

export const TOOL_SHORTCUT_BY_ID: Partial<Record<ToolId, string>> = Object.fromEntries(
  TOOL_CHORD_SHORTCUTS.map((s) => [s.toolId, s.key.toUpperCase()])
);

export const HOME_TAB_SHORTCUTS: Array<{
  digit: string;
  category: 'all' | ToolCategory;
  label: string;
}> = [
  { digit: '1', category: 'all', label: 'All Tools' },
  { digit: '2', category: 'organize', label: 'Organize & Fill' },
  { digit: '3', category: 'optimize-secure', label: 'Optimize & Privacy' },
  { digit: '4', category: 'convert-to', label: 'Convert to PDF' },
  { digit: '5', category: 'convert-from', label: 'Convert & OCR' },
  { digit: '6', category: 'image-studio', label: 'Image Studio' },
];

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

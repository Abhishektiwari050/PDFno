import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Clock, CornerDownLeft, Search, Trash2, X } from 'lucide-react';
import { TOOL_SHORTCUT_BY_ID } from '../data/shortcuts';
import { TOOL_MAP, TOOLS } from '../data/tools';
import { formatBytes } from '../engines/pdfUtils';
import { LoadedFile, ToolDefinition, ToolId } from '../types/pdfno';
import { ToolIcon } from './ToolIcon';

const SEARCH_HISTORY_KEY = 'pdfno_palette_search_history_v1';
const MAX_SEARCH_HISTORY = 6;

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

function saveSearchHistory(items: string[]): void {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(items.slice(0, MAX_SEARCH_HISTORY)));
  } catch {
    // Ignore storage quota errors
  }
}

type PaletteNavItem =
  | { kind: 'history'; id: string; query: string }
  | { kind: 'tool'; id: string; tool: ToolDefinition };

function renderHighlightedTitle(title: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return title;
  const idx = title.toLowerCase().indexOf(trimmed.toLowerCase());
  if (idx === -1) return title;
  const before = title.slice(0, idx);
  const match = title.slice(idx, idx + trimmed.length);
  const after = title.slice(idx + trimmed.length);
  return (
    <>
      {before}
      <mark className="rounded-xs bg-[#FFF1F1] px-0.5 text-[#E5322D]">{match}</mark>
      {after}
    </>
  );
}

export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
  onSelectTool: (id: ToolId) => void;
  onPrefetchTool?: (id: ToolId) => void;
  onOpenShortcuts?: () => void;
}> = ({ open, onClose, onSelectTool, onPrefetchTool, onOpenShortcuts }) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory());
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const keyboardNavRef = useRef(false);

  useEffect(() => {
    if (open) {
      setSearchHistory(loadSearchHistory());
      keyboardNavRef.current = false;
      inputRef.current?.focus();
    } else {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  const recordSearchQuery = useCallback((raw: string) => {
    const clean = raw.trim();
    if (clean.length < 2) return;
    setSearchHistory((prev) => {
      const next = [
        clean,
        ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, MAX_SEARCH_HISTORY);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const removeHistoryItem = useCallback((term: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((item) => item.toLowerCase() !== term.toLowerCase());
      saveSearchHistory(next);
      return next;
    });
    inputRef.current?.focus();
  }, []);

  const clearHistory = useCallback(() => {
    setSearchHistory([]);
    try {
      localStorage.removeItem(SEARCH_HISTORY_KEY);
    } catch {
      // Ignore storage errors
    }
    inputRef.current?.focus();
  }, []);

  // Ranked tool search: title prefix > title match > keyword match > description match
  const matchedTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TOOLS.slice(0, 12);

    const scored: Array<{ tool: ToolDefinition; score: number }> = [];
    for (const tool of TOOLS) {
      const titleLower = tool.title.toLowerCase();
      const descLower = tool.shortDesc.toLowerCase();
      let score = 0;

      if (titleLower === q) score = 100;
      else if (titleLower.startsWith(q)) score = 80;
      else if (titleLower.includes(q)) score = 60;
      else if (tool.keywords.some((k) => k.toLowerCase().startsWith(q))) score = 45;
      else if (tool.keywords.some((k) => k.toLowerCase().includes(q))) score = 35;
      else if (descLower.includes(q)) score = 20;

      if (score > 0) {
        scored.push({ tool, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.tool);
  }, [query]);

  const showHistorySection = query.trim().length === 0 && searchHistory.length > 0;

  // Unified navigable items list (Recent Searches first when query is empty, then Tools)
  const navItems = useMemo<PaletteNavItem[]>(() => {
    const items: PaletteNavItem[] = [];
    if (showHistorySection) {
      for (const term of searchHistory) {
        items.push({ kind: 'history', id: `history-${term.toLowerCase()}`, query: term });
      }
    }
    for (const tool of matchedTools) {
      items.push({ kind: 'tool', id: `tool-${tool.id}`, tool });
    }
    return items;
  }, [matchedTools, searchHistory, showHistorySection]);

  // Keep activeIdx in bounds whenever query or history changes
  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (navItems.length === 0) {
      setActiveIdx(0);
    } else if (activeIdx >= navItems.length) {
      setActiveIdx(navItems.length - 1);
    }
  }, [activeIdx, navItems.length]);

  useEffect(() => {
    const el = itemRefs.current[activeIdx];
    if (el && open) {
      el.scrollIntoView({ block: 'nearest' });
    }
    const current = navItems[activeIdx];
    if (open && current?.kind === 'tool') {
      onPrefetchTool?.(current.tool.id);
    }
  }, [activeIdx, navItems, onPrefetchTool, open]);

  const launchTool = useCallback(
    (toolId: ToolId) => {
      recordSearchQuery(query);
      onSelectTool(toolId);
      onClose();
    },
    [onClose, onSelectTool, query, recordSearchQuery]
  );

  const applyHistoryQuery = useCallback((term: string) => {
    setQuery(term);
    setActiveIdx(0);
    inputRef.current?.focus();
  }, []);

  const activateItem = useCallback(
    (item: PaletteNavItem | undefined) => {
      if (!item) return;
      if (item.kind === 'history') {
        applyHistoryQuery(item.query);
      } else {
        launchTool(item.tool.id);
      }
    },
    [applyHistoryQuery, launchTool]
  );

  const moveSelection = useCallback(
    (delta: number) => {
      if (navItems.length === 0) return;
      keyboardNavRef.current = true;
      setActiveIdx((prev) => (prev + delta + navItems.length) % navItems.length);
    },
    [navItems.length]
  );

  if (!open) return null;

  const activeItem = navItems[activeIdx];
  const historyOffset = showHistorySection ? searchHistory.length : 0;

  return (
    <div
      className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[#181920]/45 p-0 backdrop-blur-[2px] sm:items-start sm:p-4 sm:pt-20"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search PDFno tools"
        className="animate-pdfno-sheet pb-safe flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#ECEEF2] bg-white shadow-2xl sm:max-h-[80dvh] sm:rounded-2xl sm:pb-0"
        onClick={(e) => e.stopPropagation()}
        onMouseMove={() => {
          keyboardNavRef.current = false;
        }}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 border-b border-[#ECEEF2] px-4 py-3 sm:gap-3 sm:py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#E5322D]" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="pdfno-command-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `cmd-opt-${activeItem.id}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'n')) {
                e.preventDefault();
                moveSelection(1);
              } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'p')) {
                e.preventDefault();
                moveSelection(-1);
              } else if (e.key === 'Tab') {
                e.preventDefault();
                moveSelection(e.shiftKey ? -1 : 1);
              } else if (e.key === 'PageDown') {
                e.preventDefault();
                if (navItems.length > 0) {
                  keyboardNavRef.current = true;
                  setActiveIdx((prev) => Math.min(navItems.length - 1, prev + 5));
                }
              } else if (e.key === 'PageUp') {
                e.preventDefault();
                if (navItems.length > 0) {
                  keyboardNavRef.current = true;
                  setActiveIdx((prev) => Math.max(0, prev - 5));
                }
              } else if (e.key === 'Home' && query.length === 0) {
                e.preventDefault();
                keyboardNavRef.current = true;
                setActiveIdx(0);
              } else if (e.key === 'End' && query.length === 0 && navItems.length > 0) {
                e.preventDefault();
                keyboardNavRef.current = true;
                setActiveIdx(navItems.length - 1);
              } else if (e.key === 'Enter' && activeItem) {
                e.preventDefault();
                activateItem(activeItem);
              }
            }}
            placeholder="Jump to any PDFno tool (e.g. 500kb, form, redact, ocr, pipeline)..."
            className="w-full bg-transparent text-base text-[#181920] placeholder-[#8A909E] focus:outline-none sm:text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="min-h-[36px] rounded-md px-2 py-1 text-xs font-medium text-[#666B7A] transition-colors hover:bg-[#F6F7FA] hover:text-[#181920] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
              aria-label="Clear search query"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="pdfno-press flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F6F7FA] sm:h-8 sm:w-8"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Unified Results & Recent Search History List */}
        <div
          id="pdfno-command-listbox"
          role="listbox"
          className="flex-1 overflow-y-auto overscroll-contain p-2 sm:max-h-[400px]"
        >
          {showHistorySection && (
            <div className="mb-2 border-b border-[#F1F3F7] pb-2" data-testid="command-recent-searches">
              <div className="flex items-center justify-between px-3 py-1">
                <span className="text-[11px] font-semibold text-[#8A909E]">Recent searches</span>
                <button
                  type="button"
                  data-testid="command-clear-history"
                  onClick={clearHistory}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A909E] transition-colors hover:text-[#E5322D]"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              </div>

              {searchHistory.map((term, idx) => {
                const itemId = `history-${term.toLowerCase()}`;
                const isActive = idx === activeIdx;
                return (
                  <div
                    key={itemId}
                    className={`group flex items-center justify-between gap-2 rounded-xl px-2 transition-colors duration-100 ${
                      isActive ? 'bg-[#F6F7FA]' : 'hover:bg-[#F6F7FA]'
                    }`}
                  >
                    <button
                      id={`cmd-opt-${itemId}`}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseMove={() => {
                        if (!keyboardNavRef.current && activeIdx !== idx) setActiveIdx(idx);
                      }}
                      onClick={() => applyHistoryQuery(term)}
                      className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 py-2 pl-1 text-left sm:min-h-0"
                    >
                      <Clock
                        className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                          isActive ? 'text-[#E5322D]' : 'text-[#8A909E] group-hover:text-[#E5322D]'
                        }`}
                      />
                      <span
                        className={`truncate text-[13px] font-medium transition-colors ${
                          isActive ? 'text-[#181920]' : 'text-[#373A46]'
                        }`}
                      >
                        {term}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      {isActive && (
                        <CornerDownLeft className="hidden h-3.5 w-3.5 text-[#E5322D] sm:inline" aria-hidden="true" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeHistoryItem(term);
                        }}
                        aria-label={`Remove "${term}" from recent searches`}
                        className="flex h-9 w-9 items-center justify-center rounded-md text-[#9499A8] opacity-70 transition-colors hover:bg-white hover:text-[#E5322D] hover:opacity-100 sm:h-7 sm:w-7"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {matchedTools.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-sm text-[#666B7A]">
                No tools matched &ldquo;{query.trim()}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="mt-3 text-xs font-semibold text-[#E5322D] hover:underline"
              >
                Reset search
              </button>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between px-3 py-1">
                <span className="text-[11px] font-semibold text-[#8A909E]">
                  {query.trim() ? 'Matching tools' : 'Popular tools'}
                </span>
                <span className="font-mono text-[11px] text-[#8A909E] tabular-nums">
                  {matchedTools.length} {matchedTools.length === 1 ? 'result' : 'results'}
                </span>
              </div>
              {matchedTools.map((tool, i) => {
                const idx = historyOffset + i;
                const isActive = idx === activeIdx;
                return (
                  <button
                    key={tool.id}
                    id={`cmd-opt-tool-${tool.id}`}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseMove={() => {
                      if (!keyboardNavRef.current && activeIdx !== idx) setActiveIdx(idx);
                    }}
                    onClick={() => launchTool(tool.id)}
                    className={`pdfno-press group flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform sm:min-h-0 ${
                      isActive ? 'translate-x-[2px] bg-[#F6F7FA]' : 'hover:bg-[#F6F7FA]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ToolIcon name={tool.iconName} bg={tool.iconBg} size="sm" />
                      <div className="min-w-0">
                        <div
                          className={`truncate font-display text-sm font-bold transition-colors ${
                            isActive ? 'text-[#E5322D]' : 'text-[#181920] group-hover:text-[#E5322D]'
                          }`}
                        >
                          {renderHighlightedTitle(tool.title, query)}
                        </div>
                        <div className="truncate text-xs text-[#666B7A]">{tool.shortDesc}</div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {TOOL_SHORTCUT_BY_ID[tool.id] && (
                        <span className="hidden items-center gap-0.5 sm:inline-flex">
                          <kbd className="rounded border border-[#E5E8EF] bg-white px-1 py-0.5 font-mono text-[10px] font-semibold text-[#666B7A]">
                            G
                          </kbd>
                          <kbd className="rounded border border-[#E5E8EF] bg-white px-1 py-0.5 font-mono text-[10px] font-semibold text-[#666B7A]">
                            {TOOL_SHORTCUT_BY_ID[tool.id]}
                          </kbd>
                        </span>
                      )}
                      <ArrowRight
                        className={`h-4 w-4 shrink-0 transition-[transform,color] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                          isActive
                            ? 'translate-x-0.5 text-[#E5322D]'
                            : 'text-[#9499A8] group-hover:translate-x-0.5 group-hover:text-[#E5322D]'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Keyboard Navigation Footer Bar */}
        <div className="hidden items-center justify-between border-t border-[#ECEEF2] bg-[#FAFBFD] px-4 py-2.5 text-[11px] text-[#666B7A] sm:flex">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>↑↓ / Tab navigate</span>
            <span>↵ select</span>
            <span>Esc close</span>
          </div>
          {onOpenShortcuts && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenShortcuts();
              }}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#373A46] transition-colors hover:text-[#E5322D]"
            >
              <span>All shortcuts</span>
              <kbd className="rounded border border-[#DCE0E8] bg-white px-1 font-mono text-[10px] font-semibold text-[#666B7A]">
                ?
              </kbd>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const QuickDropLaunchModal: React.FC<{
  files: LoadedFile[];
  onClose: () => void;
  onLaunch: (toolId: ToolId, files: LoadedFile[]) => void;
}> = ({ files, onClose, onLaunch }) => {
  useEffect(() => {
    if (files.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [files.length, onClose]);

  if (files.length === 0) return null;

  const hasPdf = files.some((f) => f.kind === 'pdf');
  const hasEncryptedPdf = files.some((f) => f.kind === 'pdf' && f.isEncrypted);
  const hasImage = files.some((f) => f.kind === 'image');

  const suggestions: ToolId[] = hasEncryptedPdf
    ? [
        'unlock-pdf',
        'merge-pdf',
        'compress-pdf',
        'redact-pdf',
        'protect-pdf',
        'edit-pdf',
      ]
    : hasPdf
      ? files.length > 1
        ? [
            'merge-pdf',
            'compress-pdf',
            'redact-pdf',
            'protect-pdf',
            'unlock-pdf',
            'extract-images',
            'scrub-metadata',
            'batch-pipeline',
          ]
        : [
            'compress-pdf',
            'protect-pdf',
            'fill-forms',
            'redact-pdf',
            'unlock-pdf',
            'edit-pdf',
            'pdf-to-word',
            'ocr-pdf',
          ]
      : hasImage
        ? ['jpg-to-pdf', 'scan-to-pdf', 'compress-image', 'convert-image', 'remove-bg', 'exif-scrubber', 'ocr-pdf']
        : ['html-md-to-pdf', 'csv-to-pdf'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose a tool for dropped files"
      className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[#181920]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-pdfno-sheet pb-safe flex max-h-[86dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#ECEEF2] bg-white shadow-2xl sm:rounded-2xl sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-4 border-b border-[#F1F3F7] px-5 pb-3.5 pt-3 sm:border-none sm:px-6 sm:pb-0 sm:pt-6">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-extrabold text-[#181920]">
              {files.length} {files.length === 1 ? 'file' : 'files'} ready locally
            </h3>
            <p className="mt-1 truncate font-mono text-xs text-[#666B7A] tabular-nums">
              {files.map((f) => `${f.name} (${formatBytes(f.sizeBytes)})`).slice(0, 3).join(' · ')}
              {files.length > 3 ? ` · +${files.length - 3} more` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pdfno-press flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F6F7FA] sm:h-8 sm:w-8"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:pb-6 sm:pt-3">
          {hasEncryptedPdf && (
            <div className="mb-3 rounded-xl border border-[#E5322D]/25 bg-[#FFF5F5] px-3.5 py-2.5 text-xs leading-relaxed text-[#7F1D1D]">
              <strong className="font-display font-bold text-[#181920]">
                Password-locked PDF detected:
              </strong>{' '}
              Open it in <strong>Unlock PDF</strong> first to remove password protection locally.
            </div>
          )}

          <p className="text-xs font-semibold text-[#373A46]">Choose a tool to launch immediately:</p>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {suggestions.map((tid) => {
              const t = TOOL_MAP[tid];
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => onLaunch(tid, files)}
                  className="pdfno-press group flex min-h-[54px] items-center gap-3 rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-3 text-left transition-colors duration-150 hover:border-[#E5322D] hover:bg-[#FFF1F1] sm:min-h-0"
                >
                  <ToolIcon name={t.iconName} bg={t.iconBg} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate font-display text-sm font-bold text-[#181920] group-hover:text-[#E5322D]">{t.title}</div>
                    <div className="truncate text-xs text-[#666B7A]">{t.shortDesc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

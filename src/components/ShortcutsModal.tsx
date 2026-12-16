import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import { isMacPlatform, TOOL_CHORD_SHORTCUTS } from '../data/shortcuts';
import { ToolId } from '../types/pdfno';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  onSelectTool: (id: ToolId) => void;
  onGoHome: () => void;
  onOpenSearch: () => void;
  onOpenZipTray?: () => void;
}

const Keycap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="inline-flex min-w-[24px] items-center justify-center rounded-md border border-[#DCE0E8] bg-[#F6F7FA] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#181920] shadow-[0_1px_0_#DCE0E8]">
    {children}
  </kbd>
);

const ShortcutRow: React.FC<{
  label: string;
  keys: React.ReactNode;
  onClick?: () => void;
}> = ({ label, keys, onClick }) => {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[#FAFBFD] sm:min-h-0"
      >
        <span className="text-[13px] text-[#373A46] transition-colors group-hover:text-[#E5322D]">
          {label}
        </span>
        <span className="flex shrink-0 items-center gap-1">{keys}</span>
      </button>
    );
  }
  return (
    <div className="flex items-center justify-between gap-3 px-2 py-1.5">
      <span className="text-[13px] text-[#373A46]">{label}</span>
      <span className="flex shrink-0 items-center gap-1">{keys}</span>
    </div>
  );
};

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  open,
  onClose,
  onSelectTool,
  onGoHome,
  onOpenSearch,
  onOpenZipTray,
}) => {
  const isMac = isMacPlatform();
  const mod = isMac ? '⌘' : 'Ctrl';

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

  return (
    <div
      className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-[#181920]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        data-testid="shortcuts-modal"
        className="animate-pdfno-sheet pb-safe flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#ECEEF2] bg-white shadow-2xl sm:rounded-2xl sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#ECEEF2] px-5 pb-3.5 pt-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF1F1] text-[#E5322D]">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-[#181920]">
                Keyboard Shortcuts
              </h2>
              <p className="text-xs text-[#666B7A]">
                Navigate tools and trigger actions without leaving the keyboard
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="pdfno-press flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#666B7A] transition-colors hover:bg-[#F6F7FA] hover:text-[#181920] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shortcut Groups */}
        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto overscroll-contain p-5 sm:p-6 md:grid-cols-2">
          {/* Left Column: Navigation + Workspace */}
          <div className="space-y-6">
            <section>
              <h3 className="mb-2 px-2 font-display text-xs font-bold text-[#181920]">
                Navigation &amp; Search
              </h3>
              <div className="divide-y divide-[#F3F4F8]">
                <ShortcutRow
                  label="Quick-jump tool search"
                  onClick={() => {
                    onClose();
                    onOpenSearch();
                  }}
                  keys={
                    <>
                      <Keycap>{mod}</Keycap>
                      <Keycap>K</Keycap>
                      <span className="px-0.5 text-[11px] text-[#8A909E]">or</span>
                      <Keycap>/</Keycap>
                    </>
                  }
                />
                <ShortcutRow
                  label="Toggle this shortcuts guide"
                  keys={<Keycap>?</Keycap>}
                />
                <ShortcutRow
                  label="Return to Home (All Tools)"
                  onClick={() => {
                    onClose();
                    onGoHome();
                  }}
                  keys={
                    <>
                      <Keycap>G</Keycap>
                      <span className="text-[11px] text-[#8A909E]">then</span>
                      <Keycap>H</Keycap>
                    </>
                  }
                />
                {onOpenZipTray && (
                  <ShortcutRow
                    label="Open Batch ZIP Export tray"
                    onClick={() => {
                      onClose();
                      onOpenZipTray();
                    }}
                    keys={
                      <>
                        <Keycap>G</Keycap>
                        <span className="text-[11px] text-[#8A909E]">then</span>
                        <Keycap>Z</Keycap>
                      </>
                    }
                  />
                )}
                <ShortcutRow
                  label="Close dialog or menu"
                  keys={<Keycap>Esc</Keycap>}
                />
              </div>
            </section>

            <section>
              <h3 className="mb-2 px-2 font-display text-xs font-bold text-[#181920]">
                Home &amp; Workspaces
              </h3>
              <div className="divide-y divide-[#F3F4F8]">
                <ShortcutRow
                  label="Switch Home category tabs"
                  keys={
                    <>
                      <Keycap>1</Keycap>
                      <span className="text-[11px] text-[#8A909E]">–</span>
                      <Keycap>6</Keycap>
                    </>
                  }
                />
                <ShortcutRow
                  label="Paste PDF or image on Home"
                  keys={
                    <>
                      <Keycap>{mod}</Keycap>
                      <Keycap>V</Keycap>
                    </>
                  }
                />
                <ShortcutRow
                  label="Run active tool action"
                  keys={
                    <>
                      <Keycap>{mod}</Keycap>
                      <Keycap>↵</Keycap>
                    </>
                  }
                />
                <ShortcutRow
                  label="Undo in Edit, Sign & Redact"
                  keys={
                    <>
                      <Keycap>{mod}</Keycap>
                      <Keycap>Z</Keycap>
                    </>
                  }
                />
              </div>
            </section>
          </div>

          {/* Right Column: G-Chord Quick Jump to Power Tools */}
          <section>
            <h3 className="mb-2 px-2 font-display text-xs font-bold text-[#181920]">
              Quick-Jump Tools (press G, then key)
            </h3>
            <div className="divide-y divide-[#F3F4F8]">
              {TOOL_CHORD_SHORTCUTS.map((sc) => (
                <ShortcutRow
                  key={sc.toolId}
                  label={sc.label}
                  onClick={() => {
                    onClose();
                    onSelectTool(sc.toolId);
                  }}
                  keys={
                    <>
                      <Keycap>G</Keycap>
                      <Keycap>{sc.key.toUpperCase()}</Keycap>
                    </>
                  }
                />
              ))}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between border-t border-[#ECEEF2] bg-[#FAFBFD] px-6 py-3 text-xs text-[#666B7A]">
          <span>Shortcuts pause automatically while typing in text fields.</span>
          <span className="hidden sm:inline">Click any shortcut above to jump right in</span>
        </div>
      </div>
    </div>
  );
};

/**
 * Lightweight transient floating bar shown for ~2s after pressing "G" outside text inputs
 */
export const ChordHintToast: React.FC<{
  visible: boolean;
  onGoHome: () => void;
  onSelectTool: (id: ToolId) => void;
  onDismiss: () => void;
}> = ({ visible, onGoHome, onSelectTool, onDismiss }) => {
  if (!visible) return null;

  return (
    <div
      role="status"
      data-testid="chord-hint-toast"
      className="animate-pdfno-modal mb-safe fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2.5rem)] flex-wrap items-center gap-1.5 rounded-xl border border-[#ECEEF2] bg-white px-3.5 py-2.5 text-xs text-[#373A46] shadow-[0_14px_34px_-12px_rgba(24,25,32,0.22)]"
    >
      <span className="mr-1 font-display font-bold text-[#E5322D]">Go to:</span>
      <button
        type="button"
        onClick={() => {
          onDismiss();
          onGoHome();
        }}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[#F6F7FA]"
      >
        <kbd className="rounded border border-[#DCE0E8] bg-[#F6F7FA] px-1 font-mono text-[10px] font-bold text-[#181920]">
          H
        </kbd>
        <span>Home</span>
      </button>
      {TOOL_CHORD_SHORTCUTS.slice(0, 6).map((sc) => (
        <button
          key={sc.toolId}
          type="button"
          onClick={() => {
            onDismiss();
            onSelectTool(sc.toolId);
          }}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[#F6F7FA]"
        >
          <kbd className="rounded border border-[#DCE0E8] bg-[#F6F7FA] px-1 font-mono text-[10px] font-bold text-[#181920]">
            {sc.key.toUpperCase()}
          </kbd>
          <span>{sc.label.replace(' PDF', '')}</span>
        </button>
      ))}
    </div>
  );
};

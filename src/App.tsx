import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BatchExportTray } from './components/BatchExportTray';
import { CommandPalette, QuickDropLaunchModal } from './components/CommandPalette';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HomeHub } from './components/HomeHub';
import { InfoCenterModal, InfoCenterTab } from './components/InfoCenterModal';
import { PrivacyProofModal } from './components/PrivacyProofModal';
import { ShareSheetModal } from './components/ShareSheetModal';
import { ChordHintToast, ShortcutsModal } from './components/ShortcutsModal';
import {
  OfflineIndicator,
  WorkspaceBreadcrumb,
  WorkspaceErrorBoundary,
} from './components/WorkspaceChrome';

const LazyAnalyticsModal = lazy(() =>
  import('./components/AnalyticsModal').then((m) => ({ default: m.AnalyticsModal }))
);
import {
  LazyDiffAndScrubWorkspace,
  LazyEditorRedactWorkspace,
  LazyFormFillerWorkspace,
  LazyImageStudioWorkspace,
  LazyOptimizePrintConvertWorkspace,
  LazyOrganizeWorkspace,
  LazyPipelineWorkspace,
  prefetchWorkspaceForTool,
} from './components/workspaces/loader';
import { ExportTrayProvider, useExportTray } from './context/ExportTrayContext';
import { isEditableTarget, TOOL_CHORD_SHORTCUTS } from './data/shortcuts';
import { TOOL_MAP } from './data/tools';
import { trackLanding, trackToolOpen } from './engines/analytics';
import { fileToLoadedFile } from './engines/pdfUtils';
import {
  getAbsoluteUrl,
  getCategoryLabel,
  getCategoryPath,
  getHomePath,
  getToolPath,
  getToolShareUrl,
  pushCleanPath,
  readCategoryFromLocation,
  readToolFromLocation,
  sanitizeLocationPath,
} from './engines/router';
import { LoadedFile, ToolCategory, ToolId } from './types/pdfno';

const RECENT_TOOLS_KEY = 'pdfno_recent_tools_v1';

function loadRecentTools(): ToolId[] {
  try {
    const raw = localStorage.getItem(RECENT_TOOLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is ToolId => typeof id === 'string' && id in TOOL_MAP).slice(0, 5);
  } catch {
    return [];
  }
}

function AppShell() {
  const { drawerOpen: zipDrawerOpen, setDrawerOpen: setZipDrawerOpen } = useExportTray();
  const [activeToolId, setActiveToolId] = useState<ToolId | null>(() => readToolFromLocation());
  const [activeCategory, setActiveCategory] = useState<'all' | ToolCategory>(
    () => readCategoryFromLocation() ?? 'all'
  );
  const [stagedFiles, setStagedFiles] = useState<LoadedFile[]>([]);
  const [workspaceSessionKey, setWorkspaceSessionKey] = useState(0);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [infoTab, setInfoTab] = useState<InfoCenterTab | null>(null);
  const [shareModal, setShareModal] = useState<{ open: boolean; message?: string }>({
    open: false,
  });
  const [gChordActive, setGChordActive] = useState(false);
  const gChordTimerRef = useRef<number | null>(null);
  const [quickDropFiles, setQuickDropFiles] = useState<LoadedFile[]>([]);
  const [dropError, setDropError] = useState<string | null>(null);
  const [recentTools, setRecentTools] = useState<ToolId[]>(() => loadRecentTools());

  const clearGChord = useCallback(() => {
    if (gChordTimerRef.current !== null) {
      window.clearTimeout(gChordTimerRef.current);
      gChordTimerRef.current = null;
    }
    setGChordActive(false);
  }, []);

  // Lock background page scroll whenever any modal, palette, or drawer is open
  const anyOverlayOpen =
    commandOpen ||
    shortcutsOpen ||
    privacyOpen ||
    insightsOpen ||
    infoTab !== null ||
    shareModal.open ||
    zipDrawerOpen ||
    quickDropFiles.length > 0;

  useEffect(() => {
    if (!anyOverlayOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [anyOverlayOpen]);

  // Ensure absolute clean path (strip any stray hash/trailing slash) & record initial landing
  useEffect(() => {
    sanitizeLocationPath();
    trackLanding(window.location.pathname || '/');
  }, []);

  // Sync browser back/forward navigation strictly via HTML5 History popstate
  useEffect(() => {
    const syncRoute = () => {
      sanitizeLocationPath();
      const nextTool = readToolFromLocation();
      setActiveToolId(nextTool);
      if (!nextTool) {
        setActiveCategory(readCategoryFromLocation() ?? 'all');
      }
      setStagedFiles([]);
      setWorkspaceSessionKey((k) => k + 1);
    };
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  // Dynamic SEO title, description, OpenGraph & Schema.org WebApplication + BreadcrumbList JSON-LD
  useEffect(() => {
    const tool = activeToolId ? TOOL_MAP[activeToolId] : null;
    const categoryLabel = !tool && activeCategory !== 'all' ? getCategoryLabel(activeCategory) : null;

    const title = tool
      ? tool.seoTitle
      : categoryLabel
        ? `${categoryLabel} PDF Tools Free Online – Zero Uploads | PDFno`
        : 'PDFno — Free Online PDF & Image Tools (No Uploads, No Ads)';
    const description = tool
      ? tool.seoDescription
      : 'Merge, split, compress, edit, sign, redact, compare, OCR, and convert PDFs and images right in your browser. 100% free, zero uploads, no login, no ads.';

    const origin = window.location.origin;
    const canonicalUrl = tool
      ? getToolShareUrl(tool.id)
      : getAbsoluteUrl(getCategoryPath(activeCategory));
    const ogImageUrl = `${origin}/og-image.jpg`;

    document.title = title;
    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:url"]', canonicalUrl);
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:image"]', ogImageUrl);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', description);
    setMeta('meta[name="twitter:image"]', ogImageUrl);

    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonicalUrl;

    const jsonLd = document.getElementById('pdfno-jsonld');
    if (jsonLd) {
      const appSchema = {
        '@type': 'WebApplication',
        name: tool ? `PDFno — ${tool.title}` : 'PDFno',
        url: canonicalUrl,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'All',
        isAccessibleForFree: true,
        description,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      };

      const breadcrumbItems: Array<Record<string, unknown>> = [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'PDFno',
          item: getAbsoluteUrl(getHomePath()),
        },
      ];

      if (tool) {
        if (tool.category !== 'automate') {
          breadcrumbItems.push({
            '@type': 'ListItem',
            position: 2,
            name: getCategoryLabel(tool.category),
            item: getAbsoluteUrl(getCategoryPath(tool.category)),
          });
          breadcrumbItems.push({
            '@type': 'ListItem',
            position: 3,
            name: tool.title,
            item: canonicalUrl,
          });
        } else {
          breadcrumbItems.push({
            '@type': 'ListItem',
            position: 2,
            name: tool.title,
            item: canonicalUrl,
          });
        }
      } else if (categoryLabel) {
        breadcrumbItems.push({
          '@type': 'ListItem',
          position: 2,
          name: categoryLabel,
          item: canonicalUrl,
        });
      }

      const breadcrumbSchema = {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      };

      const faqSchema = {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Does PDFno upload my files to a server?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'No. Every PDF and image tool runs strictly in your browser memory using client-side WebAssembly and Web Workers with 0 bytes uploaded.',
            },
          },
          {
            '@type': 'Question',
            name: 'Is PDFno really free forever without watermarks or accounts?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Yes. Because processing runs on your device, there are no server costs, no hourly caps, no accounts, and no watermarks.',
            },
          },
          {
            '@type': 'Question',
            name: 'Does Redact PDF permanently remove hidden text?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Yes. True Redact flattens and rasterizes redacted pages before export so underlying sensitive text cannot be copied or recovered.',
            },
          },
        ],
      };

      jsonLd.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': tool
          ? [appSchema, breadcrumbSchema]
          : [appSchema, breadcrumbSchema, faqSchema],
      });
    }
  }, [activeToolId, activeCategory]);

  // Record every visited tool into local Recent strip + lightweight opt-in analytics
  useEffect(() => {
    if (!activeToolId) return;
    trackToolOpen(activeToolId);
    setRecentTools((prev) => {
      const next = [activeToolId, ...prev.filter((x) => x !== activeToolId)].slice(0, 5);
      try {
        localStorage.setItem(RECENT_TOOLS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, [activeToolId]);

  const openTool = useCallback((id: ToolId, files: LoadedFile[] = [], query?: string) => {
    setStagedFiles(files);
    setActiveToolId(id);
    setWorkspaceSessionKey((k) => k + 1);
    pushCleanPath(getToolPath(id, query));
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const goHome = useCallback(() => {
    setActiveToolId(null);
    setActiveCategory('all');
    setStagedFiles([]);
    pushCleanPath(getHomePath());
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const selectCategory = useCallback(
    (category: 'all' | ToolCategory) => {
      if (category === 'automate') {
        openTool('batch-pipeline');
        return;
      }
      setActiveToolId(null);
      setActiveCategory(category);
      setStagedFiles([]);
      pushCleanPath(getCategoryPath(category));
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [openTool]
  );

  const handleHandoffPdf = useCallback(
    (targetTool: ToolId, file: LoadedFile) => {
      openTool(targetTool, [file]);
    },
    [openTool]
  );

  // Global in-memory tool handoff event (used by Encrypted PDF notice -> Unlock PDF)
  useEffect(() => {
    const onHandoffEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ toolId?: ToolId; files?: LoadedFile[] }>).detail;
      if (detail?.toolId && detail.toolId in TOOL_MAP) {
        openTool(detail.toolId, detail.files || []);
      }
    };
    window.addEventListener('pdfno:handoff', onHandoffEvent);
    return () => window.removeEventListener('pdfno:handoff', onHandoffEvent);
  }, [openTool]);

  // Global Share Sheet event (dispatched from ResultView)
  useEffect(() => {
    const onOpenShareEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      setShareModal({ open: true, message: detail?.message });
    };
    window.addEventListener('pdfno:open-share', onOpenShareEvent);
    return () => window.removeEventListener('pdfno:open-share', onOpenShareEvent);
  }, []);

  const handleHomeDrop = useCallback(async (rawFiles: File[]) => {
    setDropError(null);
    const loaded: LoadedFile[] = [];
    const errors: string[] = [];
    for (const f of rawFiles) {
      try {
        loaded.push(await fileToLoadedFile(f));
      } catch (err: unknown) {
        errors.push((err as Error)?.message || `Could not read "${f.name}".`);
      }
    }
    if (errors.length > 0) {
      setDropError(errors[0]);
    }
    if (loaded.length > 0) {
      setQuickDropFiles(loaded);
    }
  }, []);

  const clearRecentTools = useCallback(() => {
    setRecentTools([]);
    try {
      localStorage.removeItem(RECENT_TOOLS_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Global Keyboard Shortcuts: Cmd/Ctrl+K, /, ?, G-chords, Cmd/Ctrl+Enter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();

      // Cmd/Ctrl + K: toggle Command Palette from anywhere
      if ((e.metaKey || e.ctrlKey) && key === 'k') {
        e.preventDefault();
        clearGChord();
        setShortcutsOpen(false);
        setPrivacyOpen(false);
        setInfoTab(null);
        setCommandOpen((o) => !o);
        return;
      }

      // Cmd/Ctrl + Enter: trigger active workspace's PrimaryActionButton when no modal is open
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        if (
          activeToolId &&
          !commandOpen &&
          !shortcutsOpen &&
          !privacyOpen &&
          !infoTab &&
          !zipDrawerOpen &&
          quickDropFiles.length === 0
        ) {
          const btn = document.querySelector<HTMLButtonElement>(
            'button[data-pdfno-primary-action="true"]:not(:disabled)'
          );
          if (btn) {
            e.preventDefault();
            btn.click();
          }
        }
        return;
      }

      // Never intercept single-key shortcuts while typing inside inputs, textareas, or selects
      if (isEditableTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Esc cancels an armed G-chord immediately
      if (e.key === 'Escape' && gChordActive) {
        clearGChord();
        return;
      }

      // '?' opens/closes Keyboard Shortcuts cheat sheet
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        clearGChord();
        setCommandOpen(false);
        setPrivacyOpen(false);
        setInfoTab(null);
        setZipDrawerOpen(false);
        setShortcutsOpen((o) => !o);
        return;
      }

      // '/' opens Command Palette when no modal is open
      if (e.key === '/' && !commandOpen && !shortcutsOpen && !privacyOpen && !infoTab && !zipDrawerOpen) {
        e.preventDefault();
        clearGChord();
        setCommandOpen(true);
        return;
      }

      // If another modal is open, don't process G-chords
      if (commandOpen || shortcutsOpen || privacyOpen || infoTab || zipDrawerOpen || quickDropFiles.length > 0) return;

      // Second key of an armed G-chord
      if (gChordActive) {
        e.preventDefault();
        clearGChord();
        if (key === 'h') {
          goHome();
          return;
        }
        if (key === 'z') {
          setZipDrawerOpen(true);
          return;
        }
        const match = TOOL_CHORD_SHORTCUTS.find((s) => s.key === key);
        if (match) {
          openTool(match.toolId);
        }
        return;
      }

      // Arm 'G' chord for 2 seconds
      if (key === 'g') {
        e.preventDefault();
        setGChordActive(true);
        if (gChordTimerRef.current !== null) {
          window.clearTimeout(gChordTimerRef.current);
        }
        gChordTimerRef.current = window.setTimeout(() => {
          setGChordActive(false);
          gChordTimerRef.current = null;
        }, 2000);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeToolId,
    clearGChord,
    commandOpen,
    gChordActive,
    goHome,
    infoTab,
    openTool,
    privacyOpen,
    quickDropFiles.length,
    setZipDrawerOpen,
    shortcutsOpen,
    zipDrawerOpen,
  ]);

  // Global Clipboard Paste (Ctrl/Cmd+V) on HomeHub: paste a screenshot or copied PDF/image to launch immediately
  useEffect(() => {
    if (activeToolId !== null) return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.files;
      if (items && items.length > 0) {
        e.preventDefault();
        handleHomeDrop(Array.from(items));
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeToolId, handleHomeDrop]);

  const activeTool = activeToolId ? TOOL_MAP[activeToolId] : null;

  const renderWorkspace = () => {
    if (!activeTool) return null;
    const key = `${activeTool.id}_${workspaceSessionKey}`;

    if (
      activeTool.id === 'merge-pdf' ||
      activeTool.id === 'organize-pdf' ||
      activeTool.id === 'split-pdf' ||
      activeTool.id === 'extract-pages' ||
      activeTool.id === 'remove-pages' ||
      activeTool.id === 'rotate-pdf' ||
      activeTool.id === 'crop-pdf'
    ) {
      return (
        <LazyOrganizeWorkspace
          key={key}
          tool={activeTool}
          initialFiles={stagedFiles}
          onHandoffPdf={handleHandoffPdf}
        />
      );
    }

    if (activeTool.id === 'fill-forms') {
      return (
        <LazyFormFillerWorkspace
          key={key}
          tool={activeTool}
          initialFiles={stagedFiles}
          onHandoffPdf={handleHandoffPdf}
        />
      );
    }

    if (
      activeTool.id === 'edit-pdf' ||
      activeTool.id === 'sign-pdf' ||
      activeTool.id === 'redact-pdf'
    ) {
      return (
        <LazyEditorRedactWorkspace
          key={key}
          tool={activeTool}
          initialFiles={stagedFiles}
          onHandoffPdf={handleHandoffPdf}
        />
      );
    }

    if (activeTool.id === 'compare-pdf' || activeTool.id === 'scrub-metadata') {
      return (
        <LazyDiffAndScrubWorkspace
          key={key}
          tool={activeTool}
          initialFiles={stagedFiles}
          onHandoffPdf={handleHandoffPdf}
        />
      );
    }

    if (activeTool.category === 'image-studio') {
      return <LazyImageStudioWorkspace key={key} tool={activeTool} initialFiles={stagedFiles} />;
    }

    if (activeTool.id === 'batch-pipeline') {
      return (
        <LazyPipelineWorkspace
          key={key}
          tool={activeTool}
          initialFiles={stagedFiles}
          onHandoffPdf={handleHandoffPdf}
        />
      );
    }

    return (
      <LazyOptimizePrintConvertWorkspace
        key={key}
        tool={activeTool}
        initialFiles={stagedFiles}
        onHandoffPdf={handleHandoffPdf}
      />
    );
  };

  return (
    <div
      className={`flex min-h-[100dvh] flex-col text-[#181920] transition-colors duration-200 ${
        activeTool ? 'bg-[#F6F7FA]' : 'bg-white'
      }`}
    >
      <Header
        activeTool={activeToolId}
        onGoHome={goHome}
        onSelectTool={(id) => openTool(id)}
        onPrefetchTool={prefetchWorkspaceForTool}
        onOpenSearch={() => setCommandOpen(true)}
      />

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {dropError && (
          <div
            role="alert"
            data-testid="home-drop-error"
            className="mx-auto mt-4 flex max-w-3xl items-start justify-between gap-3 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] px-4 py-3 text-xs leading-relaxed text-[#7F1D1D] shadow-xs"
          >
            <span>{dropError}</span>
            <button
              type="button"
              onClick={() => setDropError(null)}
              aria-label="Dismiss error"
              className="shrink-0 rounded-md px-1.5 py-0.5 font-semibold text-[#991B1B] hover:bg-[#FFE4E4]"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTool ? (
          <>
            <WorkspaceBreadcrumb
              key={`bc_${activeTool.id}`}
              tool={activeTool}
              onGoHome={goHome}
              onSelectCategory={selectCategory}
            />
            <div
              key={`ws_${activeTool.id}_${workspaceSessionKey}`}
              className="animate-pdfno-view-in"
            >
              <WorkspaceErrorBoundary
                onReset={() => {
                  setStagedFiles([]);
                  setWorkspaceSessionKey((k) => k + 1);
                }}
              >
                <Suspense
                  fallback={
                    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
                      <div className="rounded-2xl border border-[#ECEEF2] bg-white p-8 shadow-xs">
                        <div className="h-5 w-44 animate-pulse rounded bg-[#ECEEF2]" />
                        <div className="mt-3 h-3.5 w-80 max-w-full animate-pulse rounded bg-[#F1F3F7]" />
                        <div className="mt-8 h-44 w-full animate-pulse rounded-xl border border-dashed border-[#E2E5EC] bg-[#FAFBFD]" />
                      </div>
                    </div>
                  }
                >
                  {renderWorkspace()}
                </Suspense>
              </WorkspaceErrorBoundary>
            </div>
          </>
        ) : (
          <div key="home_hub" className="animate-pdfno-view-in">
            <HomeHub
              recentTools={recentTools}
              activeCategory={activeCategory}
              onSelectCategory={selectCategory}
              onSelectTool={(id) => openTool(id)}
              onPrefetchTool={prefetchWorkspaceForTool}
              onDropFilesForQuickLaunch={handleHomeDrop}
              onOpenShortcuts={() => setShortcutsOpen(true)}
              onOpenPrivacyProof={() => setPrivacyOpen(true)}
            />
          </div>
        )}
      </main>

      <Footer
        variant={activeTool ? 'compact' : 'full'}
        activeToolId={activeToolId}
        hasRecentTools={recentTools.length > 0}
        onGoHome={goHome}
        onSelectTool={(id) => openTool(id)}
        onPrefetchTool={prefetchWorkspaceForTool}
        onOpenSearch={() => setCommandOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenPrivacyProof={() => setPrivacyOpen(true)}
        onOpenInfoTab={(nextTab) => setInfoTab(nextTab)}
        onOpenShare={() => setShareModal({ open: true })}
        onOpenInsights={() => setInsightsOpen(true)}
        onClearRecent={clearRecentTools}
      />

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onSelectTool={(id) => openTool(id)}
        onPrefetchTool={prefetchWorkspaceForTool}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        onSelectTool={(id) => openTool(id)}
        onGoHome={goHome}
        onOpenSearch={() => setCommandOpen(true)}
        onOpenZipTray={() => setZipDrawerOpen(true)}
      />

      <PrivacyProofModal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
      />

      <InfoCenterModal
        tab={infoTab}
        activeToolId={activeToolId}
        onChangeTab={(nextTab) => setInfoTab(nextTab)}
        onClose={() => setInfoTab(null)}
        onOpenPrivacyProof={() => setPrivacyOpen(true)}
      />

      <ShareSheetModal
        open={shareModal.open}
        toolId={activeToolId}
        customMessage={shareModal.message}
        onClose={() => setShareModal({ open: false })}
      />

      {insightsOpen && (
        <Suspense fallback={null}>
          <LazyAnalyticsModal open={insightsOpen} onClose={() => setInsightsOpen(false)} />
        </Suspense>
      )}

      <CookieConsentBanner onOpenInsights={() => setInsightsOpen(true)} />

      <ChordHintToast
        visible={gChordActive}
        onGoHome={goHome}
        onSelectTool={(id) => openTool(id)}
        onDismiss={clearGChord}
      />

      <QuickDropLaunchModal
        files={quickDropFiles}
        onClose={() => setQuickDropFiles([])}
        onLaunch={(tid, files) => {
          setQuickDropFiles([]);
          openTool(tid, files);
        }}
      />

      <BatchExportTray />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ExportTrayProvider>
      <AppShell />
    </ExportTrayProvider>
  );
}

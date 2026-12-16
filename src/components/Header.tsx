import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  Menu,
  Search,
  X,
} from 'lucide-react';
import { isMacPlatform } from '../data/shortcuts';
import { TOOL_MAP } from '../data/tools';
import { getHomePath, getToolPath } from '../engines/router';
import { usePWAInstall } from '../hooks/usePWA';
import { ToolId } from '../types/pdfno';
import { PdfnoBrandMark, ToolIcon } from './ToolIcon';

interface HeaderProps {
  activeTool: ToolId | null;
  onGoHome: () => void;
  onSelectTool: (id: ToolId) => void;
  onPrefetchTool?: (id: ToolId) => void;
  onOpenSearch: () => void;
}

type MenuKey = 'organize' | 'convert' | 'optimize' | 'images' | 'all';

interface DropdownColumn {
  heading: string;
  tools: ToolId[];
}

const NAV_MENUS: Array<{
  key: MenuKey;
  label: string;
  widthClass: string;
  columns: DropdownColumn[];
  footerTip?: { label: string; toolId: ToolId };
}> = [
  {
    key: 'organize',
    label: 'Organize & Fill',
    widthClass: 'w-[560px]',
    columns: [
      {
        heading: 'Pages & Structure',
        tools: ['merge-pdf', 'organize-pdf', 'split-pdf', 'extract-pages', 'remove-pages', 'rotate-pdf', 'crop-pdf'],
      },
      {
        heading: 'Forms, Edit & Diff',
        tools: ['fill-forms', 'edit-pdf', 'sign-pdf', 'page-numbers', 'compare-pdf'],
      },
    ],
    footerTip: { label: 'Fill AcroForms & flat PDFs with your private browser vault', toolId: 'fill-forms' },
  },
  {
    key: 'convert',
    label: 'Convert & OCR',
    widthClass: 'w-[540px]',
    columns: [
      {
        heading: 'Convert to PDF',
        tools: ['jpg-to-pdf', 'scan-to-pdf', 'html-md-to-pdf', 'csv-to-pdf'],
      },
      {
        heading: 'Convert from PDF & OCR',
        tools: ['ocr-pdf', 'pdf-to-word', 'pdf-to-csv', 'pdf-to-jpg', 'pdf-to-png', 'extract-images', 'pdf-to-text'],
      },
    ],
    footerTip: { label: 'Make scanned PDFs Ctrl+F searchable offline', toolId: 'ocr-pdf' },
  },
  {
    key: 'optimize',
    label: 'Privacy & Print',
    widthClass: 'w-[540px]',
    columns: [
      {
        heading: 'Shrink & Print',
        tools: ['compress-pdf', 'invert-grayscale', 'nup-handout', 'flatten-repair'],
      },
      {
        heading: 'Protect, Unlock & Audit',
        tools: ['protect-pdf', 'unlock-pdf', 'redact-pdf', 'scrub-metadata', 'watermark-pdf'],
      },
    ],
    footerTip: { label: 'Hit exact KB or MB upload portal caps automatically', toolId: 'compress-pdf' },
  },
  {
    key: 'images',
    label: 'Image Studio',
    widthClass: 'w-[340px]',
    columns: [
      {
        heading: 'Local Image Tools',
        tools: ['compress-image', 'resize-image', 'convert-image', 'remove-bg', 'exif-scrubber'],
      },
    ],
  },
  {
    key: 'all',
    label: 'All Tools',
    widthClass: 'w-[760px]',
    columns: [
      {
        heading: 'Signature Exclusives',
        tools: ['compress-pdf', 'redact-pdf', 'protect-pdf', 'fill-forms', 'ocr-pdf', 'unlock-pdf', 'batch-pipeline'],
      },
      {
        heading: 'Organize & Convert',
        tools: ['merge-pdf', 'organize-pdf', 'split-pdf', 'edit-pdf', 'sign-pdf', 'compare-pdf', 'pdf-to-word'],
      },
      {
        heading: 'Print & Image Studio',
        tools: ['invert-grayscale', 'nup-handout', 'scrub-metadata', 'scan-to-pdf', 'remove-bg', 'exif-scrubber'],
      },
    ],
    footerTip: { label: 'Chain tools and share a 1-click workflow link', toolId: 'batch-pipeline' },
  },
];

const MENU_INDEX: Record<MenuKey, number> = {
  organize: 0,
  convert: 1,
  optimize: 2,
  images: 3,
  all: 4,
};

/**
 * Crisp 3-Zone Top Bar matching PurePDF clarity + official PDFno crimson squircle branding,
 * enhanced with GPU-composited sliding indicator, directional menu swaps, and smooth exits.
 */
export const Header: React.FC<HeaderProps> = ({
  activeTool,
  onGoHome,
  onSelectTool,
  onPrefetchTool,
  onOpenSearch,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const modKey = isMacPlatform() ? '⌘K' : 'Ctrl+K';

  // Open + exiting state so mega-menu animates out smoothly on GPU before unmounting
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const [renderedMenu, setRenderedMenu] = useState<MenuKey | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [slideDir, setSlideDir] = useState<number>(0);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);
  const openedAtRef = useRef<number>(0);
  const navContainerRef = useRef<HTMLDivElement>(null);
  const navBarRef = useRef<HTMLElement>(null);
  const triggerRefs = useRef<Partial<Record<MenuKey, HTMLButtonElement | null>>>({});

  // GPU-composited sliding underline geometry (uses transform: translate3d + scaleX only)
  const [indicator, setIndicator] = useState<{ x: number; width: number; visible: boolean }>({
    x: 0,
    width: 0,
    visible: false,
  });

  const activeToolMenuKey: MenuKey | null =
    activeTool !== null
      ? NAV_MENUS.find((m) => m.key !== 'all' && m.columns.some((c) => c.tools.includes(activeTool)))
          ?.key ?? null
      : null;

  const highlightedMenuKey = openMenu ?? activeToolMenuKey;

  const updateIndicator = useCallback(() => {
    const navEl = navBarRef.current;
    if (!navEl || !highlightedMenuKey) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const btn = triggerRefs.current[highlightedMenuKey];
    if (!btn) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const navRect = navEl.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    setIndicator({
      x: Math.round(btnRect.left - navRect.left),
      width: Math.round(btnRect.width),
      visible: btnRect.width > 0,
    });
  }, [highlightedMenuKey]);

  useLayoutEffect(() => {
    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [updateIndicator]);

  const cancelTimers = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
  };

  const openMenuWithDirection = useCallback(
    (nextKey: MenuKey) => {
      cancelTimers();
      setIsClosing(false);
      if (renderedMenu && renderedMenu !== nextKey) {
        const delta = MENU_INDEX[nextKey] - MENU_INDEX[renderedMenu];
        setSlideDir(delta > 0 ? 1 : -1);
      } else {
        setSlideDir(0);
      }
      if (openMenu !== nextKey) {
        openedAtRef.current = Date.now();
      }
      setOpenMenu(nextKey);
      setRenderedMenu(nextKey);
    },
    [openMenu, renderedMenu]
  );

  const closeMenuSmoothly = useCallback(() => {
    cancelTimers();
    setOpenMenu(null);
    if (renderedMenu) {
      setIsClosing(true);
      unmountTimerRef.current = window.setTimeout(() => {
        setRenderedMenu(null);
        setIsClosing(false);
        setSlideDir(0);
      }, 135);
    }
  }, [renderedMenu]);

  const scheduleClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeMenuSmoothly();
    }, 125);
  }, [closeMenuSmoothly]);

  useEffect(() => {
    cancelTimers();
    setOpenMenu(null);
    setRenderedMenu(null);
    setIsClosing(false);
    setMobileMenuOpen(false);
  }, [activeTool]);

  // Lock background page scroll while mobile navigation drawer or iOS guide is open
  useEffect(() => {
    if (!mobileMenuOpen && !showIOSGuide) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen, showIOSGuide]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMenuSmoothly();
        setMobileMenuOpen(false);
        setShowIOSGuide(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (navContainerRef.current && !navContainerRef.current.contains(e.target as Node)) {
        closeMenuSmoothly();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      cancelTimers();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [closeMenuSmoothly]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = NAV_MENUS[(idx + 1) % NAV_MENUS.length];
      openMenuWithDirection(next.key);
      triggerRefs.current[next.key]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = NAV_MENUS[(idx - 1 + NAV_MENUS.length) % NAV_MENUS.length];
      openMenuWithDirection(prev.key);
      triggerRefs.current[prev.key]?.focus();
    }
  };

  const handlePickTool = (id: ToolId) => {
    cancelTimers();
    setOpenMenu(null);
    setRenderedMenu(null);
    setIsClosing(false);
    setMobileMenuOpen(false);
    onSelectTool(id);
  };

  const activeMenuConfig = NAV_MENUS.find((m) => m.key === renderedMenu) || null;

  return (
    <>
      <header className="sticky top-0 z-40 transform-gpu border-b border-[#ECEEF2] bg-white/95 backdrop-blur-md">
        <div
          ref={navContainerRef}
          className="relative mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-3 px-4 sm:h-16 sm:gap-6 sm:px-6 lg:px-8"
        >
          {/* Zone 1: Official PDFno Branding (exact crimson mark + crimson PDFno wordmark) */}
          <a
            href={getHomePath()}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                closeMenuSmoothly();
                setMobileMenuOpen(false);
                onGoHome();
              }
            }}
            className="pdfno-press group flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md py-1 text-left transition-opacity duration-150 hover:opacity-90"
            aria-label="PDFno Home"
          >
            <PdfnoBrandMark className="h-7 w-7 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04] sm:h-8 sm:w-8" />
            <span className="font-display text-[20px] font-extrabold tracking-[-0.03em] text-[#E5322D] sm:text-[22px]">
              PDFno
            </span>
          </a>

          {/* Zone 2: Clean Single-Line Dropdown Navigation with GPU-Sliding Indicator */}
          <nav
            ref={navBarRef}
            aria-label="Primary tools"
            className="relative hidden h-full items-center gap-6 lg:flex"
          >
            {NAV_MENUS.map((menu, idx) => {
              const isOpen = openMenu === menu.key;
              const containsActiveTool = activeToolMenuKey === menu.key;

              return (
                <div
                  key={menu.key}
                  className="relative flex h-full items-center"
                  onMouseEnter={() => openMenuWithDirection(menu.key)}
                  onMouseLeave={scheduleClose}
                >
                  <button
                    ref={(el) => {
                      triggerRefs.current[menu.key] = el;
                    }}
                    type="button"
                    aria-expanded={isOpen}
                    aria-haspopup="menu"
                    onKeyDown={(e) => handleTriggerKeyDown(e, idx)}
                    onClick={() => {
                      if (isOpen && Date.now() - openedAtRef.current < 260) return;
                      if (isOpen) {
                        closeMenuSmoothly();
                      } else {
                        openMenuWithDirection(menu.key);
                      }
                    }}
                    className={`relative inline-flex h-full shrink-0 items-center gap-1 whitespace-nowrap text-[13.5px] font-semibold transition-colors duration-150 ${
                      isOpen || containsActiveTool
                        ? 'text-[#E5322D]'
                        : 'text-[#373A46] hover:text-[#181920]'
                    }`}
                  >
                    <span>{menu.label}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 will-change-transform transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        isOpen ? 'rotate-180 text-[#E5322D]' : 'text-[#9499A8]'
                      }`}
                    />
                  </button>
                </div>
              );
            })}

            {/* Hardware-Accelerated Gliding Active Hairline (transform only: translate3d + scaleX) */}
            <span
              aria-hidden="true"
              className="pdfno-glide-bar pointer-events-none absolute bottom-0 left-0 h-[2px] w-px rounded-full bg-[#E5322D]"
              style={{
                opacity: indicator.visible ? 1 : 0,
                transform: `translate3d(${indicator.x}px, 0, 0) scaleX(${Math.max(1, indicator.width)})`,
              }}
            />
          </nav>

          {/* Hardware-Accelerated Mega-Menu Dropdown with Directional Swap & Smooth Exit */}
          {activeMenuConfig && (
            <div
              role="menu"
              onMouseEnter={cancelTimers}
              onMouseLeave={scheduleClose}
              className={`absolute left-1/2 top-[calc(100%+1px)] z-50 -translate-x-1/2 max-w-[calc(100vw-32px)] ${activeMenuConfig.widthClass}`}
            >
              <div
                className={`overflow-hidden rounded-xl border border-[#E5E8EF] bg-white shadow-[0_24px_54px_-16px_rgba(24,25,32,0.16)] ${
                  isClosing ? 'animate-pdfno-dropdown-exit' : 'animate-pdfno-dropdown'
                }`}
              >
                <div
                  key={activeMenuConfig.key}
                  className={slideDir !== 0 ? 'animate-pdfno-menu-swap' : undefined}
                  style={
                    slideDir !== 0
                      ? ({ '--pdfno-slide-x': `${slideDir * 14}px` } as React.CSSProperties)
                      : undefined
                  }
                >
                  <div
                    className={`grid divide-x divide-[#F1F3F7] ${
                      activeMenuConfig.columns.length === 3
                        ? 'grid-cols-3'
                        : activeMenuConfig.columns.length === 2
                          ? 'grid-cols-2'
                          : 'grid-cols-1'
                    }`}
                  >
                    {activeMenuConfig.columns.map((col, colIdx) => (
                      <div key={col.heading} className="p-4">
                        <div className="mb-2.5 px-2 text-[12px] font-bold text-[#666B7A]">
                          {col.heading}
                        </div>
                        <ul className="space-y-0.5">
                          {col.tools.map((tid, itemIdx) => {
                            const tool = TOOL_MAP[tid];
                            if (!tool) return null;
                            const isActive = activeTool === tid;
                            const stagger = Math.min(7, colIdx + itemIdx);
                            return (
                              <li
                                key={tid}
                                className="animate-pdfno-menu-item"
                                style={{ '--stagger': stagger } as React.CSSProperties}
                              >
                                <a
                                  href={getToolPath(tid)}
                                  role="menuitem"
                                  aria-current={isActive ? 'page' : undefined}
                                  onClick={(e) => {
                                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                      e.preventDefault();
                                      handlePickTool(tid);
                                    }
                                  }}
                                  onMouseEnter={() => onPrefetchTool?.(tid)}
                                  onFocus={() => onPrefetchTool?.(tid)}
                                  className={`group flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:translate-x-[2px] active:scale-[0.99] ${
                                    isActive
                                      ? 'bg-[#FFF1F1] text-[#E5322D]'
                                      : 'hover:bg-[#F6F7FA]'
                                  }`}
                                >
                                  <ToolIcon name={tool.iconName} bg={tool.iconBg} size="sm" />
                                  <div className="min-w-0 flex-1">
                                    <div
                                      className={`truncate font-display text-[13px] font-bold transition-colors duration-150 ${
                                        isActive
                                          ? 'text-[#E5322D]'
                                          : 'text-[#181920] group-hover:text-[#E5322D]'
                                      }`}
                                    >
                                      {tool.title}
                                    </div>
                                    <div className="truncate text-[11.5px] text-[#666B7A]">
                                      {tool.shortDesc}
                                    </div>
                                  </div>
                                  <ChevronRight
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5 shrink-0 text-[#E5322D] opacity-0 -translate-x-1 transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0 group-hover:opacity-100"
                                  />
                                </a>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>

                  {activeMenuConfig.footerTip && (
                    <div className="flex items-center justify-between border-t border-[#ECEEF2] bg-[#F8F9FB] px-5 py-3">
                      <span className="text-xs text-[#666B7A]">
                        {activeMenuConfig.footerTip.label}
                      </span>
                      <a
                        href={getToolPath(activeMenuConfig.footerTip.toolId)}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                            e.preventDefault();
                            handlePickTool(activeMenuConfig.footerTip!.toolId);
                          }
                        }}
                        onMouseEnter={() => onPrefetchTool?.(activeMenuConfig.footerTip!.toolId)}
                        className="group inline-flex shrink-0 items-center gap-1 font-display text-xs font-bold text-[#E5322D] transition-colors duration-150 hover:text-[#CC2621]"
                      >
                        <span>Open tool</span>
                        <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-1" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Zone 3: Crisp Aligned Search Trigger + Offline Install CTA + Mobile Menu */}
          <div className="flex shrink-0 items-center gap-2">
            {(() => {
              const showInstallCta = !isInstalled && (isInstallable || isIOS);
              return (
                <>
                  <button
                    type="button"
                    data-testid="header-search-btn"
                    onClick={onOpenSearch}
                    aria-label="Search PDF tools"
                    className={`pdfno-press inline-flex h-10 w-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-[#E5E8EF] bg-[#F6F7FA] text-[13px] font-medium text-[#4A4E5A] transition-colors duration-150 hover:border-[#CFD4DF] hover:bg-white hover:text-[#181920] sm:h-auto sm:w-auto sm:py-2 ${
                      showInstallCta ? 'md:gap-2 md:px-3.5' : 'sm:gap-2.5 sm:px-3.5'
                    }`}
                  >
                    <Search className="h-4 w-4 text-[#666B7A] sm:h-3.5 sm:w-3.5 sm:text-[#8A909E]" />
                    <span className={showInstallCta ? 'hidden md:inline' : 'hidden sm:inline'}>
                      Search PDF tools
                    </span>
                    <kbd
                      className={`rounded border border-[#E2E5EC] bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#666B7A] ${
                        showInstallCta ? 'hidden md:inline' : 'hidden sm:inline'
                      }`}
                    >
                      {modKey}
                    </kbd>
                  </button>

                  {!isInstalled && isInstallable ? (
                    <button
                      type="button"
                      onClick={install}
                      className="pdfno-press inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3 text-[12.5px] font-bold text-white transition-colors duration-150 hover:bg-[#CC2621] sm:h-auto sm:gap-2 sm:px-3.5 sm:py-2 sm:text-[13px]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden min-[400px]:inline">Install App</span>
                      <span className="min-[400px]:hidden">Install</span>
                    </button>
                  ) : !isInstalled && isIOS ? (
                    <button
                      type="button"
                      onClick={() => setShowIOSGuide(true)}
                      className="pdfno-press inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3 text-[12.5px] font-bold text-white transition-colors duration-150 hover:bg-[#CC2621] sm:h-auto sm:gap-2 sm:px-3.5 sm:py-2 sm:text-[13px]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden min-[400px]:inline">Install App</span>
                      <span className="min-[400px]:hidden">Install</span>
                    </button>
                  ) : null}
                </>
              );
            })()}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="pdfno-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E8EF] bg-white text-[#373A46] transition-colors hover:bg-[#F6F7FA] lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Responsive Mobile Drawer (Fixed Below Sticky Header — Zero Layout Push) */}
        {mobileMenuOpen && (
          <>
            <div
              aria-hidden="true"
              onClick={() => setMobileMenuOpen(false)}
              className="animate-pdfno-backdrop fixed inset-x-0 bottom-0 top-14 z-30 bg-[#181920]/35 backdrop-blur-[2px] sm:top-16 lg:hidden"
            />
            <div
              data-testid="mobile-nav-drawer"
              className="animate-pdfno-drawer pb-safe fixed inset-x-0 top-14 z-40 max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain border-t border-[#ECEEF2] bg-white px-4 pt-4 shadow-xl sm:top-16 sm:max-h-[calc(100dvh-4rem)] lg:hidden"
            >
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenSearch();
                }}
                className="pdfno-press mb-5 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-[#E5E8EF] bg-[#F6F7FA] px-3.5 py-2.5 text-left text-[13px] font-medium text-[#525665] transition-colors hover:border-[#CFD4DF] hover:bg-white hover:text-[#181920]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Search className="h-4 w-4 text-[#666B7A]" />
                  <span>Search all 38 PDF &amp; image tools...</span>
                </span>
                <kbd className="hidden rounded border border-[#E2E5EC] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#666B7A] sm:inline">
                  {modKey}
                </kbd>
              </button>

              <div className="space-y-5 pb-5">
                {NAV_MENUS.slice(0, 4).map((group) => {
                  const groupTools = group.columns.flatMap((c) => c.tools);
                  return (
                    <div key={group.key}>
                      <div className="mb-2 text-xs font-bold text-[#666B7A]">
                        {group.label}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {groupTools.map((tid, idx) => {
                          const t = TOOL_MAP[tid];
                          if (!t) return null;
                          const isOddTrailing =
                            groupTools.length % 2 === 1 && idx === groupTools.length - 1;
                          return (
                            <a
                              key={tid}
                              href={getToolPath(tid)}
                              aria-current={activeTool === tid ? 'page' : undefined}
                              onClick={(e) => {
                                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                                  e.preventDefault();
                                  handlePickTool(tid);
                                }
                              }}
                              className={`pdfno-press group flex min-h-[48px] items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                                isOddTrailing ? 'col-span-2' : ''
                              } ${
                                activeTool === tid
                                  ? 'border-[#E5322D]/25 bg-[#FFF1F1]'
                                  : 'border-[#F1F3F7] bg-[#FAFBFD] hover:border-[#E5E8EF] hover:bg-white'
                              }`}
                            >
                              <ToolIcon name={t.iconName} bg={t.iconBg} size="sm" />
                              <span
                                className={`line-clamp-2 font-display text-[12.5px] font-semibold leading-tight ${
                                  activeTool === tid
                                    ? 'text-[#E5322D]'
                                    : 'text-[#181920] group-hover:text-[#E5322D]'
                                }`}
                              >
                                {t.title}
                              </span>
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {/* Automate & Batch Workflows */}
                {TOOL_MAP['batch-pipeline'] && (
                  <div>
                    <div className="mb-2 text-xs font-bold text-[#666B7A]">
                      Automate &amp; Workflows
                    </div>
                    <a
                      href={getToolPath('batch-pipeline')}
                      aria-current={activeTool === 'batch-pipeline' ? 'page' : undefined}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          handlePickTool('batch-pipeline');
                        }
                      }}
                      className={`pdfno-press group flex min-h-[48px] w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                        activeTool === 'batch-pipeline'
                          ? 'border-[#E5322D]/25 bg-[#FFF1F1]'
                          : 'border-[#F1F3F7] bg-[#FAFBFD] hover:border-[#E5E8EF] hover:bg-white'
                      }`}
                    >
                      <ToolIcon
                        name={TOOL_MAP['batch-pipeline'].iconName}
                        bg={TOOL_MAP['batch-pipeline'].iconBg}
                        size="sm"
                      />
                      <span className="font-display text-[13px] font-semibold text-[#181920] group-hover:text-[#E5322D]">
                        {TOOL_MAP['batch-pipeline'].title}
                      </span>
                    </a>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </header>

      {/* iOS Safari Install Guide (Bottom Sheet on Mobile, Dialog on Desktop) */}
      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install PDFno on iOS"
          onClick={() => setShowIOSGuide(false)}
          className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-pdfno-sheet pb-safe w-full max-w-sm rounded-t-2xl border border-[#ECEEF2] bg-white p-5 pt-3 shadow-xl sm:rounded-2xl sm:p-6"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#181920]">
                Install PDFno on iOS
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-[#666B7A] hover:bg-[#F6F7FA] sm:h-8 sm:w-8"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#666B7A]">
              1. Tap the <strong className="text-[#181920]">Share</strong> icon in Safari&apos;s toolbar.
              <br />
              2. Scroll down and tap <strong className="text-[#181920]">Add to Home Screen</strong> to use PDFno offline.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="pdfno-press mt-5 min-h-[48px] w-full rounded-xl bg-[#E5322D] py-2.5 text-sm font-bold text-white hover:bg-[#CC2621] sm:min-h-0 sm:rounded-lg"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

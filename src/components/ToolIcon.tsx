import React from 'react';
import {
  AlignLeft,
  ArrowLeftRight,
  ClipboardPen,
  Columns2,
  Contrast,
  Crop,
  Eraser,
  EyeOff,
  FileCode2,
  FileImage,
  FileOutput,
  FileSignature,
  FileText,
  GitCompareArrows,
  Hash,
  Image,
  ImageDown,
  ImagePlus,
  Images,
  Layers,
  LayoutGrid,
  Lock,
  MapPinOff,
  Maximize2,
  Minimize2,
  PenTool,
  RotateCw,
  ScanLine,
  ScanText,
  Scissors,
  Sheet,
  ShieldCheck,
  Stamp,
  Table2,
  Trash2,
  Unlock,
  Workflow,
  Wrench,
} from 'lucide-react';

const ICON_REGISTRY: Record<string, React.ComponentType<{ className?: string }>> = {
  Layers,
  LayoutGrid,
  Scissors,
  PenTool,
  ClipboardPen,
  FileSignature,
  Hash,
  FileOutput,
  Trash2,
  RotateCw,
  Crop,
  GitCompareArrows,
  ImagePlus,
  ScanLine,
  FileCode2,
  Table2,
  Image,
  Images,
  FileImage,
  FileText,
  Sheet,
  AlignLeft,
  ScanText,
  Minimize2,
  Lock,
  Unlock,
  EyeOff,
  Stamp,
  ShieldCheck,
  Wrench,
  Columns2,
  Contrast,
  ImageDown,
  Maximize2,
  ArrowLeftRight,
  Eraser,
  MapPinOff,
  Workflow,
};

/**
 * Crisp Swiss-Grid Tool Icon:
 * Perfectly centered, color-coded rounded square with a subtle hairline inset ring
 * so every icon aligns cleanly with adjacent typography across cards, menus, and breadcrumbs.
 */
export const ToolIcon: React.FC<{
  name: string;
  bg?: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ name, bg = '#E5322D', size = 'md' }) => {
  const Icon = ICON_REGISTRY[name] || FileText;

  const tileDims =
    size === 'sm'
      ? 'h-7 w-7 rounded-[7px]'
      : size === 'lg'
        ? 'h-12 w-12 rounded-[13px]'
        : 'h-9 w-9 rounded-[9px]';

  const iconDims =
    size === 'sm'
      ? 'h-3.5 w-3.5 stroke-[2.2]'
      : size === 'lg'
        ? 'h-6 w-6 stroke-[2.1]'
        : 'h-[17px] w-[17px] stroke-[2.15]';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center text-white ring-1 ring-inset ring-black/[0.08] shadow-[0_1px_2px_rgba(24,25,32,0.12)] will-change-transform transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04] group-active:scale-95 ${tileDims}`}
      style={{ backgroundColor: bg }}
    >
      <Icon className={iconDims} />
    </span>
  );
};

/**
 * Official PDFno crimson squircle folded-page brand mark matching the user's branding sheet.
 */
export const PdfnoBrandMark: React.FC<{ className?: string }> = ({ className = 'h-8 w-8' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect x="2" y="2" width="60" height="60" rx="15" fill="#E5322D" />
    <path
      d="M21 15C18.7909 15 17 16.7909 17 19V45C17 47.2091 18.7909 49 21 49H43C45.2091 49 47 47.2091 47 45V26L36 15H21Z"
      fill="#FFFFFF"
    />
    <path d="M36 15V23C36 24.6569 37.3431 26 39 26H47L36 15Z" fill="#B91C1C" />
  </svg>
);

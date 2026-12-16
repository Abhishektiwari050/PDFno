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
 * PurePDF / iLovePDF Signature Duotone Layered-Sheet Tool Icon:
 * A soft pastel offset document back-sheet paired with a vivid rounded-square front tile
 * so users scan tool families (Organize = Crimson/Rose, Convert To = Emerald,
 * Convert From = Violet, OCR = Teal, Optimize/Security = Amber/Orange, Image = Coral) instantly.
 */
export const ToolIcon: React.FC<{
  name: string;
  bg?: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ name, bg = '#E5322D', size = 'md' }) => {
  const Icon = ICON_REGISTRY[name] || FileText;

  const wrapperDims =
    size === 'sm'
      ? 'h-8 w-8'
      : size === 'lg'
        ? 'h-14 w-14'
        : 'h-10 w-10';

  const backOffset =
    size === 'sm'
      ? 'h-[26px] w-[26px] rounded-[7px]'
      : size === 'lg'
        ? 'h-[46px] w-[46px] rounded-[13px]'
        : 'h-[33px] w-[33px] rounded-[9px]';

  const frontDims =
    size === 'sm'
      ? 'h-[26px] w-[26px] rounded-[7px]'
      : size === 'lg'
        ? 'h-[46px] w-[46px] rounded-[13px]'
        : 'h-[33px] w-[33px] rounded-[9px]';

  const iconDims =
    size === 'sm'
      ? 'h-3.5 w-3.5 stroke-[2.2]'
      : size === 'lg'
        ? 'h-6 w-6 stroke-[2.1]'
        : 'h-[17px] w-[17px] stroke-[2.15]';

  return (
    <span className={`relative inline-flex shrink-0 ${wrapperDims}`} aria-hidden="true">
      {/* Offset translucent back document sheet */}
      <span
        className={`absolute left-0 top-0 will-change-transform transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-x-[2px] group-hover:-translate-y-[2px] ${backOffset}`}
        style={{ backgroundColor: bg, opacity: 0.26 }}
      />
      {/* Vivid front document tile with crisp white symbol */}
      <span
        className={`absolute bottom-0 right-0 inline-flex items-center justify-center text-white shadow-[0_2px_6px_rgba(24,25,32,0.12)] will-change-transform transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-[1.5px] group-hover:translate-y-[1.5px] group-active:scale-95 ${frontDims}`}
        style={{ backgroundColor: bg }}
      >
        <Icon className={iconDims} />
      </span>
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

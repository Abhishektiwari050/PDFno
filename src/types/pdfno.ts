export type ToolCategory =
  | 'organize'
  | 'convert-to'
  | 'convert-from'
  | 'optimize-secure'
  | 'image-studio'
  | 'automate';

export type ToolId =
  // Organize & Edit
  | 'merge-pdf'
  | 'organize-pdf'
  | 'split-pdf'
  | 'extract-pages'
  | 'remove-pages'
  | 'rotate-pdf'
  | 'crop-pdf'
  | 'edit-pdf'
  | 'fill-forms'
  | 'sign-pdf'
  | 'page-numbers'
  | 'compare-pdf'
  // Convert to PDF
  | 'jpg-to-pdf'
  | 'scan-to-pdf'
  | 'html-md-to-pdf'
  | 'csv-to-pdf'
  // Convert from PDF & OCR
  | 'pdf-to-jpg'
  | 'pdf-to-png'
  | 'pdf-to-word'
  | 'pdf-to-csv'
  | 'pdf-to-text'
  | 'extract-images'
  | 'ocr-pdf'
  // Optimize, Secure & Print
  | 'compress-pdf'
  | 'protect-pdf'
  | 'unlock-pdf'
  | 'redact-pdf'
  | 'watermark-pdf'
  | 'scrub-metadata'
  | 'flatten-repair'
  | 'nup-handout'
  | 'invert-grayscale'
  // Image Studio
  | 'compress-image'
  | 'resize-image'
  | 'convert-image'
  | 'remove-bg'
  | 'exif-scrubber'
  // Automate
  | 'batch-pipeline';

export interface ToolDefinition {
  id: ToolId;
  title: string;
  shortDesc: string;
  longDesc: string;
  category: ToolCategory;
  mostUsed?: boolean;
  iconName: string;
  iconBg: string; // Hex color for rounded-square icon tile
  accept: string;
  multiple: boolean;
  inputKind: 'pdf' | 'image' | 'text' | 'mixed';
  seoTitle: string;
  seoDescription: string;
  keywords: string[];
}

export interface LoadedFile {
  id: string;
  name: string;
  kind: 'pdf' | 'image' | 'text';
  mimeType: string;
  sizeBytes: number;
  bytes: Uint8Array;
  pageCount?: number;
  isEncrypted?: boolean;
  width?: number;
  height?: number;
  loadedAt: number;
}

export interface PageDescriptor {
  id: string;
  sourceFileId: string;
  sourceFileName: string;
  sourcePageIndex: number; // 0-based; -1 for blank page
  rotation: 0 | 90 | 180 | 270;
  thumbnailUrl: string;
  selected: boolean;
  isBlank?: boolean;
  width?: number;
  height?: number;
}

export type AnnotationKind =
  | 'text'
  | 'highlight'
  | 'rect'
  | 'signature'
  | 'draw'
  | 'stamp'
  | 'redact';

export interface CanvasAnnotation {
  id: string;
  pageIndex: number; // 0-based
  kind: AnnotationKind;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  color: string;
  strokeWidth: number;
  text?: string;
  fontSize?: number;
  imageDataUrl?: string;
  points?: Array<{ x: number; y: number }>;
}

export interface PdfMetadataInfo {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  creationDate: string;
  modificationDate: string;
  pageCount: number;
  fileSizeBytes: number;
}

export interface DiffPageResult {
  pageNumber: number;
  leftUrl: string;
  rightUrl: string;
  diffUrl: string;
  changedPercent: number;
  leftText: string;
  rightText: string;
  addedLines: string[];
  removedLines: string[];
}

export interface ProcessingResult {
  id: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  originalSizeBytes: number;
  outputSizeBytes: number;
  summaryNote: string;
  outputKind: 'pdf' | 'image' | 'zip' | 'docx' | 'csv' | 'txt';
  extraText?: string;
  previewImageUrl?: string;
  durationMs?: number;
}

export type PipelineStepType =
  | 'merge'
  | 'rotate'
  | 'watermark'
  | 'page-numbers'
  | 'invert-grayscale'
  | 'nup-handout'
  | 'scrub-metadata'
  | 'compress';

export interface PipelineStep {
  id: string;
  type: PipelineStepType;
  enabled: boolean;
  config: Record<string, string | number | boolean>;
}

export interface PipelineRecipe {
  id: string;
  name: string;
  description: string;
  steps: PipelineStep[];
  createdAt: number;
}

export interface ProgressState {
  active: boolean;
  percent: number;
  label: string;
}

export type PiiCategory = 'email' | 'phone' | 'ssn' | 'account' | 'currency' | 'custom';

export interface PiiMatch {
  id: string;
  category: PiiCategory;
  label: string;
  text: string;
  pageIndex: number; // 0-based
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  selected: boolean;
}

export interface PdfFormFieldInfo {
  name: string;
  type: 'text' | 'checkbox' | 'dropdown' | 'radio';
  value: string | boolean;
  options?: string[];
  multiline?: boolean;
  readOnly?: boolean;
}

export interface AutofillVaultProfile {
  fullName: string;
  email: string;
  phone: string;
  address: string;
  cityStateZip: string;
  company: string;
  title: string;
  dateToday: string;
}

export interface ForensicLeakItem {
  field: string;
  value: string;
  severity: 'high' | 'medium' | 'info';
  explanation: string;
}


import {
  PDFArray,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFNumber,
  PDFRadioGroup,
  PDFRawStream,
  PDFTextField,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import {
  CanvasAnnotation,
  ForensicLeakItem,
  LoadedFile,
  PageDescriptor,
  PdfFormFieldInfo,
  PdfMetadataInfo,
  PipelineStep,
  ProcessingResult,
} from '../types/pdfno';
import { destroyPdfJsDocument, extractStructuredPdfText, getPdfJs, loadPdfJsDocument, renderPageToCanvas } from './pdfRender';
import {
  buildCleanOutputName,
  formatBytes,
  hexToRgbNormalized,
  isWinAnsiSafe,
  makeId,
  parsePageRange,
  renderUnicodeTextToPngBytes,
} from './pdfUtils';
import { isPdfWorkerSupported, runPdfWorkerJob } from './pdfWorkerClient';

async function loadPdfLibSafe(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes.slice(), { ignoreEncryption: false });
  } catch (err: unknown) {
    const msg = (err as Error)?.message || '';
    if (msg.toLowerCase().includes('encrypt')) {
      throw new Error('This PDF is password-encrypted. Please provide an unlocked PDF or use Flatten & Repair.');
    }
    throw new Error('This PDF has a damaged structure. Try running "Flatten & Repair" to visually rebuild a clean copy.');
  }
}

/**
 * 1. Merge multiple PDFs in order (runs off-main-thread in dedicated Web Worker for 60/120fps UI)
 */
export async function mergePdfs(
  files: LoadedFile[],
  onProgress?: (p: number, label: string) => void,
  signal?: AbortSignal
): Promise<ProcessingResult> {
  const totalInputBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);

  if (isPdfWorkerSupported()) {
    const workerFiles = files.map((f) => ({
      id: f.id,
      name: f.name,
      sizeBytes: f.sizeBytes,
      bytes: f.bytes.slice(),
    }));
    const transfer = workerFiles.map((f) => f.bytes.buffer);
    const { bytes: outBytes, meta } = await runPdfWorkerJob(
      { op: 'merge-pdfs', files: workerFiles },
      { onProgress, signal, transfer }
    );
    const totalPages = Number(meta.totalPages || 0);
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(files[0]?.name || 'PDFno', `merged_${files.length}files`, 'pdf'),
      mimeType: 'application/pdf',
      bytes: outBytes,
      originalSizeBytes: totalInputBytes,
      outputSizeBytes: outBytes.byteLength,
      summaryNote: `Combined ${files.length} PDFs into ${totalPages} pages`,
      outputKind: 'pdf',
    };
  }

  const outDoc = await PDFDocument.create();
  let totalPages = 0;

  for (let i = 0; i < files.length; i++) {
    if (signal?.aborted) throw new Error('Merge cancelled.');
    const file = files[i];
    onProgress?.(Math.round(((i + 0.5) / files.length) * 90), `Merging ${file.name}...`);
    const srcDoc = await loadPdfLibSafe(file.bytes);
    const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
    copied.forEach((p) => outDoc.addPage(p));
    totalPages += copied.length;
  }

  onProgress?.(96, 'Saving merged PDF...');
  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(files[0]?.name || 'PDFno', `merged_${files.length}files`, 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: totalInputBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Combined ${files.length} PDFs into ${totalPages} pages`,
    outputKind: 'pdf',
  };
}

/**
 * 2. Multi-PDF Page Mixer / Organize / Rotate / Extract / Remove (off-main-thread Web Worker)
 */
export async function assemblePagesFromDescriptors(
  files: LoadedFile[],
  descriptors: PageDescriptor[],
  outputName = 'PDFno_Organized.pdf',
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  if (descriptors.length === 0) {
    throw new Error('At least one page must remain in the document.');
  }
  const totalIn = files.reduce((s, f) => s + f.sizeBytes, 0);

  if (isPdfWorkerSupported()) {
    const neededFileIds = new Set(
      descriptors.filter((d) => !d.isBlank && d.sourcePageIndex >= 0).map((d) => d.sourceFileId)
    );
    const workerFiles = files
      .filter((f) => neededFileIds.has(f.id))
      .map((f) => ({
        id: f.id,
        name: f.name,
        sizeBytes: f.sizeBytes,
        bytes: f.bytes.slice(),
      }));
    const transfer = workerFiles.map((f) => f.bytes.buffer);
    const { bytes: outBytes } = await runPdfWorkerJob(
      {
        op: 'assemble-pages',
        files: workerFiles,
        descriptors: descriptors.map((d) => ({
          sourceFileId: d.sourceFileId,
          sourcePageIndex: d.sourcePageIndex,
          rotation: d.rotation,
          isBlank: d.isBlank,
        })),
      },
      { onProgress, transfer }
    );
    return {
      id: makeId('res'),
      fileName: outputName,
      mimeType: 'application/pdf',
      bytes: outBytes,
      originalSizeBytes: totalIn,
      outputSizeBytes: outBytes.byteLength,
      summaryNote: `Assembled ${descriptors.length} pages across ${files.length} source file${files.length > 1 ? 's' : ''}`,
      outputKind: 'pdf',
    };
  }

  const fileMap = new Map<string, LoadedFile>();
  files.forEach((f) => fileMap.set(f.id, f));

  const loadedDocs = new Map<string, PDFDocument>();
  const outDoc = await PDFDocument.create();

  for (let i = 0; i < descriptors.length; i++) {
    const desc = descriptors[i];
    onProgress?.(Math.round((i / descriptors.length) * 90), `Assembling page ${i + 1} of ${descriptors.length}`);
    if (desc.isBlank || desc.sourcePageIndex < 0) {
      outDoc.addPage([595.28, 841.89]); // Clean A4 blank sheet
      continue;
    }
    let srcDoc = loadedDocs.get(desc.sourceFileId);
    if (!srcDoc) {
      const f = fileMap.get(desc.sourceFileId);
      if (!f) continue;
      srcDoc = await loadPdfLibSafe(f.bytes);
      loadedDocs.set(desc.sourceFileId, srcDoc);
    }
    const [copied] = await outDoc.copyPages(srcDoc, [desc.sourcePageIndex]);
    if (desc.rotation !== 0) {
      const current = copied.getRotation().angle;
      copied.setRotation(degrees((current + desc.rotation) % 360));
    }
    outDoc.addPage(copied);
  }

  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: outputName,
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: totalIn,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Assembled ${descriptors.length} pages across ${files.length} source file${files.length > 1 ? 's' : ''}`,
    outputKind: 'pdf',
  };
}

/**
 * 3. Split PDF (by custom range, every N pages, or individual pages -> ZIP; off-main-thread Web Worker)
 */
export async function splitPdf(
  file: LoadedFile,
  mode: 'ranges' | 'interval' | 'single',
  options: { rangeText?: string; interval?: number },
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  if (isPdfWorkerSupported()) {
    const copyBytes = file.bytes.slice();
    const { bytes: outBytes, meta } = await runPdfWorkerJob(
      {
        op: 'split-pdf',
        file: { id: file.id, name: file.name, sizeBytes: file.sizeBytes, bytes: copyBytes },
        mode,
        rangeText: options.rangeText,
        interval: options.interval,
      },
      { onProgress, transfer: [copyBytes.buffer] }
    );
    if (meta.outputKind === 'pdf') {
      const count = Number(meta.count || 0);
      return {
        id: makeId('res'),
        fileName: buildCleanOutputName(file.name, 'split', 'pdf'),
        mimeType: 'application/pdf',
        bytes: outBytes,
        originalSizeBytes: file.sizeBytes,
        outputSizeBytes: outBytes.byteLength,
        summaryNote: `Extracted ${count} page${count > 1 ? 's' : ''} (${options.rangeText})`,
        outputKind: 'pdf',
      };
    }
    const totalPages = Number(meta.totalPages || 0);
    const parts = Number(meta.parts || 0);
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'split_files', 'zip'),
      mimeType: 'application/zip',
      bytes: outBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: outBytes.byteLength,
      summaryNote: `Split ${totalPages} pages into ${parts} separate PDF files (ZIP)`,
      outputKind: 'zip',
    };
  }

  const srcDoc = await loadPdfLibSafe(file.bytes);
  const total = srcDoc.getPageCount();

  if (mode === 'ranges') {
    const indices = parsePageRange(options.rangeText || `1-${total}`, total);
    if (indices.length === 0) {
      throw new Error(`No valid pages matched "${options.rangeText}". Try e.g. 1-3, 5.`);
    }
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, indices);
    copied.forEach((p) => outDoc.addPage(p));
    const outBytes = await outDoc.save({ useObjectStreams: true });
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'split', 'pdf'),
      mimeType: 'application/pdf',
      bytes: outBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: outBytes.byteLength,
      summaryNote: `Extracted ${indices.length} page${indices.length > 1 ? 's' : ''} (${options.rangeText})`,
      outputKind: 'pdf',
    };
  }

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const step = mode === 'single' ? 1 : Math.max(1, options.interval || 1);
  let partNum = 1;

  for (let start = 0; start < total; start += step) {
    const end = Math.min(total, start + step);
    const indices: number[] = [];
    for (let i = start; i < end; i++) indices.push(i);
    const partDoc = await PDFDocument.create();
    const copied = await partDoc.copyPages(srcDoc, indices);
    copied.forEach((p) => partDoc.addPage(p));
    const partBytes = await partDoc.save({ useObjectStreams: true });
    zip.file(buildCleanOutputName(file.name, `part_${String(partNum).padStart(2, '0')}`, 'pdf'), partBytes);
    partNum++;
    onProgress?.(Math.round((end / total) * 90), `Building split part ${partNum - 1}...`);
  }

  const zipBytes = await zip.generateAsync({ type: 'uint8array' });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'split_files', 'zip'),
    mimeType: 'application/zip',
    bytes: zipBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: zipBytes.byteLength,
    summaryNote: `Split ${total} pages into ${partNum - 1} separate PDF files (ZIP)`,
    outputKind: 'zip',
  };
}

/**
 * 4. Visual Crop PDF (normalized margins 0..0.45; off-main-thread Web Worker)
 */
export async function cropPdf(
  file: LoadedFile,
  margins: { top: number; right: number; bottom: number; left: number },
  applyTo: 'all' | 'current',
  currentPageIndex = 0
): Promise<ProcessingResult> {
  if (isPdfWorkerSupported()) {
    const copyBytes = file.bytes.slice();
    const { bytes: outBytes, meta } = await runPdfWorkerJob(
      {
        op: 'crop-pdf',
        file: { id: file.id, name: file.name, sizeBytes: file.sizeBytes, bytes: copyBytes },
        margins,
        applyTo,
        currentPageIndex,
      },
      { transfer: [copyBytes.buffer] }
    );
    const count = Number(meta.count || 1);
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'cropped', 'pdf'),
      mimeType: 'application/pdf',
      bytes: outBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: outBytes.byteLength,
      summaryNote: `Cropped ${count} page${count > 1 ? 's' : ''} cleanly`,
      outputKind: 'pdf',
    };
  }

  const doc = await loadPdfLibSafe(file.bytes);
  const pages = doc.getPages();
  const targetIndices = applyTo === 'all' ? pages.map((_, i) => i) : [Math.min(currentPageIndex, pages.length - 1)];

  for (const idx of targetIndices) {
    const page = pages[idx];
    const box = page.getCropBox();
    const newX = box.x + box.width * margins.left;
    const newY = box.y + box.height * margins.bottom;
    const newW = Math.max(36, box.width * (1 - margins.left - margins.right));
    const newH = Math.max(36, box.height * (1 - margins.top - margins.bottom));
    page.setCropBox(newX, newY, newW, newH);
    page.setMediaBox(newX, newY, newW, newH);
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'cropped', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Cropped ${targetIndices.length} page${targetIndices.length > 1 ? 's' : ''} cleanly`,
    outputKind: 'pdf',
  };
}

/**
 * 5. Live PDF Editor, Sign PDF & True Burn-In Redaction!
 * - Standard edits (text, highlight, rect, draw, signature, stamp) embed directly via pdf-lib (with Unicode PNG fallback).
 * - Any page containing 'redact' boxes is rasterized via PDF.js + Canvas with permanent opaque #000000 ink masks
 *   and rebuilt as a fresh image page so underlying text bytes are 100% destroyed!
 */
export async function applyAnnotationsAndRedactions(
  file: LoadedFile,
  annotations: CanvasAnnotation[],
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const srcDoc = await loadPdfLibSafe(file.bytes);
  const pageCount = srcDoc.getPageCount();
  const redactedPages = new Set(annotations.filter((a) => a.kind === 'redact').map((a) => a.pageIndex));

  const outDoc = await PDFDocument.create();
  const helv = await outDoc.embedFont(StandardFonts.HelveticaBold);
  const pdfJsDoc = redactedPages.size > 0 ? await loadPdfJsDocument(file.bytes) : null;

  for (let pIdx = 0; pIdx < pageCount; pIdx++) {
    onProgress?.(Math.round(((pIdx + 0.5) / pageCount) * 90), `Processing page ${pIdx + 1} of ${pageCount}`);
    const pageAnnots = annotations.filter((a) => a.pageIndex === pIdx);

    if (redactedPages.has(pIdx) && pdfJsDoc) {
      // TRUE BURN-IN REDACTION: rasterize page at print-grade adaptive scale, paint permanent black masks & annotations, embed with ZERO text layer!
      const redactScale = pageCount > 40 ? 2.0 : 2.5;
      const { canvas } = await renderPageToCanvas(pdfJsDoc, pIdx + 1, redactScale);
      const ctx = canvas.getContext('2d')!;
      const cw = canvas.width;
      const ch = canvas.height;

      for (const a of pageAnnots) {
        if (a.kind === 'redact') {
          ctx.fillStyle = '#000000';
          ctx.fillRect(a.x * cw, a.y * ch, a.width * cw, a.height * ch);
        } else if (a.kind === 'highlight') {
          ctx.fillStyle = a.color;
          ctx.globalAlpha = 0.35;
          ctx.fillRect(a.x * cw, a.y * ch, a.width * cw, a.height * ch);
          ctx.globalAlpha = 1;
        } else if (a.kind === 'rect') {
          ctx.strokeStyle = a.color;
          ctx.lineWidth = Math.max(2, a.strokeWidth * redactScale);
          ctx.strokeRect(a.x * cw, a.y * ch, a.width * cw, a.height * ch);
        } else if (a.kind === 'draw' && a.points && a.points.length > 1) {
          ctx.strokeStyle = a.color;
          ctx.lineWidth = Math.max(2, a.strokeWidth * redactScale);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          a.points.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x * cw, pt.y * ch);
            else ctx.lineTo(pt.x * cw, pt.y * ch);
          });
          ctx.stroke();
        } else if ((a.kind === 'text' || a.kind === 'stamp') && a.text) {
          const pxSize = Math.round((a.fontSize || 16) * (cw / 595));
          ctx.fillStyle = a.color;
          ctx.font = `700 ${pxSize}px "Plus Jakarta Sans", sans-serif`;
          ctx.textBaseline = 'top';
          ctx.fillText(a.text, a.x * cw, a.y * ch);
        } else if (a.kind === 'signature' && a.imageDataUrl) {
          const img = await loadHtmlImage(a.imageDataUrl);
          ctx.drawImage(img, a.x * cw, a.y * ch, a.width * cw, a.height * ch);
        }
      }

      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
      const jpgBytes = blob
        ? new Uint8Array(await blob.arrayBuffer())
        : dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.95));
      const embedded = await outDoc.embedJpg(jpgBytes);
      const origSize = srcDoc.getPage(pIdx).getSize();
      const newPage = outDoc.addPage([origSize.width, origSize.height]);
      newPage.drawImage(embedded, { x: 0, y: 0, width: origSize.width, height: origSize.height });
      canvas.width = 0;
      canvas.height = 0;
      continue;
    }

    // Standard lossless vector copy + overlays
    const [copiedPage] = await outDoc.copyPages(srcDoc, [pIdx]);
    outDoc.addPage(copiedPage);
    const { width: pw, height: ph } = copiedPage.getSize();

    for (const a of pageAnnots) {
      const c = hexToRgbNormalized(a.color);
      const pdfX = a.x * pw;
      const pdfW = a.width * pw;
      const pdfH = a.height * ph;
      const pdfY = ph - (a.y + a.height) * ph;

      if (a.kind === 'highlight') {
        copiedPage.drawRectangle({
          x: pdfX,
          y: pdfY,
          width: pdfW,
          height: pdfH,
          color: rgb(c.r, c.g, c.b),
          opacity: 0.35,
        });
      } else if (a.kind === 'rect') {
        copiedPage.drawRectangle({
          x: pdfX,
          y: pdfY,
          width: pdfW,
          height: pdfH,
          borderColor: rgb(c.r, c.g, c.b),
          borderWidth: Math.max(1.5, a.strokeWidth),
        });
      } else if (a.kind === 'draw' && a.points && a.points.length > 1) {
        for (let i = 1; i < a.points.length; i++) {
          const prev = a.points[i - 1];
          const curr = a.points[i];
          copiedPage.drawLine({
            start: { x: prev.x * pw, y: ph - prev.y * ph },
            end: { x: curr.x * pw, y: ph - curr.y * ph },
            thickness: Math.max(1.5, a.strokeWidth),
            color: rgb(c.r, c.g, c.b),
          });
        }
      } else if ((a.kind === 'text' || a.kind === 'stamp') && a.text) {
        const size = a.fontSize || (a.kind === 'stamp' ? 20 : 15);
        if (isWinAnsiSafe(a.text)) {
          if (a.kind === 'stamp') {
            copiedPage.drawRectangle({
              x: pdfX - 6,
              y: ph - a.y * ph - size - 6,
              width: a.text.length * size * 0.65 + 14,
              height: size + 12,
              borderColor: rgb(c.r, c.g, c.b),
              borderWidth: 2,
              opacity: 0.9,
            });
          }
          copiedPage.drawText(a.text, {
            x: pdfX,
            y: ph - a.y * ph - size,
            size,
            font: helv,
            color: rgb(c.r, c.g, c.b),
          });
        } else {
          // Unicode fallback (Hindi, Arabic, CJK, Emoji)
          const { pngBytes, widthPt, heightPt } = renderUnicodeTextToPngBytes(a.text, size, a.color, true);
          const pngImg = await outDoc.embedPng(pngBytes);
          copiedPage.drawImage(pngImg, {
            x: pdfX,
            y: ph - a.y * ph - heightPt,
            width: widthPt,
            height: heightPt,
          });
        }
      } else if (a.kind === 'signature' && a.imageDataUrl) {
        const pngBytes = dataUrlToUint8Array(a.imageDataUrl);
        const pngImg = await outDoc.embedPng(pngBytes);
        copiedPage.drawImage(pngImg, {
          x: pdfX,
          y: pdfY,
          width: pdfW,
          height: pdfH,
        });
      }
    }
  }

  if (pdfJsDoc) await destroyPdfJsDocument(pdfJsDoc);
  const outBytes = await outDoc.save({ useObjectStreams: true });
  const suffix = redactedPages.size > 0 ? 'redacted' : 'edited';
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, suffix, 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote:
      redactedPages.size > 0
        ? `Permanently flattened & destroyed hidden text on ${redactedPages.size} redacted page${redactedPages.size > 1 ? 's' : ''}`
        : `Saved ${annotations.length} annotation${annotations.length === 1 ? '' : 's'} onto PDF`,
    outputKind: 'pdf',
  };
}

export type WatermarkLayout =
  | 'diagonal'
  | 'tiled'
  | 'center'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export interface WatermarkOptions {
  mode?: 'text' | 'image';
  text?: string;
  opacity: number;
  fontSize?: number;
  color?: string;
  layout: WatermarkLayout;
  rotation?: number;
  imageBytes?: Uint8Array;
  imageMimeType?: string;
  imageName?: string;
  imageScalePercent?: number;
  pageRangeMode?: 'all' | 'first-only' | 'skip-first' | 'custom';
  customPageRange?: string;
}

async function normalizeImageStampToPngOrJpg(
  bytes: Uint8Array,
  mimeType?: string
): Promise<{ format: 'png' | 'jpg'; bytes: Uint8Array }> {
  // Direct lossless path for PNG (preserves alpha transparency)
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { format: 'png', bytes };
  }
  // Direct path for JPEG
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { format: 'jpg', bytes };
  }
  // Convert WebP / SVG / BMP cleanly into a transparent PNG via browser Canvas
  const imgUrl = URL.createObjectURL(new Blob([bytes.slice()], { type: mimeType || 'image/png' }));
  try {
    const img = await loadHtmlImage(imgUrl);
    const w = Math.max(1, img.naturalWidth || img.width || 512);
    const h = Math.max(1, img.naturalHeight || img.height || 512);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    const pngBytes = blob
      ? new Uint8Array(await blob.arrayBuffer())
      : dataUrlToUint8Array(canvas.toDataURL('image/png'));
    canvas.width = 0;
    canvas.height = 0;
    return { format: 'png', bytes: pngBytes };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

function getRotatedAnchor(cx: number, cy: number, w: number, h: number, angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = (w / 2) * cos - (h / 2) * sin;
  const dy = (w / 2) * sin + (h / 2) * cos;
  return { x: cx - dx, y: cy - dy };
}

/**
 * 6. Watermark PDF (Custom Text or Image Stamp across multi-page PDFs, Unicode-safe, 100% local)
 */
export async function addWatermarkPdf(
  file: LoadedFile,
  options: WatermarkOptions
): Promise<ProcessingResult> {
  const doc = await loadPdfLibSafe(file.bytes);
  const pages = doc.getPages();
  const totalPages = pages.length;

  const mode = options.mode === 'image' ? 'image' : 'text';
  const opacity = Math.max(0.05, Math.min(1, options.opacity));
  const defaultAngle =
    options.layout === 'diagonal' ? 35 : options.layout === 'tiled' ? 30 : 0;
  const rotation = typeof options.rotation === 'number' ? options.rotation : defaultAngle;

  // Determine target pages
  let targetIndices: number[];
  const rangeMode = options.pageRangeMode || 'all';
  if (rangeMode === 'first-only') {
    targetIndices = [0];
  } else if (rangeMode === 'skip-first') {
    targetIndices = totalPages > 1 ? pages.map((_, idx) => idx).slice(1) : [0];
  } else if (rangeMode === 'custom') {
    targetIndices = parsePageRange(options.customPageRange || `1-${totalPages}`, totalPages);
    if (targetIndices.length === 0) {
      throw new Error(`No valid pages matched "${options.customPageRange}". Try e.g. 1-3, 5.`);
    }
  } else {
    targetIndices = pages.map((_, idx) => idx);
  }

  let summaryTargetLabel = '';

  if (mode === 'image') {
    if (!options.imageBytes || options.imageBytes.byteLength === 0) {
      throw new Error('Upload a PNG, JPG, WebP, or SVG image stamp first.');
    }
    const normalized = await normalizeImageStampToPngOrJpg(options.imageBytes, options.imageMimeType);
    const embeddedStamp =
      normalized.format === 'png'
        ? await doc.embedPng(normalized.bytes)
        : await doc.embedJpg(normalized.bytes);
    const scalePct = Math.max(8, Math.min(90, options.imageScalePercent ?? 34)) / 100;
    const aspect = embeddedStamp.height / Math.max(1, embeddedStamp.width);

    for (const pIdx of targetIndices) {
      const page = pages[pIdx];
      const { width, height } = page.getSize();
      const margin = Math.min(36, width * 0.06);

      if (options.layout === 'tiled') {
        const tileW = Math.max(48, Math.min(width * 0.36, width * scalePct * 0.65));
        const tileH = tileW * aspect;
        const cols = Math.max(2, Math.min(4, Math.round(width / Math.max(150, tileW * 1.65))));
        const rows = Math.max(2, Math.min(5, Math.round(height / Math.max(140, tileH * 1.85))));
        const cellW = width / cols;
        const cellH = height / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cx = (c + 0.5) * cellW;
            const cy = (r + 0.5) * cellH;
            const { x, y } = getRotatedAnchor(cx, cy, tileW, tileH, rotation);
            page.drawImage(embeddedStamp, {
              x,
              y,
              width: tileW,
              height: tileH,
              rotate: degrees(rotation),
              opacity,
            });
          }
        }
      } else {
        let drawW = width * scalePct;
        let drawH = drawW * aspect;
        if (drawH > height * 0.82) {
          drawH = height * 0.82;
          drawW = drawH / Math.max(0.01, aspect);
        }
        let cx = width / 2;
        let cy = height / 2;
        if (options.layout === 'top-left') {
          cx = margin + drawW / 2;
          cy = height - margin - drawH / 2;
        } else if (options.layout === 'top-right') {
          cx = width - margin - drawW / 2;
          cy = height - margin - drawH / 2;
        } else if (options.layout === 'bottom-left') {
          cx = margin + drawW / 2;
          cy = margin + drawH / 2;
        } else if (options.layout === 'bottom-right') {
          cx = width - margin - drawW / 2;
          cy = margin + drawH / 2;
        }
        const { x, y } = getRotatedAnchor(cx, cy, drawW, drawH, rotation);
        page.drawImage(embeddedStamp, {
          x,
          y,
          width: drawW,
          height: drawH,
          rotate: degrees(rotation),
          opacity,
        });
      }
    }
    summaryTargetLabel = `image stamp "${options.imageName || 'stamp'}"`;
  } else {
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const fontSize = Math.max(10, Math.min(120, options.fontSize ?? 44));
    const colorHex = options.color || '#E5322D';
    const c = hexToRgbNormalized(colorHex);
    const text = (options.text || '').trim() || 'CONFIDENTIAL';
    const useUnicodePng = !isWinAnsiSafe(text);
    const unicodeAsset = useUnicodePng
      ? renderUnicodeTextToPngBytes(text, fontSize, colorHex, true)
      : null;
    const embeddedPng = unicodeAsset ? await doc.embedPng(unicodeAsset.pngBytes) : null;

    for (const pIdx of targetIndices) {
      const page = pages[pIdx];
      const { width, height } = page.getSize();
      const margin = Math.min(36, width * 0.06);

      if (options.layout === 'tiled') {
        const tiledFontSize = Math.max(12, fontSize * 0.65);
        const itemW = embeddedPng && unicodeAsset
          ? unicodeAsset.widthPt * 0.68
          : font.widthOfTextAtSize(text, tiledFontSize);
        const itemH = embeddedPng && unicodeAsset
          ? unicodeAsset.heightPt * 0.68
          : tiledFontSize * 0.85;
        const cols = Math.max(2, Math.min(4, Math.round(width / Math.max(165, itemW * 1.4))));
        const rows = Math.max(3, Math.min(5, Math.round(height / Math.max(145, itemH * 4.2))));
        const cellW = width / cols;
        const cellH = height / rows;

        for (let r = 0; r < rows; r++) {
          for (let col = 0; col < cols; col++) {
            const cx = (col + 0.5) * cellW;
            const cy = (r + 0.5) * cellH;
            const { x, y } = getRotatedAnchor(cx, cy, itemW, itemH, rotation);
            if (embeddedPng && unicodeAsset) {
              page.drawImage(embeddedPng, {
                x,
                y,
                width: itemW,
                height: itemH,
                rotate: degrees(rotation),
                opacity,
              });
            } else {
              page.drawText(text, {
                x,
                y,
                size: tiledFontSize,
                font,
                color: rgb(c.r, c.g, c.b),
                rotate: degrees(rotation),
                opacity,
              });
            }
          }
        }
      } else {
        const itemW = embeddedPng && unicodeAsset
          ? unicodeAsset.widthPt
          : font.widthOfTextAtSize(text, fontSize);
        const itemH = embeddedPng && unicodeAsset
          ? unicodeAsset.heightPt
          : fontSize * 0.85;
        let cx = width / 2;
        let cy = height / 2;
        if (options.layout === 'top-left') {
          cx = margin + itemW / 2;
          cy = height - margin - itemH / 2;
        } else if (options.layout === 'top-right') {
          cx = width - margin - itemW / 2;
          cy = height - margin - itemH / 2;
        } else if (options.layout === 'bottom-left') {
          cx = margin + itemW / 2;
          cy = margin + itemH / 2;
        } else if (options.layout === 'bottom-right') {
          cx = width - margin - itemW / 2;
          cy = margin + itemH / 2;
        }
        const { x, y } = getRotatedAnchor(cx, cy, itemW, itemH, rotation);
        if (embeddedPng && unicodeAsset) {
          page.drawImage(embeddedPng, {
            x,
            y,
            width: itemW,
            height: itemH,
            rotate: degrees(rotation),
            opacity,
          });
        } else {
          page.drawText(text, {
            x,
            y,
            size: fontSize,
            font,
            color: rgb(c.r, c.g, c.b),
            rotate: degrees(rotation),
            opacity,
          });
        }
      }
    }
    summaryTargetLabel = `"${text}" text watermark`;
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'watermarked', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Applied ${summaryTargetLabel} (${options.layout}) onto ${targetIndices.length} of ${totalPages} page${totalPages === 1 ? '' : 's'}`,
    outputKind: 'pdf',
  };
}

/**
 * 7. Add Page Numbers / Bates Stamping
 */
export async function addPageNumbersPdf(
  file: LoadedFile,
  options: {
    position: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center';
    prefix: string;
    startNumber: number;
    includeTotal: boolean;
    fontSize: number;
  }
): Promise<ProcessingResult> {
  const doc = await loadPdfLibSafe(file.bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const { width, height } = page.getSize();
    const num = options.startNumber + i;
    const label = options.includeTotal
      ? `${options.prefix}${num} / ${options.startNumber + total - 1}`
      : `${options.prefix}${num}`;

    if (isWinAnsiSafe(label)) {
      const textW = font.widthOfTextAtSize(label, options.fontSize);

      let x = width / 2 - textW / 2;
      let y = 24;
      if (options.position === 'bottom-right') x = width - textW - 32;
      if (options.position === 'bottom-left') x = 32;
      if (options.position === 'top-right') {
        x = width - textW - 32;
        y = height - 30;
      }
      if (options.position === 'top-center') {
        x = width / 2 - textW / 2;
        y = height - 30;
      }

      page.drawText(label, {
        x,
        y,
        size: options.fontSize,
        font,
        color: rgb(0.22, 0.24, 0.3),
      });
    } else {
      const { pngBytes, widthPt, heightPt } = renderUnicodeTextToPngBytes(
        label,
        options.fontSize,
        '#383D4D',
        false
      );
      const pngImg = await doc.embedPng(pngBytes);
      let x = width / 2 - widthPt / 2;
      let y = 20;
      if (options.position === 'bottom-right') x = width - widthPt - 32;
      if (options.position === 'bottom-left') x = 32;
      if (options.position === 'top-right') {
        x = width - widthPt - 32;
        y = height - 30;
      }
      if (options.position === 'top-center') {
        x = width / 2 - widthPt / 2;
        y = height - 30;
      }
      page.drawImage(pngImg, { x, y, width: widthPt, height: heightPt });
    }
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'numbered', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Added page numbers to ${total} pages`,
    outputKind: 'pdf',
  };
}

/**
 * 8. Compress PDF (Adaptive DPI Downsampling + JPEG Quantization + Stream Compaction)
 */
export async function compressPdf(
  file: LoadedFile,
  level: 'extreme' | 'recommended' | 'light',
  onProgress?: (p: number, label: string) => void,
  signal?: AbortSignal
): Promise<ProcessingResult> {
  const presets = {
    extreme: { scale: 1.0, quality: 0.48, label: 'Extreme Compression' },
    recommended: { scale: 1.35, quality: 0.68, label: 'Recommended Compression' },
    light: { scale: 2.0, quality: 0.88, label: 'Light Compression' },
  };
  const cfg = presets[level];

  // First try pure object-stream compaction (zero rasterization)
  const compactDoc = await loadPdfLibSafe(file.bytes);
  const compactBytes = await compactDoc.save({ useObjectStreams: true });

  // Also run adaptive raster compression via PDF.js + Canvas
  const pdfJsDoc = await loadPdfJsDocument(file.bytes);
  const rasterDoc = await PDFDocument.create();

  for (let p = 1; p <= pdfJsDoc.numPages; p++) {
    if (signal?.aborted) {
      await destroyPdfJsDocument(pdfJsDoc);
      throw new Error('Compression cancelled.');
    }
    onProgress?.(Math.round((p / pdfJsDoc.numPages) * 90), `Optimizing page ${p} of ${pdfJsDoc.numPages}...`);
    const { canvas } = await renderPageToCanvas(pdfJsDoc, p, cfg.scale);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', cfg.quality));
    const jpgBytes = blob ? new Uint8Array(await blob.arrayBuffer()) : dataUrlToUint8Array(canvas.toDataURL('image/jpeg', cfg.quality));
    const jpgImg = await rasterDoc.embedJpg(jpgBytes);
    const origPage = compactDoc.getPage(p - 1);
    const { width, height } = origPage.getSize();
    const newPage = rasterDoc.addPage([width, height]);
    newPage.drawImage(jpgImg, { x: 0, y: 0, width, height });
    canvas.width = 0;
    canvas.height = 0;
  }
  await destroyPdfJsDocument(pdfJsDoc);

  const rasterBytes = await rasterDoc.save({ useObjectStreams: true });
  // Choose the smallest valid result so compression never bloats tiny vector PDFs
  const bestBytes =
    rasterBytes.byteLength < compactBytes.byteLength && rasterBytes.byteLength < file.sizeBytes
      ? rasterBytes
      : compactBytes.byteLength < file.sizeBytes
        ? compactBytes
        : rasterBytes;

  const savedPct = Math.round(((file.sizeBytes - bestBytes.byteLength) / Math.max(1, file.sizeBytes)) * 100);
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'compressed', 'pdf'),
    mimeType: 'application/pdf',
    bytes: bestBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: bestBytes.byteLength,
    summaryNote:
      savedPct > 0
        ? `${cfg.label}: reduced by ${savedPct}% (${formatBytes(file.sizeBytes)} → ${formatBytes(bestBytes.byteLength)})`
        : `${cfg.label} complete (already compact vector PDF)`,
    outputKind: 'pdf',
  };
}

/**
 * 9. Inspect & Scrub Hidden PDF Metadata
 */
export async function inspectPdfMetadata(file: LoadedFile): Promise<PdfMetadataInfo> {
  const doc = await PDFDocument.load(file.bytes.slice(), { ignoreEncryption: true });
  return {
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    keywords: doc.getKeywords() || '',
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
    creationDate: doc.getCreationDate()?.toISOString() || '',
    modificationDate: doc.getModificationDate()?.toISOString() || '',
    pageCount: doc.getPageCount(),
    fileSizeBytes: file.sizeBytes,
  };
}

export async function scrubPdfMetadata(file: LoadedFile): Promise<ProcessingResult> {
  const srcDoc = await loadPdfLibSafe(file.bytes);
  const cleanDoc = await PDFDocument.create();
  const copied = await cleanDoc.copyPages(srcDoc, srcDoc.getPageIndices());
  copied.forEach((p) => cleanDoc.addPage(p));

  cleanDoc.setTitle('');
  cleanDoc.setAuthor('');
  cleanDoc.setSubject('');
  cleanDoc.setKeywords([]);
  cleanDoc.setCreator('');
  cleanDoc.setProducer('');

  const outBytes = await cleanDoc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'scrubbed', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Cloned ${copied.length} pages cleanly and wiped all Author, Creator, Producer, Keywords & Timestamp metadata`,
    outputKind: 'pdf',
  };
}

/**
 * 10. Flatten & Visual Repair PDF (Dual-Pass Fallback via PDF.js tolerant renderer)
 */
export async function flattenOrRepairPdf(
  file: LoadedFile,
  dpiScale = 2.5,
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const pdfJsDoc = await loadPdfJsDocument(file.bytes);
  const cleanDoc = await PDFDocument.create();
  const effectiveScale = pdfJsDoc.numPages > 40 ? Math.min(dpiScale, 2.0) : dpiScale;

  for (let p = 1; p <= pdfJsDoc.numPages; p++) {
    onProgress?.(Math.round((p / pdfJsDoc.numPages) * 92), `Rebuilding & flattening page ${p} of ${pdfJsDoc.numPages}...`);
    const { canvas } = await renderPageToCanvas(pdfJsDoc, p, effectiveScale);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
    const jpgBytes = blob ? new Uint8Array(await blob.arrayBuffer()) : dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.95));
    const img = await cleanDoc.embedJpg(jpgBytes);
    const pageW = canvas.width / effectiveScale;
    const pageH = canvas.height / effectiveScale;
    const page = cleanDoc.addPage([pageW, pageH]);
    page.drawImage(img, { x: 0, y: 0, width: pageW, height: pageH });
    canvas.width = 0;
    canvas.height = 0;
  }
  await destroyPdfJsDocument(pdfJsDoc);

  const outBytes = await cleanDoc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'flattened', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Flattened & rebuilt ${cleanDoc.getPageCount()} clean print-grade pages`,
    outputKind: 'pdf',
  };
}

/**
 * 11. N-Up Handout Maker (2-Up Landscape or 4-Up Portrait/Landscape)
 */
export async function createNupHandoutPdf(
  file: LoadedFile,
  pagesPerSheet: 2 | 4,
  orientation: 'landscape' | 'portrait',
  drawBorders: boolean,
  onProgress?: (p: number, label: string) => void,
  bookletMode = false
): Promise<ProcessingResult> {
  const srcDoc = await loadPdfLibSafe(file.bytes);
  const outDoc = await PDFDocument.create();
  const srcPages = srcDoc.getPages();

  const effectivePerSheet: 2 | 4 = bookletMode ? 2 : pagesPerSheet;
  const effectiveOrientation: 'landscape' | 'portrait' = bookletMode ? 'landscape' : orientation;

  // A4 dimensions in points
  const sheetW = effectiveOrientation === 'landscape' ? 841.89 : 595.28;
  const sheetH = effectiveOrientation === 'landscape' ? 595.28 : 841.89;
  const margin = 24;
  const gap = 16;

  const cols = effectivePerSheet === 2 ? (effectiveOrientation === 'landscape' ? 2 : 1) : 2;
  const rows = effectivePerSheet === 2 ? (effectiveOrientation === 'landscape' ? 1 : 2) : 2;
  const cellW = (sheetW - margin * 2 - gap * (cols - 1)) / cols;
  const cellH = (sheetH - margin * 2 - gap * (rows - 1)) / rows;

  const embeddedPages = await outDoc.embedPages(srcPages);

  // Build ordered slot sequence: sequential for N-Up, or saddle-stitch imposition for Booklet
  const orderedSlots: Array<(typeof embeddedPages)[number] | null> = [];
  if (bookletMode) {
    const paddedTotal = Math.max(4, Math.ceil(embeddedPages.length / 4) * 4);
    const padded: Array<(typeof embeddedPages)[number] | null> = Array.from(
      { length: paddedTotal },
      (_, idx) => (idx < embeddedPages.length ? embeddedPages[idx] : null)
    );
    let left = 0;
    let right = paddedTotal - 1;
    let frontSide = true;
    while (left < right) {
      if (frontSide) {
        orderedSlots.push(padded[right], padded[left]);
      } else {
        orderedSlots.push(padded[left], padded[right]);
      }
      left++;
      right--;
      frontSide = !frontSide;
    }
  } else {
    orderedSlots.push(...embeddedPages);
  }

  const sheetCount = Math.ceil(orderedSlots.length / effectivePerSheet);

  for (let s = 0; s < sheetCount; s++) {
    onProgress?.(Math.round(((s + 1) / sheetCount) * 92), `Laying out sheet ${s + 1} of ${sheetCount}`);
    const sheet = outDoc.addPage([sheetW, sheetH]);
    for (let slot = 0; slot < effectivePerSheet; slot++) {
      const idx = s * effectivePerSheet + slot;
      if (idx >= orderedSlots.length) break;
      const emb = orderedSlots[idx];
      if (!emb) continue;
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const slotX = margin + col * (cellW + gap);
      const slotY = sheetH - margin - (row + 1) * cellH - row * gap;

      const scale = Math.min(cellW / emb.width, cellH / emb.height);
      const drawW = emb.width * scale;
      const drawH = emb.height * scale;
      const drawX = slotX + (cellW - drawW) / 2;
      const drawY = slotY + (cellH - drawH) / 2;

      sheet.drawPage(emb, { x: drawX, y: drawY, width: drawW, height: drawH });
      if (drawBorders) {
        sheet.drawRectangle({
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
          borderColor: rgb(0.78, 0.8, 0.85),
          borderWidth: 0.75,
        });
      }
    }
  }

  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, bookletMode ? 'booklet' : `${effectivePerSheet}up_handout`, 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: bookletMode
      ? `Imposed ${srcPages.length} pages into ${sheetCount} saddle-stitch booklet sheets (print duplex & fold)`
      : `Arranged ${srcPages.length} pages into ${sheetCount} ${effectivePerSheet}-up handout sheet${sheetCount > 1 ? 's' : ''}`,
    outputKind: 'pdf',
  };
}

/**
 * 12. Invert Dark Slides & Ink-Saver Grayscale
 */
export async function transformPdfColors(
  file: LoadedFile,
  mode: 'invert' | 'invert-grayscale' | 'grayscale',
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const pdfJsDoc = await loadPdfJsDocument(file.bytes);
  const outDoc = await PDFDocument.create();
  const scale = pdfJsDoc.numPages > 40 ? 2.0 : 2.5;

  for (let p = 1; p <= pdfJsDoc.numPages; p++) {
    onProgress?.(Math.round((p / pdfJsDoc.numPages) * 92), `Transforming page ${p} of ${pdfJsDoc.numPages}...`);
    const { canvas } = await renderPageToCanvas(pdfJsDoc, p, scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];
      if (mode === 'invert' || mode === 'invert-grayscale') {
        r = 255 - r;
        g = 255 - g;
        b = 255 - b;
      }
      if (mode === 'grayscale' || mode === 'invert-grayscale') {
        const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        r = lum;
        g = lum;
        b = lum;
      }
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
    ctx.putImageData(imgData, 0, 0);

    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.95));
    const jpgBytes = blob ? new Uint8Array(await blob.arrayBuffer()) : dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.95));
    const img = await outDoc.embedJpg(jpgBytes);
    const pw = canvas.width / scale;
    const ph = canvas.height / scale;
    const page = outDoc.addPage([pw, ph]);
    page.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
    canvas.width = 0;
    canvas.height = 0;
  }

  await destroyPdfJsDocument(pdfJsDoc);
  const outBytes = await outDoc.save({ useObjectStreams: true });
  const label = mode === 'invert' ? 'Inverted dark slides to white paper' : mode === 'invert-grayscale' ? 'Inverted & converted to ink-saver grayscale' : 'Converted to crisp grayscale';
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, mode, 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `${label} (${outDoc.getPageCount()} pages)`,
    outputKind: 'pdf',
  };
}

/**
 * 13. Images to PDF & Scan-to-PDF Magic Enhancer
 */
export async function imagesToPdf(
  files: LoadedFile[],
  options: {
    pageSize: 'a4' | 'letter' | 'fit';
    marginPt: number;
    magicScan: boolean;
    contrastBoost?: number;
  },
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const outDoc = await PDFDocument.create();
  let totalIn = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    totalIn += file.sizeBytes;
    onProgress?.(Math.round(((i + 0.5) / files.length) * 90), `Processing image ${i + 1} of ${files.length}...`);

    const imgUrl = URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.mimeType }));
    try {
      const img = await loadHtmlImage(imgUrl);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);

      if (options.magicScan) {
        // Magic Scan Filter: perceptual grayscale + high-contrast paper whitening
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        const boost = options.contrastBoost ?? 1.55;
        for (let k = 0; k < d.length; k += 4) {
          const lum = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
          let v = (lum - 135) * boost + 150;
          if (v > 215) v = 255; // Snap paper background to clean white
          if (v < 45) v = 12; // Deepen ink
          v = Math.max(0, Math.min(255, Math.round(v)));
          d[k] = v;
          d[k + 1] = v;
          d[k + 2] = v;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
      const jpgBytes = blob ? new Uint8Array(await blob.arrayBuffer()) : dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.95));
      const embedded = await outDoc.embedJpg(jpgBytes);

      let pw = embedded.width;
      let ph = embedded.height;
      if (options.pageSize === 'a4') {
        const landscape = embedded.width > embedded.height;
        pw = landscape ? 841.89 : 595.28;
        ph = landscape ? 595.28 : 841.89;
      } else if (options.pageSize === 'letter') {
        const landscape = embedded.width > embedded.height;
        pw = landscape ? 792 : 612;
        ph = landscape ? 612 : 792;
      }

      const page = outDoc.addPage([pw, ph]);
      const m = options.pageSize === 'fit' ? 0 : options.marginPt;
      const availW = Math.max(20, pw - m * 2);
      const availH = Math.max(20, ph - m * 2);
      const s = Math.min(availW / embedded.width, availH / embedded.height);
      const drawW = embedded.width * s;
      const drawH = embedded.height * s;
      page.drawImage(embedded, {
        x: (pw - drawW) / 2,
        y: (ph - drawH) / 2,
        width: drawW,
        height: drawH,
      });

      canvas.width = 0;
      canvas.height = 0;
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(files[0]?.name || 'Document', options.magicScan ? 'scanned' : 'combined', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: totalIn,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Created ${files.length}-page PDF${options.magicScan ? ' with high-contrast scan filter' : ''}`,
    outputKind: 'pdf',
  };
}

/**
 * 14. Markdown / HTML / Plain Text to PDF
 */
export async function textMarkdownHtmlToPdf(
  rawInput: string,
  title = 'PDFno Document'
): Promise<ProcessingResult> {
  // Strip basic HTML tags cleanly if user pasted HTML
  const cleaned = rawInput
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|div|h[1-6]|li|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pageW = 595.28;
  const pageH = 841.89;
  const margin = 48;
  const maxWidth = pageW - margin * 2;

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
    }
  };

  const rawLines = cleaned.split(/\r?\n/);
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      y -= 10;
      continue;
    }

    let fontSize = 11;
    let isHeading = false;
    let text = trimmed;
    if (trimmed.startsWith('### ')) {
      fontSize = 13;
      isHeading = true;
      text = trimmed.slice(4);
    } else if (trimmed.startsWith('## ')) {
      fontSize = 15;
      isHeading = true;
      text = trimmed.slice(3);
    } else if (trimmed.startsWith('# ')) {
      fontSize = 19;
      isHeading = true;
      text = trimmed.slice(2);
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      text = `•  ${trimmed.slice(2)}`;
    }
    text = text.replace(/\*\*(.*?)\*\*/g, '$1').replace(/`(.*?)`/g, '$1');

    const activeFont = isHeading ? bold : regular;
    const words = text.split(/\s+/);
    let currentLine = '';

    const drawStyledLine = async (lineStr: string) => {
      if (isWinAnsiSafe(lineStr)) {
        page.drawText(lineStr, {
          x: margin,
          y: y - fontSize,
          size: fontSize,
          font: activeFont,
          color: isHeading ? rgb(0.12, 0.13, 0.16) : rgb(0.24, 0.26, 0.32),
        });
      } else {
        const { pngBytes, widthPt, heightPt } = renderUnicodeTextToPngBytes(
          lineStr,
          fontSize,
          isHeading ? '#1F2028' : '#3D4252',
          isHeading
        );
        const pngImg = await doc.embedPng(pngBytes);
        page.drawImage(pngImg, {
          x: margin,
          y: y - heightPt,
          width: Math.min(maxWidth, widthPt),
          height: heightPt,
        });
      }
    };

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      const w = isWinAnsiSafe(candidate)
        ? activeFont.widthOfTextAtSize(candidate, fontSize)
        : candidate.length * fontSize * 0.58;
      if (w > maxWidth && currentLine) {
        ensureSpace(fontSize * 1.5);
        await drawStyledLine(currentLine);
        y -= fontSize * 1.48;
        currentLine = word;
      } else {
        currentLine = candidate;
      }
    }

    if (currentLine) {
      ensureSpace(fontSize * 1.6);
      await drawStyledLine(currentLine);
      y -= fontSize * (isHeading ? 1.8 : 1.48);
    }
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  const inputBytes = new TextEncoder().encode(rawInput).byteLength;
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(title || 'PDFno_Document', '', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: inputBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Typeset ${doc.getPageCount()} clean PDF page${doc.getPageCount() > 1 ? 's' : ''}`,
    outputKind: 'pdf',
  };
}

/**
 * 15. CSV Table to PDF
 */
export async function csvToPdf(csvText: string, fileName = 'PDFno_Table.pdf'): Promise<ProcessingResult> {
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) throw new Error('Please paste or upload at least one CSV row.');

  const colCount = Math.max(...rows.map((r) => r.length));
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  const landscape = colCount > 5;
  const pageW = landscape ? 841.89 : 595.28;
  const pageH = landscape ? 595.28 : 841.89;
  const margin = 36;
  const colW = (pageW - margin * 2) / Math.max(1, colCount);
  const rowH = 24;

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin;

  rows.forEach((row, rIdx) => {
    if (y - rowH < margin) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
    }
    const isHeader = rIdx === 0;
    if (isHeader || rIdx % 2 === 0) {
      page.drawRectangle({
        x: margin,
        y: y - rowH,
        width: pageW - margin * 2,
        height: rowH,
        color: isHeader ? rgb(0.9, 0.2, 0.18) : rgb(0.96, 0.96, 0.98),
      });
    }
    for (let c = 0; c < colCount; c++) {
      const rawCell = (row[c] || '').replace(/[^\x20-\xFF]/g, '');
      const maxChars = Math.max(4, Math.floor((colW - 10) / 5.6));
      const label = rawCell.length > maxChars ? rawCell.slice(0, maxChars - 1) + '…' : rawCell;
      page.drawText(label, {
        x: margin + c * colW + 6,
        y: y - 16,
        size: isHeader ? 9.5 : 9,
        font: isHeader ? bold : regular,
        color: isHeader ? rgb(1, 1, 1) : rgb(0.18, 0.2, 0.25),
      });
    }
    y -= rowH;
  });

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName,
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: new TextEncoder().encode(csvText).byteLength,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Rendered ${rows.length} CSV rows across ${doc.getPageCount()} PDF page${doc.getPageCount() > 1 ? 's' : ''}`,
    outputKind: 'pdf',
  };
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

/**
 * 16. PDF to JPG / PNG (Single Image or ZIP archive)
 */
export async function pdfToImages(
  file: LoadedFile,
  format: 'jpg' | 'png',
  scale = 2.25,
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const pdfJsDoc = await loadPdfJsDocument(file.bytes);
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';

  if (pdfJsDoc.numPages === 1) {
    onProgress?.(60, 'Rendering page 1...');
    const { canvas } = await renderPageToCanvas(pdfJsDoc, 1, scale);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, mime, 0.95));
    const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : dataUrlToUint8Array(canvas.toDataURL(mime, 0.95));
    const previewUrl = URL.createObjectURL(new Blob([bytes.slice()], { type: mime }));
    canvas.width = 0;
    canvas.height = 0;
    await destroyPdfJsDocument(pdfJsDoc);
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'page_1', format),
      mimeType: mime,
      bytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: bytes.byteLength,
      summaryNote: `Exported 1 high-resolution ${format.toUpperCase()} image (${Math.round(scale * 72)} DPI)`,
      outputKind: 'image',
      previewImageUrl: previewUrl,
    };
  }

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  let firstPreview: string | undefined;

  for (let p = 1; p <= pdfJsDoc.numPages; p++) {
    onProgress?.(Math.round((p / pdfJsDoc.numPages) * 90), `Rendering page ${p} of ${pdfJsDoc.numPages}...`);
    const { canvas } = await renderPageToCanvas(pdfJsDoc, p, scale);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, mime, 0.95));
    const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : dataUrlToUint8Array(canvas.toDataURL(mime, 0.95));
    if (p === 1) {
      firstPreview = URL.createObjectURL(new Blob([bytes.slice()], { type: mime }));
    }
    zip.file(buildCleanOutputName(file.name, `page_${String(p).padStart(2, '0')}`, format), bytes);
    canvas.width = 0;
    canvas.height = 0;
  }

  await destroyPdfJsDocument(pdfJsDoc);
  const zipBytes = await zip.generateAsync({ type: 'uint8array' });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, `${format}_images`, 'zip'),
    mimeType: 'application/zip',
    bytes: zipBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: zipBytes.byteLength,
    summaryNote: `Exported ${pdfJsDoc.numPages} ${format.toUpperCase()} images (${Math.round(scale * 72)} DPI) in a ZIP archive`,
    outputKind: 'zip',
    previewImageUrl: firstPreview,
  };
}

/**
 * 17. PDF to Word (.docx) via client-side docx builder
 */
export async function pdfToWordDocx(
  file: LoadedFile,
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const pages = await extractStructuredPdfText(file.bytes, onProgress);
  onProgress?.(92, 'Building Microsoft Word (.docx) file...');
  const { Document, Packer, Paragraph, HeadingLevel, PageBreak } = await import('docx');

  const children: Array<InstanceType<typeof Paragraph>> = [];
  pages.forEach((pg, pIdx) => {
    if (pIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    pg.lines.forEach((line, lIdx) => {
      const looksHeading = lIdx === 0 && line.length < 80;
      children.push(
        new Paragraph({
          text: line,
          heading: looksHeading ? HeadingLevel.HEADING_2 : undefined,
          spacing: { after: 120 },
        })
      );
    });
  });

  if (children.length === 0) {
    children.push(new Paragraph({ text: 'No selectable text found. Try running Offline OCR PDF on scanned documents.' }));
  }

  const wordDoc = new Document({
    sections: [{ properties: {}, children }],
  });
  const blob = await Packer.toBlob(wordDoc);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const previewText = pages.map((p) => `--- Page ${p.pageNumber} ---\n${p.fullText}`).join('\n\n');

  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, '', 'docx'),
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: bytes.byteLength,
    summaryNote: `Converted ${pages.length} page${pages.length > 1 ? 's' : ''} into an editable .docx Word document`,
    outputKind: 'docx',
    extraText: previewText,
  };
}

/**
 * 18. PDF Tables to CSV & PDF to Text
 */
export async function pdfToCsvOrText(
  file: LoadedFile,
  mode: 'csv' | 'txt',
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const pages = await extractStructuredPdfText(file.bytes, onProgress);

  if (mode === 'txt') {
    const fullText = pages
      .map((p) => `=== Page ${p.pageNumber} ===\n${p.fullText}`)
      .join('\n\n');
    const bytes = new TextEncoder().encode(fullText);
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, '', 'txt'),
      mimeType: 'text/plain;charset=utf-8',
      bytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: bytes.byteLength,
      summaryNote: `Extracted ${fullText.split(/\s+/).filter(Boolean).length.toLocaleString()} words across ${pages.length} pages`,
      outputKind: 'txt',
      extraText: fullText,
    };
  }

  // RFC-4180 CSV escaping across all detected coordinate rows
  const csvLines: string[] = [];
  pages.forEach((p) => {
    p.rows.forEach((row) => {
      const escaped = row.map((cell) => {
        if (cell.includes(',') || cell.includes('"') || cell.includes('\n')) {
          return `"${cell.replace(/"/g, '""')}"`;
        }
        return cell;
      });
      csvLines.push(escaped.join(','));
    });
  });

  const csvContent = csvLines.join('\n');
  const bytes = new TextEncoder().encode(csvContent);
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'tables', 'csv'),
    mimeType: 'text/csv;charset=utf-8',
    bytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: bytes.byteLength,
    summaryNote: `Extracted ${csvLines.length} structured table rows into CSV`,
    outputKind: 'csv',
    extraText: csvContent,
  };
}

/**
 * 19. Sequential Multi-Step Batch Pipeline Runner (Pipe-and-Filter Architecture)
 */
export async function runBatchPipeline(
  files: LoadedFile[],
  steps: PipelineStep[],
  onProgress?: (p: number, label: string) => void,
  signal?: AbortSignal
): Promise<ProcessingResult> {
  const activeSteps = steps.filter((s) => s.enabled);
  if (files.length === 0) throw new Error('Drop at least one PDF file to run the pipeline.');
  if (activeSteps.length === 0) throw new Error('Enable at least one step in your pipeline.');

  const totalOriginalBytes = files.reduce((s, f) => s + f.sizeBytes, 0);
  let currentFile: LoadedFile = files[0];
  const logNotes: string[] = [];

  // Auto-merge first if user uploaded multiple files and didn't put a merge step first
  const hasMergeFirst = activeSteps[0]?.type === 'merge';
  if (files.length > 1 && !hasMergeFirst) {
    const merged = await mergePdfs(files, undefined, signal);
    currentFile = {
      ...currentFile,
      name: 'Pipeline_Merged.pdf',
      bytes: merged.bytes,
      sizeBytes: merged.outputSizeBytes,
    };
    logNotes.push(`Merged ${files.length} files`);
  }

  for (let i = 0; i < activeSteps.length; i++) {
    if (signal?.aborted) throw new Error('Pipeline cancelled.');
    const step = activeSteps[i];
    const basePct = Math.round((i / activeSteps.length) * 100);
    onProgress?.(basePct + 5, `Step ${i + 1}/${activeSteps.length}: Running ${step.type}...`);

    if (step.type === 'merge') {
      if (files.length > 1) {
        const res = await mergePdfs(files, undefined, signal);
        currentFile = { ...currentFile, name: res.fileName, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
        logNotes.push(`Merged ${files.length} PDFs`);
      } else {
        logNotes.push('Single file passed through');
      }
    } else if (step.type === 'rotate') {
      const angle = Number(step.config.angle || 90);
      const doc = await loadPdfLibSafe(currentFile.bytes);
      doc.getPages().forEach((pg) => pg.setRotation(degrees((pg.getRotation().angle + angle) % 360)));
      const outBytes = await doc.save({ useObjectStreams: true });
      currentFile = { ...currentFile, bytes: outBytes, sizeBytes: outBytes.byteLength };
      logNotes.push(`Rotated ${angle}°`);
    } else if (step.type === 'watermark') {
      const res = await addWatermarkPdf(currentFile, {
        text: String(step.config.text || 'CONFIDENTIAL'),
        opacity: Number(step.config.opacity ?? 0.25),
        fontSize: Number(step.config.fontSize ?? 42),
        color: String(step.config.color || '#E5322D'),
        layout: (step.config.layout as 'diagonal' | 'tiled') || 'diagonal',
      });
      currentFile = { ...currentFile, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
      logNotes.push(`Watermarked "${step.config.text || 'CONFIDENTIAL'}"`);
    } else if (step.type === 'page-numbers') {
      const res = await addPageNumbersPdf(currentFile, {
        position: (step.config.position as 'bottom-center' | 'bottom-right') || 'bottom-center',
        prefix: String(step.config.prefix || ''),
        startNumber: Number(step.config.startNumber || 1),
        includeTotal: Boolean(step.config.includeTotal ?? true),
        fontSize: 10,
      });
      currentFile = { ...currentFile, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
      logNotes.push('Numbered pages');
    } else if (step.type === 'invert-grayscale') {
      const mode = (step.config.mode as 'invert' | 'grayscale' | 'invert-grayscale') || 'grayscale';
      const res = await transformPdfColors(currentFile, mode);
      currentFile = { ...currentFile, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
      logNotes.push(mode === 'invert' ? 'Inverted dark slides' : 'Grayscale applied');
    } else if (step.type === 'nup-handout') {
      const pagesPerSheet = Number(step.config.pagesPerSheet) === 4 ? 4 : 2;
      const orientation = step.config.orientation === 'portrait' ? 'portrait' : 'landscape';
      const booklet = Boolean(step.config.booklet);
      const res = await createNupHandoutPdf(
        currentFile,
        pagesPerSheet,
        orientation,
        Boolean(step.config.borders ?? true),
        undefined,
        booklet
      );
      currentFile = { ...currentFile, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
      logNotes.push(booklet ? 'Booklet layout' : `${pagesPerSheet}-Up handout`);
    } else if (step.type === 'scrub-metadata') {
      const res = await scrubPdfMetadata(currentFile);
      currentFile = { ...currentFile, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
      logNotes.push('Scrubbed metadata');
    } else if (step.type === 'compress') {
      const mode = String(step.config.mode || 'preset');
      if (mode === 'target') {
        const targetKb = Math.max(15, Number(step.config.targetKb || 500));
        const res = await compressPdfToTargetSize(currentFile, targetKb * 1024, undefined, signal);
        currentFile = { ...currentFile, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
        logNotes.push(`Compressed ≤ ${formatBytes(targetKb * 1024)}`);
      } else {
        const level = (step.config.level as 'extreme' | 'recommended' | 'light') || 'recommended';
        const res = await compressPdf(currentFile, level, undefined, signal);
        currentFile = { ...currentFile, bytes: res.bytes, sizeBytes: res.outputSizeBytes };
        logNotes.push(`Compressed (${level})`);
      }
    }
  }

  onProgress?.(100, 'Pipeline complete!');
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(files[0]?.name || 'PDFno', 'pipeline', 'pdf'),
    mimeType: 'application/pdf',
    bytes: currentFile.bytes,
    originalSizeBytes: totalOriginalBytes,
    outputSizeBytes: currentFile.bytes.byteLength,
    summaryNote: `Executed ${activeSteps.length} steps: ${logNotes.join(' → ')}`,
    outputKind: 'pdf',
  };
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image in browser.'));
    img.src = url;
  });
}

/**
 * 20. Exact Target File Size Compressor (Binary-Search DPI & JPEG Quality)
 * Finds the highest visual sharpness that lands strictly under targetBytes.
 */
export async function compressPdfToTargetSize(
  file: LoadedFile,
  targetBytes: number,
  onProgress?: (p: number, label: string) => void,
  signal?: AbortSignal
): Promise<ProcessingResult> {
  const safeTarget = Math.max(15 * 1024, Math.floor(targetBytes));
  onProgress?.(8, `Checking lossless stream compaction against ${formatBytes(safeTarget)}...`);

  const compactDoc = await loadPdfLibSafe(file.bytes);
  const compactBytes = await compactDoc.save({ useObjectStreams: true });
  if (compactBytes.byteLength <= safeTarget) {
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'compressed', 'pdf'),
      mimeType: 'application/pdf',
      bytes: compactBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: compactBytes.byteLength,
      summaryNote: `Hit target ≤ ${formatBytes(safeTarget)} losslessly (${formatBytes(compactBytes.byteLength)} — zero quality loss)`,
      outputKind: 'pdf',
    };
  }

  // Quality ladder sorted from smallest/lowest (index 0) to sharpest/largest (index 9)
  const ladder: Array<{ scale: number; quality: number; label: string }> = [
    { scale: 0.6, quality: 0.22, label: '0.60x · Q22' },
    { scale: 0.72, quality: 0.3, label: '0.72x · Q30' },
    { scale: 0.85, quality: 0.38, label: '0.85x · Q38' },
    { scale: 1.0, quality: 0.45, label: '1.00x · Q45' },
    { scale: 1.1, quality: 0.54, label: '1.10x · Q54' },
    { scale: 1.25, quality: 0.62, label: '1.25x · Q62' },
    { scale: 1.4, quality: 0.7, label: '1.40x · Q70' },
    { scale: 1.55, quality: 0.78, label: '1.55x · Q78' },
    { scale: 1.7, quality: 0.84, label: '1.70x · Q84' },
    { scale: 1.85, quality: 0.9, label: '1.85x · Q90' },
  ];

  const pdfJsDoc = await loadPdfJsDocument(file.bytes);
  const pageSizes = compactDoc.getPages().map((pg) => pg.getSize());

  async function encodeAtStep(step: { scale: number; quality: number }): Promise<Uint8Array> {
    const outDoc = await PDFDocument.create();
    for (let p = 1; p <= pdfJsDoc.numPages; p++) {
      if (signal?.aborted) throw new Error('Compression cancelled.');
      const { canvas } = await renderPageToCanvas(pdfJsDoc, p, step.scale);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', step.quality));
      const jpgBytes = blob
        ? new Uint8Array(await blob.arrayBuffer())
        : dataUrlToUint8Array(canvas.toDataURL('image/jpeg', step.quality));
      const jpgImg = await outDoc.embedJpg(jpgBytes);
      const sz = pageSizes[p - 1] || { width: 595, height: 842 };
      const np = outDoc.addPage([sz.width, sz.height]);
      np.drawImage(jpgImg, { x: 0, y: 0, width: sz.width, height: sz.height });
      canvas.width = 0;
      canvas.height = 0;
    }
    return outDoc.save({ useObjectStreams: true });
  }

  let low = 0;
  let high = ladder.length - 1;
  let bestUnder: { bytes: Uint8Array; step: (typeof ladder)[number] } | null = null;
  let smallestAttempt: { bytes: Uint8Array; step: (typeof ladder)[number] } | null = null;
  let passes = 0;

  try {
    while (low <= high) {
      if (signal?.aborted) throw new Error('Compression cancelled.');
      const mid = Math.floor((low + high) / 2);
      passes++;
      const step = ladder[mid];
      onProgress?.(
        Math.min(92, 15 + passes * 18),
        `Pass ${passes}: Testing ${step.label} for target ≤ ${formatBytes(safeTarget)}...`
      );
      const candidate = await encodeAtStep(step);

      if (!smallestAttempt || candidate.byteLength < smallestAttempt.bytes.byteLength) {
        smallestAttempt = { bytes: candidate, step };
      }

      if (candidate.byteLength <= safeTarget) {
        bestUnder = { bytes: candidate, step };
        low = mid + 1; // Try sharper quality while staying under target
      } else {
        high = mid - 1; // Need smaller file
      }
    }
  } finally {
    await destroyPdfJsDocument(pdfJsDoc);
  }

  const chosen = bestUnder || smallestAttempt!;
  const hitTarget = chosen.bytes.byteLength <= safeTarget;
  const savedPct = Math.max(
    0,
    Math.round(((file.sizeBytes - chosen.bytes.byteLength) / Math.max(1, file.sizeBytes)) * 100)
  );

  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'compressed', 'pdf'),
    mimeType: 'application/pdf',
    bytes: chosen.bytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: chosen.bytes.byteLength,
    summaryNote: hitTarget
      ? `Hit target ≤ ${formatBytes(safeTarget)}: landed at ${formatBytes(chosen.bytes.byteLength)} (${savedPct}% smaller · ${chosen.step.label} in ${passes} passes)`
      : `Minimum reachable size is ${formatBytes(chosen.bytes.byteLength)} (${savedPct}% smaller in ${passes} passes — target was ${formatBytes(safeTarget)})`,
    outputKind: 'pdf',
  };
}

/**
 * 21. Forensic Privacy Leak Report Builder
 */
export function buildForensicLeakReport(
  meta: PdfMetadataInfo,
  detectedPiiCount = 0
): ForensicLeakItem[] {
  const leaks: ForensicLeakItem[] = [];
  if (meta.author) {
    leaks.push({
      field: 'Author Identity',
      value: meta.author,
      severity: 'high',
      explanation: 'Exposes the personal or employee name stored when this PDF was authored.',
    });
  }
  if (meta.keywords) {
    leaks.push({
      field: 'Hidden Keywords',
      value: meta.keywords,
      severity: 'high',
      explanation: 'Internal tags or draft labels travel invisibly inside the file header.',
    });
  }
  if (meta.subject) {
    leaks.push({
      field: 'Subject / Notes',
      value: meta.subject,
      severity: 'medium',
      explanation: 'Embedded document description may contain internal context.',
    });
  }
  if (meta.creator || meta.producer) {
    leaks.push({
      field: 'Software Fingerprint',
      value: [meta.creator, meta.producer].filter(Boolean).join(' / '),
      severity: 'medium',
      explanation: 'Reveals the OS, corporate tool, or PDF suite version used to generate this file.',
    });
  }
  if (meta.creationDate || meta.modificationDate) {
    leaks.push({
      field: 'Exact Timestamps',
      value: [meta.creationDate, meta.modificationDate].filter(Boolean).join(' → '),
      severity: 'info',
      explanation: 'Exposes exact UTC creation and last-edited timestamps.',
    });
  }
  if (meta.title) {
    leaks.push({
      field: 'Embedded Document Title',
      value: meta.title,
      severity: 'info',
      explanation: 'Internal title shown in browser tabs even after you rename the file.',
    });
  }
  if (detectedPiiCount > 0) {
    leaks.push({
      field: 'Sensitive Text Detected',
      value: `${detectedPiiCount} potential PII item${detectedPiiCount === 1 ? '' : 's'} (emails, phones, IDs, or amounts)`,
      severity: 'high',
      explanation: 'Use True Redact PDF after scrubbing metadata to permanently burn out sensitive text.',
    });
  }
  return leaks;
}

/**
 * 22. Local PDF Form Filler — Inspect & Fill Interactive AcroForm Fields + Freeform Text
 */
export async function inspectPdfFormFields(file: LoadedFile): Promise<PdfFormFieldInfo[]> {
  const doc = await loadPdfLibSafe(file.bytes);
  const form = doc.getForm();
  const rawFields = form.getFields();
  const infos: PdfFormFieldInfo[] = [];

  for (const field of rawFields) {
    const name = field.getName();
    if (field instanceof PDFTextField) {
      infos.push({
        name,
        type: 'text',
        value: field.getText() || '',
        multiline: field.isMultiline(),
        readOnly: field.isReadOnly(),
      });
    } else if (field instanceof PDFCheckBox) {
      infos.push({
        name,
        type: 'checkbox',
        value: field.isChecked(),
        readOnly: field.isReadOnly(),
      });
    } else if (field instanceof PDFDropdown) {
      const selected = field.getSelected();
      infos.push({
        name,
        type: 'dropdown',
        value: selected[0] || '',
        options: field.getOptions(),
        readOnly: field.isReadOnly(),
      });
    } else if (field instanceof PDFRadioGroup) {
      infos.push({
        name,
        type: 'radio',
        value: field.getSelected() || '',
        options: field.getOptions(),
        readOnly: field.isReadOnly(),
      });
    }
  }
  return infos;
}

export async function fillPdfFormFields(
  file: LoadedFile,
  fieldValues: Record<string, string | boolean>,
  freeformOverlays: Array<{
    pageIndex: number;
    x: number;
    y: number;
    text: string;
    fontSize: number;
  }>,
  flattenForm: boolean
): Promise<ProcessingResult> {
  const doc = await loadPdfLibSafe(file.bytes);
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let filledCount = 0;

  for (const [name, val] of Object.entries(fieldValues)) {
    try {
      const field = form.getField(name);
      if (field instanceof PDFTextField) {
        const textVal = String(val ?? '');
        field.setText(isWinAnsiSafe(textVal) ? textVal : textVal.replace(/[^\x20-\xFF]/g, ''));
        if (textVal.trim()) filledCount++;
      } else if (field instanceof PDFCheckBox) {
        if (val) {
          field.check();
          filledCount++;
        } else {
          field.uncheck();
        }
      } else if (field instanceof PDFDropdown) {
        const str = String(val ?? '');
        if (str) {
          field.select(str);
          filledCount++;
        }
      } else if (field instanceof PDFRadioGroup) {
        const str = String(val ?? '');
        if (str) {
          field.select(str);
          filledCount++;
        }
      }
    } catch {
      // Skip non-matching or read-only fields gracefully
    }
  }

  // Draw any freeform click-to-type overlays (works on flat non-AcroForm PDFs too!)
  const pages = doc.getPages();
  for (const ov of freeformOverlays) {
    const page = pages[ov.pageIndex];
    if (!page || !ov.text.trim()) continue;
    const { width: pw, height: ph } = page.getSize();
    const pdfX = ov.x * pw;
    const pdfY = ph - ov.y * ph - ov.fontSize;
    if (isWinAnsiSafe(ov.text)) {
      page.drawText(ov.text, {
        x: pdfX,
        y: pdfY,
        size: ov.fontSize,
        font,
        color: rgb(0.1, 0.12, 0.18),
      });
    } else {
      const { pngBytes, widthPt, heightPt } = renderUnicodeTextToPngBytes(ov.text, ov.fontSize, '#1F2028', false);
      const pngImg = await doc.embedPng(pngBytes);
      page.drawImage(pngImg, { x: pdfX, y: ph - ov.y * ph - heightPt, width: widthPt, height: heightPt });
    }
    filledCount++;
  }

  if (flattenForm) {
    try {
      form.flatten();
    } catch {
      // Ignore if PDF has no AcroForm fields
    }
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, flattenForm ? 'filled_locked' : 'filled', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Saved ${filledCount} filled field${filledCount === 1 ? '' : 's'}${flattenForm ? ' and flattened form into read-only PDF' : ' (editable AcroForm preserved)'}`,
    outputKind: 'pdf',
  };
}

/**
 * 23. Unlock / Decrypt Password-Protected or Permission-Restricted PDF Locally
 * Never uploads the document or password to any server.
 */
export async function unlockPdfWithPassword(
  file: LoadedFile,
  password: string,
  onProgress?: (p: number, label: string) => void,
  signal?: AbortSignal
): Promise<ProcessingResult> {
  onProgress?.(10, 'Checking PDF encryption status locally...');

  // Fast path: if PDF is not encrypted at all, re-save cleanly without rasterization
  try {
    const plainDoc = await PDFDocument.load(file.bytes.slice(), { ignoreEncryption: false });
    const cleanBytes = await plainDoc.save({ useObjectStreams: true });
    onProgress?.(100, 'Done!');
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'unlocked', 'pdf'),
      mimeType: 'application/pdf',
      bytes: cleanBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: cleanBytes.byteLength,
      summaryNote: `PDF had no user password — saved a clean unrestricted copy (${plainDoc.getPageCount()} pages)`,
      outputKind: 'pdf',
    };
  } catch {
    // Encrypted PDF — proceed with Mozilla PDF.js local decryption
  }

  onProgress?.(18, 'Decrypting PDF stream in browser memory...');
  let pdfJsDoc;
  try {
    pdfJsDoc = await loadPdfJsDocument(file.bytes, password || undefined);
  } catch {
    throw new Error(
      password
        ? 'Incorrect password for this PDF. Double-check the password and try again.'
        : 'This PDF requires a password to open. Enter the document password on the right and click Unlock.'
    );
  }

  const outDoc = await PDFDocument.create();
  const scale = pdfJsDoc.numPages > 40 ? 2.0 : 2.5;

  try {
    for (let p = 1; p <= pdfJsDoc.numPages; p++) {
      if (signal?.aborted) throw new Error('Unlock cancelled.');
      onProgress?.(
        Math.min(92, 20 + Math.round((p / pdfJsDoc.numPages) * 72)),
        `Decrypting & rebuilding page ${p} of ${pdfJsDoc.numPages}...`
      );
      const { canvas } = await renderPageToCanvas(pdfJsDoc, p, scale);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
      const jpgBytes = blob
        ? new Uint8Array(await blob.arrayBuffer())
        : dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.95));
      const img = await outDoc.embedJpg(jpgBytes);
      const pw = canvas.width / scale;
      const ph = canvas.height / scale;
      const np = outDoc.addPage([pw, ph]);
      np.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    await destroyPdfJsDocument(pdfJsDoc);
  }

  onProgress?.(96, 'Saving unlocked PDF...');
  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'unlocked', 'pdf'),
    mimeType: 'application/pdf',
    bytes: outBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: outBytes.byteLength,
    summaryNote: `Unlocked ${outDoc.getPageCount()} pages into a password-free, unrestricted PDF`,
    outputKind: 'pdf',
  };
}

/**
 * 24. Extract Embedded Raster Images from PDF at Native Resolution (with fallback page export)
 */
export async function extractEmbeddedImagesFromPdf(
  file: LoadedFile,
  onProgress?: (p: number, label: string) => void,
  signal?: AbortSignal
): Promise<ProcessingResult> {
  const [pdfjs, pdfJsDoc, { default: JSZip }] = await Promise.all([
    getPdfJs(),
    loadPdfJsDocument(file.bytes),
    import('jszip'),
  ]);

  const extracted: Array<{ name: string; bytes: Uint8Array; previewUrl?: string }> = [];
  const seenKeys = new Set<string>();
  const baseName = file.name.replace(/\.pdf$/i, '');

  // Pass 1: Lossless native extraction of embedded JPEG (/DCTDecode) XObject image streams directly from PDF structure
  try {
    onProgress?.(18, 'Scanning PDF structure for native embedded photos...');
    const rawDoc = await PDFDocument.load(file.bytes.slice(), { ignoreEncryption: true });
    const seenFingerprints = new Set<string>();
    const indirectObjects = rawDoc.context.enumerateIndirectObjects();

    for (const [, obj] of indirectObjects) {
      if (signal?.aborted) throw new Error('Image extraction cancelled.');
      if (!(obj instanceof PDFRawStream)) continue;

      const subtype = obj.dict.get(PDFName.of('Subtype'));
      if (subtype !== PDFName.of('Image')) continue;

      const widthObj = obj.dict.get(PDFName.of('Width'));
      const heightObj = obj.dict.get(PDFName.of('Height'));
      const w = widthObj instanceof PDFNumber ? widthObj.asNumber() : 0;
      const h = heightObj instanceof PDFNumber ? heightObj.asNumber() : 0;
      if (w < 32 || h < 32) continue;

      const filter = obj.dict.get(PDFName.of('Filter'));
      let isJpeg = filter === PDFName.of('DCTDecode');
      if (!isJpeg && filter instanceof PDFArray) {
        const last = filter.get(filter.size() - 1);
        if (last === PDFName.of('DCTDecode')) isJpeg = true;
      }

      const rawBytes = obj.contents;
      if (
        !isJpeg &&
        rawBytes.length >= 3 &&
        rawBytes[0] === 0xff &&
        rawBytes[1] === 0xd8 &&
        rawBytes[2] === 0xff
      ) {
        isJpeg = true;
      }

      if (isJpeg && rawBytes.length > 256) {
        // Fingerprint to deduplicate identical repeated assets
        let fp = `${w}x${h}:${rawBytes.length}:`;
        const step = Math.max(1, Math.floor(rawBytes.length / 16));
        for (let k = 0; k < rawBytes.length; k += step) {
          fp += rawBytes[k].toString(16);
        }
        if (seenFingerprints.has(fp)) continue;
        seenFingerprints.add(fp);

        const copy = new Uint8Array(rawBytes.length);
        copy.set(rawBytes);
        const idxStr = String(extracted.length + 1).padStart(2, '0');
        const previewUrl =
          extracted.length === 0
            ? URL.createObjectURL(new Blob([copy], { type: 'image/jpeg' }))
            : undefined;
        extracted.push({
          name: `${baseName}_img${idxStr}_${w}x${h}.jpg`,
          bytes: copy,
          previewUrl,
        });
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    // Continue to PDF.js raster extraction pass
  }

  try {
    // Pass 2: PDF.js raster XObject extraction (for FlateDecode / PNG / non-JPEG embedded images)
    if (extracted.length === 0) {
    for (let p = 1; p <= pdfJsDoc.numPages; p++) {
      if (signal?.aborted) throw new Error('Image extraction cancelled.');
      onProgress?.(
        Math.min(88, Math.round((p / pdfJsDoc.numPages) * 85)),
        `Inspecting embedded images on page ${p} of ${pdfJsDoc.numPages}...`
      );

      const page = await pdfJsDoc.getPage(p);
      // Warm render on this exact page instance (BEFORE page.cleanup) so pdfjs-dist v5 populates page.objs
      const warmViewport = page.getViewport({ scale: 0.25 });
      const warmCanvas = document.createElement('canvas');
      warmCanvas.width = Math.max(1, Math.floor(warmViewport.width));
      warmCanvas.height = Math.max(1, Math.floor(warmViewport.height));
      const warmCtx = warmCanvas.getContext('2d');
      if (warmCtx) {
        await page.render({ canvasContext: warmCtx, canvas: warmCanvas, viewport: warmViewport }).promise;
      }
      warmCanvas.width = 0;
      warmCanvas.height = 0;

      const opList = await page.getOperatorList();
      const OPS = pdfjs.OPS;

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        const paintJpegOp = (OPS as Record<string, number>).paintJpegXObject;
        if (
          fn !== OPS.paintImageXObject &&
          fn !== OPS.paintInlineImageXObject &&
          fn !== OPS.paintImageXObjectRepeat &&
          (paintJpegOp === undefined || fn !== paintJpegOp)
        ) {
          continue;
        }

        const arg = opList.argsArray[i]?.[0];
        let imgObj: unknown = null;

        if (typeof arg === 'string') {
          if (seenKeys.has(arg)) continue;
          seenKeys.add(arg);
          try {
            if (page.objs.has(arg)) {
              imgObj = page.objs.get(arg);
            } else if (page.commonObjs.has(arg)) {
              imgObj = page.commonObjs.get(arg);
            }
          } catch {
            imgObj = null;
          }
        } else if (arg && typeof arg === 'object') {
          imgObj = arg;
        }

        if (!imgObj) continue;

        const isDirectBitmap =
          (typeof ImageBitmap !== 'undefined' && imgObj instanceof ImageBitmap) ||
          (typeof HTMLImageElement !== 'undefined' && imgObj instanceof HTMLImageElement) ||
          (typeof HTMLCanvasElement !== 'undefined' && imgObj instanceof HTMLCanvasElement);

        const rec = imgObj as {
          width?: number;
          height?: number;
          naturalWidth?: number;
          naturalHeight?: number;
          data?: Uint8ClampedArray | Uint8Array;
          bitmap?: ImageBitmap;
        };

        const w = rec.width || rec.naturalWidth || rec.bitmap?.width || 0;
        const h = rec.height || rec.naturalHeight || rec.bitmap?.height || 0;
        // Skip tiny spacer/mask fragments
        if (w < 32 || h < 32) continue;

        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) continue;

        let drawn = false;
        if (isDirectBitmap) {
          ctx.drawImage(imgObj as CanvasImageSource, 0, 0, w, h);
          drawn = true;
        } else if (rec.bitmap) {
          ctx.drawImage(rec.bitmap, 0, 0, w, h);
          drawn = true;
        } else if (rec.data && rec.data.length > 0) {
          const rgba = new Uint8ClampedArray(w * h * 4);
          const raw = rec.data;
          if (raw.length === w * h * 4) {
            rgba.set(raw);
            drawn = true;
          } else if (raw.length === w * h * 3) {
            for (let src = 0, dst = 0; src < raw.length; src += 3, dst += 4) {
              rgba[dst] = raw[src];
              rgba[dst + 1] = raw[src + 1];
              rgba[dst + 2] = raw[src + 2];
              rgba[dst + 3] = 255;
            }
            drawn = true;
          } else if (raw.length === w * h) {
            for (let src = 0, dst = 0; src < raw.length; src++, dst += 4) {
              const g = raw[src];
              rgba[dst] = g;
              rgba[dst + 1] = g;
              rgba[dst + 2] = g;
              rgba[dst + 3] = 255;
            }
            drawn = true;
          }
          if (drawn) {
            ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
          }
        }

        if (drawn) {
          const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
          const pngBytes = blob
            ? new Uint8Array(await blob.arrayBuffer())
            : dataUrlToUint8Array(c.toDataURL('image/png'));
          const idxStr = String(extracted.length + 1).padStart(2, '0');
          extracted.push({
            name: `${baseName}_p${p}_img${idxStr}_${w}x${h}.png`,
            bytes: pngBytes,
            previewUrl: extracted.length === 0 && blob ? URL.createObjectURL(blob) : undefined,
          });
        }
        c.width = 0;
        c.height = 0;
      }
      page.cleanup();
    }
    }

    // If PDF contains purely vector drawings/text with zero embedded raster images, export crisp page renders
    let usedFallback = false;
    if (extracted.length === 0) {
      usedFallback = true;
      const fallbackScale = pdfJsDoc.numPages > 40 ? 2.0 : 2.5;
      for (let p = 1; p <= pdfJsDoc.numPages; p++) {
        onProgress?.(
          Math.min(92, 60 + Math.round((p / pdfJsDoc.numPages) * 30)),
          `No raster XObjects found — exporting page ${p} snapshot...`
        );
        const { canvas } = await renderPageToCanvas(pdfJsDoc, p, fallbackScale);
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
        const pngBytes = blob
          ? new Uint8Array(await blob.arrayBuffer())
          : dataUrlToUint8Array(canvas.toDataURL('image/png'));
        extracted.push({
          name: buildCleanOutputName(file.name, `page_${String(p).padStart(2, '0')}`, 'png'),
          bytes: pngBytes,
          previewUrl: extracted.length === 0 && blob ? URL.createObjectURL(blob) : undefined,
        });
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    if (extracted.length === 1) {
      return {
        id: makeId('res'),
        fileName: extracted[0].name,
        mimeType: 'image/png',
        bytes: extracted[0].bytes,
        originalSizeBytes: file.sizeBytes,
        outputSizeBytes: extracted[0].bytes.byteLength,
        summaryNote: usedFallback
          ? 'No separate embedded raster images found — exported 1 crisp page PNG instead'
          : 'Extracted 1 embedded image at native resolution',
        outputKind: 'image',
        previewImageUrl: extracted[0].previewUrl,
      };
    }

    onProgress?.(94, `Zipping ${extracted.length} extracted PNG images...`);
    const zip = new JSZip();
    for (const item of extracted) {
      zip.file(item.name, item.bytes);
    }
    const zipBytes = await zip.generateAsync({ type: 'uint8array' });
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'extracted_images', 'zip'),
      mimeType: 'application/zip',
      bytes: zipBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: zipBytes.byteLength,
      summaryNote: usedFallback
        ? `No separate embedded raster photos found — exported ${extracted.length} full-page PNGs in ZIP`
        : `Extracted ${extracted.length} embedded images at native resolution into ZIP`,
      outputKind: 'zip',
      previewImageUrl: extracted[0]?.previewUrl,
    };
  } finally {
    await destroyPdfJsDocument(pdfJsDoc);
  }
}

/**
 * 25. Password-Protect PDF locally with 128-bit encryption & granular permissions
 */
export async function protectPdfWithPassword(
  file: LoadedFile,
  options: {
    userPassword: string;
    ownerPassword?: string;
    allowPrinting: boolean;
    allowCopying: boolean;
    allowModifying: boolean;
  },
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  const userPwd = options.userPassword.trim();
  const ownerPwd = (options.ownerPassword || '').trim();
  if (!userPwd && !ownerPwd) {
    throw new Error('Enter a password to lock this PDF.');
  }
  // Standard PDF legacy security handler uses ASCII/Latin-1 bytes
  if (/[^\x20-\x7E]/.test(userPwd) || /[^\x20-\x7E]/.test(ownerPwd)) {
    throw new Error('Please use standard keyboard letters, numbers, and symbols for the PDF password.');
  }

  const restricted: string[] = [];
  if (!options.allowPrinting) restricted.push('no print');
  if (!options.allowCopying) restricted.push('no copy');
  if (!options.allowModifying) restricted.push('no edit');

  if (isPdfWorkerSupported()) {
    const copyBytes = file.bytes.slice();
    const { bytes: encryptedBytes } = await runPdfWorkerJob(
      {
        op: 'protect-pdf',
        file: { id: file.id, name: file.name, sizeBytes: file.sizeBytes, bytes: copyBytes },
        userPassword: userPwd,
        ownerPassword: ownerPwd || undefined,
        allowPrinting: options.allowPrinting,
        allowCopying: options.allowCopying,
        allowModifying: options.allowModifying,
      },
      { onProgress, transfer: [copyBytes.buffer] }
    );
    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'protected', 'pdf'),
      mimeType: 'application/pdf',
      bytes: encryptedBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: encryptedBytes.byteLength,
      summaryNote: `Locked with 128-bit password encryption${restricted.length > 0 ? ` (${restricted.join(', ')})` : ''} — zero bytes uploaded`,
      outputKind: 'pdf',
    };
  }

  onProgress?.(20, 'Preparing PDF structure locally...');
  // Re-save without PDF 1.5 object streams so standard 128-bit encryption works cleanly across all PDF viewers
  const doc = await loadPdfLibSafe(file.bytes);
  const normalizedBytes = await doc.save({ useObjectStreams: false });

  onProgress?.(55, 'Encrypting PDF with 128-bit password protection...');
  const { encryptPDF } = await import('@pdfsmaller/pdf-encrypt-lite');
  const encryptedBytes = await encryptPDF(normalizedBytes, userPwd, {
    ownerPassword: ownerPwd || `${userPwd}_owner_${Math.random().toString(36).slice(2, 8)}`,
    allowPrinting: options.allowPrinting,
    allowHighQualityPrint: options.allowPrinting,
    allowCopying: options.allowCopying,
    allowExtraction: options.allowCopying,
    allowModifying: options.allowModifying,
    allowAnnotating: options.allowModifying,
    allowFillingForms: true,
    allowAssembly: options.allowModifying,
  });

  onProgress?.(95, 'Finalizing encrypted PDF...');
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'protected', 'pdf'),
    mimeType: 'application/pdf',
    bytes: encryptedBytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: encryptedBytes.byteLength,
    summaryNote: `Locked with 128-bit password encryption${restricted.length > 0 ? ` (${restricted.join(', ')})` : ''} — zero bytes uploaded`,
    outputKind: 'pdf',
  };
}



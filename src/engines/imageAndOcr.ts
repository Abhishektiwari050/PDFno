import { LoadedFile, ProcessingResult } from '../types/pdfno';
import { destroyPdfJsDocument, loadPdfJsDocument, renderPageToImageBlob } from './pdfRender';
import { buildCleanOutputName, formatBytes, makeId } from './pdfUtils';
import { isPdfWorkerSupported, runPdfWorkerJob } from './pdfWorkerClient';

function loadImageFromBytes(bytes: Uint8Array, mimeType: string): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type: mimeType }));
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode this image file in the browser.'));
    };
    img.src = url;
  });
}

function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

/**
 * Batch Image Compress, Resize, Format Convert, and Photo EXIF/GPS Scrubber.
 * Drawing onto Canvas 2D naturally strips 100% of hidden EXIF/GPS camera headers.
 */
export async function processImageStudioBatch(
  files: LoadedFile[],
  options: {
    mode: 'compress' | 'resize' | 'convert' | 'exif-scrub';
    targetMime: 'image/jpeg' | 'image/png' | 'image/webp' | 'keep';
    quality: number; // 0.1..1
    resizeMode?: 'percent' | 'pixels';
    percent?: number;
    maxWidth?: number;
    maxHeight?: number;
  },
  onProgress?: (p: number, label: string) => void
): Promise<ProcessingResult> {
  if (files.length === 0) throw new Error('Select at least one image.');
  const totalIn = files.reduce((s, f) => s + f.sizeBytes, 0);

  const outputs: Array<{ name: string; mime: string; bytes: Uint8Array }> = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(Math.round(((i + 0.5) / files.length) * 90), `Processing ${file.name}...`);
    const { img, url } = await loadImageFromBytes(file.bytes, file.mimeType);
    try {
      let targetW = img.naturalWidth || img.width || 1000;
      let targetH = img.naturalHeight || img.height || 1000;

      if (options.mode === 'resize') {
        if (options.resizeMode === 'percent') {
          const factor = Math.max(0.05, Math.min(4, (options.percent || 50) / 100));
          targetW = Math.max(1, Math.round(targetW * factor));
          targetH = Math.max(1, Math.round(targetH * factor));
        } else {
          const mw = options.maxWidth || targetW;
          const mh = options.maxHeight || targetH;
          const ratio = Math.min(mw / targetW, mh / targetH);
          targetW = Math.max(1, Math.round(targetW * ratio));
          targetH = Math.max(1, Math.round(targetH * ratio));
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d')!;

      const outMime =
        options.targetMime === 'keep'
          ? file.mimeType === 'image/png' || file.mimeType === 'image/webp'
            ? file.mimeType
            : 'image/jpeg'
          : options.targetMime;

      if (outMime === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, outMime, options.quality));
      if (!blob) throw new Error(`Failed to encode ${file.name}`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const ext = extForMime(outMime);
      const suffix =
        options.mode === 'exif-scrub'
          ? 'no_exif'
          : options.mode === 'resize'
            ? `${targetW}x${targetH}`
            : options.mode === 'compress'
              ? 'compressed'
              : '';
      outputs.push({ name: buildCleanOutputName(file.name, suffix, ext), mime: outMime, bytes });
      canvas.width = 0;
      canvas.height = 0;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  if (outputs.length === 1) {
    const one = outputs[0];
    const previewUrl = URL.createObjectURL(new Blob([one.bytes.slice()], { type: one.mime }));
    const deltaPct = Math.round(((totalIn - one.bytes.byteLength) / Math.max(1, totalIn)) * 100);
    return {
      id: makeId('res'),
      fileName: one.name,
      mimeType: one.mime,
      bytes: one.bytes,
      originalSizeBytes: totalIn,
      outputSizeBytes: one.bytes.byteLength,
      summaryNote:
        options.mode === 'exif-scrub'
          ? `Stripped 100% of hidden EXIF, GPS location & camera tags via clean pixel re-encoding`
          : deltaPct > 0
            ? `Saved ${deltaPct}% (${formatBytes(totalIn)} → ${formatBytes(one.bytes.byteLength)})`
            : `Exported ${one.name} (${formatBytes(one.bytes.byteLength)})`,
      outputKind: 'image',
      previewImageUrl: previewUrl,
    };
  }

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  outputs.forEach((o) => zip.file(o.name, o.bytes));
  const zipBytes = await zip.generateAsync({ type: 'uint8array' });
  const firstPreview = URL.createObjectURL(new Blob([outputs[0].bytes.slice()], { type: outputs[0].mime }));

  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(files[0]?.name || 'Images', `${options.mode}_${outputs.length}files`, 'zip'),
    mimeType: 'application/zip',
    bytes: zipBytes,
    originalSizeBytes: totalIn,
    outputSizeBytes: zipBytes.byteLength,
    summaryNote: `Processed ${outputs.length} images locally (${formatBytes(totalIn)} → ${formatBytes(zipBytes.byteLength)})`,
    outputKind: 'zip',
    previewImageUrl: firstPreview,
  };
}

/**
 * Interactive Smart Background Remover (Euclidean RGB Distance + Edge Feathering Alpha Ramp)
 */
export async function removeBackgroundFromImage(
  file: LoadedFile,
  keyColor: { r: number; g: number; b: number },
  tolerance: number, // 5..140
  feather: number // 0..60
): Promise<{ previewUrl: string; bytes: Uint8Array; removedPercent: number }> {
  const { img, url } = await loadImageFromBytes(file.bytes, file.mimeType);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    let transparentCount = 0;
    const totalPixels = canvas.width * canvas.height;

    for (let i = 0; i < d.length; i += 4) {
      const dr = d[i] - keyColor.r;
      const dg = d[i + 1] - keyColor.g;
      const db = d[i + 2] - keyColor.b;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist <= tolerance) {
        d[i + 3] = 0;
        transparentCount++;
      } else if (feather > 0 && dist < tolerance + feather) {
        const alphaRatio = (dist - tolerance) / feather;
        d[i + 3] = Math.round(d[i + 3] * alphaRatio);
      }
    }
    ctx.putImageData(imgData, 0, 0);

    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('Failed to generate transparent PNG.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const previewUrl = URL.createObjectURL(blob);
    canvas.width = 0;
    canvas.height = 0;

    return {
      previewUrl,
      bytes,
      removedPercent: Math.round((transparentCount / Math.max(1, totalPixels)) * 100),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Offline WASM OCR Engine powered by multi-worker architecture:
 * 1. PDF.js RendererWorker + OffscreenCanvas streams 1 page at a time (bounded RAM, 60/120fps UI)
 * 2. Tesseract.js WebAssembly Web Worker runs OCR recognition completely off the main thread
 * 3. Dedicated pdfProcessor.worker.ts embeds JPEG pages + invisible Ctrl+F word coordinates off-thread
 */
export async function runOfflineOcr(
  file: LoadedFile,
  maxPagesToScan = 5,
  onProgress?: (p: number, label: string) => void,
  signal?: AbortSignal,
  outputFormat: 'searchable-pdf' | 'txt' = 'searchable-pdf'
): Promise<ProcessingResult> {
  if (signal?.aborted) throw new Error('OCR cancelled.');
  onProgress?.(5, 'Initializing offline WebAssembly OCR worker...');
  const Tesseract = await import('tesseract.js');

  const pdfDoc = file.kind === 'pdf' ? await loadPdfJsDocument(file.bytes) : null;
  const totalPages = pdfDoc ? Math.min(pdfDoc.numPages, maxPagesToScan) : 1;

  const pageTexts: string[] = [];
  const pageWordBoxes: Array<{
    width: number;
    height: number;
    jpgBytes: Uint8Array;
    words: Array<{ text: string; x0: number; y0: number; x1: number; y1: number }>;
  }> = [];
  let totalConfidence = 0;

  let activePageIdx = 0;
  let ocrWorker: Awaited<ReturnType<typeof Tesseract.createWorker>> | null = null;
  const onAbort = () => {
    if (ocrWorker) {
      void ocrWorker.terminate().catch(() => {});
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    ocrWorker = await Tesseract.createWorker('eng', 1, {
      logger: (m: { status?: string; progress?: number }) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          const base = 15 + (activePageIdx / Math.max(1, totalPages)) * 72;
          const span = 72 / Math.max(1, totalPages);
          onProgress?.(
            Math.min(89, Math.round(base + m.progress * span)),
            `Recognizing page ${activePageIdx + 1} of ${totalPages} (${Math.round(m.progress * 100)}%)...`
          );
        }
      },
    });

    for (let i = 0; i < totalPages; i++) {
      if (signal?.aborted) {
        throw new Error('OCR cancelled.');
      }
      activePageIdx = i;
      const basePct = 15 + Math.round((i / Math.max(1, totalPages)) * 72);
      onProgress?.(basePct, `Rendering & scanning page ${i + 1} of ${totalPages}...`);

      let pageBlob: Blob;
      let pageWidth: number;
      let pageHeight: number;

      if (pdfDoc) {
        const rendered = await renderPageToImageBlob(pdfDoc, i + 1, 2.25, 'image/jpeg', 0.94);
        pageBlob = rendered.blob;
        pageWidth = rendered.width;
        pageHeight = rendered.height;
      } else {
        // Normalize uploaded image to JPEG via OffscreenCanvas (or HTMLCanvas fallback) so PDF embedding always works
        const { img, url } = await loadImageFromBytes(file.bytes, file.mimeType);
        pageWidth = img.naturalWidth || img.width || 1000;
        pageHeight = img.naturalHeight || img.height || 1000;
        if (typeof OffscreenCanvas !== 'undefined') {
          const oc = new OffscreenCanvas(pageWidth, pageHeight);
          const ctx = oc.getContext('2d')!;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, pageWidth, pageHeight);
          ctx.drawImage(img, 0, 0, pageWidth, pageHeight);
          URL.revokeObjectURL(url);
          pageBlob = await oc.convertToBlob({ type: 'image/jpeg', quality: 0.94 });
          oc.width = 0;
          oc.height = 0;
        } else {
          const canvas = document.createElement('canvas');
          canvas.width = pageWidth;
          canvas.height = pageHeight;
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, pageWidth, pageHeight);
          ctx.drawImage(img, 0, 0, pageWidth, pageHeight);
          URL.revokeObjectURL(url);
          const encoded = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.94));
          canvas.width = 0;
          canvas.height = 0;
          if (!encoded) throw new Error('Could not prepare image for OCR.');
          pageBlob = encoded;
        }
      }

      if (signal?.aborted) {
        throw new Error('OCR cancelled.');
      }

      // Recognize directly from encoded Blob inside Tesseract's Web Worker
      const { data } = await ocrWorker.recognize(pageBlob, {}, { blocks: true });
      totalConfidence += data.confidence || 0;
      pageTexts.push(
        totalPages > 1 ? `=== Page ${i + 1} ===\n${data.text.trim()}` : data.text.trim()
      );

      if (outputFormat === 'searchable-pdf') {
        const words: Array<{ text: string; x0: number; y0: number; x1: number; y1: number }> = [];
        if (data.blocks) {
          for (const block of data.blocks) {
            for (const para of block.paragraphs) {
              for (const line of para.lines) {
                for (const w of line.words) {
                  if (w.text && w.text.trim()) {
                    words.push({
                      text: w.text.trim(),
                      x0: w.bbox.x0,
                      y0: w.bbox.y0,
                      x1: w.bbox.x1,
                      y1: w.bbox.y1,
                    });
                  }
                }
              }
            }
          }
        }
        const jpgBytes = new Uint8Array(await pageBlob.arrayBuffer());
        pageWordBoxes.push({
          width: pageWidth,
          height: pageHeight,
          jpgBytes,
          words,
        });
      }

      // Yield a compositor frame between pages to guarantee smooth 60/120fps UI responsiveness
      await new Promise((resolve) =>
        typeof requestAnimationFrame === 'function' ? requestAnimationFrame(resolve) : setTimeout(resolve, 0)
      );
    }

    await ocrWorker.terminate();
    ocrWorker = null;
  } catch (err: unknown) {
    if (ocrWorker) {
      await ocrWorker.terminate().catch(() => {});
      ocrWorker = null;
    }
    if (signal?.aborted) {
      throw new Error('OCR cancelled.');
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        'Connect briefly once to download & cache the ~10 MB English OCR model. All other PDFno tools work completely offline right now.'
      );
    }
    throw new Error((err as Error)?.message || 'OCR recognition failed on this file.');
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (pdfDoc) {
      await destroyPdfJsDocument(pdfDoc);
    }
  }

  const fullText = pageTexts.join('\n\n');
  const wordCount = fullText.split(/\s+/).filter(Boolean).length;
  const avgConf = Math.round(totalConfidence / Math.max(1, totalPages));

  if (outputFormat === 'searchable-pdf') {
    onProgress?.(92, 'Embedding invisible Ctrl+F searchable text layer off-thread...');
    let pdfBytes: Uint8Array;

    if (isPdfWorkerSupported()) {
      const transfer = pageWordBoxes
        .map((pg) => pg.jpgBytes.buffer)
        .filter((buf) => buf.byteLength > 0);
      const workerResult = await runPdfWorkerJob(
        {
          op: 'build-searchable-ocr-pdf',
          pages: pageWordBoxes,
        },
        { onProgress, signal, transfer }
      );
      pdfBytes = workerResult.bytes;
    } else {
      const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
      const outDoc = await PDFDocument.create();
      const font = await outDoc.embedFont(StandardFonts.Helvetica);

      for (const pg of pageWordBoxes) {
        const pdfW = Math.max(200, pg.width * 0.5);
        const pdfH = Math.max(200, pg.height * 0.5);
        const page = outDoc.addPage([pdfW, pdfH]);
        if (pg.jpgBytes.byteLength > 0) {
          const img = await outDoc.embedJpg(pg.jpgBytes);
          page.drawImage(img, { x: 0, y: 0, width: pdfW, height: pdfH });
        }
        const scaleX = pdfW / Math.max(1, pg.width);
        const scaleY = pdfH / Math.max(1, pg.height);
        for (const w of pg.words) {
          const safeText = w.text.replace(/[^\x20-\xFF]/g, '');
          if (!safeText) continue;
          const boxH = Math.max(6, (w.y1 - w.y0) * scaleY);
          const fontSize = Math.max(6, Math.min(48, boxH * 0.85));
          const pdfX = Math.max(0, w.x0 * scaleX);
          const pdfY = Math.max(0, pdfH - w.y1 * scaleY);
          page.drawText(safeText, {
            x: pdfX,
            y: pdfY,
            size: fontSize,
            font,
            color: rgb(0, 0, 0),
            opacity: 0,
          });
        }
      }

      pdfBytes = await outDoc.save({ useObjectStreams: true });
    }

    return {
      id: makeId('res'),
      fileName: buildCleanOutputName(file.name, 'searchable_ocr', 'pdf'),
      mimeType: 'application/pdf',
      bytes: pdfBytes,
      originalSizeBytes: file.sizeBytes,
      outputSizeBytes: pdfBytes.byteLength,
      summaryNote: `Created Ctrl+F Searchable PDF with ${wordCount.toLocaleString()} indexed words across ${totalPages} page${totalPages > 1 ? 's' : ''} (${avgConf}% OCR confidence)`,
      outputKind: 'pdf',
      extraText: fullText,
    };
  }

  const bytes = new TextEncoder().encode(fullText);
  return {
    id: makeId('res'),
    fileName: buildCleanOutputName(file.name, 'ocr', 'txt'),
    mimeType: 'text/plain;charset=utf-8',
    bytes,
    originalSizeBytes: file.sizeBytes,
    outputSizeBytes: bytes.byteLength,
    summaryNote: `Extracted ${wordCount.toLocaleString()} words across ${totalPages} page${totalPages > 1 ? 's' : ''} (${avgConf}% confidence)`,
    outputKind: 'txt',
    extraText: fullText,
  };
}


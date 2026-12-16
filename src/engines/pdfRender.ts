import type { PDFDocumentProxy } from 'pdfjs-dist';
import { DiffPageResult, LoadedFile, PageDescriptor, PiiCategory, PiiMatch } from '../types/pdfno';
import { makeId } from './pdfUtils';

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

/**
 * Lazy-loads Mozilla PDF.js and wires BOTH:
 * - workerSrc (pdf.worker.min.mjs) for off-main-thread PDF parsing & decompression
 * - rendererSrc (pdf.renderer.min.mjs) for PDF.js v6 native off-main-thread RendererWorker rasterization!
 */
export async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, workerModule, rendererModule] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        import('pdfjs-dist/build/pdf.renderer.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
      const gwo = pdfjs.GlobalWorkerOptions as unknown as { rendererSrc?: string };
      gwo.rendererSrc = rendererModule.default;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

/**
 * Loads a PDFDocumentProxy safely using a defensive Uint8Array copy so pdf.js never detaches master buffers.
 * Enables OffscreenCanvas + hardware-accelerated worker rendering when supported by the browser.
 */
export async function loadPdfJsDocument(
  bytes: Uint8Array,
  password?: string
): Promise<PDFDocumentProxy> {
  const pdfjs = await getPdfJs();
  const hasOffscreen = typeof OffscreenCanvas !== 'undefined';
  const task = pdfjs.getDocument({
    data: bytes.slice(), // Defensive copy prevents detached ArrayBuffer crashes
    password,
    useSystemFonts: true,
    isOffscreenCanvasSupported: hasOffscreen,
    enableHWA: true,
  });
  try {
    return await task.promise;
  } catch (err: unknown) {
    const e = err as { name?: string; message?: string };
    if (e?.name === 'PasswordException') {
      throw new Error('This PDF is password-protected. Please unlock it or supply an unencrypted PDF.');
    }
    throw new Error(e?.message || 'Unable to parse this PDF file.');
  }
}

/**
 * Safely cleans up and destroys a PDFDocumentProxy via its loadingTask (pdfjs-dist v5+ compatible).
 */
export async function destroyPdfJsDocument(doc: PDFDocumentProxy): Promise<void> {
  try {
    await doc.cleanup();
  } catch {
    // Ignore cleanup errors if already torn down
  }
  try {
    await doc.loadingTask.destroy();
  } catch {
    // Ignore destroy errors if worker already closed
  }
}

/**
 * Renders a single 1-based page to an HTMLCanvasElement (caller should release canvas when done).
 */
export async function renderPageToCanvas(
  pdfDoc: PDFDocumentProxy,
  pageNumber1Based: number,
  scale = 1.5,
  extraRotation = 0
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const page = await pdfDoc.getPage(pageNumber1Based);
  const baseRotation = (page.rotate + extraRotation) % 360;
  const viewport = page.getViewport({ scale, rotation: baseRotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  }).promise;

  page.cleanup();
  return { canvas, width: canvas.width, height: canvas.height };
}

/**
 * Renders a single 1-based page directly to an encoded JPEG/PNG Blob off-DOM via OffscreenCanvas
 * (backed by PDF.js's RendererWorker + browser background image encoding), with automatic HTMLCanvasElement fallback.
 */
export async function renderPageToImageBlob(
  pdfDoc: PDFDocumentProxy,
  pageNumber1Based: number,
  scale = 1.5,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  quality = 0.85,
  extraRotation = 0
): Promise<{ blob: Blob; width: number; height: number }> {
  const page = await pdfDoc.getPage(pageNumber1Based);
  const baseRotation = (page.rotate + extraRotation) % 360;
  const viewport = page.getViewport({ scale, rotation: baseRotation });
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));

  if (typeof OffscreenCanvas !== 'undefined') {
    const offscreen = new OffscreenCanvas(width, height);
    const ctx = offscreen.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      await page.render({
        canvasContext: ctx as unknown as CanvasRenderingContext2D,
        canvas: offscreen as unknown as HTMLCanvasElement,
        viewport,
      }).promise;
      page.cleanup();
      const blob = await offscreen.convertToBlob({ type: mimeType, quality });
      offscreen.width = 0;
      offscreen.height = 0;
      return { blob, width, height };
    }
  }

  page.cleanup();
  const { canvas } = await renderPageToCanvas(pdfDoc, pageNumber1Based, scale, extraRotation);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, mimeType, quality));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('Failed to encode rendered PDF page.');
  return { blob, width, height };
}

const yieldToNextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });

/**
 * Viewport-driven lazy thumbnail renderer for large PDFs (50–500+ pages).
 * Returns instant PageDescriptors in milliseconds, then decodes only pages that scroll near
 * the viewport on a bounded 1-at-a-time queue that yields every frame to preserve 60/120fps.
 */
export class LazyThumbnailSession {
  private docs = new Map<string, PDFDocumentProxy>();
  private filesById = new Map<string, LoadedFile>();
  private cache = new Map<string, string>();
  private pending = new Map<string, Array<(url: string) => void>>();
  private queue: Array<{ key: string; fileId: string; pageIndex: number }> = [];
  private queuedKeys = new Set<string>();
  private running = false;
  private destroyed = false;
  private totalPages = 0;

  async init(files: LoadedFile[], signal?: AbortSignal): Promise<PageDescriptor[]> {
    const descriptors: PageDescriptor[] = [];
    for (const file of files) {
      if (signal?.aborted || this.destroyed) throw new Error('Operation cancelled.');
      this.filesById.set(file.id, file);
      const doc = await loadPdfJsDocument(file.bytes);
      if (signal?.aborted || this.destroyed) {
        await destroyPdfJsDocument(doc);
        throw new Error('Operation cancelled.');
      }
      this.docs.set(file.id, doc);
      const numPages = doc.numPages;
      this.totalPages += numPages;
      for (let p = 0; p < numPages; p++) {
        descriptors.push({
          id: makeId('pg'),
          sourceFileId: file.id,
          sourceFileName: file.name,
          sourcePageIndex: p,
          rotation: 0,
          thumbnailUrl: '',
          selected: false,
          width: 300,
          height: 400,
        });
      }
    }
    return descriptors;
  }

  getCached(fileId: string, pageIndex: number): string | undefined {
    return this.cache.get(`${fileId}:${pageIndex}`);
  }

  request(fileId: string, pageIndex: number, onReady: (url: string) => void): () => void {
    const key = `${fileId}:${pageIndex}`;
    const existing = this.cache.get(key);
    if (existing) {
      onReady(existing);
      return () => {};
    }
    const listeners = this.pending.get(key) || [];
    listeners.push(onReady);
    this.pending.set(key, listeners);

    if (!this.queuedKeys.has(key)) {
      this.queuedKeys.add(key);
      // Prioritize newly visible items near the front of the queue so fast scrolling feels instant
      this.queue.unshift({ key, fileId, pageIndex });
      if (!this.running) {
        void this.pump();
      }
    }

    return () => {
      const list = this.pending.get(key);
      if (!list) return;
      const filtered = list.filter((fn) => fn !== onReady);
      if (filtered.length === 0) {
        this.pending.delete(key);
      } else {
        this.pending.set(key, filtered);
      }
    };
  }

  private async pump(): Promise<void> {
    this.running = true;
    const thumbScale = this.totalPages > 40 ? 0.35 : this.totalPages > 15 ? 0.45 : 0.55;

    while (this.queue.length > 0 && !this.destroyed) {
      const job = this.queue.shift()!;
      this.queuedKeys.delete(job.key);

      // Skip if caller already scrolled far away and unsubscribed
      if (!this.pending.has(job.key) || this.cache.has(job.key)) continue;

      const doc = this.docs.get(job.fileId);
      if (!doc) continue;

      try {
        const { blob } = await renderPageToImageBlob(doc, job.pageIndex + 1, thumbScale, 'image/jpeg', 0.78);
        if (this.destroyed) {
          break;
        }
        const url = URL.createObjectURL(blob);

        this.cache.set(job.key, url);
        const callbacks = this.pending.get(job.key) || [];
        this.pending.delete(job.key);
        callbacks.forEach((cb) => cb(url));
      } catch {
        this.pending.delete(job.key);
      }

      // Yield to the browser's compositor frame so 60/120fps scrolling never drops a frame
      await yieldToNextFrame();
    }

    this.running = false;
  }

  async destroy(): Promise<void> {
    this.destroyed = true;
    this.queue = [];
    this.queuedKeys.clear();
    this.pending.clear();
    for (const url of this.cache.values()) {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    }
    this.cache.clear();
    const docs = Array.from(this.docs.values());
    this.docs.clear();
    await Promise.all(docs.map((d) => destroyPdfJsDocument(d)));
  }
}

/**
 * Renders thumbnails for one or more PDF files using a bounded sequential queue so memory stays rock-solid.
 */
export async function buildPageDescriptorsForFiles(
  files: LoadedFile[],
  onProgress?: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<PageDescriptor[]> {
  const descriptors: PageDescriptor[] = [];
  const totalEstimated = files.reduce((sum, f) => sum + (f.pageCount || 1), 0);
  let processed = 0;

  for (const file of files) {
    if (signal?.aborted) throw new Error('Operation cancelled.');
    const pdfDoc = await loadPdfJsDocument(file.bytes);
    const numPages = pdfDoc.numPages;
    // Dynamically throttle thumbnail scale on large docs to prevent mobile GPU OOM
    const thumbScale = numPages > 40 ? 0.35 : numPages > 15 ? 0.45 : 0.55;

    for (let p = 1; p <= numPages; p++) {
      if (signal?.aborted) {
        await destroyPdfJsDocument(pdfDoc);
        throw new Error('Operation cancelled.');
      }
      const { blob, width, height } = await renderPageToImageBlob(pdfDoc, p, thumbScale, 'image/jpeg', 0.78);
      const thumbnailUrl = URL.createObjectURL(blob);

      descriptors.push({
        id: makeId('pg'),
        sourceFileId: file.id,
        sourceFileName: file.name,
        sourcePageIndex: p - 1,
        rotation: 0,
        thumbnailUrl,
        selected: false,
        width,
        height,
      });

      processed++;
      onProgress?.(
        Math.min(99, Math.round((processed / Math.max(1, totalEstimated)) * 100)),
        `Rendering page ${p} of ${numPages} (${file.name})`
      );

      // Yield each frame so UI stays responsive at 60/120fps
      await yieldToNextFrame();
    }
    await destroyPdfJsDocument(pdfDoc);
  }

  return descriptors;
}

export interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Extracts structured text lines + positioned items per page for TXT, DOCX, CSV, and Diff engines.
 */
export async function extractStructuredPdfText(
  bytes: Uint8Array,
  onProgress?: (percent: number, label: string) => void
): Promise<Array<{ pageNumber: number; lines: string[]; rows: string[][]; fullText: string }>> {
  const pdfDoc = await loadPdfJsDocument(bytes);
  const pages: Array<{ pageNumber: number; lines: string[]; rows: string[][]; fullText: string }> = [];

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    onProgress?.(Math.round((p / pdfDoc.numPages) * 90), `Reading text on page ${p} of ${pdfDoc.numPages}`);
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    const items: PositionedTextItem[] = [];

    for (const raw of content.items) {
      if ('str' in raw && raw.str.trim().length > 0) {
        const tx = raw.transform;
        items.push({
          str: raw.str,
          x: tx[4],
          y: tx[5],
          width: raw.width || 0,
          height: Math.abs(tx[3]) || 10,
        });
      }
    }

    // Cluster items into horizontal rows by Y coordinate within +-4.5pt
    const rowBuckets: Array<{ y: number; items: PositionedTextItem[] }> = [];
    for (const item of items) {
      const existing = rowBuckets.find((b) => Math.abs(b.y - item.y) <= 4.5);
      if (existing) {
        existing.items.push(item);
      } else {
        rowBuckets.push({ y: item.y, items: [item] });
      }
    }

    // PDF Y increases upward -> sort descending for top-to-bottom reading order
    rowBuckets.sort((a, b) => b.y - a.y);

    const lines: string[] = [];
    const rows: string[][] = [];

    for (const bucket of rowBuckets) {
      bucket.items.sort((a, b) => a.x - b.x);
      // Group into cells if horizontal gap > 14pt, otherwise join as words
      const cells: string[] = [];
      let currentCell = '';
      let prevEnd = -9999;

      for (const it of bucket.items) {
        if (prevEnd === -9999) {
          currentCell = it.str.trim();
        } else {
          const gap = it.x - prevEnd;
          if (gap > 16) {
            cells.push(currentCell.trim());
            currentCell = it.str.trim();
          } else {
            currentCell += (gap > 2 ? ' ' : '') + it.str.trim();
          }
        }
        prevEnd = it.x + Math.max(it.width, it.str.length * 4);
      }
      if (currentCell.trim()) cells.push(currentCell.trim());
      if (cells.length > 0) {
        rows.push(cells);
        lines.push(cells.join('  '));
      }
    }

    pages.push({
      pageNumber: p,
      lines,
      rows,
      fullText: lines.join('\n'),
    });
    page.cleanup();
  }

  await destroyPdfJsDocument(pdfDoc);
  return pages;
}

/**
 * Visual Side-by-Side PDF Diff Engine:
 * Renders matched pages at identical dimensions, calculates Manhattan RGB pixel distance,
 * highlights changed pixels in vibrant crimson (#E5322D), and computes line-by-line text deltas.
 */
export async function compareTwoPdfs(
  fileA: LoadedFile,
  fileB: LoadedFile,
  onProgress?: (percent: number, label: string) => void,
  signal?: AbortSignal
): Promise<DiffPageResult[]> {
  const [docA, docB, textA, textB] = await Promise.all([
    loadPdfJsDocument(fileA.bytes),
    loadPdfJsDocument(fileB.bytes),
    extractStructuredPdfText(fileA.bytes),
    extractStructuredPdfText(fileB.bytes),
  ]);

  const maxPages = Math.max(docA.numPages, docB.numPages);
  const results: DiffPageResult[] = [];
  const renderScale = maxPages > 12 ? 0.9 : 1.25;

  for (let p = 1; p <= maxPages; p++) {
    if (signal?.aborted) {
      await destroyPdfJsDocument(docA);
      await destroyPdfJsDocument(docB);
      throw new Error('Comparison cancelled.');
    }
    onProgress?.(Math.round((p / maxPages) * 95), `Comparing page ${p} of ${maxPages}`);

    let canvasA: HTMLCanvasElement;
    let canvasB: HTMLCanvasElement;

    if (p <= docA.numPages) {
      canvasA = (await renderPageToCanvas(docA, p, renderScale)).canvas;
    } else {
      canvasA = document.createElement('canvas');
      canvasA.width = 600;
      canvasA.height = 800;
      const c = canvasA.getContext('2d')!;
      c.fillStyle = '#FFFFFF';
      c.fillRect(0, 0, 600, 800);
    }

    if (p <= docB.numPages) {
      canvasB = (await renderPageToCanvas(docB, p, renderScale)).canvas;
    } else {
      canvasB = document.createElement('canvas');
      canvasB.width = canvasA.width;
      canvasB.height = canvasA.height;
      const c = canvasB.getContext('2d')!;
      c.fillStyle = '#FFFFFF';
      c.fillRect(0, 0, canvasB.width, canvasB.height);
    }

    const w = Math.max(canvasA.width, canvasB.width);
    const h = Math.max(canvasA.height, canvasB.height);

    // Normalize both onto identical dimensions for pixel diffing
    const normA = document.createElement('canvas');
    normA.width = w;
    normA.height = h;
    const ctxA = normA.getContext('2d', { willReadFrequently: true })!;
    ctxA.fillStyle = '#FFFFFF';
    ctxA.fillRect(0, 0, w, h);
    ctxA.drawImage(canvasA, 0, 0);

    const normB = document.createElement('canvas');
    normB.width = w;
    normB.height = h;
    const ctxB = normB.getContext('2d', { willReadFrequently: true })!;
    ctxB.fillStyle = '#FFFFFF';
    ctxB.fillRect(0, 0, w, h);
    ctxB.drawImage(canvasB, 0, 0);

    const dataA = ctxA.getImageData(0, 0, w, h).data;
    const dataB = ctxB.getImageData(0, 0, w, h).data;

    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = w;
    diffCanvas.height = h;
    const diffCtx = diffCanvas.getContext('2d')!;
    const diffImg = diffCtx.createImageData(w, h);
    const out = diffImg.data;

    let changedPixels = 0;
    const totalPixels = w * h;

    for (let i = 0; i < dataA.length; i += 4) {
      const dr = Math.abs(dataA[i] - dataB[i]);
      const dg = Math.abs(dataA[i + 1] - dataB[i + 1]);
      const db = Math.abs(dataA[i + 2] - dataB[i + 2]);
      if (dr + dg + db > 32) {
        changedPixels++;
        // Vibrant crimson highlight (#E5322D) on changed pixels
        out[i] = 229;
        out[i + 1] = 50;
        out[i + 2] = 45;
        out[i + 3] = 255;
      } else {
        // Faint ghosted original so user sees exact spatial context
        const lum = Math.round(dataB[i] * 0.299 + dataB[i + 1] * 0.587 + dataB[i + 2] * 0.114);
        const faded = Math.min(255, Math.round(255 - (255 - lum) * 0.22));
        out[i] = faded;
        out[i + 1] = faded;
        out[i + 2] = faded;
        out[i + 3] = 255;
      }
    }
    diffCtx.putImageData(diffImg, 0, 0);

    const [blobA, blobB, blobDiff] = await Promise.all([
      new Promise<Blob | null>((r) => normA.toBlob(r, 'image/jpeg', 0.85)),
      new Promise<Blob | null>((r) => normB.toBlob(r, 'image/jpeg', 0.85)),
      new Promise<Blob | null>((r) => diffCanvas.toBlob(r, 'image/png')),
    ]);

    const leftLines = textA[p - 1]?.lines || [];
    const rightLines = textB[p - 1]?.lines || [];
    const leftSet = new Set(leftLines);
    const rightSet = new Set(rightLines);
    const addedLines = rightLines.filter((l) => !leftSet.has(l));
    const removedLines = leftLines.filter((l) => !rightSet.has(l));

    results.push({
      pageNumber: p,
      leftUrl: blobA ? URL.createObjectURL(blobA) : normA.toDataURL('image/jpeg', 0.82),
      rightUrl: blobB ? URL.createObjectURL(blobB) : normB.toDataURL('image/jpeg', 0.82),
      diffUrl: blobDiff ? URL.createObjectURL(blobDiff) : diffCanvas.toDataURL('image/png'),
      changedPercent: Number(((changedPixels / Math.max(1, totalPixels)) * 100).toFixed(2)),
      leftText: textA[p - 1]?.fullText || '',
      rightText: textB[p - 1]?.fullText || '',
      addedLines,
      removedLines,
    });

    // Clean up all temporary canvases
    [canvasA, canvasB, normA, normB, diffCanvas].forEach((c) => {
      c.width = 0;
      c.height = 0;
    });
  }

  await destroyPdfJsDocument(docA);
  await destroyPdfJsDocument(docB);
  return results;
}

const PII_PATTERNS: Array<{ category: PiiCategory; label: string; regex: RegExp }> = [
  {
    category: 'email',
    label: 'Email',
    regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  },
  {
    category: 'ssn',
    label: 'Tax ID / SSN',
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    category: 'phone',
    label: 'Phone',
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
  },
  {
    category: 'account',
    label: 'Account / Card',
    regex: /\b(?:\d{4}[\s-]?){3}\d{4}\b|\b\d{9,12}\b/g,
  },
  {
    category: 'currency',
    label: 'Financial Amount',
    regex: /\$\d{1,3}(?:,\d{3})+(?:\.\d{2})?/g,
  },
];

/**
 * Local Smart PII Auto-Scanner:
 * Inspects every page's PDF.js text layer and returns exact normalized bounding boxes
 * for Emails, Phone numbers, SSNs/Tax IDs, Account/Card numbers, Financial amounts, and custom keywords.
 */
export async function scanPdfForPiiMatches(
  bytes: Uint8Array,
  customKeyword?: string
): Promise<PiiMatch[]> {
  const pdfDoc = await loadPdfJsDocument(bytes);
  const matches: PiiMatch[] = [];
  const trimmedKeyword = (customKeyword || '').trim();

  const activePatterns = [...PII_PATTERNS];
  if (trimmedKeyword.length >= 2) {
    const escaped = trimmedKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    activePatterns.unshift({
      category: 'custom',
      label: 'Custom Match',
      regex: new RegExp(escaped, 'gi'),
    });
  }

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });
    const content = await page.getTextContent();

    for (const raw of content.items) {
      if (!('str' in raw) || !raw.str || raw.str.trim().length === 0) continue;
      const str = raw.str;
      const tx = raw.transform; // [scaleX, skewY, skewX, scaleY, pdfX, pdfY]
      const itemW = Math.max(8, raw.width || str.length * Math.abs(tx[0] || 10) * 0.55);
      const itemH = Math.max(10, Math.abs(tx[3]) || Math.abs(tx[0]) || 12);
      const pdfX = tx[4];
      const pdfY = tx[5];

      // Convert PDF coordinates (origin bottom-left) to viewport coordinates (origin top-left)
      const [vx1, vy1] = viewport.convertToViewportPoint(pdfX, pdfY - itemH * 0.2);
      const [vx2, vy2] = viewport.convertToViewportPoint(pdfX + itemW, pdfY + itemH * 1.05);
      const minX = Math.min(vx1, vx2);
      const maxX = Math.max(vx1, vx2);
      const minY = Math.min(vy1, vy2);
      const maxY = Math.max(vy1, vy2);
      const boxW = Math.max(4, maxX - minX);
      const boxH = Math.max(10, maxY - minY);

      const seenRanges: Array<[number, number]> = [];

      for (const pat of activePatterns) {
        pat.regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = pat.regex.exec(str)) !== null) {
          const startIdx = m.index;
          const endIdx = startIdx + m[0].length;
          // Avoid double-tagging overlapping spans (e.g. custom match + email)
          if (seenRanges.some(([s, e]) => startIdx < e && endIdx > s)) continue;
          seenRanges.push([startIdx, endIdx]);

          const startRatio = startIdx / Math.max(1, str.length);
          const lenRatio = m[0].length / Math.max(1, str.length);

          const padX = 0.004;
          const padY = 0.003;
          const normX = Math.max(0, (minX + boxW * startRatio) / viewport.width - padX);
          const normY = Math.max(0, minY / viewport.height - padY);
          const normW = Math.min(1 - normX, (boxW * lenRatio) / viewport.width + padX * 2);
          const normH = Math.min(1 - normY, boxH / viewport.height + padY * 2);

          matches.push({
            id: makeId('pii'),
            category: pat.category,
            label: pat.label,
            text: m[0],
            pageIndex: p - 1,
            x: normX,
            y: normY,
            width: Math.max(0.04, normW),
            height: Math.max(0.018, normH),
            selected: true,
          });
        }
      }
    }
    page.cleanup();
  }

  await destroyPdfJsDocument(pdfDoc);
  return matches;
}


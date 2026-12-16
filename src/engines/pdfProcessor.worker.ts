/// <reference lib="webworker" />
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

export interface WorkerFileInput {
  id: string;
  name: string;
  sizeBytes: number;
  bytes: Uint8Array;
}

export interface WorkerPageDescriptor {
  sourceFileId: string;
  sourcePageIndex: number;
  rotation: number;
  isBlank?: boolean;
}

export interface WorkerOcrPageInput {
  width: number;
  height: number;
  jpgBytes: Uint8Array;
  words: Array<{ text: string; x0: number; y0: number; x1: number; y1: number }>;
}

export interface WorkerZipEntry {
  fileName: string;
  bytes: Uint8Array;
}

export type PdfWorkerRequest =
  | {
      jobId: string;
      op: 'merge-pdfs';
      files: WorkerFileInput[];
    }
  | {
      jobId: string;
      op: 'assemble-pages';
      files: WorkerFileInput[];
      descriptors: WorkerPageDescriptor[];
    }
  | {
      jobId: string;
      op: 'split-pdf';
      file: WorkerFileInput;
      mode: 'ranges' | 'interval' | 'single';
      rangeText?: string;
      interval?: number;
    }
  | {
      jobId: string;
      op: 'crop-pdf';
      file: WorkerFileInput;
      margins: { top: number; right: number; bottom: number; left: number };
      applyTo: 'all' | 'current';
      currentPageIndex: number;
    }
  | {
      jobId: string;
      op: 'protect-pdf';
      file: WorkerFileInput;
      userPassword: string;
      ownerPassword?: string;
      allowPrinting: boolean;
      allowCopying: boolean;
      allowModifying: boolean;
    }
  | {
      jobId: string;
      op: 'build-searchable-ocr-pdf';
      pages: WorkerOcrPageInput[];
    }
  | {
      jobId: string;
      op: 'bundle-zip';
      entries: WorkerZipEntry[];
    };

export type PdfWorkerResponse =
  | {
      jobId: string;
      type: 'progress';
      percent: number;
      label: string;
    }
  | {
      jobId: string;
      type: 'done';
      bytes: Uint8Array;
      meta: Record<string, string | number>;
    }
  | {
      jobId: string;
      type: 'error';
      message: string;
    };

const ctx: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

function emitProgress(jobId: string, percent: number, label: string): void {
  const msg: PdfWorkerResponse = { jobId, type: 'progress', percent, label };
  ctx.postMessage(msg);
}

function emitDone(jobId: string, bytes: Uint8Array, meta: Record<string, string | number>): void {
  // Ensure clean standalone ArrayBuffer so zero-copy transfer never fails on subarrays
  const clean =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes
      : bytes.slice();
  const msg: PdfWorkerResponse = { jobId, type: 'done', bytes: clean, meta };
  ctx.postMessage(msg, [clean.buffer]);
}

function emitError(jobId: string, err: unknown): void {
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Worker PDF processing failed.';
  const msg: PdfWorkerResponse = { jobId, type: 'error', message };
  ctx.postMessage(msg);
}

async function loadPdfSafe(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (err: unknown) {
    const msg = (err as Error)?.message || '';
    if (msg.toLowerCase().includes('encrypt')) {
      throw new Error(
        'This PDF is password-encrypted. Please provide an unlocked PDF or use Flatten & Repair.'
      );
    }
    throw new Error(
      'This PDF has a damaged structure. Try running "Flatten & Repair" to visually rebuild a clean copy.'
    );
  }
}

function parsePageRangeWorker(rangeInput: string, totalPages: number): number[] {
  const cleaned = rangeInput.trim().toLowerCase();
  if (!cleaned) return [];
  const result: number[] = [];
  const seen = new Set<number>();
  const parts = cleaned.split(/[,;]+/);

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    if (part === 'odd') {
      for (let i = 0; i < totalPages; i += 2) {
        if (!seen.has(i)) {
          seen.add(i);
          result.push(i);
        }
      }
      continue;
    }
    if (part === 'even') {
      for (let i = 1; i < totalPages; i += 2) {
        if (!seen.has(i)) {
          seen.add(i);
          result.push(i);
        }
      }
      continue;
    }
    const dashMatch = part.match(/^(\d+)\s*-\s*(\d+|end)$/);
    if (dashMatch) {
      const start = Math.max(1, parseInt(dashMatch[1], 10));
      const end =
        dashMatch[2] === 'end' ? totalPages : Math.min(totalPages, parseInt(dashMatch[2], 10));
      if (start <= end) {
        for (let p = start; p <= end; p++) {
          const idx = p - 1;
          if (!seen.has(idx)) {
            seen.add(idx);
            result.push(idx);
          }
        }
      }
      continue;
    }
    const single = parseInt(part, 10);
    if (!Number.isNaN(single) && single >= 1 && single <= totalPages) {
      const idx = single - 1;
      if (!seen.has(idx)) {
        seen.add(idx);
        result.push(idx);
      }
    }
  }
  return result;
}

ctx.onmessage = async (event: MessageEvent<PdfWorkerRequest>) => {
  const req = event.data;
  if (!req || !req.jobId) return;

  try {
    switch (req.op) {
      case 'merge-pdfs': {
        const outDoc = await PDFDocument.create();
        let totalPages = 0;
        for (let i = 0; i < req.files.length; i++) {
          const file = req.files[i];
          emitProgress(
            req.jobId,
            Math.round(((i + 0.5) / Math.max(1, req.files.length)) * 90),
            `Merging ${file.name} (${i + 1}/${req.files.length})...`
          );
          const srcDoc = await loadPdfSafe(file.bytes);
          const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
          copied.forEach((p) => outDoc.addPage(p));
          totalPages += copied.length;
        }
        emitProgress(req.jobId, 96, 'Finalizing merged PDF...');
        const outBytes = await outDoc.save({ useObjectStreams: true });
        emitDone(req.jobId, outBytes, { totalPages });
        break;
      }

      case 'assemble-pages': {
        if (req.descriptors.length === 0) {
          throw new Error('At least one page must remain in the document.');
        }
        const fileMap = new Map<string, WorkerFileInput>();
        req.files.forEach((f) => fileMap.set(f.id, f));
        const loadedDocs = new Map<string, PDFDocument>();
        const outDoc = await PDFDocument.create();

        for (let i = 0; i < req.descriptors.length; i++) {
          const desc = req.descriptors[i];
          if (i % 2 === 0 || i === req.descriptors.length - 1) {
            emitProgress(
              req.jobId,
              Math.round(((i + 1) / req.descriptors.length) * 90),
              `Assembling page ${i + 1} of ${req.descriptors.length}`
            );
          }
          if (desc.isBlank || desc.sourcePageIndex < 0) {
            outDoc.addPage([595.28, 841.89]);
            continue;
          }
          let srcDoc = loadedDocs.get(desc.sourceFileId);
          if (!srcDoc) {
            const f = fileMap.get(desc.sourceFileId);
            if (!f) continue;
            srcDoc = await loadPdfSafe(f.bytes);
            loadedDocs.set(desc.sourceFileId, srcDoc);
          }
          const [copied] = await outDoc.copyPages(srcDoc, [desc.sourcePageIndex]);
          if (desc.rotation !== 0) {
            const current = copied.getRotation().angle;
            copied.setRotation(degrees((current + desc.rotation) % 360));
          }
          outDoc.addPage(copied);
        }

        emitProgress(req.jobId, 96, 'Saving organized PDF...');
        const outBytes = await outDoc.save({ useObjectStreams: true });
        emitDone(req.jobId, outBytes, { pageCount: req.descriptors.length });
        break;
      }

      case 'split-pdf': {
        const srcDoc = await loadPdfSafe(req.file.bytes);
        const total = srcDoc.getPageCount();
        const baseName = req.file.name.replace(/\.pdf$/i, '');

        if (req.mode === 'ranges') {
          const indices = parsePageRangeWorker(req.rangeText || `1-${total}`, total);
          if (indices.length === 0) {
            throw new Error(`No valid pages matched "${req.rangeText}". Try e.g. 1-3, 5.`);
          }
          emitProgress(req.jobId, 50, `Extracting ${indices.length} pages...`);
          const outDoc = await PDFDocument.create();
          const copied = await outDoc.copyPages(srcDoc, indices);
          copied.forEach((p) => outDoc.addPage(p));
          const outBytes = await outDoc.save({ useObjectStreams: true });
          emitDone(req.jobId, outBytes, {
            outputKind: 'pdf',
            count: indices.length,
            totalPages: total,
          });
          break;
        }

        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        const step = req.mode === 'single' ? 1 : Math.max(1, req.interval || 1);
        let partNum = 1;

        for (let start = 0; start < total; start += step) {
          const end = Math.min(total, start + step);
          const indices: number[] = [];
          for (let i = start; i < end; i++) indices.push(i);
          const partDoc = await PDFDocument.create();
          const copied = await partDoc.copyPages(srcDoc, indices);
          copied.forEach((p) => partDoc.addPage(p));
          const partBytes = await partDoc.save({ useObjectStreams: true });
          zip.file(`${baseName}_part_${String(partNum).padStart(2, '0')}.pdf`, partBytes);
          partNum++;
          emitProgress(req.jobId, Math.round((end / total) * 88), `Building split part ${partNum - 1}...`);
        }

        emitProgress(req.jobId, 94, 'Packaging split ZIP archive...');
        const zipBytes = await zip.generateAsync({ type: 'uint8array' });
        emitDone(req.jobId, zipBytes, {
          outputKind: 'zip',
          parts: partNum - 1,
          totalPages: total,
        });
        break;
      }

      case 'crop-pdf': {
        const doc = await loadPdfSafe(req.file.bytes);
        const pages = doc.getPages();
        const targetIndices =
          req.applyTo === 'all'
            ? pages.map((_, i) => i)
            : [Math.min(req.currentPageIndex, pages.length - 1)];

        for (const idx of targetIndices) {
          const page = pages[idx];
          const box = page.getCropBox();
          const newX = box.x + box.width * req.margins.left;
          const newY = box.y + box.height * req.margins.bottom;
          const newW = Math.max(36, box.width * (1 - req.margins.left - req.margins.right));
          const newH = Math.max(36, box.height * (1 - req.margins.top - req.margins.bottom));
          page.setCropBox(newX, newY, newW, newH);
          page.setMediaBox(newX, newY, newW, newH);
        }

        const outBytes = await doc.save({ useObjectStreams: true });
        emitDone(req.jobId, outBytes, { count: targetIndices.length });
        break;
      }

      case 'protect-pdf': {
        emitProgress(req.jobId, 20, 'Preparing PDF structure off-thread...');
        const doc = await loadPdfSafe(req.file.bytes);
        const normalizedBytes = await doc.save({ useObjectStreams: false });

        emitProgress(req.jobId, 55, 'Encrypting PDF with 128-bit password protection...');
        const { encryptPDF } = await import('@pdfsmaller/pdf-encrypt-lite');
        const encryptedBytes = await encryptPDF(normalizedBytes, req.userPassword, {
          ownerPassword:
            req.ownerPassword ||
            `${req.userPassword}_owner_${Math.random().toString(36).slice(2, 8)}`,
          allowPrinting: req.allowPrinting,
          allowHighQualityPrint: req.allowPrinting,
          allowCopying: req.allowCopying,
          allowExtraction: req.allowCopying,
          allowModifying: req.allowModifying,
          allowAnnotating: req.allowModifying,
          allowFillingForms: true,
          allowAssembly: req.allowModifying,
        });

        emitProgress(req.jobId, 95, 'Finalizing encrypted PDF...');
        emitDone(req.jobId, encryptedBytes, {});
        break;
      }

      case 'build-searchable-ocr-pdf': {
        emitProgress(req.jobId, 92, 'Embedding invisible Ctrl+F text layer off-thread...');
        const outDoc = await PDFDocument.create();
        const font = await outDoc.embedFont(StandardFonts.Helvetica);

        for (let i = 0; i < req.pages.length; i++) {
          const pg = req.pages[i];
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

        const pdfBytes = await outDoc.save({ useObjectStreams: true });
        emitDone(req.jobId, pdfBytes, { pageCount: req.pages.length });
        break;
      }

      case 'bundle-zip': {
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        const usedNames = new Map<string, number>();

        const uniqueName = (rawName: string): string => {
          const clean = rawName || 'output.bin';
          const count = usedNames.get(clean) || 0;
          usedNames.set(clean, count + 1);
          if (count === 0) return clean;
          const dot = clean.lastIndexOf('.');
          return dot > 0
            ? `${clean.slice(0, dot)}_${count + 1}${clean.slice(dot)}`
            : `${clean}_${count + 1}`;
        };

        for (const entry of req.entries) {
          zip.file(uniqueName(entry.fileName), entry.bytes);
        }

        const zipBytes = await zip.generateAsync({ type: 'uint8array' });
        emitDone(req.jobId, zipBytes, { count: req.entries.length });
        break;
      }
    }
  } catch (err) {
    emitError(req.jobId, err);
  }
};

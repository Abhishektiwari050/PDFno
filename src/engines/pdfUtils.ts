import { LoadedFile, ProcessingResult } from '../types/pdfno';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function makeId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

const KNOWN_OUTPUT_SUFFIXES =
  /(?:_(?:merged(?:_\d+files)?|compressed|redacted|edited|signed|protected|unlocked|watermarked|numbered|scrubbed|cropped|repaired_flat|repaired|flattened|invert-grayscale|invert|grayscale|scanned|combined|searchable|extracted|trimmed|split|organized|handout|booklet|ocr|pipeline))+$/i;

/**
 * Produces clean, readable, OS-safe output filenames without stacking repeated tool suffixes
 * when files are handed off between tools (e.g. Report_compressed.pdf -> Report_protected.pdf).
 */
export function buildCleanOutputName(
  sourceName: string,
  suffix: string,
  ext = 'pdf'
): string {
  const cleanExt = ext.replace(/^\./, '').toLowerCase();
  const withoutExt = sourceName.replace(/\.[^.]+$/, '');
  const stripped = withoutExt.replace(KNOWN_OUTPUT_SUFFIXES, '');
  const safeBase =
    stripped
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 72) || 'PDFno_Document';
  const cleanSuffix = suffix ? (suffix.startsWith('_') ? suffix : `_${suffix}`) : '';
  return `${safeBase}${cleanSuffix}.${cleanExt}`;
}

/**
 * Splits a filename into base stem + locked extension (e.g. "report.pdf" -> { stem: "report", ext: ".pdf" }).
 */
export function splitFileNameExt(fileName: string): { stem: string; ext: string } {
  const match = fileName.match(/^(.*?)(\.[a-z0-9]{1,8})$/i);
  if (!match) return { stem: fileName || 'PDFno_Output', ext: '' };
  return { stem: match[1] || 'PDFno_Output', ext: match[2] };
}

/**
 * Sanitizes a user-edited filename stem while preserving the required extension.
 */
export function sanitizeOutputFileName(stem: string, ext: string, fallback: string): string {
  const cleaned = stem
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
  if (!cleaned) return fallback;
  const normalizedExt = ext ? (ext.startsWith('.') ? ext : `.${ext}`) : '';
  if (normalizedExt && cleaned.toLowerCase().endsWith(normalizedExt.toLowerCase())) {
    return cleaned;
  }
  return `${cleaned}${normalizedExt}`;
}

/**
 * Inspect magic bytes so renamed/mismatched files are caught cleanly before crashing parsers.
 */
export function detectMagicFormat(
  bytes: Uint8Array
): 'pdf' | 'png' | 'jpeg' | 'webp' | 'svg' | 'bmp' | 'heic' | 'text' | 'unknown' {
  if (bytes.length >= 5) {
    // %PDF- (allow leading whitespace/BOM in first 1024 bytes per PDF spec)
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 1024)));
    if (head.includes('%PDF-')) return 'pdf';
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'webp';
  }
  if (bytes.length >= 12) {
    // ISO Base Media File Format ftyp box used by Apple HEIC / HEIF photos
    const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (boxType === 'ftyp') {
      const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
      if (
        brand === 'heic' ||
        brand === 'heix' ||
        brand === 'hevc' ||
        brand === 'hevx' ||
        brand === 'mif1' ||
        brand === 'msf1' ||
        brand === 'heif'
      ) {
        return 'heic';
      }
    }
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'bmp';
  }
  const snippet = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 256))).trimStart();
  if (snippet.startsWith('<svg') || (snippet.startsWith('<?xml') && snippet.includes('<svg'))) {
    return 'svg';
  }
  // Check printable UTF-8 text
  let nonPrintable = 0;
  const checkLen = Math.min(bytes.length, 512);
  for (let i = 0; i < checkLen; i++) {
    const b = bytes[i];
    if (b === 0 || (b < 7) || (b > 14 && b < 32 && b !== 27)) nonPrintable++;
  }
  if (checkLen > 0 && nonPrintable / checkLen < 0.05) return 'text';
  return 'unknown';
}

export async function fileToLoadedFile(file: File): Promise<LoadedFile> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);

  if (bytes.byteLength === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes) and cannot be processed.`);
  }

  const magic = detectMagicFormat(bytes);

  if (
    magic === 'heic' ||
    /\.(heic|heif)$/i.test(file.name) ||
    file.type === 'image/heic' ||
    file.type === 'image/heif'
  ) {
    throw new Error(
      `"${file.name}" is an Apple HEIC photo, which web browsers cannot decode directly. On iPhone or Mac, export/share it as JPEG or PNG (or use Settings → Camera → Formats → Most Compatible) and drop it again.`
    );
  }

  let kind: 'pdf' | 'image' | 'text' = 'text';
  if (magic === 'pdf' || file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    if (magic !== 'pdf' && magic !== 'unknown') {
      throw new Error(
        `"${file.name}" has a .pdf extension, but its file signature is actually ${magic.toUpperCase()}. Please select a valid PDF file.`
      );
    }
    kind = 'pdf';
  } else if (
    magic === 'png' ||
    magic === 'jpeg' ||
    magic === 'webp' ||
    magic === 'svg' ||
    magic === 'bmp' ||
    file.type.startsWith('image/')
  ) {
    kind = 'image';
  } else {
    kind = 'text';
  }

  let pageCount: number | undefined;
  let isEncrypted = false;
  if (kind === 'pdf') {
    try {
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.load(bytes.slice());
      pageCount = doc.getPageCount();
    } catch (err: unknown) {
      const msg = String((err as Error)?.message || '').toLowerCase();
      if (msg.includes('encrypt') || msg.includes('password')) {
        isEncrypted = true;
        try {
          const { PDFDocument } = await import('pdf-lib');
          const doc = await PDFDocument.load(bytes.slice(), { ignoreEncryption: true });
          pageCount = doc.getPageCount();
        } catch {
          pageCount = undefined;
        }
      } else {
        pageCount = undefined;
      }
    }
  }

  return {
    id: makeId('file'),
    name: file.name,
    kind,
    mimeType: file.type || (kind === 'pdf' ? 'application/pdf' : kind === 'image' ? 'image/png' : 'text/plain'),
    sizeBytes: bytes.byteLength,
    bytes,
    pageCount,
    isEncrypted,
    loadedAt: Date.now(),
  };
}

/**
 * Parses human page ranges like "1-3, 5, 8-end" into 0-based sorted or ordered indices.
 */
export function parsePageRange(rangeInput: string, totalPages: number): number[] {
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
        if (!seen.has(i)) { seen.add(i); result.push(i); }
      }
      continue;
    }
    if (part === 'even') {
      for (let i = 1; i < totalPages; i += 2) {
        if (!seen.has(i)) { seen.add(i); result.push(i); }
      }
      continue;
    }
    const dashMatch = part.match(/^(\d+)\s*-\s*(\d+|end)$/);
    if (dashMatch) {
      const start = Math.max(1, parseInt(dashMatch[1], 10));
      const end = dashMatch[2] === 'end' ? totalPages : Math.min(totalPages, parseInt(dashMatch[2], 10));
      if (start <= end) {
        for (let p = start; p <= end; p++) {
          const idx = p - 1;
          if (!seen.has(idx)) { seen.add(idx); result.push(idx); }
        }
      }
      continue;
    }
    const single = parseInt(part, 10);
    if (!Number.isNaN(single) && single >= 1 && single <= totalPages) {
      const idx = single - 1;
      if (!seen.has(idx)) { seen.add(idx); result.push(idx); }
    }
  }
  return result;
}

/**
 * Checks if string contains characters outside WinAnsi encoding (so we safely fallback to canvas PNG text rendering).
 */
export function isWinAnsiSafe(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 255 || (code < 32 && code !== 10 && code !== 13 && code !== 9)) {
      return false;
    }
  }
  return true;
}

/**
 * Renders arbitrary Unicode text (Hindi, Arabic, CJK, Emoji, etc.) onto a crisp 3x transparent PNG
 * so pdf-lib never crashes on non-WinAnsi characters.
 */
export function renderUnicodeTextToPngBytes(
  text: string,
  fontSize: number,
  colorHex: string,
  bold = false
): { pngBytes: Uint8Array; widthPt: number; heightPt: number } {
  const scale = 3;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const fontSpec = `${bold ? '700' : '500'} ${fontSize * scale}px "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.font = fontSpec;
  const lines = text.split('\n');
  const lineHeight = fontSize * 1.3;
  const maxWidthPx = Math.max(20, ...lines.map((l) => ctx.measureText(l).width));
  const widthPx = Math.ceil(maxWidthPx + 16 * scale);
  const heightPx = Math.ceil(lines.length * lineHeight * scale + 12 * scale);

  canvas.width = widthPx;
  canvas.height = heightPx;
  ctx.font = fontSpec;
  ctx.fillStyle = colorHex;
  ctx.textBaseline = 'top';
  lines.forEach((line, idx) => {
    ctx.fillText(line, 4 * scale, (4 + idx * lineHeight) * scale);
  });

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1];
  const binary = atob(base64);
  const pngBytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) pngBytes[i] = binary.charCodeAt(i);

  canvas.width = 0;
  canvas.height = 0;
  return {
    pngBytes,
    widthPt: widthPx / scale,
    heightPt: heightPx / scale,
  };
}

export function hexToRgbNormalized(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0');
  const n = parseInt(full, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

export function triggerBrowserDownload(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Generates realistic in-browser sample PDFs & images so first-time visitors can test every PDFno tool in 1 click.
 */
export async function generateSamplePdf(
  variant: 'report-v1' | 'report-v2' | 'dark-slides' | 'confidential' | 'heavy-brochure' | 'fillable-form'
): Promise<LoadedFile> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const mono = await doc.embedFont(StandardFonts.Courier);

  if (variant === 'fillable-form') {
    doc.setTitle('PDFno Zero-Upload Intake & Tax Form');
    doc.setAuthor('PDFno Form Studio');
    const page = doc.addPage([595, 842]);
    const form = doc.getForm();

    page.drawRectangle({ x: 0, y: 762, width: 595, height: 80, color: rgb(0.12, 0.13, 0.16) });
    page.drawRectangle({ x: 0, y: 758, width: 595, height: 4, color: rgb(0.9, 0.2, 0.18) });
    page.drawText('APPLICANT INTAKE & PRIVACY FORM', { x: 48, y: 798, size: 19, font: bold, color: rgb(1, 1, 1) });
    page.drawText('Interactive AcroForm PDF · Fill privately in browser with PDFno Autofill Vault', { x: 48, y: 777, size: 10, font: regular, color: rgb(0.82, 0.84, 0.9) });

    const fieldSpecs: Array<{ name: string; label: string; x: number; y: number; w: number; h: number }> = [
      { name: 'Full Name', label: 'Full Legal Name', x: 48, y: 690, w: 240, h: 26 },
      { name: 'Email Address', label: 'Email Address', x: 308, y: 690, w: 239, h: 26 },
      { name: 'Phone Number', label: 'Phone Number', x: 48, y: 625, w: 240, h: 26 },
      { name: 'Company / Organization', label: 'Company / University', x: 308, y: 625, w: 239, h: 26 },
      { name: 'Street Address', label: 'Street Address', x: 48, y: 560, w: 499, h: 26 },
      { name: 'City / State / ZIP', label: 'City, State & Postal Code', x: 48, y: 495, w: 310, h: 26 },
      { name: 'Submission Date', label: 'Submission Date', x: 378, y: 495, w: 169, h: 26 },
    ];

    for (const f of fieldSpecs) {
      page.drawText(f.label, { x: f.x, y: f.y + f.h + 6, size: 10, font: bold, color: rgb(0.22, 0.24, 0.3) });
      const tf = form.createTextField(f.name);
      tf.addToPage(page, {
        x: f.x,
        y: f.y,
        width: f.w,
        height: f.h,
        borderColor: rgb(0.75, 0.77, 0.82),
        backgroundColor: rgb(0.98, 0.98, 1),
      });
    }

    page.drawText('Department / Track', { x: 48, y: 452, size: 10, font: bold, color: rgb(0.22, 0.24, 0.3) });
    const dept = form.createDropdown('Department');
    dept.addOptions(['Engineering', 'Product & Design', 'Legal & Compliance', 'Finance', 'Student / Academic']);
    dept.select('Engineering');
    dept.addToPage(page, {
      x: 48,
      y: 420,
      width: 240,
      height: 26,
      borderColor: rgb(0.75, 0.77, 0.82),
      backgroundColor: rgb(0.98, 0.98, 1),
    });

    page.drawText('Notes / Additional Details', { x: 48, y: 382, size: 10, font: bold, color: rgb(0.22, 0.24, 0.3) });
    const notes = form.createTextField('Notes');
    notes.enableMultiline();
    notes.addToPage(page, {
      x: 48,
      y: 310,
      width: 499,
      height: 66,
      borderColor: rgb(0.75, 0.77, 0.82),
      backgroundColor: rgb(0.98, 0.98, 1),
    });

    const cb1 = form.createCheckBox('Confirm Zero-Upload Privacy');
    cb1.addToPage(page, { x: 48, y: 262, width: 16, height: 16, borderColor: rgb(0.5, 0.52, 0.58) });
    page.drawText('I confirm the information provided above is accurate and complete.', { x: 74, y: 265, size: 10.5, font: regular, color: rgb(0.2, 0.22, 0.28) });

    const cb2 = form.createCheckBox('Request Digital Copy');
    cb2.check();
    cb2.addToPage(page, { x: 48, y: 232, width: 16, height: 16, borderColor: rgb(0.5, 0.52, 0.58) });
    page.drawText('Keep a flattened read-only copy for my personal records.', { x: 74, y: 235, size: 10.5, font: regular, color: rgb(0.2, 0.22, 0.28) });

    const bytes = await doc.save();
    return {
      id: makeId('sample'),
      name: 'Interactive_Intake_Form.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.byteLength,
      bytes,
      pageCount: 1,
      loadedAt: Date.now(),
    };
  }

  if (variant === 'heavy-brochure') {
    doc.setTitle('High-Res Portfolio Brochure (Target-Size Compress Test)');
    doc.setAuthor('Studio Press');
    const palettes = [
      ['#E5322D', '#1F2028', '#F59E0B'],
      ['#2563EB', '#0F172A', '#14B8A6'],
      ['#7C3AED', '#1E1B4B', '#F43F5E'],
    ];
    for (let i = 0; i < 3; i++) {
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 1600;
      const ctx = c.getContext('2d')!;
      const [p1c, p2c, p3c] = palettes[i];
      const grad = ctx.createLinearGradient(0, 0, 1200, 1600);
      grad.addColorStop(0, p2c);
      grad.addColorStop(0.55, p1c);
      grad.addColorStop(1, p3c);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1200, 1600);
      // Add high-frequency graphic texture so file is realistically ~300-450 KB uncompressed
      for (let k = 0; k < 160; k++) {
        ctx.fillStyle = `rgba(255,255,255,${((k % 7) + 1) * 0.03})`;
        ctx.beginPath();
        ctx.arc((k * 137) % 1200, (k * 251) % 1600, 35 + (k % 90), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 68px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`BROCHURE PAGE 0${i + 1}`, 90, 220);
      ctx.font = '32px "DM Sans", sans-serif';
      ctx.fillText('High-resolution visual layout built for exact KB/MB target compression.', 90, 290);
      const dataUrl = c.toDataURL('image/jpeg', 0.96);
      const bin = atob(dataUrl.split(',')[1]);
      const jpgBytes = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) jpgBytes[j] = bin.charCodeAt(j);
      c.width = 0;
      c.height = 0;
      const emb = await doc.embedJpg(jpgBytes);
      const page = doc.addPage([595, 793]);
      page.drawImage(emb, { x: 0, y: 0, width: 595, height: 793 });
    }
    const bytes = await doc.save();
    return {
      id: makeId('sample'),
      name: 'Heavy_Portfolio_Brochure.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.byteLength,
      bytes,
      pageCount: 3,
      loadedAt: Date.now(),
    };
  }

  if (variant === 'confidential') {
    doc.setTitle('Confidential Vendor Agreement 2026');
    doc.setAuthor('Jordan Patel (Internal Legal)');
    doc.setSubject('Private Contract Draft - SSN & Salary Schedule');
    doc.setKeywords(['confidential', 'internal-only', 'salary', 'draft']);
    doc.setCreator('Corporate Legal Suite 4.2');
    doc.setProducer('Internal PDF Generator');

    const p1 = doc.addPage([595, 842]);
    p1.drawRectangle({ x: 0, y: 760, width: 595, height: 82, color: rgb(0.9, 0.2, 0.18) });
    p1.drawText('CONFIDENTIAL SERVICE AGREEMENT', { x: 48, y: 794, size: 20, font: bold, color: rgb(1, 1, 1) });
    p1.drawText('Prepared for: Horizon Labs Inc.  |  Contract ID: HL-2026-904', { x: 48, y: 774, size: 10, font: regular, color: rgb(1, 0.9, 0.9) });

    const lines = [
      '1. Parties & Sensitive Identifiers',
      'Contractor Name: Alex Rivera',
      'Direct Email: alex.rivera@horizonlabs.io',
      'Mobile Phone: +1 (415) 555-0194',
      'Tax ID / SSN: 842-99-4102 (Redact before external sharing)',
      'Direct Wire Routing: 021000021 / Account 8840192831',
      '',
      '2. Compensation & Milestone Schedule',
      'Total Approved Retainer: $48,500 USD payable quarterly.',
      'Signing Bonus (Confidential): $6,000 USD upon execution.',
      '',
      '3. Privacy Verification Note',
      'Try clicking "Auto-Scan for PII" in PDFno True Redact to auto-detect',
      'the Email, Phone, SSN, Account, and Salary lines above in 1 click!',
    ];
    let y = 714;
    for (const line of lines) {
      const isHeading = line.startsWith('1.') || line.startsWith('2.') || line.startsWith('3.');
      p1.drawText(line, {
        x: 48,
        y,
        size: isHeading ? 13 : 11,
        font: isHeading ? bold : regular,
        color: isHeading ? rgb(0.12, 0.13, 0.16) : rgb(0.28, 0.3, 0.36),
      });
      y -= isHeading ? 23 : 19;
    }

    p1.drawRectangle({ x: 48, y: 270, width: 499, height: 90, borderColor: rgb(0.85, 0.85, 0.9), borderWidth: 1, color: rgb(0.97, 0.97, 0.99) });
    p1.drawText('AUTHORIZED SIGNATURE AREA', { x: 64, y: 334, size: 9, font: bold, color: rgb(0.45, 0.46, 0.52) });
    p1.drawLine({ start: { x: 64, y: 292 }, end: { x: 280, y: 292 }, thickness: 1, color: rgb(0.6, 0.62, 0.68) });
    p1.drawText('Signature & Date', { x: 64, y: 278, size: 9, font: regular, color: rgb(0.5, 0.52, 0.58) });

    const bytes = await doc.save();
    return {
      id: makeId('sample'),
      name: 'Confidential_Agreement_2026.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.byteLength,
      bytes,
      pageCount: 1,
      loadedAt: Date.now(),
    };
  }

  if (variant === 'dark-slides') {
    doc.setTitle('CS-301 Algorithms Lecture 04 (Dark Theme)');
    const slides = [
      { title: 'Lecture 04: Graph Traversal', bullets: ['Breadth-First Search (BFS) uses a FIFO queue: O(V + E)', 'Depth-First Search (DFS) explores deep branches via recursion/stack', 'Shortest unweighted paths are guaranteed by BFS layer expansion'] },
      { title: 'Dijkstra Shortest Path', bullets: ['Greedy relaxation using a binary min-heap priority queue', 'Time complexity: O((V + E) log V) for non-negative edge weights', 'Use PDFno Invert Dark Slides to turn this dark deck into printable paper!'] },
    ];
    for (const s of slides) {
      const page = doc.addPage([720, 405]);
      page.drawRectangle({ x: 0, y: 0, width: 720, height: 405, color: rgb(0.08, 0.09, 0.13) });
      page.drawRectangle({ x: 0, y: 397, width: 720, height: 8, color: rgb(0.9, 0.2, 0.18) });
      page.drawText(s.title, { x: 48, y: 330, size: 26, font: bold, color: rgb(0.98, 0.98, 1) });
      let y = 268;
      for (const b of s.bullets) {
        page.drawText(`•  ${b}`, { x: 54, y, size: 15, font: regular, color: rgb(0.84, 0.87, 0.94) });
        y -= 44;
      }
      page.drawText('CS-301 · Dark Mode Deck (High Printer Ink Usage)', { x: 48, y: 28, size: 10, font: mono, color: rgb(0.58, 0.62, 0.72) });
    }
    const bytes = await doc.save();
    return {
      id: makeId('sample'),
      name: 'Dark_Mode_Lecture_Slides.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.byteLength,
      bytes,
      pageCount: 2,
      loadedAt: Date.now(),
    };
  }

  // Quarterly Report v1 or v2 (great for Merge, Split, Mixer, Diff, CSV Table extraction, Compress)
  const isV2 = variant === 'report-v2';
  doc.setTitle(isV2 ? 'Q3 Product Performance Report (Revised v2)' : 'Q3 Product Performance Report (v1)');
  doc.setAuthor('Maya Lin');
  doc.setCreator('PDFno Sample Studio');

  // Page 1: Executive Summary
  const p1 = doc.addPage([595, 842]);
  p1.drawRectangle({ x: 0, y: 748, width: 595, height: 94, color: rgb(0.12, 0.13, 0.16) });
  p1.drawRectangle({ x: 0, y: 744, width: 595, height: 4, color: rgb(0.9, 0.2, 0.18) });
  p1.drawText(isV2 ? 'Q3 PERFORMANCE REPORT (REV 2)' : 'Q3 PERFORMANCE REPORT (REV 1)', {
    x: 48, y: 794, size: 22, font: bold, color: rgb(1, 1, 1),
  });
  p1.drawText(isV2 ? 'Updated October 18, 2026  ·  Final Approved Figures' : 'Published October 12, 2026  ·  Preliminary Draft', {
    x: 48, y: 768, size: 11, font: regular, color: rgb(0.82, 0.84, 0.9),
  });

  p1.drawText('Executive Highlights', { x: 48, y: 696, size: 16, font: bold, color: rgb(0.12, 0.13, 0.16) });
  const summaryLines = isV2
    ? [
        'Monthly Active Users reached 148,200 (+34% quarter-over-quarter).',
        'Average browser processing speed improved to 118ms per document.',
        'Server compute spend remained $0.00 thanks to 100% local WASM execution.',
        'Customer Net Promoter Score climbed to 79 across 42 countries.',
      ]
    : [
        'Monthly Active Users reached 142,500 (+29% quarter-over-quarter).',
        'Average browser processing speed improved to 140ms per document.',
        'Server compute spend remained $0.00 thanks to 100% local WASM execution.',
        'Customer Net Promoter Score held steady at 74 across 38 countries.',
      ];
  let y1 = 664;
  for (const line of summaryLines) {
    p1.drawText(`-  ${line}`, { x: 48, y: y1, size: 11.5, font: regular, color: rgb(0.24, 0.26, 0.32) });
    y1 -= 24;
  }

  // Page 2: Regional Metrics Table (great for PDF-to-CSV!)
  const p2 = doc.addPage([595, 842]);
  p2.drawText('Regional Usage & Performance Table', { x: 48, y: 780, size: 18, font: bold, color: rgb(0.12, 0.13, 0.16) });
  p2.drawText('Structured figures suitable for PDF-to-CSV table extraction.', { x: 48, y: 758, size: 10.5, font: regular, color: rgb(0.42, 0.44, 0.5) });

  const tableRows = isV2
    ? [
        ['Region', 'Active Users', 'Avg Speed', 'Retention'],
        ['North America', '56,400', '104 ms', '88.4%'],
        ['Europe', '44,900', '112 ms', '86.1%'],
        ['Asia-Pacific', '34,800', '126 ms', '84.7%'],
        ['Latin America', '12,100', '131 ms', '82.0%'],
      ]
    : [
        ['Region', 'Active Users', 'Avg Speed', 'Retention'],
        ['North America', '54,100', '122 ms', '85.2%'],
        ['Europe', '42,600', '135 ms', '84.0%'],
        ['Asia-Pacific', '33,700', '149 ms', '81.5%'],
        ['Latin America', '12,100', '154 ms', '79.8%'],
      ];

  let ty = 706;
  const colX = [48, 200, 340, 455];
  tableRows.forEach((row, rIdx) => {
    if (rIdx === 0) {
      p2.drawRectangle({ x: 40, y: ty - 8, width: 515, height: 28, color: rgb(0.95, 0.95, 0.98) });
    }
    row.forEach((cell, cIdx) => {
      p2.drawText(cell, {
        x: colX[cIdx],
        y: ty,
        size: 11,
        font: rIdx === 0 ? bold : cIdx > 0 ? mono : regular,
        color: rIdx === 0 ? rgb(0.12, 0.13, 0.16) : rgb(0.26, 0.28, 0.34),
      });
    });
    ty -= 34;
  });

  // Page 3: Next Quarter Roadmap
  const p3 = doc.addPage([595, 842]);
  p3.drawText('Q4 Roadmap & Offline Milestones', { x: 48, y: 780, size: 18, font: bold, color: rgb(0.12, 0.13, 0.16) });
  p3.drawText('1. Expand reusable multi-step Batch Pipelines with instant local presets.', { x: 48, y: 740, size: 11.5, font: regular, color: rgb(0.24, 0.26, 0.32) });
  p3.drawText('2. Deliver 100% offline PWA installation with automatic worker precaching.', { x: 48, y: 714, size: 11.5, font: regular, color: rgb(0.24, 0.26, 0.32) });
  p3.drawText(
    isV2
      ? '3. Ship verified zero-upload Burn-In Redaction & Pixel Diff Heatmap.'
      : '3. Prototype visual redaction and page comparison workflows.',
    { x: 48, y: 688, size: 11.5, font: regular, color: rgb(0.24, 0.26, 0.32) }
  );

  const bytes = await doc.save();
  return {
    id: makeId('sample'),
    name: isV2 ? 'Q3_Report_v2_Revised.pdf' : 'Q3_Report_v1.pdf',
    kind: 'pdf',
    mimeType: 'application/pdf',
    sizeBytes: bytes.byteLength,
    bytes,
    pageCount: 3,
    loadedAt: Date.now(),
  };
}

/**
 * Generates a crisp high-contrast PNG sample image (great for Image Studio, Background Cutout, OCR, & Images to PDF).
 */
export async function generateSampleImage(mode: 'studio' | 'scan-text' = 'studio'): Promise<LoadedFile> {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  if (mode === 'scan-text') {
    // Simulated slightly shaded paper receipt / note for Scan-to-PDF & OCR testing
    ctx.fillStyle = '#E6E4DC';
    ctx.fillRect(0, 0, 960, 640);
    ctx.fillStyle = '#18181B';
    ctx.font = 'bold 42px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('PDFno OFFLINE OCR RECEIPT', 72, 120);
    ctx.font = '28px "DM Sans", sans-serif';
    ctx.fillText('Date: December 13, 2026', 72, 195);
    ctx.fillText('Item 01: Local Browser PDF Studio ............ $0.00', 72, 265);
    ctx.fillText('Item 02: Zero Upload Privacy Guarantee ....... $0.00', 72, 325);
    ctx.fillText('Item 03: Unlimited Batch Pipelines ........... $0.00', 72, 385);
    ctx.fillStyle = '#E5322D';
    ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('TOTAL DUE: $0.00 — FREE FOREVER', 72, 485);
  } else {
    // Clean solid light background + vibrant subject (great for Compress, Resize, Convert, Background Remover!)
    ctx.fillStyle = '#F3F6FA';
    ctx.fillRect(0, 0, 960, 640);

    // Bold crimson geometric PDFno badge emblem on solid background (easy to test background removal!)
    ctx.fillStyle = '#E5322D';
    ctx.beginPath();
    ctx.roundRect(280, 120, 400, 400, 88);
    ctx.fill();

    // Inner white folded sheet
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(395, 195);
    ctx.lineTo(510, 195);
    ctx.lineTo(565, 250);
    ctx.lineTo(565, 445);
    ctx.lineTo(395, 445);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#B91C1C';
    ctx.beginPath();
    ctx.moveTo(510, 195);
    ctx.lineTo(510, 250);
    ctx.lineTo(565, 250);
    ctx.closePath();
    ctx.fill();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to create sample image'))), 'image/png');
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  canvas.width = 0;
  canvas.height = 0;

  return {
    id: makeId('sample_img'),
    name: mode === 'scan-text' ? 'Scanned_Receipt_Sample.png' : 'PDFno_Sample_Graphic.png',
    kind: 'image',
    mimeType: 'image/png',
    sizeBytes: bytes.byteLength,
    bytes,
    width: 960,
    height: 640,
    loadedAt: Date.now(),
  };
}

/**
 * Bundles multiple ProcessingResult items into a single deduplicated ZIP archive for Bulk Mode.
 * If only 1 result is supplied, returns it directly without wrapping in a ZIP.
 */
export async function bundleResultsToZip(
  results: ProcessingResult[],
  zipBaseName: string,
  customSummary?: string
): Promise<ProcessingResult> {
  if (results.length === 0) {
    throw new Error('No output files were produced in this bulk run.');
  }
  if (results.length === 1) {
    return results[0];
  }

  let totalOriginal = 0;
  let totalInnerOutput = 0;
  const extraParts: string[] = [];

  for (const item of results) {
    totalOriginal += item.originalSizeBytes;
    totalInnerOutput += item.outputSizeBytes;
    if (item.extraText) {
      extraParts.push(`===== ${item.fileName} =====\n${item.extraText}`);
    }
  }

  const { isPdfWorkerSupported, runPdfWorkerJob } = await import('./pdfWorkerClient');
  let zipBytes: Uint8Array;

  if (isPdfWorkerSupported()) {
    const entries = results.map((item) => ({
      fileName: item.fileName,
      bytes: item.bytes.slice(),
    }));
    const transfer = entries.map((e) => e.bytes.buffer);
    const out = await runPdfWorkerJob({ op: 'bundle-zip', entries }, { transfer });
    zipBytes = out.bytes;
  } else {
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

    for (const item of results) {
      zip.file(uniqueName(item.fileName), item.bytes);
    }
    zipBytes = await zip.generateAsync({ type: 'uint8array' });
  }

  const safeBase = zipBaseName.replace(/\.zip$/i, '');

  return {
    id: makeId('bulk_zip'),
    fileName: `${safeBase}_bulk_${results.length}_files.zip`,
    mimeType: 'application/zip',
    bytes: zipBytes,
    originalSizeBytes: totalOriginal,
    outputSizeBytes: zipBytes.byteLength,
    summaryNote:
      customSummary ||
      `Bulk processed ${results.length} files (${formatBytes(totalOriginal)} → ${formatBytes(totalInnerOutput)}) into 1 ZIP archive`,
    outputKind: 'zip',
    extraText: extraParts.length > 0 ? extraParts.join('\n\n') : undefined,
  };
}


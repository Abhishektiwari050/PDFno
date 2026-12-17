import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'https://pdfno.vercel.app';
const DIST_DIR = path.resolve('dist');
const INDEX_HTML_PATH = path.join(DIST_DIR, 'index.html');

const ROUTES = {
  '/organize': {
    title: 'Organize PDF Pages Free Online (No Upload) — PDFno',
    description: 'Reorder, rotate, extract, or delete PDF pages privately in your browser. 100% free, zero uploads, works offline.',
  },
  '/optimize': {
    title: 'Optimize & Compress PDF Free Online (No Upload) — PDFno',
    description: 'Compress PDFs to an exact KB/MB target, flatten, or repair PDFs locally in your browser with zero server uploads.',
  },
  '/convert-to-pdf': {
    title: 'Convert Images, HTML, Markdown & CSV to PDF Free — PDFno',
    description: 'Convert JPG, PNG, HTML, Markdown, and CSV files to PDF privately in your browser. No uploads, no ads.',
  },
  '/convert-from-pdf': {
    title: 'Convert PDF to Word, JPG, PNG, CSV & Text Free — PDFno',
    description: 'Convert PDFs to Word, JPG, PNG, CSV, or plain text 100% locally in your browser. Zero uploads, free forever.',
  },
  '/image-studio': {
    title: 'Free Private Image Studio — Compress, Resize & Remove BG — PDFno',
    description: 'Compress, resize, convert images, remove backgrounds, and scrub EXIF metadata locally in your browser.',
  },
  '/merge-pdf': {
    title: 'Merge PDF Files Free Online (No Upload, No Limit) — PDFno',
    description: 'Combine multiple PDF files into one document privately in your browser. 100% free, zero uploads, no watermarks.',
  },
  '/compress-pdf': {
    title: 'Compress PDF to Exact KB Free Online (No Upload) — PDFno',
    description: 'Reduce PDF file size to an exact KB or MB target locally in your browser. Private, fast, and free forever.',
  },
  '/split-pdf': {
    title: 'Split PDF Pages Free Online (No Upload) — PDFno',
    description: 'Split a PDF into separate files or extract page ranges privately in your browser. Zero server uploads.',
  },
  '/redact-pdf': {
    title: 'Redact PDF Permanently Free Online (No Upload) — PDFno',
    description: 'Permanently black out sensitive PII, text, and areas in PDFs locally in your browser. Nothing is ever uploaded.',
  },
  '/watermark-pdf': {
    title: 'Add Watermark to PDF Free Online (No Upload) — PDFno',
    description: 'Stamp custom text or image watermarks onto PDF pages privately in your browser. Free, no ads, no uploads.',
  },
  '/ocr-pdf': {
    title: 'OCR PDF Free Online — Extract Text Offline — PDFno',
    description: 'Run OCR on scanned PDFs to extract searchable text 100% locally in your browser. Zero uploads, completely private.',
  },
  '/edit-pdf': {
    title: 'Edit PDF Free Online (No Upload, No Watermark) — PDFno',
    description: 'Edit, annotate, draw, and add text to PDFs directly in your browser. 100% free and private.',
  },
  '/sign-pdf': {
    title: 'Sign PDF Free Online (No Upload, No Account) — PDFno',
    description: 'Draw or upload your signature and sign PDF documents privately in your browser. Zero uploads, free forever.',
  },
  '/fill-forms': {
    title: 'Fill PDF Forms Free Online (No Upload) — PDFno',
    description: 'Fill interactive PDF form fields privately in your browser without uploading sensitive documents.',
  },
  '/protect-pdf': {
    title: 'Password Protect PDF Free Online (No Upload) — PDFno',
    description: 'Encrypt and lock PDF files with a password locally in your browser. Zero server uploads.',
  },
  '/unlock-pdf': {
    title: 'Unlock PDF Free Online — Remove Password Locally — PDFno',
    description: 'Remove password protection from your PDFs privately in your browser. 100% local, zero uploads.',
  },
  '/pdf-to-word': {
    title: 'Convert PDF to Word (DOCX) Free Online (No Upload) — PDFno',
    description: 'Convert PDF files to editable Word documents locally in your browser. Free, private, no account required.',
  },
  '/jpg-to-pdf': {
    title: 'JPG to PDF Converter Free Online (No Upload) — PDFno',
    description: 'Convert JPG and PNG images to PDF privately in your browser. Reorder pages, zero uploads.',
  },
  '/pdf-to-jpg': {
    title: 'PDF to JPG Converter Free Online (No Upload) — PDFno',
    description: 'Convert PDF pages to high-quality JPG images locally in your browser. Fast, private, free.',
  },
  '/pdf-to-png': {
    title: 'PDF to PNG Converter Free Online (No Upload) — PDFno',
    description: 'Export PDF pages as crisp PNG images privately in your browser. Zero uploads, no watermarks.',
  },
  '/organize-pdf': {
    title: 'Organize PDF Pages Free Online (No Upload) — PDFno',
    description: 'Rearrange, rotate, and delete PDF pages with drag-and-drop simplicity locally in your browser.',
  },
  '/rotate-pdf': {
    title: 'Rotate PDF Pages Free Online (No Upload) — PDFno',
    description: 'Rotate individual or all PDF pages 90, 180, or 270 degrees privately in your browser.',
  },
  '/crop-pdf': {
    title: 'Crop PDF Pages Free Online (No Upload) — PDFno',
    description: 'Trim margins and crop PDF pages to custom dimensions locally in your browser.',
  },
  '/extract-pages': {
    title: 'Extract Pages from PDF Free Online (No Upload) — PDFno',
    description: 'Extract specific pages from a PDF into a new document privately in your browser.',
  },
  '/remove-pages': {
    title: 'Remove Pages from PDF Free Online (No Upload) — PDFno',
    description: 'Delete unwanted pages from any PDF locally in your browser. Zero uploads, instant download.',
  },
  '/page-numbers': {
    title: 'Add Page Numbers to PDF Free Online (No Upload) — PDFno',
    description: 'Insert customizable page numbers into PDF documents privately in your browser.',
  },
  '/compare-pdf': {
    title: 'Compare Two PDFs Side-by-Side Free (No Upload) — PDFno',
    description: 'Visually compare two PDF files and highlight differences locally in your browser.',
  },
  '/scrub-metadata': {
    title: 'Remove PDF Metadata Free Online (No Upload) — PDFno',
    description: 'Strip author, title, and hidden metadata from PDFs privately in your browser.',
  },
  '/flatten-repair': {
    title: 'Flatten & Repair PDF Free Online (No Upload) — PDFno',
    description: 'Flatten form fields and annotations or repair corrupted PDFs locally in your browser.',
  },
  '/invert-grayscale': {
    title: 'Invert Colors & Grayscale PDF Free (No Upload) — PDFno',
    description: 'Convert PDFs to dark mode (inverted colors) or grayscale locally in your browser for easy reading and printing.',
  },
  '/nup-handout': {
    title: 'N-Up PDF Handout Maker Free Online (No Upload) — PDFno',
    description: 'Combine multiple PDF pages onto a single sheet (2-up, 4-up, 6-up) privately in your browser.',
  },
  '/scan-to-pdf': {
    title: 'Scan to PDF Free Online — Camera & Images to PDF — PDFno',
    description: 'Turn scanned documents or photos into clean PDFs locally in your browser.',
  },
  '/html-md-to-pdf': {
    title: 'HTML & Markdown to PDF Converter Free (No Upload) — PDFno',
    description: 'Convert HTML or Markdown documents to clean PDFs privately in your browser.',
  },
  '/csv-to-pdf': {
    title: 'CSV to PDF Table Converter Free Online (No Upload) — PDFno',
    description: 'Convert CSV spreadsheets into formatted PDF tables locally in your browser.',
  },
  '/pdf-to-csv': {
    title: 'PDF to CSV Converter Free Online (No Upload) — PDFno',
    description: 'Extract tables and data from PDFs into CSV files privately in your browser.',
  },
  '/pdf-to-text': {
    title: 'PDF to Text Extractor Free Online (No Upload) — PDFno',
    description: 'Extract plain text from PDF documents locally in your browser. Zero uploads.',
  },
  '/extract-images': {
    title: 'Extract Images from PDF Free Online (No Upload) — PDFno',
    description: 'Extract all embedded images from a PDF file locally in your browser.',
  },
  '/batch-pipeline': {
    title: '1-Click Batch PDF Pipeline Free Online (No Upload) — PDFno',
    description: 'Chain multiple PDF operations (merge, compress, watermark, protect) in one local browser pipeline.',
  },
  '/compress-image': {
    title: 'Compress Image Free Online (No Upload) — PDFno',
    description: 'Reduce JPG, PNG, and WebP image file sizes locally in your browser with zero quality loss.',
  },
  '/resize-image': {
    title: 'Resize Image Free Online (No Upload) — PDFno',
    description: 'Resize images to exact pixel dimensions or percentages privately in your browser.',
  },
  '/convert-image': {
    title: 'Convert Image Format Free Online (PNG, JPG, WebP) — PDFno',
    description: 'Convert images between PNG, JPG, and WebP formats locally in your browser.',
  },
  '/remove-bg': {
    title: 'Remove Image Background Free Online (No Upload) — PDFno',
    description: 'Remove backgrounds from images 100% locally in your browser. Private, free, no watermarks.',
  },
  '/exif-scrubber': {
    title: 'Remove EXIF Metadata from Images Free (No Upload) — PDFno',
    description: 'Strip GPS location, camera info, and EXIF metadata from photos privately in your browser.',
  },
};

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const baseHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');

let count = 0;
for (const [route, meta] of Object.entries(ROUTES)) {
  const url = `${BASE_URL}${route}`;
  const title = escapeHtml(meta.title);
  const desc = escapeHtml(meta.description);

  let html = baseHtml
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[\s\S]*?"\s*\/>/,
      `<meta name="description" content="${desc}" />`
    )
    .replace(
      /<link\s+rel="canonical"\s+href="[\s\S]*?"\s*\/>/,
      `<link rel="canonical" href="${url}" />`
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[\s\S]*?"\s*\/>/,
      `<meta property="og:url" content="${url}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[\s\S]*?"\s*\/>/,
      `<meta property="og:title" content="${title}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[\s\S]*?"\s*\/>/,
      `<meta property="og:description" content="${desc}" />`
    )
    .replace(
      /<meta\s+name="twitter:title"\s+content="[\s\S]*?"\s*\/>/,
      `<meta name="twitter:title" content="${title}" />`
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[\s\S]*?"\s*\/>/,
      `<meta name="twitter:description" content="${desc}" />`
    );

  const outDir = path.join(DIST_DIR, route.slice(1));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
  count++;
}

console.log(`Generated static SEO HTML for ${count} routes.`);

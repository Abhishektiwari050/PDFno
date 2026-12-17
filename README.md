<div align="center">

<img src="./public/logo.png" alt="PDFno Logo" width="130" />

# PDFno

### **The 100% Browser-Local PDF & Image Studio**
*38 tools · 0 bytes uploaded · No ads · No login · Works offline*

<p>
  <a href="https://pdfno.vercel.app"><img src="https://img.shields.io/badge/Launch%20App-pdfno.vercel.app-E5322D?style=for-the-badge&logo=vercel&logoColor=white" alt="Launch PDFno" /></a>
  <a href="https://github.com/Abhishektiwari050/PDFno/stargazers"><img src="https://img.shields.io/github/stars/Abhishektiwari050/PDFno?style=for-the-badge&logo=github&color=181920" alt="GitHub Stars" /></a>
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-E5322D.svg?style=flat-square)](./LICENSE)
[![Tools: 38 Browser-Local](https://img.shields.io/badge/Tools-38%20Browser--Local-181920.svg?style=flat-square)](#-complete-38-tool-directory)
[![Uploads: 0 Bytes](https://img.shields.io/badge/Server%20Uploads-0%20Bytes-16A34A.svg?style=flat-square)](#-architecture--zero-upload-privacy)
[![Offline Ready PWA](https://img.shields.io/badge/PWA-Offline%20Ready-2563EB.svg?style=flat-square)](#-why-pdfno)
[![TypeScript](https://img.shields.io/badge/TypeScript-React%20%2B%20Vite-3178C6.svg?style=flat-square)](#-tech-stack)

[Why PDFno](#-why-pdfno) · [Screenshots](#-screenshots--demos) · [All 38 Tools](#-complete-38-tool-directory) · [Architecture](#-architecture--zero-upload-privacy) · [Shortcuts](#%EF%B8%8F-keyboard-shortcuts) · [Local Dev](#-local-development--self-hosting) · [Contact](#-maintainer-feedback--contact)

</div>

---

## Why PDFno?

| Feature | PDFno | Typical Cloud PDF Sites |
| :--- | :--- | :--- |
| **File Privacy** | **0 Bytes Uploaded** (100% in-browser) | Uploaded to remote servers |
| **Limits & Paywalls** | **Free Forever** (no file/hour caps) | 2–3 tasks/hour, then paywall |
| **Offline Support** | **Full Offline PWA** | Requires internet |
| **PII Redaction** | **True Burn-In Rasterization** | Often reversible overlays |
| **Batch Workflows** | **1-Click Shareable Pipelines** | Paid tier only |

<br />

Most online PDF websites upload your contracts, bank statements, medical forms, and assignments to remote servers—then hit you with hourly caps, watermarks, or forced sign-ups.

**PDFno runs every single operation strictly inside your browser's memory.**

* **0 Bytes Uploaded**: Open DevTools (`F12` → Network) or switch on **Airplane Mode**—every local tool continues running with zero network calls.
* **Built for College Students**: Invert dark lecture slides into printable white 2-Up handouts (~80% ink savings), merge & compress assignments strictly under 2 MB Canvas/Moodle caps, scan handwritten notes, and run offline OCR for Ctrl+F textbook search.
* **Built for Businesses & Teams**: Permanently burn out SSNs/emails/phones with **True PII Redact**, lock payroll & HR PDFs with **128-bit Protect PDF**, visually diff contracts locally, scrub hidden metadata, and download a 1-page **IT Security Summary PDF** for compliance approval.
* **Smooth 60/120fps UI**: Heavy merges, splits, encryption, ZIP exports, PDF rasterization, and OCR run off the main thread in dedicated Web Workers.
* **Universal Bulk Mode + ZIP Batch Export**: Drop multiple files into any tool or queue outputs across different tools into a single `.zip` archive.

---

## Screenshots & Demos

<div align="center">

![PDFno Live Walkthrough](./docs/demos/pdfno-demo.gif)

*38 browser-local PDF & image tools — zero server uploads, instant `Ctrl+K` search, and 1-click batch pipelines*

</div>

| 38 Browser-Local PDF & Image Tools | 1-Click Batch Pipelines (Students & Teams) |
| :---: | :---: |
| ![PDFno Homepage — 38 Browser-Local PDF & Image Tools](./docs/screenshots/01-home-hub.jpg) | ![PDFno Batch Pipelines — Invert, 2-Up Handout, Page Numbers & Compress](./docs/screenshots/04-batch-pipeline.jpg) |
| *Zero-upload hub with instant `Ctrl+K` search, category filters, and mega-menu navigation* | *Chain Invert Dark Slides → 2-Up Handout → Page Numbers → Compress into shareable 1-click links* |

| True Burn-In PII Auto-Redaction | Exact-Target PDF Compression & Bulk Mode |
| :---: | :---: |
| ![PDFno True Redact PDF Workspace](./docs/screenshots/02-true-redact.jpg) | ![PDFno Compress PDF Workspace](./docs/screenshots/03-compress-result.jpg) |
| *Auto-scan emails, phones, SSNs, or custom words and permanently rasterize redacted pages* | *Binary-search exact KB/MB portal limits or process multiple PDFs in Bulk Mode — `0 B uploaded`* |

---

## Complete 38-Tool Directory

Every tool supports direct deep-linking via `#tool-id` (for bookmarking or sharing in Slack, Teams, or class group chats).

<details>
<summary><strong>Click to expand all 38 browser-local tools</strong></summary>

### 1. Organize, Edit, Sign & Diff (`12 tools`)
| Tool | Route | What It Does |
| :--- | :--- | :--- |
| **Merge PDF** | `#merge-pdf` | Combine multiple PDFs in custom drag-and-drop order (Web Worker) |
| **Multi-PDF Mixer** | `#organize-pdf` | Mix, reorder, duplicate, blank-insert, and rotate pages visually |
| **Split PDF** | `#split-pdf` | Split by custom ranges, fixed intervals, or individual pages |
| **Extract Pages** | `#extract-pages` | Pull out selected pages into a new PDF |
| **Remove Pages** | `#remove-pages` | Delete unwanted pages cleanly |
| **Rotate PDF** | `#rotate-pdf` | Fix sideways/upside-down page orientation |
| **Crop PDF** | `#crop-pdf` | Visually trim margins across one or all pages |
| **Edit PDF** | `#edit-pdf` | Add text, highlights, shapes, freehand drawings, and stamps |
| **Fill PDF Forms** | `#fill-forms` | Fill interactive AcroForms + flat PDFs using a local-only Autofill Vault |
| **Sign PDF** | `#sign-pdf` | Draw or type crisp e-signatures directly onto pages |
| **Add Page Numbers** | `#page-numbers` | Stamp customizable page numbers or Bates prefixes |
| **Compare PDF** | `#compare-pdf` | Visual side-by-side diff & pixel-change heatmap |

### 2. Optimize, Privacy & Print (`9 tools`)
| Tool | Route | What It Does |
| :--- | :--- | :--- |
| **Compress PDF** | `#compress-pdf` | Auto-tune quality to hit exact KB/MB upload portal limits |
| **Protect PDF** | `#protect-pdf` | 128-bit password encryption + print/copy/edit restrictions (Web Worker) |
| **Unlock PDF** | `#unlock-pdf` | Remove password protection & restrictions locally |
| **True Redact PDF** | `#redact-pdf` | Auto-scan PII (SSN/email/phone/keywords) & permanently rasterize out text |
| **Watermark PDF** | `#watermark-pdf` | Overlay custom text or PNG/JPG/SVG image stamps across multi-page PDFs |
| **Metadata Scrubber** | `#scrub-metadata` | Audit & wipe hidden Author, Creator, Producer, and timestamp metadata |
| **Flatten & Repair** | `#flatten-repair` | Lock form/annotation layers & rebuild broken PDFs |
| **N-Up Handout Maker** | `#nup-handout` | Combine 2 or 4 pages per sheet or create saddle-stitch booklets |
| **Invert Dark Slides** | `#invert-grayscale` | Convert dark-mode lecture slides to ink-saving printable white |

### 3. Convert to PDF (`4 tools`)
| Tool | Route | What It Does |
| :--- | :--- | :--- |
| **Images to PDF** | `#jpg-to-pdf` | Convert JPG, PNG, and WebP photos into a clean PDF |
| **Scan to PDF** | `#scan-to-pdf` | Camera capture + Magic Scan contrast filter for notes & receipts |
| **Markdown / HTML to PDF** | `#html-md-to-pdf` | Render Markdown, HTML, or study notes into clean paginated PDFs |
| **CSV Table to PDF** | `#csv-to-pdf` | Format CSV spreadsheets into crisp tabular PDF reports |

### 4. Convert from PDF & OCR (`7 tools`)
| Tool | Route | What It Does |
| :--- | :--- | :--- |
| **Searchable OCR PDF** | `#ocr-pdf` | Offline Tesseract WASM OCR → invisible Ctrl+F text layer or `.txt` |
| **PDF to Word** | `#pdf-to-word` | Export PDF text and structure to editable `.docx` |
| **PDF Tables to CSV** | `#pdf-to-csv` | Extract tabular rows to Excel-ready `.csv` |
| **PDF to JPG** | `#pdf-to-jpg` | Render PDF pages to `.jpg` images at custom DPI |
| **PDF to PNG** | `#pdf-to-png` | Render PDF pages to lossless `.png` images |
| **Extract PDF Images** | `#extract-images` | Pull embedded photos out of a PDF into a ZIP archive |
| **PDF to Text** | `#pdf-to-text` | Extract clean plain `.txt` content |

### 5. Image Studio (`5 tools`)
| Tool | Route | What It Does |
| :--- | :--- | :--- |
| **Compress Image** | `#compress-image` | Shrink JPG, PNG, and WebP photos locally |
| **Image Resizer** | `#resize-image` | Resize by exact pixels or percentage |
| **Image Converter** | `#convert-image` | Convert between JPG, PNG, WebP, and SVG |
| **Remove Background** | `#remove-bg` | Local flood-fill & chroma background removal |
| **EXIF Scrubber** | `#exif-scrubber` | Strip hidden GPS coordinates and camera EXIF metadata |

### 6. Automate & Batch (`1 tool`)
| Tool | Route | What It Does |
| :--- | :--- | :--- |
| **Batch Pipeline** | `#batch-pipeline` | Chain multiple PDF tools into reusable 1-click recipes with shareable URLs |

</details>

---

## Architecture & Zero-Upload Privacy

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Browser Main Thread (React 19 UI)                    │
│   Homepage (~57 KB gzip) · Lazy-Loaded Workspaces · 60/120fps Canvas    │
└───────────────┬──────────────────────────┬──────────────────────────────┘
                │ Transferable ArrayBuffer │
    ┌───────────▼───────────┐  ┌───────────▼───────────┐  ┌───────────────┐
    │  pdfProcessor.worker  │  │   PDF.js v6 Workers   │  │ Tesseract.js  │
    │  (pdf-lib, JSZip,     │  │   (pdf.worker +       │  │ WASM Worker   │
    │   128-bit encrypt)    │  │    RendererWorker)    │  │ (Offline OCR) │
    └───────────────────────┘  └───────────────────────┘  └───────────────┘
                │                          │                      │
                └──────────────────────────┴──────────────────────┘
                                           ▼
                       Local Blob Download · 0 Bytes Uploaded
```

* **Code-Split Fast Startup**: Heavy engines (`pdf-lib`, `pdfjs-dist`, `docx`, `jszip`, `tesseract.js`) never load on the homepage—they prefetch on hover/focus and cache via Workbox `CacheFirst` runtime caching.
* **Built-In Safety Guardrails**: Detects password-locked PDFs (with 1-click in-memory handoff to Unlock PDF), empty `0 B` files, Apple `.heic` photos, unsaved editor/form changes before tab reload, and large-file mobile RAM limits.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `⌘K` / `Ctrl+K` or `/` | Open Command Palette (with recent search history) |
| `?` | Open Keyboard Shortcuts cheat sheet |
| `1` – `6` | Switch category tabs on Homepage |
| `⌘↵` / `Ctrl+↵` | Run primary action in active workspace |
| `G` then `H` | Go Home |
| `G` then `M` / `C` / `S` | Jump to **Merge** / **Compress** / **Split** |
| `G` then `E` / `R` / `F` | Jump to **Edit** / **True Redact** / **Fill Forms** |
| `G` then `O` / `L` / `U` | Jump to **OCR** / **Protect** / **Unlock** |
| `G` then `P` / `Z` | Open **Batch Pipeline** / **ZIP Batch Export Tray** |

---

## Tech Stack

* **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
* **PDF & Document Engines**: `pdf-lib`, `pdfjs-dist` (v6 RendererWorker), `@pdfsmaller/pdf-encrypt-lite`, `docx`, `jszip`, `tesseract.js`
* **Offline & PWA**: `vite-plugin-pwa` + Workbox runtime engine caching

---

## Local Development & Self-Hosting

```bash
# 1. Clone the repository
git clone https://github.com/abhishektiwari050/pdfno.git
cd pdfno

# 2. Install dependencies
npm install

# 3. Start the local dev server (http://localhost:3000)
npm run dev

# 4. Typecheck & build for production (static output in dist/)
npm run lint
npm run build
```

Because PDFno is a 100% static client-side app with zero backend dependencies, you can self-host `dist/` anywhere (Cloudflare Pages, Vercel, Netlify, GitHub Pages, or an internal company/university intranet).

---

## Maintainer, Feedback & Contact

PDFno is an open-source project maintained by **Abhishek Tiwari** and is open for community feedback, bug reports, feature requests, and pull requests.

* **GitHub**: [@abhishektiwari050](https://github.com/abhishektiwari050)
* **Email**: [abhishektiwari53910@gmail.com](mailto:abhishektiwari53910@gmail.com)
* **Phone**: `8860110144`

Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request, or use the [Bug Report](./.github/ISSUE_TEMPLATE/bug_report.md) and [Feature Request](./.github/ISSUE_TEMPLATE/feature_request.md) templates.

## License

Released under the [MIT License](./LICENSE) © 2026 Abhishek Tiwari.

import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Lock,
  Plus,
  Stamp,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { runOfflineOcr } from '../../engines/imageAndOcr';
import {
  addPageNumbersPdf,
  addWatermarkPdf,
  compressPdf,
  compressPdfToTargetSize,
  createNupHandoutPdf,
  csvToPdf,
  extractEmbeddedImagesFromPdf,
  flattenOrRepairPdf,
  imagesToPdf,
  pdfToCsvOrText,
  pdfToImages,
  pdfToWordDocx,
  protectPdfWithPassword,
  textMarkdownHtmlToPdf,
  transformPdfColors,
  unlockPdfWithPassword,
  WatermarkLayout,
} from '../../engines/pdfCore';
import { destroyPdfJsDocument, loadPdfJsDocument, renderPageToCanvas } from '../../engines/pdfRender';
import {
  bundleResultsToZip,
  fileToLoadedFile,
  formatBytes,
  generateSampleImage,
  generateSamplePdf,
  makeId,
  parsePageRange,
} from '../../engines/pdfUtils';
import {
  LoadedFile,
  ProcessingResult,
  ProgressState,
  ToolDefinition,
  ToolId,
} from '../../types/pdfno';
import {
  LargeFileMemoryNotice,
  PrimaryActionButton,
  ProgressBarCard,
  ResultView,
  ToolDropzone,
} from '../WorkspaceChrome';

const OCR_MODEL_CACHED_KEY = 'pdfno_ocr_model_cached_v1';

function readOcrCachedFlag(): boolean {
  try {
    return localStorage.getItem(OCR_MODEL_CACHED_KEY) === '1';
  } catch {
    return false;
  }
}

interface OptimizePrintConvertWorkspaceProps {
  tool: ToolDefinition;
  initialFiles: LoadedFile[];
  onHandoffPdf: (targetTool: ToolId, file: LoadedFile) => void;
}

const DEFAULT_MARKDOWN = `# PDFno Offline Notes

Welcome to **PDFno** — free, ad-free, 100% browser-based document tools.

## Why Local Processing Matters
- Zero files ever leave your device
- No hourly paywalls, login walls, or watermarks
- Works offline once installed as a PWA

### Next Steps
Paste your own Markdown, HTML, or study notes here and click Export PDF.`;

const DEFAULT_CSV = `Region,Active Users,Avg Processing Speed,Server Cost
North America,56400,104 ms,$0.00
Europe,44900,112 ms,$0.00
Asia-Pacific,34800,126 ms,$0.00
Latin America,12100,131 ms,$0.00`;

export const OptimizePrintConvertWorkspace: React.FC<OptimizePrintConvertWorkspaceProps> = ({
  tool,
  initialFiles,
  onHandoffPdf,
}) => {
  const [files, setFiles] = useState<LoadedFile[]>(initialFiles);
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ active: false, percent: 0, label: '' });

  // Compress (Quick Presets + Exact Target File Size Binary Search)
  const [compressMode, setCompressMode] = useState<'target' | 'preset'>('target');
  const [compressLevel, setCompressLevel] = useState<'extreme' | 'recommended' | 'light'>('recommended');
  const [targetSizeValue, setTargetSizeValue] = useState<number>(200);
  const [targetSizeUnit, setTargetSizeUnit] = useState<'KB' | 'MB'>('KB');

  // Watermark (Text or Image Stamp + Placement + Rotation + Multi-Page Range)
  const [wmMode, setWmMode] = useState<'text' | 'image'>('text');
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmLayout, setWmLayout] = useState<WatermarkLayout>('diagonal');
  const [wmOpacity, setWmOpacity] = useState(0.32);
  const [wmFontSize, setWmFontSize] = useState(44);
  const [wmColor, setWmColor] = useState('#E5322D');
  const [wmRotation, setWmRotation] = useState(35);
  const [wmImageScale, setWmImageScale] = useState(34);
  const [wmPageRangeMode, setWmPageRangeMode] = useState<'all' | 'first-only' | 'skip-first' | 'custom'>('all');
  const [wmCustomRange, setWmCustomRange] = useState('1-3');
  const [wmStamp, setWmStamp] = useState<{
    bytes: Uint8Array;
    mimeType: string;
    name: string;
    previewUrl: string;
  } | null>(null);
  const [previewPageNum, setPreviewPageNum] = useState(1);
  const wmStampInputRef = useRef<HTMLInputElement>(null);

  // Page Numbers
  const [pnPosition, setPnPosition] = useState<'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center'>('bottom-center');
  const [pnPrefix, setPnPrefix] = useState('Page ');
  const [pnStart, setPnStart] = useState(1);
  const [pnIncludeTotal, setPnIncludeTotal] = useState(true);

  // N-Up & Booklet
  const [nupCount, setNupCount] = useState<2 | 4>(2);
  const [nupOrientation, setNupOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [nupBorders, setNupBorders] = useState(true);
  const [nupBooklet, setNupBooklet] = useState(false);

  // Protect PDF (Password Encryption & Permissions)
  const [protectPassword, setProtectPassword] = useState('');
  const [protectConfirm, setProtectConfirm] = useState('');
  const [showProtectPassword, setShowProtectPassword] = useState(false);
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(false);
  const [allowModifying, setAllowModifying] = useState(false);

  // Unlock PDF
  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);

  // Invert / Grayscale
  const [colorMode, setColorMode] = useState<'invert' | 'invert-grayscale' | 'grayscale'>('invert');

  // PDF to Images DPI
  const [imgExportScale, setImgExportScale] = useState(2.25);

  // Images / Scan to PDF
  const [imgPageSize, setImgPageSize] = useState<'a4' | 'letter' | 'fit'>('a4');
  const [imgMargin, setImgMargin] = useState(24);
  const [magicScan, setMagicScan] = useState(tool.id === 'scan-to-pdf');
  const [imgOutputMode, setImgOutputMode] = useState<'combined' | 'per-image-zip'>('combined');
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Text / MD / CSV direct editor + Bulk multi-file queue
  const [editorText, setEditorText] = useState(
    tool.id === 'csv-to-pdf' ? DEFAULT_CSV : DEFAULT_MARKDOWN
  );
  const [docTitle, setDocTitle] = useState(
    tool.id === 'csv-to-pdf' ? 'PDFno_Table_Report' : 'PDFno_Notes'
  );
  const [bulkTextFiles, setBulkTextFiles] = useState<LoadedFile[]>([]);

  // OCR options (Searchable Ctrl+F PDF or Plain Text)
  const [ocrMaxPages, setOcrMaxPages] = useState(5);
  const [ocrOutputFormat, setOcrOutputFormat] = useState<'searchable-pdf' | 'txt'>('searchable-pdf');
  const [ocrModelCached, setOcrModelCached] = useState<boolean>(() => readOcrCachedFlag());

  const addMoreRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Cleanup camera stream on unmount & close camera on Escape
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!cameraOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setCameraOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cameraOpen]);

  // Cleanup image stamp preview URL on unmount
  useEffect(() => {
    return () => {
      if (wmStamp?.previewUrl) URL.revokeObjectURL(wmStamp.previewUrl);
    };
  }, [wmStamp?.previewUrl]);

  // Keep activePreviewIdx clamped when files are removed & reset page preview
  useEffect(() => {
    if (activePreviewIdx >= files.length && files.length > 0) {
      setActivePreviewIdx(files.length - 1);
    }
    setPreviewPageNum(1);
  }, [files.length, activePreviewIdx]);

  // Render active file page preview when a PDF or image is loaded
  useEffect(() => {
    if (files.length === 0) {
      setPreviewUrl(null);
      return;
    }
    const safeIdx = Math.min(activePreviewIdx, files.length - 1);
    const active = files[safeIdx];
    let cancelled = false;

    if (active.kind === 'image') {
      const url = URL.createObjectURL(new Blob([active.bytes.slice()], { type: active.mimeType }));
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }

    if (active.kind === 'pdf') {
      (async () => {
        try {
          const pdfDoc = await loadPdfJsDocument(active.bytes);
          const safePage = Math.max(1, Math.min(previewPageNum, pdfDoc.numPages));
          const { canvas } = await renderPageToCanvas(pdfDoc, safePage, 1.15);
          const url = canvas.toDataURL('image/jpeg', 0.88);
          canvas.width = 0;
          canvas.height = 0;
          await destroyPdfJsDocument(pdfDoc);
          if (!cancelled) setPreviewUrl(url);
        } catch {
          if (!cancelled) setPreviewUrl(null);
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [files, activePreviewIdx, previewPageNum]);

  const handleSelectWatermarkStamp = async (rawFile: File | null) => {
    if (!rawFile) return;
    setError(null);
    try {
      const loaded = await fileToLoadedFile(rawFile);
      if (loaded.kind !== 'image') {
        throw new Error('Please choose a PNG, JPG, WebP, or SVG image for your watermark stamp.');
      }
      const nextUrl = URL.createObjectURL(new Blob([loaded.bytes.slice()], { type: loaded.mimeType }));
      setWmStamp((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          bytes: loaded.bytes,
          mimeType: loaded.mimeType,
          name: loaded.name,
          previewUrl: nextUrl,
        };
      });
      setWmMode('image');
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Unable to load image stamp.');
    }
  };

  const handleLoadSampleStamp = async () => {
    setError(null);
    const size = 420;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;

    // Crisp transparent circular official stamp
    ctx.strokeStyle = '#E5322D';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, 178, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 4;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.arc(cx, cy, 158, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Center banner box
    ctx.fillStyle = 'rgba(229, 50, 45, 0.1)';
    ctx.fillRect(36, cy - 42, size - 72, 84);
    ctx.strokeStyle = '#E5322D';
    ctx.lineWidth = 5;
    ctx.strokeRect(36, cy - 42, size - 72, 84);

    ctx.fillStyle = '#E5322D';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 46px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('APPROVED', cx, cy - 2);

    ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('VERIFIED LOCALLY', cx, cy - 92);
    ctx.fillText('ZERO UPLOADS', cx, cy + 92);

    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const nextUrl = URL.createObjectURL(blob);
    setWmStamp((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return {
        bytes,
        mimeType: 'image/png',
        name: 'Approved_Stamp.png',
        previewUrl: nextUrl,
      };
    });
    setWmMode('image');
  };

  const handleSelectFiles = async (rawFiles: File[]) => {
    setError(null);
    try {
      const loaded = await Promise.all(rawFiles.map(fileToLoadedFile));
      if (tool.id === 'html-md-to-pdf' || tool.id === 'csv-to-pdf') {
        if (loaded.length === 1 && bulkTextFiles.length === 0) {
          const text = new TextDecoder('utf-8').decode(loaded[0].bytes);
          setEditorText(text);
          setDocTitle(loaded[0].name.replace(/\.[^.]+$/, ''));
        } else {
          setBulkTextFiles((prev) => [...prev, ...loaded]);
        }
        return;
      }
      setFiles((prev) => [...prev, ...loaded]);
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Unable to load file.');
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    setActivePreviewIdx(0);
    if (tool.id === 'compress-pdf') {
      const brochure = await generateSamplePdf('heavy-brochure');
      setFiles([brochure]);
      setTargetSizeUnit('KB');
      setTargetSizeValue(Math.max(80, Math.round((brochure.sizeBytes / 1024) * 0.45 / 10) * 10));
    } else if (tool.id === 'extract-images') {
      setFiles([await generateSamplePdf('heavy-brochure')]);
    } else if (tool.id === 'invert-grayscale') {
      setFiles([await generateSamplePdf('dark-slides')]);
    } else if (tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf' || tool.id === 'ocr-pdf') {
      setFiles([await generateSampleImage('scan-text')]);
    } else {
      setFiles([await generateSamplePdf('report-v1')]);
    }
  };

  const handleLoadBulkSample = async () => {
    setError(null);
    setActivePreviewIdx(0);
    if (tool.id === 'compress-pdf') {
      const [brochure, report] = await Promise.all([
        generateSamplePdf('heavy-brochure'),
        generateSamplePdf('report-v1'),
      ]);
      setFiles([brochure, report]);
      setTargetSizeUnit('KB');
      setTargetSizeValue(200);
    } else if (tool.id === 'invert-grayscale') {
      const [slides, report] = await Promise.all([
        generateSamplePdf('dark-slides'),
        generateSamplePdf('report-v1'),
      ]);
      setFiles([slides, report]);
    } else if (tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf' || tool.id === 'ocr-pdf') {
      const [scan1, scan2] = await Promise.all([
        generateSampleImage('scan-text'),
        generateSampleImage('scan-text'),
      ]);
      setFiles([
        { ...scan1, id: makeId('img'), name: 'Receipt_Scan_01.png' },
        { ...scan2, id: makeId('img'), name: 'Receipt_Scan_02.png' },
      ]);
    } else {
      const [r1, conf] = await Promise.all([
        generateSamplePdf('report-v1'),
        generateSamplePdf('confidential'),
      ]);
      setFiles([r1, conf]);
    }
  };

  const openCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setError('Camera access was blocked or unavailable. You can upload photos directly instead.');
    }
  };

  const captureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
    if (blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      setFiles((prev) => [
        ...prev,
        {
          id: makeId('cam'),
          name: `Camera_Scan_${prev.length + 1}.jpg`,
          kind: 'image',
          mimeType: 'image/jpeg',
          sizeBytes: bytes.byteLength,
          bytes,
          loadedAt: Date.now(),
        },
      ]);
    }
    canvas.width = 0;
    canvas.height = 0;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  const runSingleFileTool = async (
    target: LoadedFile,
    onProg: (percent: number, label: string) => void,
    signal: AbortSignal
  ): Promise<ProcessingResult> => {
    switch (tool.id) {
      case 'compress-pdf':
        if (compressMode === 'target') {
          const multiplier = targetSizeUnit === 'MB' ? 1024 * 1024 : 1024;
          const rawVal = Number(targetSizeValue);
          const safeVal = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : targetSizeUnit === 'MB' ? 1 : 200;
          const targetBytes = Math.max(15 * 1024, Math.round(safeVal * multiplier));
          return compressPdfToTargetSize(target, targetBytes, onProg, signal);
        }
        return compressPdf(target, compressLevel, onProg, signal);
      case 'protect-pdf':
        if (!protectPassword.trim()) {
          throw new Error('Enter a password to lock this PDF.');
        }
        if (protectConfirm && protectConfirm !== protectPassword) {
          throw new Error('Passwords do not match. Please re-enter to confirm.');
        }
        return protectPdfWithPassword(
          target,
          {
            userPassword: protectPassword,
            allowPrinting,
            allowCopying,
            allowModifying,
          },
          onProg
        );
      case 'unlock-pdf':
        return unlockPdfWithPassword(target, unlockPassword, onProg, signal);
      case 'extract-images':
        return extractEmbeddedImagesFromPdf(target, onProg, signal);
      case 'watermark-pdf':
        if (wmMode === 'image' && !wmStamp) {
          throw new Error('Upload a PNG, JPG, WebP, or SVG image stamp (or click Use Sample Stamp) first.');
        }
        return addWatermarkPdf(target, {
          mode: wmMode,
          text: wmText,
          opacity: wmOpacity,
          fontSize: wmFontSize,
          color: wmColor,
          layout: wmLayout,
          rotation: wmRotation,
          imageBytes: wmStamp?.bytes,
          imageMimeType: wmStamp?.mimeType,
          imageName: wmStamp?.name,
          imageScalePercent: wmImageScale,
          pageRangeMode: wmPageRangeMode,
          customPageRange: wmCustomRange,
        });
      case 'page-numbers':
        return addPageNumbersPdf(target, {
          position: pnPosition,
          prefix: pnPrefix,
          startNumber: pnStart,
          includeTotal: pnIncludeTotal,
          fontSize: 10,
        });
      case 'flatten-repair':
        return flattenOrRepairPdf(target, 2.5, onProg);
      case 'nup-handout':
        return createNupHandoutPdf(target, nupCount, nupOrientation, nupBorders, onProg, nupBooklet);
      case 'invert-grayscale':
        return transformPdfColors(target, colorMode, onProg);
      case 'pdf-to-jpg':
        return pdfToImages(target, 'jpg', imgExportScale, onProg);
      case 'pdf-to-png':
        return pdfToImages(target, 'png', imgExportScale, onProg);
      case 'pdf-to-word':
        return pdfToWordDocx(target, onProg);
      case 'pdf-to-csv':
        return pdfToCsvOrText(target, 'csv', onProg);
      case 'pdf-to-text':
        return pdfToCsvOrText(target, 'txt', onProg);
      case 'ocr-pdf':
        return runOfflineOcr(target, ocrMaxPages, onProg, signal, ocrOutputFormat);
      default:
        throw new Error('Unsupported tool action.');
    }
  };

  const handleRun = async () => {
    setError(null);
    const t0 = performance.now();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setProgress({ active: true, percent: 8, label: `Running ${tool.title}...` });

    try {
      let res: ProcessingResult;
      const onProg = (percent: number, label: string) => setProgress({ active: true, percent, label });

      if (tool.id === 'html-md-to-pdf' || tool.id === 'csv-to-pdf') {
        if (bulkTextFiles.length > 0) {
          const outputs: ProcessingResult[] = [];
          for (let i = 0; i < bulkTextFiles.length; i++) {
            if (ctrl.signal.aborted) throw new Error('Operation cancelled.');
            const bf = bulkTextFiles[i];
            const pct = Math.round(((i + 0.5) / bulkTextFiles.length) * 90);
            onProg(pct, `Converting file ${i + 1}/${bulkTextFiles.length}: ${bf.name}...`);
            const decoded = new TextDecoder('utf-8').decode(bf.bytes);
            const baseName = bf.name.replace(/\.[^.]+$/, '');
            const single =
              tool.id === 'csv-to-pdf'
                ? await csvToPdf(decoded, `${baseName}.pdf`)
                : await textMarkdownHtmlToPdf(decoded, baseName);
            outputs.push(single);
          }
          res = await bundleResultsToZip(outputs, tool.id);
        } else {
          res =
            tool.id === 'csv-to-pdf'
              ? await csvToPdf(editorText, `${docTitle || 'PDFno_Table'}.pdf`)
              : await textMarkdownHtmlToPdf(editorText, docTitle);
        }
      } else if (tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') {
        if (imgOutputMode === 'per-image-zip' && files.length > 1) {
          const outputs: ProcessingResult[] = [];
          for (let i = 0; i < files.length; i++) {
            if (ctrl.signal.aborted) throw new Error('Operation cancelled.');
            const imgFile = files[i];
            const basePct = (i / files.length) * 90;
            const span = 90 / files.length;
            const single = await imagesToPdf(
              [imgFile],
              { pageSize: imgPageSize, marginPt: imgMargin, magicScan },
              (p, label) =>
                onProg(
                  Math.round(basePct + (p / 100) * span),
                  `Image ${i + 1}/${files.length}: ${label}`
                )
            );
            outputs.push({
              ...single,
              fileName: `${imgFile.name.replace(/\.[^.]+$/, '')}.pdf`,
            });
          }
          res = await bundleResultsToZip(outputs, tool.id);
        } else {
          res = await imagesToPdf(
            files,
            { pageSize: imgPageSize, marginPt: imgMargin, magicScan },
            onProg
          );
        }
      } else {
        // Universal Bulk Mode for all PDF & OCR tools
        const outputs: ProcessingResult[] = [];
        for (let i = 0; i < files.length; i++) {
          if (ctrl.signal.aborted) throw new Error('Operation cancelled.');
          const f = files[i];
          const basePct = (i / files.length) * 92;
          const span = 92 / files.length;
          const fileProg = (p: number, label: string) => {
            const prefix = files.length > 1 ? `File ${i + 1}/${files.length} (${f.name}): ` : '';
            onProg(Math.min(96, Math.round(basePct + (p / 100) * span)), `${prefix}${label}`);
          };
          fileProg(8, `Starting ${tool.title}...`);
          const single = await runSingleFileTool(f, fileProg, ctrl.signal);
          outputs.push(single);
        }
        onProg(97, files.length > 1 ? `Bundling ${outputs.length} files into ZIP...` : 'Finalizing...');
        res = await bundleResultsToZip(outputs, tool.id);
      }

      if (tool.id === 'ocr-pdf') {
        try {
          localStorage.setItem(OCR_MODEL_CACHED_KEY, '1');
        } catch {
          // Ignore storage quota errors
        }
        setOcrModelCached(true);
      }

      setResult({ ...res, durationMs: Math.max(1, Math.round(performance.now() - t0)) });
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Processing failed.');
    } finally {
      setProgress({ active: false, percent: 0, label: '' });
    }
  };

  if (result) {
    return (
      <ResultView
        result={result}
        onStartOver={() => {
          setResult(null);
          if (tool.id !== 'html-md-to-pdf' && tool.id !== 'csv-to-pdf') setFiles([]);
        }}
        onHandoffPdf={onHandoffPdf}
      />
    );
  }

  // Direct Text / Markdown / CSV to PDF Editor (Single Editor + Bulk File Queue!)
  if (tool.id === 'html-md-to-pdf' || tool.id === 'csv-to-pdf') {
    const loadBulkTextSamples = () => {
      const enc = new TextEncoder();
      const isCsv = tool.id === 'csv-to-pdf';
      const bytesA = enc.encode(isCsv ? DEFAULT_CSV : DEFAULT_MARKDOWN);
      const bytesB = enc.encode(
        isCsv
          ? `Department,Budget,Spent,Remaining\nEngineering,$120000,$94000,$26000\nDesign,$65000,$51200,$13800\nOperations,$48000,$39500,$8500`
          : `# Sprint Summary Notes\n\n## Highlights\n- Shipped universal local Bulk Mode across every PDFno tool\n- Zero server uploads, zero watermarks, zero sign-up\n\n### Action Items\nReview offline export archive.`
      );
      setBulkTextFiles([
        {
          id: makeId('txt'),
          name: isCsv ? 'Q1_Metrics.csv' : 'Architecture_Notes.md',
          kind: 'text',
          mimeType: isCsv ? 'text/csv' : 'text/markdown',
          sizeBytes: bytesA.byteLength,
          bytes: bytesA,
          loadedAt: Date.now(),
        },
        {
          id: makeId('txt'),
          name: isCsv ? 'Department_Budget.csv' : 'Sprint_Summary.md',
          kind: 'text',
          mimeType: isCsv ? 'text/csv' : 'text/markdown',
          sizeBytes: bytesB.byteLength,
          bytes: bytesB,
          loadedAt: Date.now(),
        },
      ]);
    };

    return (
      <div className="flex min-h-[calc(100dvh-108px)] flex-col lg:flex-row">
        <ProgressBarCard progress={progress} onCancel={() => abortRef.current?.abort()} />
        <div className="flex-1 bg-[#F6F7FA] p-4 sm:p-8">
          <div className="mx-auto max-w-4xl rounded-2xl border border-[#ECEEF2] bg-white p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                aria-label="Document filename"
                className="min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-3 py-1.5 font-display text-base font-bold text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:w-auto sm:text-sm"
              />
              <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={loadBulkTextSamples}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#E5322D]/25 bg-[#FFF5F5] px-3 py-1.5 text-xs font-semibold text-[#E5322D] hover:bg-[#FEE2E2] sm:min-h-0"
                >
                  Try Bulk Mode (2 Sample Files)
                </button>
                <label className="inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-lg border border-[#ECEEF2] bg-[#F6F7FA] px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0">
                  Upload 1 or Multiple .{tool.id === 'csv-to-pdf' ? 'csv' : 'md / .html / .txt'}
                  <input
                    type="file"
                    accept={tool.accept}
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const list = e.target.files ? Array.from(e.target.files) : [];
                      if (list.length > 0) handleSelectFiles(list);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            {bulkTextFiles.length > 0 ? (
              <div className="space-y-3 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs font-bold text-[#181920]">
                    Bulk Queue ({bulkTextFiles.length} file{bulkTextFiles.length > 1 ? 's' : ''} →{' '}
                    {bulkTextFiles.length > 1 ? 'ZIP of PDFs' : 'PDF'})
                  </span>
                  <button
                    type="button"
                    onClick={() => setBulkTextFiles([])}
                    className="py-1 text-xs font-semibold text-[#666B7A] hover:text-[#E5322D] sm:py-0"
                  >
                    Switch back to single editor
                  </button>
                </div>
                <div className="divide-y divide-[#ECEEF2] rounded-lg border border-[#ECEEF2] bg-white">
                  {bulkTextFiles.map((bf) => (
                    <div key={bf.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#181920]">{bf.name}</p>
                        <p className="font-mono text-[11px] text-[#666B7A]">{formatBytes(bf.sizeBytes)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBulkTextFiles((prev) => prev.filter((x) => x.id !== bf.id))}
                        aria-label={`Remove ${bf.name}`}
                        className="p-2 text-[#666B7A] hover:text-[#E5322D] sm:p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <textarea
                value={editorText}
                onChange={(e) => setEditorText(e.target.value)}
                rows={14}
                className="w-full rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3.5 font-mono text-base leading-relaxed text-[#181920] focus:border-[#E5322D] focus:bg-white focus:outline-none sm:p-4 sm:text-xs"
              />
            )}
          </div>
        </div>
        <aside className="flex w-full shrink-0 flex-col justify-between border-t border-[#ECEEF2] bg-white px-4 pt-4 pb-0 sm:px-6 sm:pt-6 lg:w-[340px] lg:border-l lg:border-t-0 lg:pb-6">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#181920]">{tool.title}</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#666B7A]">{tool.longDesc}</p>
            {error && (
              <div className="mt-4 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3 text-xs text-[#991B1B]">
                {error}
              </div>
            )}
          </div>
          <div className="sticky bottom-0 z-20 -mx-4 mt-6 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:mt-8 lg:border-t-0 lg:bg-transparent lg:p-0">
            <PrimaryActionButton
              label={
                bulkTextFiles.length > 1
                  ? `Bulk Generate ${bulkTextFiles.length} PDFs (ZIP)`
                  : 'Generate PDF'
              }
              onClick={handleRun}
            />
          </div>
        </aside>
      </div>
    );
  }

  // Empty Dropzone
  if (files.length === 0) {
    return (
      <>
        <ToolDropzone
          tool={tool}
          onFilesSelected={handleSelectFiles}
          onLoadSample={handleLoadSample}
          onLoadBulkSample={handleLoadBulkSample}
          sampleLabel={
            tool.id === 'compress-pdf' || tool.id === 'extract-images'
              ? 'Try with Sample Illustrated Brochure PDF'
              : tool.id === 'invert-grayscale'
                ? 'Try with Sample Dark-Mode Lecture Slides'
                : tool.id === 'ocr-pdf'
                  ? 'Try with Sample Scanned Receipt (OCR)'
                  : tool.id === 'scan-to-pdf' || tool.id === 'jpg-to-pdf'
                    ? 'Try with Sample Scanned Page Photo'
                    : 'Try with Sample 3-Page Report PDF'
          }
          error={error}
          secondaryAction={
            tool.id === 'scan-to-pdf' ? (
              <button
                type="button"
                onClick={openCamera}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#ECEEF2] bg-white px-4 py-2 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0 sm:w-auto"
              >
                <Camera className="h-3.5 w-3.5 text-[#E5322D]" />
                Scan with Camera
              </button>
            ) : undefined
          }
        />
        {cameraOpen && (
          <div
            onClick={() => {
              streamRef.current?.getTracks().forEach((t) => t.stop());
              streamRef.current = null;
              setCameraOpen(false);
            }}
            className="animate-pdfno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="animate-pdfno-sheet w-full max-w-lg overflow-hidden rounded-t-2xl bg-white p-5 pb-safe shadow-2xl sm:rounded-2xl"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DCE0E8] sm:hidden" aria-hidden="true" />
              <div className="flex items-center justify-between pb-3">
                <h3 className="font-display text-base font-bold text-[#181920]">Camera Scanner</h3>
                <button
                  type="button"
                  aria-label="Close camera"
                  onClick={() => {
                    streamRef.current?.getTracks().forEach((t) => t.stop());
                    streamRef.current = null;
                    setCameraOpen(false);
                  }}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#666B7A] hover:bg-[#F6F7FA] sm:min-h-0 sm:min-w-0 sm:p-1"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <video ref={videoRef} playsInline className="w-full rounded-xl bg-black" />
              <button
                type="button"
                onClick={captureCameraFrame}
                className="pdfno-press mt-4 min-h-[48px] w-full rounded-xl bg-[#E5322D] py-3 font-display text-sm font-bold text-white hover:bg-[#C8231E]"
              >
                Capture Page
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-108px)] flex-col lg:flex-row">
      <ProgressBarCard progress={progress} onCancel={() => abortRef.current?.abort()} />

      <input
        ref={addMoreRef}
        type="file"
        accept={tool.accept}
        multiple
        onChange={(e) => {
          const list = e.target.files ? Array.from(e.target.files) : [];
          if (list.length > 0) handleSelectFiles(list);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Left Preview Stage */}
      <div className="flex flex-1 flex-col items-center justify-start bg-[#F6F7FA] p-4 sm:p-8 lg:justify-center lg:p-10">
        <LargeFileMemoryNotice
          files={files}
          heavyRasterTool={
            tool.id === 'ocr-pdf' ||
            tool.id === 'compress-pdf' ||
            tool.id === 'invert-grayscale' ||
            tool.id === 'pdf-to-jpg' ||
            tool.id === 'pdf-to-png'
          }
          className="mb-4 w-full max-w-4xl"
        />
        {tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf' ? (
          <div className="w-full max-w-4xl">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-[#666B7A] tabular-nums">
                {files.length} image{files.length > 1 ? 's' : ''} staged
              </span>
              <div className="flex items-center gap-2">
                {tool.id === 'scan-to-pdf' && (
                  <button
                    type="button"
                    onClick={openCamera}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#ECEEF2] bg-white px-3 py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] sm:min-h-0"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#E5322D]" />
                    Add Camera Scan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => addMoreRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Images
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4">
              {files.map((f, idx) => (
                <div key={f.id} className="rounded-xl border border-[#ECEEF2] bg-white p-3">
                  <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-[#F6F7FA]">
                    <ImageThumb file={f} magicScan={magicScan} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-medium text-[#181920]">
                      {idx + 1}. {f.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="p-2 text-[#666B7A] hover:text-[#E5322D] sm:p-1"
                      aria-label="Remove image"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="w-full max-w-3xl space-y-5">
            {/* Bulk File Queue Bar — Always accessible to add more files for batch ZIP export */}
            <div className="rounded-xl border border-[#ECEEF2] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="truncate font-display text-xs font-bold text-[#181920]">
                    {files.length > 1 ? `Bulk Batch Queue (${files.length} files → ZIP)` : 'Staged File'}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[#666B7A] tabular-nums">
                    · {formatBytes(files.reduce((s, f) => s + f.sizeBytes, 0))} total
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => addMoreRef.current?.click()}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#C8231E] sm:min-h-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="sm:hidden">Add Files</span>
                  <span className="hidden sm:inline">Add More Files (Bulk)</span>
                </button>
              </div>

              {files.length > 1 && (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {files.map((f, idx) => {
                    const isActive = idx === Math.min(activePreviewIdx, files.length - 1);
                    return (
                      <div
                        key={f.id}
                        onClick={() => setActivePreviewIdx(idx)}
                        className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors sm:min-h-0 ${
                          isActive
                            ? 'border-[#E5322D] bg-[#FFF5F5]'
                            : 'border-[#ECEEF2] bg-[#FAFBFD] hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#181920]">
                            {idx + 1}. {f.name}
                          </p>
                          <p className="font-mono text-[10px] text-[#666B7A] tabular-nums">
                            {f.pageCount ? `${f.pageCount}p · ` : ''}
                            {formatBytes(f.sizeBytes)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${f.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFiles((prev) => prev.filter((x) => x.id !== f.id));
                          }}
                          className="shrink-0 rounded p-2 text-[#666B7A] hover:text-[#E5322D] sm:p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active File Live Preview Card */}
            {(() => {
              const activeFile = files[Math.min(activePreviewIdx, files.length - 1)];
              const totalPages = Math.max(1, activeFile.pageCount || 1);
              const safePreviewPage = Math.max(1, Math.min(previewPageNum, totalPages));

              // Check if current preview page will be stamped under selected pageRangeMode
              let isPreviewPageStamped = true;
              if (tool.id === 'watermark-pdf') {
                if (wmPageRangeMode === 'first-only') {
                  isPreviewPageStamped = safePreviewPage === 1;
                } else if (wmPageRangeMode === 'skip-first') {
                  isPreviewPageStamped = totalPages === 1 || safePreviewPage > 1;
                } else if (wmPageRangeMode === 'custom') {
                  const matched = parsePageRange(wmCustomRange || `1-${totalPages}`, totalPages);
                  isPreviewPageStamped = matched.includes(safePreviewPage - 1);
                }
              }

              const placementBoxClass =
                wmLayout === 'top-left'
                  ? 'items-start justify-start p-5'
                  : wmLayout === 'top-right'
                    ? 'items-start justify-end p-5'
                    : wmLayout === 'bottom-left'
                      ? 'items-end justify-start p-5'
                      : wmLayout === 'bottom-right'
                        ? 'items-end justify-end p-5'
                        : 'items-center justify-center p-4';

              return (
                <div className="mx-auto w-full max-w-md rounded-2xl border border-[#ECEEF2] bg-white p-5 text-center shadow-xs">
                  <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-xl bg-[#F6F7FA]">
                    {previewUrl ? (
                      <img
                        src={previewUrl}
                        alt={activeFile.name}
                        className="max-h-full max-w-full object-contain transition-all"
                        style={{
                          filter:
                            tool.id === 'invert-grayscale'
                              ? colorMode === 'invert'
                                ? 'invert(1)'
                                : colorMode === 'invert-grayscale'
                                  ? 'invert(1) grayscale(1)'
                                  : 'grayscale(1)'
                              : undefined,
                        }}
                      />
                    ) : (
                      <FileText className="h-14 w-14 text-[#E5322D]" />
                    )}

                    {/* Live visual preview overlay for Watermark (Text or Image Stamp, Tiled or Positioned) */}
                    {tool.id === 'watermark-pdf' && isPreviewPageStamped && (
                      wmLayout === 'tiled' ? (
                        <div
                          data-testid="watermark-tiled-preview"
                          className="pointer-events-none absolute inset-0 grid grid-cols-2 grid-rows-3 place-items-center overflow-hidden p-4"
                        >
                          {Array.from({ length: 6 }).map((_, idx) =>
                            wmMode === 'image' && wmStamp ? (
                              <img
                                key={idx}
                                src={wmStamp.previewUrl}
                                alt=""
                                className="select-none object-contain"
                                style={{
                                  width: `${Math.min(72, Math.max(26, wmImageScale * 1.4))}%`,
                                  maxHeight: '72px',
                                  opacity: wmOpacity,
                                  transform: `rotate(${-wmRotation}deg)`,
                                }}
                              />
                            ) : (
                              <span
                                key={idx}
                                className="select-none whitespace-nowrap font-display font-extrabold tracking-wide"
                                style={{
                                  color: wmColor,
                                  opacity: wmOpacity,
                                  fontSize: `${Math.min(22, Math.max(10, wmFontSize * 0.36))}px`,
                                  transform: `rotate(${-wmRotation}deg)`,
                                }}
                              >
                                {wmMode === 'image' ? 'IMAGE STAMP' : wmText || 'CONFIDENTIAL'}
                              </span>
                            )
                          )}
                        </div>
                      ) : (
                        <div
                          data-testid="watermark-single-preview"
                          className={`pointer-events-none absolute inset-0 flex overflow-hidden ${placementBoxClass}`}
                        >
                          {wmMode === 'image' && wmStamp ? (
                            <img
                              src={wmStamp.previewUrl}
                              alt="Watermark stamp preview"
                              className="select-none object-contain"
                              style={{
                                width: `${wmImageScale}%`,
                                maxHeight: '75%',
                                opacity: wmOpacity,
                                transform: `rotate(${-wmRotation}deg)`,
                              }}
                            />
                          ) : (
                            <span
                              className="select-none font-display font-extrabold tracking-wide"
                              style={{
                                color: wmColor,
                                opacity: wmOpacity,
                                fontSize: `${Math.min(46, Math.max(12, wmFontSize * 0.62))}px`,
                                transform: `rotate(${-wmRotation}deg)`,
                              }}
                            >
                              {wmMode === 'image' ? 'UPLOAD STAMP' : wmText || 'CONFIDENTIAL'}
                            </span>
                          )}
                        </div>
                      )
                    )}

                    {tool.id === 'watermark-pdf' && !isPreviewPageStamped && (
                      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-md bg-[#181920]/80 px-2.5 py-1 text-[11px] font-semibold text-white">
                        Page {safePreviewPage} skipped by page range
                      </div>
                    )}
                  </div>

                  {/* Multi-page preview stepper for Watermark PDF */}
                  {tool.id === 'watermark-pdf' && totalPages > 1 && (
                    <div className="mt-3 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        disabled={safePreviewPage <= 1}
                        onClick={() => setPreviewPageNum((p) => Math.max(1, p - 1))}
                        aria-label="Previous preview page"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#ECEEF2] bg-white text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] disabled:opacity-35 sm:h-7 sm:w-7"
                      >
                        <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      </button>
                      <span className="font-mono text-xs font-semibold text-[#525665] tabular-nums sm:text-[11px]">
                        Page {safePreviewPage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePreviewPage >= totalPages}
                        onClick={() => setPreviewPageNum((p) => Math.min(totalPages, p + 1))}
                        aria-label="Next preview page"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#ECEEF2] bg-white text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] disabled:opacity-35 sm:h-7 sm:w-7"
                      >
                        <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      </button>
                    </div>
                  )}

                  <p className="mt-3 truncate font-display text-sm font-bold text-[#181920]">
                    {activeFile.name}
                  </p>
                  <p className="mt-1 font-mono text-xs text-[#666B7A] tabular-nums">
                    {activeFile.pageCount ? `${activeFile.pageCount} pages · ` : ''}
                    {formatBytes(activeFile.sizeBytes)}
                  </p>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Right Options Sidebar */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-t border-[#ECEEF2] bg-white px-4 pt-4 pb-0 sm:px-6 sm:pt-6 lg:w-[340px] lg:border-l lg:border-t-0 lg:pb-6">
        <div>
          <h2 className="font-display text-lg font-extrabold text-[#181920]">{tool.title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-[#666B7A]">{tool.longDesc}</p>

          {error && (
            <div className="mt-4 rounded-xl border border-[#E5322D]/30 bg-[#FFF5F5] p-3 text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          <div className="mt-5 space-y-4">
            {/* COMPRESS PDF (Exact Target Size Binary Search + Quick Presets) */}
            {tool.id === 'compress-pdf' && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F6F7FA] p-1">
                  <button
                    type="button"
                    onClick={() => setCompressMode('target')}
                    className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold transition-all sm:min-h-0 ${
                      compressMode === 'target'
                        ? 'bg-white text-[#E5322D] shadow-xs'
                        : 'text-[#666B7A] hover:text-[#181920]'
                    }`}
                  >
                    Exact Target Size
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompressMode('preset')}
                    className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold transition-all sm:min-h-0 ${
                      compressMode === 'preset'
                        ? 'bg-white text-[#E5322D] shadow-xs'
                        : 'text-[#666B7A] hover:text-[#181920]'
                    }`}
                  >
                    Quick Presets
                  </button>
                </div>

                {compressMode === 'target' ? (
                  <div className="space-y-3 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#33333B]">
                        Must fit strictly under
                      </label>
                      <div className="mt-1.5 flex gap-2">
                        <input
                          type="number"
                          min={targetSizeUnit === 'MB' ? 0.1 : 15}
                          max={targetSizeUnit === 'MB' ? 500 : 50000}
                          step={targetSizeUnit === 'MB' ? 0.1 : 10}
                          value={targetSizeValue}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            if (Number.isNaN(next)) return;
                            const minAllowed = targetSizeUnit === 'MB' ? 0.1 : 15;
                            setTargetSizeValue(Math.max(minAllowed, next));
                          }}
                          aria-label="Target file size"
                          className="w-full rounded-lg border border-[#ECEEF2] bg-white px-3 py-2 font-mono text-base font-bold text-[#181920] focus:border-[#E5322D] focus:outline-none sm:text-sm"
                        />
                        <div className="flex shrink-0 rounded-lg border border-[#ECEEF2] bg-white p-0.5">
                          {(['KB', 'MB'] as const).map((unit) => (
                            <button
                              key={unit}
                              type="button"
                              onClick={() => {
                                if (unit === targetSizeUnit) return;
                                setTargetSizeUnit(unit);
                                if (unit === 'MB') {
                                  setTargetSizeValue(Math.max(0.5, Number((targetSizeValue / 1024).toFixed(1))));
                                } else {
                                  setTargetSizeValue(Math.max(50, Math.round(targetSizeValue * 1024)));
                                }
                              }}
                              className={`min-h-[38px] rounded-md px-3 py-1 text-xs font-bold sm:min-h-0 sm:px-2.5 ${
                                targetSizeUnit === unit
                                  ? 'bg-[#E5322D] text-white'
                                  : 'text-[#666B7A] hover:text-[#181920]'
                              }`}
                            >
                              {unit}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <span className="block text-[11px] font-medium text-[#666B7A]">
                        Common portal upload limits
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[
                          { label: '150 KB', val: 150, unit: 'KB' as const },
                          { label: '500 KB', val: 500, unit: 'KB' as const },
                          { label: '1 MB', val: 1, unit: 'MB' as const },
                          { label: '2 MB', val: 2, unit: 'MB' as const },
                          { label: '5 MB', val: 5, unit: 'MB' as const },
                        ].map((cap) => (
                          <button
                            key={cap.label}
                            type="button"
                            onClick={() => {
                              setTargetSizeValue(cap.val);
                              setTargetSizeUnit(cap.unit);
                            }}
                            className={`min-h-[36px] rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors sm:min-h-0 ${
                              targetSizeValue === cap.val && targetSizeUnit === cap.unit
                                ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                                : 'border-[#ECEEF2] bg-white text-[#33333B] hover:border-[#E5322D]/50'
                            }`}
                          >
                            {cap.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <p className="text-[11px] leading-relaxed text-[#666B7A]">
                      PDFno binary-searches DPI &amp; JPEG quality locally in 3–4 passes to keep maximum
                      sharpness while landing strictly below{' '}
                      <strong className="font-mono text-[#181920]">
                        {targetSizeValue} {targetSizeUnit}
                      </strong>
                      .
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {[
                      { id: 'extreme' as const, name: 'Extreme Compression', desc: 'Smallest file size, 85 DPI re-sampling' },
                      { id: 'recommended' as const, name: 'Recommended Compression', desc: 'Balanced sharpness & strong size reduction' },
                      { id: 'light' as const, name: 'Light Compression', desc: 'High visual fidelity, lighter reduction' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCompressLevel(opt.id)}
                        className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                          compressLevel === opt.id
                            ? 'border-[#E5322D] bg-[#FFF5F5]'
                            : 'border-[#ECEEF2] hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="font-display text-sm font-bold text-[#181920]">{opt.name}</div>
                        <div className="mt-0.5 text-xs text-[#666B7A]">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* WATERMARK (Custom Text or Image Stamp + Placement + Rotation + Multi-Page Range) */}
            {tool.id === 'watermark-pdf' && (
              <div className="space-y-4">
                {/* Text vs Image Stamp Mode Toggle */}
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
                  <button
                    type="button"
                    data-testid="watermark-mode-text"
                    onClick={() => setWmMode('text')}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                      wmMode === 'text' ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A] hover:text-[#181920]'
                    }`}
                  >
                    <Type className="h-3.5 w-3.5" />
                    Text Stamp
                  </button>
                  <button
                    type="button"
                    data-testid="watermark-mode-image"
                    onClick={() => setWmMode('image')}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                      wmMode === 'image' ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A] hover:text-[#181920]'
                    }`}
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Image Stamp
                  </button>
                </div>

                {wmMode === 'text' ? (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-[#33333B]">Watermark text</label>
                      <input
                        type="text"
                        data-testid="watermark-text-input"
                        value={wmText}
                        onChange={(e) => setWmText(e.target.value)}
                        placeholder="e.g. CONFIDENTIAL, DRAFT, DO NOT COPY"
                        className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:text-sm"
                      />
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {['CONFIDENTIAL', 'DRAFT', 'INTERNAL ONLY', 'APPROVED'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setWmText(preset)}
                            className={`min-h-[34px] rounded-md border px-2.5 py-1 text-[10px] font-semibold transition-colors sm:min-h-0 sm:px-2 sm:py-0.5 ${
                              wmText === preset
                                ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                                : 'border-[#ECEEF2] text-[#666B7A] hover:border-[#CBD5E1] hover:text-[#181920]'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-[#33333B]">Font size</span>
                        <span className="font-mono text-[#E5322D] tabular-nums">{wmFontSize} pt</span>
                      </div>
                      <input
                        type="range"
                        min={14}
                        max={96}
                        value={wmFontSize}
                        onChange={(e) => setWmFontSize(Number(e.target.value))}
                        className="mt-1.5 h-6 w-full accent-[#E5322D]"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#33333B]">Color</span>
                      <div className="flex items-center gap-2">
                        {['#E5322D', '#181920', '#2563EB', '#059669', '#64748B'].map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-label={`Color ${c}`}
                            onClick={() => setWmColor(c)}
                            className={`h-8 w-8 rounded-full border-2 transition-transform sm:h-6 sm:w-6 ${
                              wmColor.toLowerCase() === c.toLowerCase() ? 'scale-110 border-[#181920]' : 'border-white shadow-xs'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                        <label
                          title="Custom color"
                          className="relative flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-[#D4D7DF] bg-white text-[10px] font-bold text-[#525665] sm:h-6 sm:w-6"
                        >
                          +
                          <input
                            type="color"
                            value={wmColor}
                            onChange={(e) => setWmColor(e.target.value)}
                            className="absolute inset-0 cursor-pointer opacity-0"
                          />
                        </label>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <input
                      ref={wmStampInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg"
                      className="hidden"
                      onChange={(e) => {
                        void handleSelectWatermarkStamp(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                    />

                    {wmStamp ? (
                      <div className="flex items-center gap-3 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-2.5">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#ECEEF2] bg-white p-1">
                          <img
                            src={wmStamp.previewUrl}
                            alt={wmStamp.name}
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-[#181920]">{wmStamp.name}</p>
                          <p className="font-mono text-[10px] text-[#666B7A] tabular-nums">
                            {formatBytes(wmStamp.bytes.byteLength)} · Local stamp ready
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => wmStampInputRef.current?.click()}
                          className="min-h-[36px] rounded-md border border-[#ECEEF2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0 sm:px-2"
                        >
                          Change
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <button
                          type="button"
                          data-testid="upload-watermark-stamp"
                          onClick={() => wmStampInputRef.current?.click()}
                          className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[#D9DDE6] bg-[#FAFBFD] px-4 py-4 text-center transition-colors hover:border-[#E5322D] hover:bg-[#FFF5F5]/40"
                        >
                          <Upload className="h-4 w-4 text-[#E5322D]" />
                          <span className="text-xs font-bold text-[#181920]">
                            Upload Logo or Image Stamp
                          </span>
                          <span className="text-[11px] text-[#666B7A]">
                            PNG (transparent), JPG, WebP, or SVG
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="use-sample-stamp"
                          onClick={() => void handleLoadSampleStamp()}
                          className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#ECEEF2] bg-white py-1.5 text-xs font-semibold text-[#33333B] hover:border-[#E5322D] hover:text-[#E5322D] sm:min-h-0"
                        >
                          <Stamp className="h-3.5 w-3.5 text-[#E5322D]" />
                          Try Sample &ldquo;APPROVED&rdquo; Stamp
                        </button>
                      </div>
                    )}

                    <div>
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-[#33333B]">Stamp width</span>
                        <span className="font-mono text-[#E5322D] tabular-nums">{wmImageScale}% of page</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={85}
                        value={wmImageScale}
                        onChange={(e) => setWmImageScale(Number(e.target.value))}
                        className="mt-1.5 h-6 w-full accent-[#E5322D]"
                      />
                    </div>
                  </div>
                )}

                {/* Placement Grid */}
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Placement</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {(
                      [
                        { id: 'diagonal', label: 'Diagonal', angle: 35 },
                        { id: 'tiled', label: 'Tiled Grid', angle: 30 },
                        { id: 'center', label: 'Center', angle: 0 },
                        { id: 'top-left', label: 'Top Left', angle: 0 },
                        { id: 'top-right', label: 'Top Right', angle: 0 },
                        { id: 'bottom-left', label: 'Bottom Left', angle: 0 },
                        { id: 'bottom-right', label: 'Bottom Right', angle: 0 },
                      ] as const
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => {
                          setWmLayout(pos.id);
                          setWmRotation(pos.angle);
                        }}
                        className={`min-h-[38px] rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors sm:min-h-0 ${
                          pos.id === 'center' ? 'col-span-2 sm:col-span-1' : ''
                        } ${
                          wmLayout === pos.id
                            ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                            : 'border-[#ECEEF2] text-[#525665] hover:border-[#CBD5E1] hover:text-[#181920]'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Opacity & Rotation */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[#33333B]">Opacity</span>
                      <span className="font-mono text-[#E5322D] tabular-nums">{Math.round(wmOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={Math.round(wmOpacity * 100)}
                      onChange={(e) => setWmOpacity(Number(e.target.value) / 100)}
                      className="mt-1.5 h-6 w-full accent-[#E5322D]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[#33333B]">Angle</span>
                      <span className="font-mono text-[#E5322D] tabular-nums">{wmRotation}°</span>
                    </div>
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      step={5}
                      value={wmRotation}
                      onChange={(e) => setWmRotation(Number(e.target.value))}
                      className="mt-1.5 h-6 w-full accent-[#E5322D]"
                    />
                  </div>
                </div>

                {/* Target Pages Selector */}
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Apply to pages</label>
                  <select
                    value={wmPageRangeMode}
                    onChange={(e) => setWmPageRangeMode(e.target.value as typeof wmPageRangeMode)}
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] bg-white px-3 py-2 text-base font-medium text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-xs"
                  >
                    <option value="all">All pages</option>
                    <option value="skip-first">All except cover page (pages 2–end)</option>
                    <option value="first-only">First page only</option>
                    <option value="custom">Custom page range...</option>
                  </select>
                  {wmPageRangeMode === 'custom' && (
                    <input
                      type="text"
                      value={wmCustomRange}
                      onChange={(e) => setWmCustomRange(e.target.value)}
                      placeholder="e.g. 1-3, 5, 8-10"
                      className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-3 py-1.5 font-mono text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-xs"
                    />
                  )}
                </div>
              </div>
            )}

            {/* PAGE NUMBERS */}
            {tool.id === 'page-numbers' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Position</label>
                  <select
                    value={pnPosition}
                    onChange={(e) => setPnPosition(e.target.value as typeof pnPosition)}
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] bg-white px-3 py-2 text-base sm:min-h-0 sm:text-sm"
                  >
                    <option value="bottom-center">Bottom Center</option>
                    <option value="bottom-right">Bottom Right</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="top-right">Top Right</option>
                    <option value="top-center">Top Center</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Prefix / Bates Label</label>
                  <input
                    type="text"
                    value={pnPrefix}
                    onChange={(e) => setPnPrefix(e.target.value)}
                    placeholder="e.g. Page  or  EXHIBIT-"
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-base sm:min-h-0 sm:text-sm"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-[#33333B]">Start at</label>
                    <input
                      type="number"
                      min={1}
                      value={pnStart}
                      onChange={(e) => setPnStart(Math.max(1, Number(e.target.value)))}
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-3 py-2 font-mono text-base sm:min-h-0 sm:text-sm"
                    />
                  </div>
                  <label className="mt-5 flex min-h-[40px] items-center gap-2 text-xs font-medium text-[#33333B] sm:min-h-0">
                    <input
                      type="checkbox"
                      checked={pnIncludeTotal}
                      onChange={(e) => setPnIncludeTotal(e.target.checked)}
                      className="h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                    />
                    Show &ldquo;/ total&rdquo;
                  </label>
                </div>
              </>
            )}

            {/* PROTECT PDF */}
            {tool.id === 'protect-pdf' && (
              <div className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="protect-pdf-pwd"
                      className="block text-xs font-semibold text-[#33333B]"
                    >
                      Document open password
                    </label>
                    {protectPassword.length > 0 && (
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          protectPassword.length >= 10
                            ? 'text-emerald-700'
                            : protectPassword.length >= 6
                              ? 'text-amber-700'
                              : 'text-[#E5322D]'
                        }`}
                      >
                        {protectPassword.length >= 10
                          ? 'Strong'
                          : protectPassword.length >= 6
                            ? 'Good'
                            : 'Short'}
                      </span>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A909E]" />
                    <input
                      id="protect-pdf-pwd"
                      data-testid="protect-password-input"
                      type={showProtectPassword ? 'text' : 'password'}
                      value={protectPassword}
                      onChange={(e) => setProtectPassword(e.target.value)}
                      placeholder="Enter password to lock PDF..."
                      autoComplete="new-password"
                      className="min-h-[42px] w-full rounded-lg border border-[#ECEEF2] py-2 pl-9 pr-11 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:pr-9 sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowProtectPassword((s) => !s)}
                      aria-label={showProtectPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[#8A909E] hover:text-[#181920] sm:right-2.5 sm:p-0"
                    >
                      {showProtectPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="protect-pdf-confirm"
                    className="block text-xs font-semibold text-[#33333B]"
                  >
                    Confirm password
                  </label>
                  <input
                    id="protect-pdf-confirm"
                    data-testid="protect-confirm-input"
                    type={showProtectPassword ? 'text' : 'password'}
                    value={protectConfirm}
                    onChange={(e) => setProtectConfirm(e.target.value)}
                    placeholder="Re-enter password..."
                    autoComplete="new-password"
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:text-sm"
                  />
                  {protectConfirm.length > 0 && protectConfirm !== protectPassword && (
                    <p className="mt-1 text-[11px] font-medium text-[#E5322D]">
                      Passwords do not match yet.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 rounded-xl border border-[#ECEEF2] bg-[#FAFBFD] p-3">
                  <div className="text-[11px] font-semibold text-[#525665]">
                    Document permissions
                  </div>
                  <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[#33333B] sm:min-h-0">
                    <input
                      type="checkbox"
                      checked={allowPrinting}
                      onChange={(e) => setAllowPrinting(e.target.checked)}
                      className="h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                    />
                    <span>Allow printing</span>
                  </label>
                  <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[#33333B] sm:min-h-0">
                    <input
                      type="checkbox"
                      checked={allowCopying}
                      onChange={(e) => setAllowCopying(e.target.checked)}
                      className="h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                    />
                    <span>Allow copying text &amp; images</span>
                  </label>
                  <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[#33333B] sm:min-h-0">
                    <input
                      type="checkbox"
                      checked={allowModifying}
                      onChange={(e) => setAllowModifying(e.target.checked)}
                      className="h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                    />
                    <span>Allow editing &amp; annotations</span>
                  </label>
                </div>

                <p className="rounded-xl bg-[#F6F7FA] p-3 text-xs leading-relaxed text-[#666B7A]">
                  Encrypts payroll, HR offer letters, and contracts with 128-bit PDF encryption
                  strictly inside your browser. Your password never leaves your device.
                </p>
              </div>
            )}

            {/* UNLOCK PDF */}
            {tool.id === 'unlock-pdf' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">
                    PDF password (leave blank if only print/copy locked)
                  </label>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8A909E]" />
                    <input
                      type={showUnlockPassword ? 'text' : 'password'}
                      value={unlockPassword}
                      onChange={(e) => setUnlockPassword(e.target.value)}
                      placeholder="Enter document password..."
                      autoComplete="off"
                      className="min-h-[42px] w-full rounded-lg border border-[#ECEEF2] py-2 pl-9 pr-11 text-base text-[#181920] focus:border-[#E5322D] focus:outline-none sm:min-h-0 sm:pr-9 sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUnlockPassword((s) => !s)}
                      aria-label={showUnlockPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[#8A909E] hover:text-[#181920] sm:right-2.5 sm:p-0"
                    >
                      {showUnlockPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <p className="rounded-xl bg-[#F6F7FA] p-3 text-xs leading-relaxed text-[#666B7A]">
                  Decrypts AES/RC4 password-protected statements and payslips 100% locally in RAM.
                  Your password never touches any server.
                </p>
              </div>
            )}

            {/* EXTRACT PDF IMAGES */}
            {tool.id === 'extract-images' && (
              <p className="rounded-xl bg-[#F6F7FA] p-3.5 text-xs leading-relaxed text-[#666B7A]">
                Inspects every page&apos;s embedded image objects and exports original photos, charts,
                and figures as crisp lossless PNGs inside a ZIP archive (or exports full-page PNGs
                if the PDF is vector-only).
              </p>
            )}

            {/* N-UP HANDOUT & BOOKLET */}
            {tool.id === 'nup-handout' && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNupBooklet(false);
                      setNupCount(2);
                    }}
                    className={`min-h-[42px] rounded-xl border p-2.5 text-center font-display text-xs font-bold transition-colors sm:min-h-0 ${
                      !nupBooklet && nupCount === 2
                        ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                        : 'border-[#ECEEF2] text-[#181920]'
                    }`}
                  >
                    2-Up
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNupBooklet(false);
                      setNupCount(4);
                    }}
                    className={`min-h-[42px] rounded-xl border p-2.5 text-center font-display text-xs font-bold transition-colors sm:min-h-0 ${
                      !nupBooklet && nupCount === 4
                        ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                        : 'border-[#ECEEF2] text-[#181920]'
                    }`}
                  >
                    4-Up
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNupBooklet(true);
                      setNupCount(2);
                      setNupOrientation('landscape');
                    }}
                    className={`min-h-[42px] rounded-xl border p-2.5 text-center font-display text-xs font-bold transition-colors sm:min-h-0 ${
                      nupBooklet
                        ? 'border-[#E5322D] bg-[#FFF5F5] text-[#E5322D]'
                        : 'border-[#ECEEF2] text-[#181920]'
                    }`}
                  >
                    Booklet
                  </button>
                </div>
                {nupBooklet ? (
                  <p className="rounded-xl bg-[#F6F7FA] p-3 text-xs leading-relaxed text-[#666B7A]">
                    Saddle-stitch imposition: automatically reorders pages (last+first, second+second-last)
                    onto landscape spreads so you can print double-sided and fold in half.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
                    {(['landscape', 'portrait'] as const).map((o) => (
                      <button
                        key={o}
                        type="button"
                        onClick={() => setNupOrientation(o)}
                        className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold capitalize transition-colors sm:min-h-0 ${
                          nupOrientation === o ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                        }`}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                )}
                <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-xs font-medium text-[#33333B] sm:min-h-0 sm:gap-2">
                  <input
                    type="checkbox"
                    checked={nupBorders}
                    onChange={(e) => setNupBorders(e.target.checked)}
                    className="h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                  />
                  Draw crisp hairline frame around each page
                </label>
              </>
            )}

            {/* INVERT DARK SLIDES / GRAYSCALE */}
            {tool.id === 'invert-grayscale' && (
              <div className="space-y-2">
                {[
                  { id: 'invert' as const, name: 'Invert Dark Slides (Color)', desc: 'Black backgrounds → white paper, preserving accent colors' },
                  { id: 'invert-grayscale' as const, name: 'Invert + Pure Grayscale', desc: 'Maximum printer ink savings for dark decks' },
                  { id: 'grayscale' as const, name: 'Convert to Grayscale', desc: 'Clean B&W tones without inverting' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setColorMode(opt.id)}
                    className={`w-full rounded-xl border p-3 text-left ${
                      colorMode === opt.id ? 'border-[#E5322D] bg-[#FFF5F5]' : 'border-[#ECEEF2]'
                    }`}
                  >
                    <div className="font-display text-sm font-bold text-[#181920]">{opt.name}</div>
                    <div className="mt-0.5 text-xs text-[#666B7A]">{opt.desc}</div>
                  </button>
                ))}
              </div>
            )}

            {/* PDF TO JPG / PNG */}
            {(tool.id === 'pdf-to-jpg' || tool.id === 'pdf-to-png') && (
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#33333B]">Render Resolution</label>
                  <span className="text-[11px] font-medium text-[#666B7A]">
                    ~{Math.round(imgExportScale * 72)} DPI
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-lg bg-[#F6F7FA] p-1 sm:grid-cols-4">
                  {[
                    { label: 'Standard', scale: 1.5 },
                    { label: 'High', scale: 2.25 },
                    { label: 'Ultra', scale: 3.0 },
                    { label: '300 DPI', scale: 4.0 },
                  ].map((r) => (
                    <button
                      key={r.label}
                      type="button"
                      onClick={() => setImgExportScale(r.scale)}
                      className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                        imgExportScale === r.scale ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A] hover:text-[#181920]'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* IMAGES / SCAN TO PDF */}
            {(tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Page size</label>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
                    {(['a4', 'letter', 'fit'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setImgPageSize(s)}
                        className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold uppercase sm:min-h-0 ${
                          imgPageSize === s ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
                {imgPageSize !== 'fit' && (
                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[#33333B]">Page margin</span>
                      <span className="font-mono text-[#E5322D] tabular-nums">{imgMargin} pt</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      value={imgMargin}
                      onChange={(e) => setImgMargin(Number(e.target.value))}
                      className="mt-1.5 h-6 w-full accent-[#E5322D]"
                    />
                  </div>
                )}
                <label className="flex items-start gap-2.5 rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-3 text-xs text-[#33333B]">
                  <input
                    type="checkbox"
                    checked={magicScan}
                    onChange={(e) => setMagicScan(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#E5322D] sm:h-3.5 sm:w-3.5"
                  />
                  <span>
                    <strong className="font-semibold text-[#181920]">Document Scan Filter:</strong>{' '}
                    Whitens shadowed paper backgrounds &amp; deepens text ink.
                  </span>
                </label>

                {files.length > 1 && (
                  <div>
                    <label className="block text-xs font-semibold text-[#33333B]">Multi-image output</label>
                    <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-[#F6F7FA] p-1">
                      <button
                        type="button"
                        onClick={() => setImgOutputMode('combined')}
                        className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold sm:min-h-0 ${
                          imgOutputMode === 'combined'
                            ? 'bg-white text-[#E5322D] shadow-xs'
                            : 'text-[#666B7A]'
                        }`}
                      >
                        1 Combined PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => setImgOutputMode('per-image-zip')}
                        className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold sm:min-h-0 ${
                          imgOutputMode === 'per-image-zip'
                            ? 'bg-white text-[#E5322D] shadow-xs'
                            : 'text-[#666B7A]'
                        }`}
                      >
                        Separate PDFs (ZIP)
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* OCR (Searchable Ctrl+F PDF or Plain Text) */}
            {tool.id === 'ocr-pdf' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Output format</label>
                  <div className="mt-1.5 space-y-2">
                    <button
                      type="button"
                      onClick={() => setOcrOutputFormat('searchable-pdf')}
                      className={`w-full rounded-xl border p-3 text-left transition-colors ${
                        ocrOutputFormat === 'searchable-pdf'
                          ? 'border-[#E5322D] bg-[#FFF5F5]'
                          : 'border-[#ECEEF2] hover:border-[#CBD5E1]'
                      }`}
                    >
                      <div className="font-display text-xs font-bold text-[#181920]">
                        Searchable PDF (Invisible Ctrl+F Text Layer)
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#666B7A]">
                        Keeps original scan look while making every word searchable &amp; copyable.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOcrOutputFormat('txt')}
                      className={`w-full rounded-xl border p-3 text-left transition-colors ${
                        ocrOutputFormat === 'txt'
                          ? 'border-[#E5322D] bg-[#FFF5F5]'
                          : 'border-[#ECEEF2] hover:border-[#CBD5E1]'
                      }`}
                    >
                      <div className="font-display text-xs font-bold text-[#181920]">
                        Plain Text (.txt)
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#666B7A]">
                        Extract clean copyable text without rebuilding a PDF.
                      </div>
                    </button>
                  </div>
                </div>
                {files[0].kind === 'pdf' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#33333B]">
                      Max pages to scan in this pass
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={ocrMaxPages}
                      onChange={(e) => setOcrMaxPages(Math.max(1, Number(e.target.value)))}
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-[#ECEEF2] px-3 py-2 font-mono text-base sm:min-h-0 sm:text-sm"
                    />
                  </div>
                )}
                <div
                  data-testid="ocr-model-notice"
                  className={`rounded-xl border p-3 text-xs leading-relaxed ${
                    ocrModelCached
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : 'border-amber-200 bg-amber-50/80 text-amber-950'
                  }`}
                >
                  {ocrModelCached ? (
                    <>
                      <strong className="font-display font-bold">
                        Offline English OCR model cached
                      </strong>{' '}
                      — Ready for instant local text recognition with zero network requests.
                    </>
                  ) : (
                    <>
                      <strong className="font-display font-bold">
                        One-time ~10 MB model download
                      </strong>{' '}
                      — Your very first OCR run downloads &amp; caches the open-source English
                      recognition pack directly in your browser (your file is never uploaded). Every
                      run after that works offline.
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5 lg:mt-8">
          <button
            type="button"
            onClick={() => {
              setFiles([]);
              setActivePreviewIdx(0);
              setError(null);
            }}
            className="order-1 min-h-[42px] w-full rounded-lg py-2 text-xs font-medium text-[#666B7A] hover:text-[#181920] lg:order-2 sm:min-h-0"
          >
            Choose different file{files.length > 1 ? 's' : ''}
          </button>
          <div className="sticky bottom-0 z-20 order-2 -mx-4 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:order-1 lg:mx-0 lg:border-t-0 lg:bg-transparent lg:p-0">
            <PrimaryActionButton
              label={
                files.length > 1 &&
                !((tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') && imgOutputMode === 'combined')
                  ? `Bulk ${tool.title} (${files.length} Files → ZIP)`
                  : `Run ${tool.title}`
              }
              onClick={handleRun}
            />
          </div>
        </div>
      </aside>
    </div>
  );
};

const ImageThumb: React.FC<{ file: LoadedFile; magicScan: boolean }> = ({ file, magicScan }) => {
  const [src, setSrc] = useState<string>('');
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.mimeType }));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!src) return null;
  return (
    <img
      src={src}
      alt={file.name}
      className="max-h-full max-w-full object-contain"
      style={{ filter: magicScan ? 'grayscale(1) contrast(1.65) brightness(1.08)' : undefined }}
    />
  );
};

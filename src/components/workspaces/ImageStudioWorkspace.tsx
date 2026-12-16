import React, { useEffect, useRef, useState } from 'react';
import { Pipette, Plus, Trash2 } from 'lucide-react';
import { processImageStudioBatch, removeBackgroundFromImage } from '../../engines/imageAndOcr';
import {
  bundleResultsToZip,
  fileToLoadedFile,
  formatBytes,
  generateSampleImage,
  makeId,
} from '../../engines/pdfUtils';
import {
  LoadedFile,
  ProcessingResult,
  ProgressState,
  ToolDefinition,
} from '../../types/pdfno';
import {
  PrimaryActionButton,
  ProgressBarCard,
  ResultView,
  ToolDropzone,
} from '../WorkspaceChrome';

export const ImageStudioWorkspace: React.FC<{
  tool: ToolDefinition;
  initialFiles: LoadedFile[];
}> = ({ tool, initialFiles }) => {
  const [files, setFiles] = useState<LoadedFile[]>(initialFiles);
  const [activeBgIdx, setActiveBgIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ active: false, percent: 0, label: '' });

  // Batch options
  const [quality, setQuality] = useState(0.76);
  const [targetMime, setTargetMime] = useState<'image/jpeg' | 'image/png' | 'image/webp' | 'keep'>(
    tool.id === 'convert-image' ? 'image/webp' : tool.id === 'compress-image' ? 'image/jpeg' : 'keep'
  );
  const [resizeMode, setResizeMode] = useState<'percent' | 'pixels'>('percent');
  const [percent, setPercent] = useState(60);
  const [maxWidth, setMaxWidth] = useState(1280);
  const [maxHeight, setMaxHeight] = useState(1280);

  // Interactive Background Remover state
  const [keyColor, setKeyColor] = useState({ r: 243, g: 246, b: 250 });
  const [tolerance, setTolerance] = useState(42);
  const [feather, setFeather] = useState(18);
  const [bgPreviewUrl, setBgPreviewUrl] = useState<string | null>(null);
  const bgPreviewUrlRef = useRef<string | null>(null);
  const [bgBytes, setBgBytes] = useState<Uint8Array | null>(null);
  const [removedPct, setRemovedPct] = useState(0);
  const origCanvasRef = useRef<HTMLCanvasElement>(null);
  const addMoreRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bgPreviewUrlRef.current = bgPreviewUrl;
  }, [bgPreviewUrl]);

  useEffect(() => {
    return () => {
      if (bgPreviewUrlRef.current && bgPreviewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(bgPreviewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (activeBgIdx >= files.length && files.length > 0) {
      setActiveBgIdx(files.length - 1);
    }
  }, [files.length, activeBgIdx]);

  // Recompute live transparent PNG preview when in remove-bg mode
  useEffect(() => {
    if (tool.id !== 'remove-bg' || files.length === 0) return;
    const active = files[Math.min(activeBgIdx, files.length - 1)];
    let cancelled = false;

    (async () => {
      try {
        const res = await removeBackgroundFromImage(active, keyColor, tolerance, feather);
        if (cancelled) {
          URL.revokeObjectURL(res.previewUrl);
          return;
        }
        setBgPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return res.previewUrl;
        });
        setBgBytes(res.bytes);
        setRemovedPct(res.removedPercent);
      } catch (err: unknown) {
        if (!cancelled) setError((err as Error)?.message || 'Cutout preview failed.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tool.id, files, activeBgIdx, keyColor, tolerance, feather]);

  // Draw original image onto hidden canvas so clicking anywhere samples exact RGB pixel
  useEffect(() => {
    if (tool.id !== 'remove-bg' || files.length === 0) return;
    const active = files[Math.min(activeBgIdx, files.length - 1)];
    const url = URL.createObjectURL(new Blob([active.bytes.slice()], { type: active.mimeType }));
    const img = new Image();
    img.onload = () => {
      if (origCanvasRef.current) {
        origCanvasRef.current.width = img.naturalWidth;
        origCanvasRef.current.height = img.naturalHeight;
        const ctx = origCanvasRef.current.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0);
        // Auto-sample top-left corner pixel as default background key color
        const px = ctx.getImageData(2, 2, 1, 1).data;
        setKeyColor({ r: px[0], g: px[1], b: px[2] });
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }, [tool.id, files, activeBgIdx]);

  const handleSelectFiles = async (raw: File[]) => {
    setError(null);
    try {
      const loaded = await Promise.all(raw.map(fileToLoadedFile));
      const imgs = loaded.filter((f) => f.kind === 'image');
      if (imgs.length === 0) throw new Error('Please choose JPG, PNG, WebP, BMP, or SVG image files.');
      setFiles((prev) => (tool.multiple ? [...prev, ...imgs] : [imgs[0]]));
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to read image.');
    }
  };

  const handleExecute = async () => {
    setError(null);
    const t0 = performance.now();
    if (tool.id === 'remove-bg') {
      if (files.length === 0) return;
      if (files.length > 1) {
        setProgress({ active: true, percent: 10, label: `Removing backgrounds across ${files.length} images...` });
        try {
          const outputs: ProcessingResult[] = [];
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            setProgress({
              active: true,
              percent: Math.round(((i + 0.5) / files.length) * 90),
              label: `Cutting out image ${i + 1}/${files.length}: ${f.name}...`,
            });
            const computed = await removeBackgroundFromImage(f, keyColor, tolerance, feather);
            URL.revokeObjectURL(computed.previewUrl);
            outputs.push({
              id: makeId('res'),
              fileName: f.name.replace(/\.[^.]+$/, '') + '_transparent.png',
              mimeType: 'image/png',
              bytes: computed.bytes,
              originalSizeBytes: f.sizeBytes,
              outputSizeBytes: computed.bytes.byteLength,
              summaryNote: `Removed ${computed.removedPercent}% background pixels`,
              outputKind: 'image',
            });
          }
          const bundled = await bundleResultsToZip(outputs, 'remove-bg');
          setResult({ ...bundled, durationMs: Math.max(1, Math.round(performance.now() - t0)) });
        } catch (err: unknown) {
          setError((err as Error)?.message || 'Bulk background removal failed.');
        } finally {
          setProgress({ active: false, percent: 0, label: '' });
        }
        return;
      }

      let finalBytes = bgBytes;
      let finalPct = removedPct;
      if (!finalBytes) {
        setProgress({ active: true, percent: 40, label: 'Removing background pixels...' });
        try {
          const computed = await removeBackgroundFromImage(files[0], keyColor, tolerance, feather);
          finalBytes = computed.bytes;
          finalPct = computed.removedPercent;
          URL.revokeObjectURL(computed.previewUrl);
        } catch (err: unknown) {
          setError((err as Error)?.message || 'Background removal failed.');
          setProgress({ active: false, percent: 0, label: '' });
          return;
        } finally {
          setProgress({ active: false, percent: 0, label: '' });
        }
      }
      // Give ResultView its own dedicated preview blob URL so revoking bgPreviewUrl never breaks ResultView
      const dedicatedPreview = URL.createObjectURL(new Blob([finalBytes.slice()], { type: 'image/png' }));
      setResult({
        id: makeId('res'),
        fileName: files[0].name.replace(/\.[^.]+$/, '') + '_transparent.png',
        mimeType: 'image/png',
        bytes: finalBytes,
        originalSizeBytes: files[0].sizeBytes,
        outputSizeBytes: finalBytes.byteLength,
        summaryNote: `Removed ${finalPct}% background pixels locally into a clean transparent PNG`,
        outputKind: 'image',
        previewImageUrl: dedicatedPreview,
        durationMs: Math.max(1, Math.round(performance.now() - t0)),
      });
      return;
    }

    setProgress({ active: true, percent: 20, label: `Running ${tool.title}...` });
    try {
      const modeMap: Record<string, 'compress' | 'resize' | 'convert' | 'exif-scrub'> = {
        'compress-image': 'compress',
        'resize-image': 'resize',
        'convert-image': 'convert',
        'exif-scrubber': 'exif-scrub',
      };
      const res = await processImageStudioBatch(
        files,
        {
          mode: modeMap[tool.id] || 'compress',
          targetMime,
          quality: tool.id === 'exif-scrubber' ? 0.94 : quality,
          resizeMode,
          percent,
          maxWidth,
          maxHeight,
        },
        (p, label) => setProgress({ active: true, percent: p, label })
      );
      setResult({ ...res, durationMs: Math.max(1, Math.round(performance.now() - t0)) });
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Image processing failed.');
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
          setFiles([]);
        }}
      />
    );
  }

  if (files.length === 0) {
    return (
      <ToolDropzone
        tool={tool}
        onFilesSelected={handleSelectFiles}
        onLoadSample={async () => setFiles([await generateSampleImage('studio')])}
        onLoadBulkSample={async () => {
          const [s1, s2] = await Promise.all([
            generateSampleImage('studio'),
            generateSampleImage('studio'),
          ]);
          setFiles([
            { ...s1, id: makeId('img'), name: 'Studio_Graphic_01.png' },
            { ...s2, id: makeId('img'), name: 'Studio_Graphic_02.png' },
          ]);
        }}
        sampleLabel="Try with Sample Graphic PNG"
        error={error}
      />
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-108px)] flex-col lg:flex-row">
      <ProgressBarCard progress={progress} />
      <canvas ref={origCanvasRef} className="hidden" />
      <input
        ref={addMoreRef}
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

      {/* Left Stage */}
      <div className="flex flex-1 flex-col items-center justify-center bg-[#F6F7FA] p-4 sm:p-8">
        {tool.id === 'remove-bg' ? (
          <div className="w-full max-w-2xl space-y-4 text-center">
            <div className="rounded-xl border border-[#ECEEF2] bg-white p-3.5 text-left shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate font-display text-xs font-bold text-[#181920]">
                  {files.length > 1 ? `Bulk Cutout Queue (${files.length} images → ZIP)` : 'Staged Image'}
                </span>
                <button
                  type="button"
                  onClick={() => addMoreRef.current?.click()}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="sm:hidden">Add Images</span>
                  <span className="hidden sm:inline">Add More Images (Bulk)</span>
                </button>
              </div>
              {files.length > 1 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {files.map((f, idx) => (
                    <div
                      key={f.id}
                      onClick={() => setActiveBgIdx(idx)}
                      className={`flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs sm:min-h-0 ${
                        idx === Math.min(activeBgIdx, files.length - 1)
                          ? 'border-[#E5322D] bg-[#FFF5F5] font-semibold text-[#181920]'
                          : 'border-[#ECEEF2] bg-[#FAFBFD] text-[#666B7A]'
                      }`}
                    >
                      <span className="max-w-[140px] truncate">{f.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFiles((prev) => prev.filter((x) => x.id !== f.id));
                        }}
                        className="p-1 hover:text-[#E5322D] sm:p-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666B7A]">
              <Pipette className="h-3.5 w-3.5 text-[#E5322D]" />
              Click anywhere on the image below to sample a new background color to cut out
            </p>
            <div className="overflow-hidden rounded-2xl border border-[#ECEEF2] bg-checkerboard p-4 shadow-xs">
              {bgPreviewUrl && (
                <img
                  src={bgPreviewUrl}
                  alt="Transparent cutout preview"
                  onClick={(e) => {
                    if (!origCanvasRef.current) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = Math.floor(((e.clientX - rect.left) / rect.width) * origCanvasRef.current.width);
                    const y = Math.floor(((e.clientY - rect.top) / rect.height) * origCanvasRef.current.height);
                    const px = origCanvasRef.current.getContext('2d')!.getImageData(x, y, 1, 1).data;
                    setKeyColor({ r: px[0], g: px[1], b: px[2] });
                  }}
                  className="mx-auto max-h-[54vh] cursor-crosshair object-contain"
                />
              )}
            </div>
            <p className="font-mono text-xs text-[#666B7A] tabular-nums">
              Background removed: <strong className="text-[#181920]">{removedPct}%</strong> · Key RGB({keyColor.r}, {keyColor.g}, {keyColor.b})
            </p>
          </div>
        ) : (
          <div className="w-full max-w-4xl">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-mono text-xs text-[#666B7A] tabular-nums">
                {files.length} image{files.length > 1 ? 's' : ''} ·{' '}
                {formatBytes(files.reduce((s, f) => s + f.sizeBytes, 0))} total
              </span>
              {tool.multiple && (
                <button
                  type="button"
                  onClick={() => addMoreRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E5322D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C8231E] sm:min-h-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Images
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4">
              {files.map((f) => (
                <div key={f.id} className="rounded-xl border border-[#ECEEF2] bg-white p-3">
                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-[#F6F7FA]">
                    <SimpleImgPreview file={f} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-1">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#181920]">{f.name}</p>
                      <p className="font-mono text-[11px] text-[#666B7A] tabular-nums">
                        {formatBytes(f.sizeBytes)}
                      </p>
                    </div>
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
        )}
      </div>

      {/* Right Rail */}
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
            {(tool.id === 'compress-image' || tool.id === 'convert-image') && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#33333B]">Output format</label>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
                    {[
                      { label: 'JPG', mime: 'image/jpeg' as const },
                      { label: 'PNG', mime: 'image/png' as const },
                      { label: 'WebP', mime: 'image/webp' as const },
                    ].map((fmt) => (
                      <button
                        key={fmt.label}
                        type="button"
                        onClick={() => setTargetMime(fmt.mime)}
                        className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold sm:min-h-0 ${
                          targetMime === fmt.mime ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {targetMime !== 'image/png' && (
                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[#33333B]">Compression quality</span>
                      <span className="font-mono text-[#E5322D] tabular-nums">
                        {Math.round(quality * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={98}
                      value={Math.round(quality * 100)}
                      onChange={(e) => setQuality(Number(e.target.value) / 100)}
                      className="mt-1.5 h-6 w-full accent-[#E5322D]"
                    />
                  </div>
                )}
              </>
            )}

            {tool.id === 'resize-image' && (
              <>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F6F7FA] p-1">
                  {(['percent', 'pixels'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setResizeMode(m)}
                      className={`min-h-[40px] rounded-md py-1.5 text-xs font-semibold capitalize sm:min-h-0 ${
                        resizeMode === m ? 'bg-white text-[#E5322D] shadow-xs' : 'text-[#666B7A]'
                      }`}
                    >
                      By {m}
                    </button>
                  ))}
                </div>
                {resizeMode === 'percent' ? (
                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[#33333B]">Scale</span>
                      <span className="font-mono text-[#E5322D] tabular-nums">{percent}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={200}
                      value={percent}
                      onChange={(e) => setPercent(Number(e.target.value))}
                      className="mt-1.5 h-6 w-full accent-[#E5322D]"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#33333B]">Max width (px)</label>
                      <input
                        type="number"
                        min={16}
                        value={maxWidth}
                        onChange={(e) => setMaxWidth(Math.max(16, Number(e.target.value)))}
                        className="mt-1 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 font-mono text-base sm:text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#33333B]">Max height (px)</label>
                      <input
                        type="number"
                        min={16}
                        value={maxHeight}
                        onChange={(e) => setMaxHeight(Math.max(16, Number(e.target.value)))}
                        className="mt-1 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 font-mono text-base sm:text-sm"
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {tool.id === 'remove-bg' && (
              <>
                <div className="flex items-center gap-3 rounded-xl border border-[#ECEEF2] bg-[#F6F7FA] p-3">
                  <span
                    className="h-7 w-7 shrink-0 rounded-md border border-[#CBD5E1]"
                    style={{ backgroundColor: `rgb(${keyColor.r}, ${keyColor.g}, ${keyColor.b})` }}
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-[#181920]">Target Background Color</div>
                    <div className="font-mono text-[11px] text-[#666B7A] tabular-nums">
                      RGB({keyColor.r}, {keyColor.g}, {keyColor.b})
                    </div>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#33333B]">Color tolerance</span>
                    <span className="font-mono text-[#E5322D] tabular-nums">{tolerance}</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={140}
                    value={tolerance}
                    onChange={(e) => setTolerance(Number(e.target.value))}
                    className="mt-1.5 h-6 w-full accent-[#E5322D]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#33333B]">Edge feathering</span>
                    <span className="font-mono text-[#E5322D] tabular-nums">{feather}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    value={feather}
                    onChange={(e) => setFeather(Number(e.target.value))}
                    className="mt-1.5 h-6 w-full accent-[#E5322D]"
                  />
                </div>
              </>
            )}

            {tool.id === 'exif-scrubber' && (
              <p className="rounded-xl bg-[#F6F7FA] p-3.5 text-xs leading-relaxed text-[#666B7A]">
                Re-encodes pure visual pixels onto an HTML5 canvas, guaranteeing 100% removal of GPS
                coordinates, camera serials, phone model, and EXIF capture timestamps before sharing.
              </p>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5 lg:mt-8">
          <button
            type="button"
            onClick={() => setFiles([])}
            className="order-1 min-h-[42px] w-full rounded-lg py-2 text-xs font-medium text-[#666B7A] hover:text-[#181920] lg:order-2 sm:min-h-0"
          >
            Choose different images
          </button>
          <div className="sticky bottom-0 z-20 order-2 -mx-4 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-safe backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:order-1 lg:mx-0 lg:border-t-0 lg:bg-transparent lg:p-0">
            <PrimaryActionButton
              label={
                tool.id === 'remove-bg'
                  ? files.length > 1
                    ? `Bulk Export ${files.length} Transparent PNGs (ZIP)`
                    : bgBytes
                      ? 'Export Transparent PNG'
                      : 'Computing Cutout...'
                  : files.length > 1
                    ? `Bulk ${tool.title} (${files.length} Images → ZIP)`
                    : `Run ${tool.title}`
              }
              disabled={tool.id === 'remove-bg' && files.length === 1 && !bgBytes}
              onClick={handleExecute}
            />
          </div>
        </div>
      </aside>
    </div>
  );
};

const SimpleImgPreview: React.FC<{ file: LoadedFile }> = ({ file }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.mimeType }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  if (!url) return null;
  return <img src={url} alt={file.name} className="max-h-full max-w-full object-contain" />;
};

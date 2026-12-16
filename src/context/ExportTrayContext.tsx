import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ProcessingResult } from '../types/pdfno';
import { makeId, triggerBrowserDownload } from '../engines/pdfUtils';

export interface ExportTrayItem {
  id: string;
  sourceResultId?: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  sizeBytes: number;
  outputKind: ProcessingResult['outputKind'];
  sourceLabel?: string;
  previewUrl?: string;
  selected: boolean;
  addedAt: number;
}

export interface ZipExportOptions {
  archiveName: string;
  groupByType: boolean;
  unpackNestedZips: boolean;
}

export interface ZipExportOutcome {
  archiveName: string;
  fileCount: number;
  zipSizeBytes: number;
  durationMs: number;
}

interface ExportTrayContextValue {
  items: ExportTrayItem[];
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  addResult: (result: ProcessingResult, sourceLabel?: string) => ExportTrayItem;
  addLocalFiles: (files: File[]) => Promise<number>;
  hasResult: (resultId: string) => boolean;
  toggleSelect: (id: string) => void;
  setAllSelected: (selected: boolean) => void;
  renameItem: (id: string, nextName: string) => void;
  removeItem: (id: string) => void;
  clearItems: () => void;
  exportSelectedAsZip: (
    options: ZipExportOptions,
    onProgress?: (percent: number, label: string) => void
  ) => Promise<ZipExportOutcome>;
}

const ExportTrayContext = createContext<ExportTrayContextValue | null>(null);

function inferKindFromFile(file: File): ProcessingResult['outputKind'] {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name)) {
    return 'image';
  }
  if (file.type.includes('zip') || name.endsWith('.zip')) return 'zip';
  if (name.endsWith('.docx')) return 'docx';
  if (name.endsWith('.csv')) return 'csv';
  return 'txt';
}

function makeUniqueZipPath(rawPath: string, usedPaths: Set<string>): string {
  const normalized = rawPath.replace(/^\/+/, '').replace(/\/+/g, '/');
  if (!usedPaths.has(normalized)) {
    usedPaths.add(normalized);
    return normalized;
  }

  const slashIdx = normalized.lastIndexOf('/');
  const dir = slashIdx >= 0 ? normalized.slice(0, slashIdx + 1) : '';
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : '';

  let counter = 2;
  let candidate = `${dir}${stem} (${counter})${ext}`;
  while (usedPaths.has(candidate)) {
    counter++;
    candidate = `${dir}${stem} (${counter})${ext}`;
  }
  usedPaths.add(candidate);
  return candidate;
}

function folderPrefixForKind(
  kind: ProcessingResult['outputKind'],
  fileName: string
): string {
  const lower = fileName.toLowerCase();
  if (kind === 'pdf' || lower.endsWith('.pdf')) return 'pdfs/';
  if (
    kind === 'image' ||
    /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(lower)
  ) {
    return 'images/';
  }
  return 'documents/';
}

export const ExportTrayProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ExportTrayItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const itemsRef = useRef<ExportTrayItem[]>([]);
  itemsRef.current = items;

  // Revoke any object preview URLs cleanly when provider unmounts
  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        if (item.previewUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, []);

  const hasResult = useCallback(
    (resultId: string) => items.some((it) => it.sourceResultId === resultId),
    [items]
  );

  const addResult = useCallback(
    (result: ProcessingResult, sourceLabel?: string): ExportTrayItem => {
      const existing = itemsRef.current.find((it) => it.sourceResultId === result.id);
      if (existing) {
        setItems((prev) =>
          prev.map((it) => (it.id === existing.id ? { ...it, selected: true } : it))
        );
        return existing;
      }

      const bytesCopy = result.bytes.slice();
      let previewUrl: string | undefined;
      if (result.outputKind === 'image') {
        previewUrl = URL.createObjectURL(
          new Blob([bytesCopy], { type: result.mimeType || 'image/png' })
        );
      }

      const newItem: ExportTrayItem = {
        id: makeId('tray'),
        sourceResultId: result.id,
        fileName: result.fileName,
        mimeType: result.mimeType,
        bytes: bytesCopy,
        sizeBytes: bytesCopy.byteLength,
        outputKind: result.outputKind,
        sourceLabel,
        previewUrl,
        selected: true,
        addedAt: Date.now(),
      };

      setItems((prev) => [newItem, ...prev]);
      return newItem;
    },
    []
  );

  const addLocalFiles = useCallback(async (files: File[]): Promise<number> => {
    const staged: ExportTrayItem[] = [];
    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const kind = inferKindFromFile(file);
        const previewUrl =
          kind === 'image'
            ? URL.createObjectURL(new Blob([bytes], { type: file.type || 'image/png' }))
            : undefined;
        staged.push({
          id: makeId('tray'),
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          bytes,
          sizeBytes: bytes.byteLength,
          outputKind: kind,
          sourceLabel: 'Added locally',
          previewUrl,
          selected: true,
          addedAt: Date.now(),
        });
      } catch {
        // Skip unreadable files
      }
    }

    if (staged.length > 0) {
      setItems((prev) => [...staged, ...prev]);
    }
    return staged.length;
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it))
    );
  }, []);

  const setAllSelected = useCallback((selected: boolean) => {
    setItems((prev) => prev.map((it) => ({ ...it, selected })));
  }, []);

  const renameItem = useCallback((id: string, nextName: string) => {
    const cleaned = nextName.trim().replace(/[/\\:*?"<>|]/g, '_');
    if (!cleaned) return;
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, fileName: cleaned } : it))
    );
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((it) => it.id !== id);
    });
  }, []);

  const clearItems = useCallback(() => {
    setItems((prev) => {
      for (const it of prev) {
        if (it.previewUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(it.previewUrl);
        }
      }
      return [];
    });
  }, []);

  const exportSelectedAsZip = useCallback(
    async (
      options: ZipExportOptions,
      onProgress?: (percent: number, label: string) => void
    ): Promise<ZipExportOutcome> => {
      const started = performance.now();
      const selected = itemsRef.current.filter((it) => it.selected);
      if (selected.length === 0) {
        throw new Error('Select at least one PDF or image to export.');
      }

      onProgress?.(8, 'Initializing JSZip archive...');
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const usedPaths = new Set<string>();
      let archivedFileCount = 0;

      for (let i = 0; i < selected.length; i++) {
        const item = selected[i];
        const stepPct = 10 + Math.round(((i + 1) / selected.length) * 45);
        onProgress?.(stepPct, `Staging ${item.fileName} (${i + 1}/${selected.length})...`);

        // Optionally unpack nested ZIP outputs (e.g. from Split PDF or Extract Images) into one unified archive
        if (
          options.unpackNestedZips &&
          (item.outputKind === 'zip' || item.fileName.toLowerCase().endsWith('.zip'))
        ) {
          try {
            const nested = await JSZip.loadAsync(item.bytes);
            const entries = Object.values(nested.files).filter((entry) => !entry.dir);
            if (entries.length > 0) {
              for (const entry of entries) {
                const entryBytes = await entry.async('uint8array');
                const leafName = entry.name.split('/').pop() || entry.name;
                const prefix = options.groupByType
                  ? folderPrefixForKind('txt', leafName)
                  : '';
                const uniquePath = makeUniqueZipPath(`${prefix}${leafName}`, usedPaths);
                zip.file(uniquePath, entryBytes);
                archivedFileCount++;
              }
              continue;
            }
          } catch {
            // Fall through and store raw ZIP bytes if nested archive cannot be unpacked
          }
        }

        const prefix = options.groupByType
          ? folderPrefixForKind(item.outputKind, item.fileName)
          : '';
        const uniquePath = makeUniqueZipPath(`${prefix}${item.fileName}`, usedPaths);
        zip.file(uniquePath, item.bytes);
        archivedFileCount++;
      }

      onProgress?.(60, `Compressing ${archivedFileCount} files into ZIP...`);
      const zipBytes = await zip.generateAsync(
        {
          type: 'uint8array',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
        },
        (meta) => {
          const pct = Math.min(98, 60 + Math.round(meta.percent * 0.38));
          onProgress?.(pct, `Compressing ZIP archive (${Math.round(meta.percent)}%)...`);
        }
      );

      const safeBase = options.archiveName
        .trim()
        .replace(/\.zip$/i, '')
        .replace(/[/\\:*?"<>|]/g, '_');
      const finalName = `${safeBase || 'pdfno_batch_export'}.zip`;

      onProgress?.(100, 'Archive ready — starting download');
      triggerBrowserDownload(zipBytes, finalName, 'application/zip');

      return {
        archiveName: finalName,
        fileCount: archivedFileCount,
        zipSizeBytes: zipBytes.byteLength,
        durationMs: Math.max(1, Math.round(performance.now() - started)),
      };
    },
    []
  );

  return (
    <ExportTrayContext.Provider
      value={{
        items,
        drawerOpen,
        setDrawerOpen,
        addResult,
        addLocalFiles,
        hasResult,
        toggleSelect,
        setAllSelected,
        renameItem,
        removeItem,
        clearItems,
        exportSelectedAsZip,
      }}
    >
      {children}
    </ExportTrayContext.Provider>
  );
};

export function useExportTray(): ExportTrayContextValue {
  const ctx = useContext(ExportTrayContext);
  if (!ctx) {
    throw new Error('useExportTray must be used inside ExportTrayProvider');
  }
  return ctx;
}

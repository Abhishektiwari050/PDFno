import type { PdfWorkerRequest, PdfWorkerResponse } from './pdfProcessor.worker';

let sharedWorker: Worker | null = null;
let jobCounter = 0;

interface PendingJob {
  resolve: (value: { bytes: Uint8Array; meta: Record<string, string | number> }) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (percent: number, label: string) => void;
  cleanupAbort?: () => void;
}

const pendingJobs = new Map<string, PendingJob>();

export function isPdfWorkerSupported(): boolean {
  return typeof window !== 'undefined' && typeof Worker !== 'undefined';
}

function createWorkerInstance(): Worker {
  const worker = new Worker(new URL('./pdfProcessor.worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (event: MessageEvent<PdfWorkerResponse>) => {
    const msg = event.data;
    if (!msg || !msg.jobId) return;
    const job = pendingJobs.get(msg.jobId);
    if (!job) return;

    if (msg.type === 'progress') {
      job.onProgress?.(msg.percent, msg.label);
      return;
    }

    pendingJobs.delete(msg.jobId);
    job.cleanupAbort?.();

    if (msg.type === 'done') {
      job.resolve({ bytes: msg.bytes, meta: msg.meta });
    } else {
      job.reject(new Error(msg.message || 'Off-thread PDF task failed.'));
    }
  };

  worker.onerror = (event: ErrorEvent) => {
    const err = new Error(event.message || 'PDF processing worker crashed.');
    for (const [id, job] of pendingJobs.entries()) {
      pendingJobs.delete(id);
      job.cleanupAbort?.();
      job.reject(err);
    }
    if (sharedWorker === worker) {
      sharedWorker = null;
    }
    worker.terminate();
  };

  return worker;
}

function getSharedWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = createWorkerInstance();
  }
  return sharedWorker;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type PdfWorkerPayload = DistributiveOmit<PdfWorkerRequest, 'jobId'>;

/**
 * Executes a heavy PDF/ZIP job inside our dedicated Web Worker so the UI stays at 60/120fps.
 * Supports real-time progress callbacks and instant AbortSignal cancellation.
 */
export function runPdfWorkerJob(
  payload: PdfWorkerPayload,
  options?: {
    onProgress?: (percent: number, label: string) => void;
    signal?: AbortSignal;
    transfer?: Transferable[];
  }
): Promise<{ bytes: Uint8Array; meta: Record<string, string | number> }> {
  if (!isPdfWorkerSupported()) {
    return Promise.reject(new Error('Web Workers are unavailable in this browser.'));
  }

  if (options?.signal?.aborted) {
    return Promise.reject(new Error('Operation cancelled.'));
  }

  const jobId = `pdfw_${++jobCounter}_${Date.now().toString(36)}`;

  // If the caller supplied an AbortSignal, use a dedicated worker when other jobs are running
  // so cancelling one job immediately terminates only its worker without disrupting concurrent jobs.
  const useIsolatedWorker = Boolean(options?.signal) && pendingJobs.size > 0;
  const worker = useIsolatedWorker ? createWorkerInstance() : getSharedWorker();

  return new Promise((resolve, reject) => {
    let cleanupAbort: (() => void) | undefined;

    if (options?.signal) {
      const onAbort = () => {
        pendingJobs.delete(jobId);
        // Terminate immediately so CPU-heavy PDF assembly stops on the spot
        worker.terminate();
        if (sharedWorker === worker) {
          sharedWorker = null;
        }
        reject(new Error('Operation cancelled.'));
      };
      options.signal.addEventListener('abort', onAbort, { once: true });
      cleanupAbort = () => {
        options.signal?.removeEventListener('abort', onAbort);
        if (useIsolatedWorker) {
          worker.terminate();
        }
      };
    }

    pendingJobs.set(jobId, {
      resolve,
      reject,
      onProgress: options?.onProgress,
      cleanupAbort,
    });

    const request = { ...payload, jobId } as PdfWorkerRequest;
    try {
      if (options?.transfer && options.transfer.length > 0) {
        worker.postMessage(request, options.transfer);
      } else {
        worker.postMessage(request);
      }
    } catch (err) {
      pendingJobs.delete(jobId);
      cleanupAbort?.();
      reject(err);
    }
  });
}

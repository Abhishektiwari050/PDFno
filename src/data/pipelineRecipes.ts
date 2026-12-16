import { PipelineRecipe, PipelineStep } from '../types/pdfno';

export const BUILTIN_RECIPES: PipelineRecipe[] = [
  {
    id: 'builtin_student',
    name: 'Dark Slides → Printable 2-Up Notes',
    description: 'Invert Dark Slides → 2-Up Handout → Page Numbers → Compress',
    createdAt: 1,
    steps: [
      { id: 'ss1', type: 'invert-grayscale', enabled: true, config: { mode: 'invert' } },
      { id: 'ss2', type: 'nup-handout', enabled: true, config: { pagesPerSheet: 2, orientation: 'landscape', booklet: false, borders: true } },
      { id: 'ss3', type: 'page-numbers', enabled: true, config: { position: 'bottom-center', prefix: 'Sheet ', startNumber: 1, includeTotal: true } },
      { id: 'ss4', type: 'compress', enabled: true, config: { mode: 'preset', level: 'recommended', targetKb: 500 } },
    ],
  },
  {
    id: 'builtin_campus',
    name: 'Campus Assignment Ready (≤ 2 MB)',
    description: 'Merge PDFs → Page Numbers → Exact Compress ≤ 2 MB (Canvas / Moodle)',
    createdAt: 2,
    steps: [
      { id: 'sc1', type: 'merge', enabled: true, config: {} },
      { id: 'sc2', type: 'page-numbers', enabled: true, config: { position: 'bottom-center', prefix: 'Page ', startNumber: 1, includeTotal: true } },
      { id: 'sc3', type: 'compress', enabled: true, config: { mode: 'target', level: 'recommended', targetKb: 2048 } },
    ],
  },
  {
    id: 'builtin_portal',
    name: 'Govt / Job Portal Ready (≤ 500 KB)',
    description: 'Merge → Scrub Hidden Metadata → Target Compress ≤ 500 KB',
    createdAt: 3,
    steps: [
      { id: 'sp1', type: 'merge', enabled: true, config: {} },
      { id: 'sp2', type: 'scrub-metadata', enabled: true, config: {} },
      { id: 'sp3', type: 'compress', enabled: true, config: { mode: 'target', level: 'recommended', targetKb: 500 } },
    ],
  },
  {
    id: 'builtin_legal',
    name: 'Legal Safe Share',
    description: 'Merge → Page Numbers → Watermark → Scrub Metadata → Compress',
    createdAt: 4,
    steps: [
      { id: 'sl1', type: 'merge', enabled: true, config: {} },
      { id: 'sl2', type: 'page-numbers', enabled: true, config: { position: 'bottom-right', prefix: 'DOC-', startNumber: 1, includeTotal: true } },
      { id: 'sl3', type: 'watermark', enabled: true, config: { text: 'CONFIDENTIAL', opacity: 0.22, fontSize: 42, color: '#E5322D', layout: 'diagonal' } },
      { id: 'sl4', type: 'scrub-metadata', enabled: true, config: {} },
      { id: 'sl5', type: 'compress', enabled: true, config: { mode: 'preset', level: 'recommended', targetKb: 500 } },
    ],
  },
  {
    id: 'builtin_archive',
    name: 'Clean Archive Bundle',
    description: 'Merge PDFs → Scrub Hidden Metadata → Light Compress',
    createdAt: 5,
    steps: [
      { id: 'sa1', type: 'merge', enabled: true, config: {} },
      { id: 'sa2', type: 'scrub-metadata', enabled: true, config: {} },
      { id: 'sa3', type: 'compress', enabled: true, config: { mode: 'preset', level: 'light', targetKb: 1024 } },
    ],
  },
];

export function encodeRecipeForUrl(name: string, steps: PipelineStep[]): string {
  const compact = {
    n: name || 'Shared PDFno Workflow',
    s: steps.map((st) => ({ t: st.type, e: st.enabled ? 1 : 0, c: st.config })),
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

import { lazy } from 'react';
import { TOOL_MAP } from '../../data/tools';
import { ToolId } from '../../types/pdfno';

type WorkspaceGroup =
  | 'organize'
  | 'forms'
  | 'editor'
  | 'diff-scrub'
  | 'image'
  | 'pipeline'
  | 'optimize-convert';

const importers = {
  organize: () => import('./OrganizeWorkspace'),
  forms: () => import('./FormFillerWorkspace'),
  editor: () => import('./EditorRedactWorkspace'),
  'diff-scrub': () => import('./DiffAndScrubWorkspace'),
  image: () => import('./ImageStudioWorkspace'),
  pipeline: () => import('./PipelineWorkspace'),
  'optimize-convert': () => import('./OptimizePrintConvertWorkspace'),
};

export const LazyOrganizeWorkspace = lazy(() =>
  importers.organize().then((m) => ({ default: m.OrganizeWorkspace }))
);
export const LazyFormFillerWorkspace = lazy(() =>
  importers.forms().then((m) => ({ default: m.FormFillerWorkspace }))
);
export const LazyEditorRedactWorkspace = lazy(() =>
  importers.editor().then((m) => ({ default: m.EditorRedactWorkspace }))
);
export const LazyDiffAndScrubWorkspace = lazy(() =>
  importers['diff-scrub']().then((m) => ({ default: m.DiffAndScrubWorkspace }))
);
export const LazyImageStudioWorkspace = lazy(() =>
  importers.image().then((m) => ({ default: m.ImageStudioWorkspace }))
);
export const LazyPipelineWorkspace = lazy(() =>
  importers.pipeline().then((m) => ({ default: m.PipelineWorkspace }))
);
export const LazyOptimizePrintConvertWorkspace = lazy(() =>
  importers['optimize-convert']().then((m) => ({ default: m.OptimizePrintConvertWorkspace }))
);

const prefetchedGroups = new Set<WorkspaceGroup>();

export function getWorkspaceGroupForTool(toolId: ToolId): WorkspaceGroup {
  if (
    toolId === 'merge-pdf' ||
    toolId === 'organize-pdf' ||
    toolId === 'split-pdf' ||
    toolId === 'extract-pages' ||
    toolId === 'remove-pages' ||
    toolId === 'rotate-pdf' ||
    toolId === 'crop-pdf'
  ) {
    return 'organize';
  }
  if (toolId === 'fill-forms') return 'forms';
  if (toolId === 'edit-pdf' || toolId === 'sign-pdf' || toolId === 'redact-pdf') return 'editor';
  if (toolId === 'compare-pdf' || toolId === 'scrub-metadata') return 'diff-scrub';
  if (toolId === 'batch-pipeline') return 'pipeline';
  if (TOOL_MAP[toolId]?.category === 'image-studio') return 'image';
  return 'optimize-convert';
}

/**
 * Warms a workspace's split JS chunk on hover/focus so clicking any tool opens with zero delay.
 */
export function prefetchWorkspaceForTool(toolId: ToolId): void {
  const group = getWorkspaceGroupForTool(toolId);
  if (prefetchedGroups.has(group)) return;
  prefetchedGroups.add(group);
  void importers[group]().catch(() => {
    prefetchedGroups.delete(group);
  });
}

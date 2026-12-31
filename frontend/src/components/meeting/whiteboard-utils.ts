import type { BoardElement, BoardPage } from './useCollaboration';
import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement, NonDeleted } from '@excalidraw/excalidraw/element/types';
// A shared scene-space page, independent of viewport pixels or device density.
export const BOARD_PAGE = { width: 1600, height: 900 } as const;
// Transport keeps objects in insertion order; Excalidraw layers use fractional indices.
export function orderedBoardElements(elements: BoardElement[]) {
  return elements.every(element => typeof element.index === 'string') ? [...elements].sort((a,b) => a.index === b.index ? 0 : String(a.index) < String(b.index) ? -1 : 1) : elements;
}
export function boardPageView(width: number, height: number) {
  const zoom = Math.max(.1, Math.min(width / BOARD_PAGE.width, height / BOARD_PAGE.height));
  return { scrollX: (width / zoom - BOARD_PAGE.width) / 2, scrollY: (height / zoom - BOARD_PAGE.height) / 2, zoom: { value: zoom } };
}
// Server revisions and renderer bookkeeping are not drawing content.
export function drawingFingerprint(element: Record<string, unknown>) {
  const { revision, version, versionNonce, updated, lastCommittedPoint, boundElements, ...drawing } = element;
  // Excalidraw restores null/absent bindings as []. They are the same drawing
  // content; treating them as different leaves hydration waiting forever.
  // lastCommittedPoint is the editor's temporary drawing cursor; the actual
  // persisted geometry is in points. Restoration resets that cursor to null.
  const content = { ...drawing, boundElements: boundElements ?? [] };
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)])) : value;
  return JSON.stringify(stable(content));
}
export function elementChanges(elements: readonly Record<string, unknown>[], baseline: BoardElement[]) {
  const previous = new Map(baseline.map(element => [element.id, element]));
  return elements.filter(element => drawingFingerprint(element) !== (previous.has(String(element.id)) ? drawingFingerprint(previous.get(String(element.id))!) : '')).map(element => ({ element, expected: previous.get(String(element.id))?.revision ?? 0 }));
}
export type PendingDrawingChange = { element: Record<string, unknown>; expected: number; before?: BoardElement };
// Only rebase when the remote object's CONTENT is unchanged. A newer revision
// by itself is not proof that overwriting it is safe (including our other tabs).
export function reconcileDrawingChanges(changes: PendingDrawingChange[], remote: BoardElement[]) {
  const retry: PendingDrawingChange[] = [], conflicts: string[] = [];
  for (const change of changes) {
    const current = remote.find(element => element.id === change.element.id);
    if (current && drawingFingerprint(current) === drawingFingerprint(change.element)) continue;
    const unchanged = change.before ? current && drawingFingerprint(current) === drawingFingerprint(change.before) : !current;
    if (unchanged) retry.push({ ...change, expected: current?.revision ?? 0, before: current });
    else conflicts.push(String(change.element.id));
  }
  return { retry, conflicts };
}
export async function renderBoardPage(page: BoardPage, files: BinaryFiles) {
  const { exportToCanvas } = await import('@excalidraw/excalidraw');
  const elements = orderedBoardElements(page.elements).filter(element => !element.isDeleted) as unknown as NonDeleted<ExcalidrawElement>[];
  const drawing = elements.length ? await exportToCanvas({ elements, files, appState: { exportBackground: false, exportWithDarkMode: false }, exportPadding: 32, maxWidthOrHeight: 1920 }) : null;
  const canvas = document.createElement('canvas'); canvas.width = Math.max(640, drawing?.width || 1600); canvas.height = Math.max(360, drawing?.height || 900);
  const context = canvas.getContext('2d')!; context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
  if (page.background !== 'plain') { context.strokeStyle = '#e4e8ef'; context.lineWidth = 1; context.beginPath(); for (let y = 24; y < canvas.height; y += 24) { context.moveTo(0, y); context.lineTo(canvas.width, y); } if (page.background === 'grid') for (let x = 24; x < canvas.width; x += 24) { context.moveTo(x, 0); context.lineTo(x, canvas.height); } context.stroke(); }
  if (drawing) context.drawImage(drawing, (canvas.width - drawing.width) / 2, (canvas.height - drawing.height) / 2);
  return canvas;
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function rasterImage(file: Blob) {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 10_000_000) throw new Error('Choose a PNG or JPEG under 10 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40_000_000) throw new Error('This image is too large. Resize it before inserting.');
    let factor = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 5; attempt++) {
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * factor)); canvas.height = Math.max(1, Math.round(bitmap.height * factor)); canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const dataURL = canvas.toDataURL('image/png'); if (dataURL.length <= 680000) return { dataURL, width: canvas.width, height: canvas.height }; factor *= .7;
    }
    throw new Error('This image cannot fit the board upload limit. Use a smaller diagram.');
  } finally { bitmap.close(); }
}
export async function equationImage(source: string, color = '#17191e') {
  if (!source.trim() || source.length > 2000) throw new Error('Enter an equation up to 2,000 characters.');
  const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }] = await Promise.all([import('mathjax-full/js/mathjax.js'), import('mathjax-full/js/input/tex.js'), import('mathjax-full/js/output/svg.js'), import('mathjax-full/js/adaptors/liteAdaptor.js'), import('mathjax-full/js/handlers/html.js')]);
  const adaptor = liteAdaptor(); const handler = RegisterHTMLHandler(adaptor);
  try {
    // Only core TeX/AMS; no HTML, URL, autoload or user packages.
    await import('mathjax-full/js/input/tex/ams/AmsConfiguration.js');
    const documentMath = mathjax.document('', { InputJax: new TeX({ packages: ['base', 'ams'], maxBuffer: 3000, maxMacros: 1000 }), OutputJax: new SVG({ fontCache: 'none' }) });
    const result = documentMath.convert(source, { display: true }); const html = adaptor.outerHTML(result); const parsed = new DOMParser().parseFromString(html, 'text/html'); const svg = parsed.querySelector('svg');
    if (!svg || html.includes('data-mjx-error')) throw new Error('Check the equation syntax.');
    const bounds = svg.getAttribute('viewBox')?.split(/\s+/).map(Number); if (!bounds || bounds.length !== 4 || bounds[2] <= 0 || bounds[3] <= 0) throw new Error('Equation could not be rendered.');
    const width = Math.min(1600, Math.max(160, bounds[2] / 20)); const height = Math.max(40, width * bounds[3] / bounds[2]); if (height > 1600) throw new Error('Use a shorter equation.');
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.setAttribute('width', String(width)); svg.setAttribute('height', String(height)); svg.setAttribute('color', /^#[0-9a-f]{6}$/i.test(color) ? color : '#17191e');
    const url = URL.createObjectURL(new Blob([svg.outerHTML], { type: 'image/svg+xml' }));
    try { const image = new Image(); image.src = url; await image.decode(); const canvas = window.document.createElement('canvas'); canvas.width = width; canvas.height = height; canvas.getContext('2d')!.drawImage(image, 0, 0, width, height); return { dataURL: canvas.toDataURL('image/png'), width, height }; } finally { URL.revokeObjectURL(url); }
  } finally { mathjax.handlers.unregister(handler); }
}

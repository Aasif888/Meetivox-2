'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Excalidraw, MainMenu, CaptureUpdateAction, convertToExcalidrawElements, newElementWith, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, BinaryFileData, BinaryFiles, AppState } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { Track, LocalVideoTrack, RoomEvent } from 'livekit-client';
import { Plus, Copy, Trash2, Undo2, Redo2, Download, LockKeyhole, Presentation, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize, Minimize, MoreHorizontal, PenLine, Check, Clock3, AlertCircle } from 'lucide-react';
import { MeetingPopover } from './MeetingPopover';
import { Dialog } from '@/components/dashboard/Dialog';
import { meetingRequest, MeetingRequestError } from '@/lib/meeting-api';
import type { WhiteboardProps } from './Whiteboard';
import type { BoardElement, BoardPage } from './useCollaboration';
import { boardPageView, drawingFingerprint, elementChanges, reconcileDrawingChanges, renderBoardPage, downloadBlob, rasterImage, equationImage, orderedBoardElements } from './whiteboard-utils';
import { useWhiteboardTools } from './useWhiteboardTools';
import { WhiteboardTools, type ToolSection } from './WhiteboardTools';
import { WhiteboardStylePanel } from './WhiteboardStylePanel';
import { selectedElements, styleFromElement, type BoardTool, type StylePatch } from './whiteboard-tool-state';

if (typeof window !== 'undefined') (window as Window & { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = '/excalidraw/';
type Change = { element: Record<string, unknown>; expected: number; before?: BoardElement };
type HistoryItem = { pageId: string; before: BoardElement[]; after: BoardElement[] };
const asElements = (items: BoardElement[]) => orderedBoardElements(items) as unknown as ExcalidrawElement[];
export default function WhiteboardEditor({ meetingId, collaboration, room, visible, onUnsavedChange, allowExport = false, onToggleFullscreen, fullscreen = false }: WhiteboardProps) {
  const { state, snapshot, command } = collaboration; const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [menu, setMenu] = useState<{ kind: 'pages' | 'access' | 'export' | 'tools' | 'view' | 'options'; anchor: HTMLElement } | null>(null);
  const [toolSection, setToolSection] = useState<ToolSection>('drawing');
  const pageFit = useRef(true); const savedFits = useRef(new Map<string, boolean>());
  const [pageId, setPageId] = useState(''); const [follow, setFollow] = useState(true);
  const [save, setSave] = useState<'saved' | 'saving' | 'failed'>('saved'); const [error, setError] = useState('');
  const [working, setWorking] = useState(false); const workingRef = useRef(false); const [equation, setEquation] = useState<string | null>(null); const equationTarget = useRef<string | null>(null);
  const [undoStack, setUndoStack] = useState<HistoryItem[]>([]); const [redoStack, setRedoStack] = useState<HistoryItem[]>([]);
  const [files, setFiles] = useState<BinaryFiles>({}); const [fileError, setFileError] = useState(''); const fileLoading = useRef(new Set<string>());
  const [assetAttempt, setAssetAttempt] = useState(0);
  const [presenting, setPresenting] = useState(false); const published = useRef<LocalVideoTrack | null>(null); const capture = useRef<HTMLCanvasElement | null>(null);
  const host = !!snapshot?.isHost; const editable = !!snapshot?.canDraw && !!room;
  const tools = useWhiteboardTools(api, editable);
  const current = state?.pages.find(page => page.id === pageId) || state?.pages.find(page => page.id === state.teacherPage) || state?.pages[0];
  const rendered = useRef<{ pageId: string; elements: BoardElement[] } | null>(null);
  const applied = useRef<{ pageId: string; elements: BoardElement[] } | null>(null); const applying = useRef(false);
  const pending = useRef(new Map<string, Change>()); const pendingPage = useRef(''); const saving = useRef(false); const retryBatch = useRef<{ id: string; pageId: string; changes: Change[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null); const mounted = useRef(true); const latest = useRef({ state, current, editable, files }); latest.current = { state, current, editable, files };
  const fileInput = useRef<HTMLInputElement>(null); const boardContainer = useRef<HTMLDivElement>(null); const pointerAt = useRef(0); const [, setViewVersion] = useState(0);
  const savedView = useRef(new Map<string, Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'>>());
  const fitPage = useCallback(() => {
    const canvas = boardContainer.current;
    if (!api || !canvas || !canvas.clientWidth || !canvas.clientHeight) return;
    pageFit.current = true;
    const view = boardPageView(canvas.clientWidth, canvas.clientHeight);
    api.updateScene({ appState: { ...view, zoom: { value: view.zoom.value as AppState['zoom']['value'] } } });
    setViewVersion(value => value + 1);
  }, [api]);
  const dirtySince = useRef(0);
  const needsHydrate = useRef(false);
  const highlights = useRef(new Set<string>());
  const equationColors = useRef(new Map<string, symbol>());
  const drawingPointers = useRef(new Set<number>());
  const [interactionVersion, setInteractionVersion] = useState(0);
  useEffect(() => {
    if (!editable) { highlights.current.clear(); return; }
    if (!api || drawingPointers.current.size || !highlights.current.size) return;
    // Do not replace an element while the engine is still extending its stroke.
    const elements = api.getSceneElementsIncludingDeleted().map(element => highlights.current.has(element.id) ? newElementWith<ExcalidrawElement>(element, { customData: { ...element.customData, meetivoxTool: 'highlighter' } }) : element);
    highlights.current.clear();
    api.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER });
  }, [api, editable, interactionVersion]);
  useEffect(() => {
    let frame = 0;
    const end = (event: PointerEvent) => {
      if (!drawingPointers.current.delete(event.pointerId)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setInteractionVersion(value => value + 1));
    };
    const blur = () => { if (drawingPointers.current.size) { drawingPointers.current.clear(); setInteractionVersion(value => value + 1); } };
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('blur', blur);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('blur', blur); drawingPointers.current.clear(); };
  }, []);
  useEffect(() => { onUnsavedChange?.(save !== 'saved'); }, [save, onUnsavedChange]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);
  const flush = useCallback(async () => {
    if (saving.current || (!pending.current.size && !retryBatch.current)) return;
    saving.current = true; setSave('saving');
    const bounded: Change[] = []; let bytes = 0;
    for (const change of pending.current.values()) { const size = JSON.stringify(change.element).length; if (bounded.length && (bytes + size > 650000 || bounded.length >= 200)) break; bounded.push(structuredClone(change)); bytes += size; }
    const batch = retryBatch.current || { id: crypto.randomUUID(), pageId: pendingPage.current, changes: bounded };
    retryBatch.current = batch;
    try {
      const result = await command({ id: batch.id, kind: 'elements', pageId: batch.pageId, changes: batch.changes.map(({ element, expected }) => ({ element, expected })) });
      const page = result.state?.pages.find(page => page.id === batch.pageId);
      if (page) {
        // Advance our comparison base before React/Excalidraw emits another
        // onChange. Otherwise our own acknowledged objects are queued with
        // stale revisions and incorrectly conflict with their previous save.
        if (applied.current?.pageId === page.id) {
          const acknowledged = new Map(batch.changes.map(change => [String(change.element.id), page.elements.find(element => element.id === change.element.id)!]));
          const base = applied.current.elements.filter(element => !acknowledged.has(element.id));
          applied.current = { pageId: page.id, elements: [...base, ...acknowledged.values()].filter(Boolean) }; needsHydrate.current = true;
        }
        const after = batch.changes.map(change => page.elements.find(element => element.id === change.element.id)!).filter(Boolean);
        const before = batch.changes.map(change => change.before || { ...change.element, isDeleted: true, revision: 0 } as BoardElement);
        setUndoStack(items => [...items.slice(-49), { pageId: batch.pageId, before, after }]); setRedoStack([]);
        for (const sent of batch.changes) {
          const queued = pending.current.get(String(sent.element.id)); const saved = page.elements.find(element => element.id === sent.element.id);
          if (queued && drawingFingerprint(queued.element) === drawingFingerprint(sent.element)) pending.current.delete(String(sent.element.id));
          else if (queued && saved && drawingFingerprint(saved) === drawingFingerprint(sent.element)) pending.current.set(saved.id, { ...queued, expected: saved.revision, before: saved });
          // An idempotent retry may return a snapshot with a later edit by
          // another session. Never advance a queued edit over that content.
        }
      }
      retryBatch.current = null; dirtySince.current = 0; if (mounted.current) { setSave(pending.current.size ? 'saving' : 'saved'); setError(''); }
    } catch (cause) { if (mounted.current) { setSave('failed'); setError(cause instanceof MeetingRequestError && cause.status === 409 ? 'This object changed since your edit began. Your unsaved work is kept here. Reconcile to retry unchanged objects, or download your local copy before resolving the conflict.' : cause instanceof Error ? cause.message : 'Changes could not be saved. Retry when connected.'); } }
    finally { saving.current = false; }
  }, [command]);
  useEffect(() => { if (save === 'saving' && pending.current.size && !saving.current) { timer.current = setTimeout(() => void flush(), 700); return () => { if (timer.current) clearTimeout(timer.current); }; } }, [save, state, flush]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (pending.current.size || saving.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, []);
  useEffect(() => { if (state && follow && !pending.current.size && !saving.current) setPageId(state.teacherPage); }, [state?.teacherPage, follow, save]);
  useEffect(() => {
    if (!api || !current || pending.current.size || saving.current || retryBatch.current || drawingPointers.current.size) return;
    const changedPage = applied.current?.pageId !== current.id;
    if (!changedPage && !needsHydrate.current && JSON.stringify(applied.current?.elements) === JSON.stringify(current.elements)) return;
    if (applied.current && changedPage) { const view = api.getAppState(); savedFits.current.set(applied.current.pageId, pageFit.current); savedView.current.set(applied.current.pageId, { scrollX: view.scrollX, scrollY: view.scrollY, zoom: view.zoom }); }
    const scene = api.getSceneElementsIncludingDeleted();
    applying.current = scene.length !== current.elements.length || elementChanges(scene as unknown as Record<string, unknown>[], current.elements).length > 0;
    if (!applying.current) rendered.current = { pageId: current.id, elements: structuredClone(scene) as unknown as BoardElement[] };
    needsHydrate.current = false; applied.current = { pageId: current.id, elements: current.elements };
    api.updateScene({ elements: asElements(current.elements), appState: { viewBackgroundColor: 'transparent', scrollX: api.getAppState().scrollX, scrollY: api.getAppState().scrollY, zoom: api.getAppState().zoom, selectedElementIds: api.getAppState().selectedElementIds, ...(changedPage ? { selectedElementIds: {}, ...savedView.current.get(current.id) } : {}) }, captureUpdate: CaptureUpdateAction.NEVER }); api.history.clear();
    const frame = requestAnimationFrame(() => { if (changedPage) { pageFit.current = savedFits.current.get(current.id) ?? true; if (pageFit.current) fitPage(); } });
    return () => cancelAnimationFrame(frame);
  }, [api, current, save, interactionVersion, fitPage]);
  useEffect(() => {
    for (const id of snapshot?.assetIds || []) if (!files[id] && !fileLoading.current.has(id)) {
      fileLoading.current.add(id);
      void meetingRequest<BinaryFileData>(`/${meetingId}/collaboration/assets/${id}`).then(file => { if (mounted.current) setFiles(previous => ({ ...previous, [file.id]: file })); }).catch(() => { if (mounted.current) setFileError('Some board images could not be loaded.'); }).finally(() => fileLoading.current.delete(id));
    }
  }, [snapshot?.assetIds.join(','), meetingId, assetAttempt]);
  useEffect(() => { if (api) api.addFiles(Object.values(files)); }, [api, files]);
  useEffect(() => {
    if (!api || !boardContainer.current) return;
    let frame = 0;
    const update = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { const fitted = pageFit.current; api.refresh(); if (fitted) fitPage(); setViewVersion(value => value + 1); }); };
    const observer = new ResizeObserver(update); observer.observe(boardContainer.current);
    document.addEventListener('fullscreenchange', update); window.addEventListener('orientationchange', update);
    update(); return () => { observer.disconnect(); cancelAnimationFrame(frame); document.removeEventListener('fullscreenchange', update); window.removeEventListener('orientationchange', update); };
  }, [api, visible, fitPage]);
  function changed(elements: readonly ExcalidrawElement[]) {
    // Mark new highlight strokes so their contextual style survives saving/reopening.
    if (editable && api && tools.activeTool() === 'highlighter' && !applying.current) {
      const previousIds = new Set(applied.current?.elements.map(element => element.id));
      for (const element of elements) if (element.type === 'freedraw' && !previousIds.has(element.id) && !element.customData?.meetivoxTool) highlights.current.add(element.id);
    }
    // updateScene is asynchronous. Ignore the previous page's final callback
    // until the editor has acknowledged the replacement scene, rather than
    // guessing that one animation frame is long enough.
    if (applying.current) {
      const expected = applied.current?.elements || [];
      if (elements.length === expected.length && elementChanges(elements as unknown as Record<string, unknown>[], expected).length === 0) { applying.current = false; rendered.current = { pageId: applied.current!.pageId, elements: structuredClone(elements) as unknown as BoardElement[] }; }
      return;
    }
    if (!editable || !current || !api) return;
    if (applied.current?.pageId !== current.id) return;
    const previousRender = rendered.current?.pageId === current.id ? rendered.current.elements : applied.current.elements;
    const actualEdits = new Set(elementChanges(elements as unknown as Record<string, unknown>[], previousRender).map(change => String(change.element.id)));
    rendered.current = { pageId: current.id, elements: structuredClone(elements) as unknown as BoardElement[] };
    const changes = elementChanges(elements as unknown as Record<string, unknown>[], applied.current.elements).filter(change => actualEdits.has(String(change.element.id)));
    // A local undo before transmission removes the pending edit. In-flight
    // edits keep their inverse queued until the acknowledged version arrives.
    for (const id of actualEdits) if (!changes.some(change => change.element.id === id)) {
      const inFlight = retryBatch.current?.changes.find(change => change.element.id === id);
      const reverted = elements.find(element => element.id === id);
      if (inFlight && reverted) pending.current.set(id, { element: { ...reverted }, expected: inFlight.expected, before: inFlight.before });
      else pending.current.delete(id);
    }
    for (const change of changes) {
      const id = String(change.element.id); const old = pending.current.get(id);
      pending.current.set(id, { ...change, expected: old?.expected ?? change.expected, before: old?.before || applied.current.elements.find(element => element.id === id) });
    }
    if (!pending.current.size) { if (!saving.current && !retryBatch.current) setSave('saved'); return; }
    pendingPage.current = current.id; if (save !== 'failed') setSave('saving');
    if (!dirtySince.current) dirtySince.current = Date.now();
    if (timer.current) clearTimeout(timer.current);
    if (!retryBatch.current) timer.current = setTimeout(() => void flush(), Math.max(0, Math.min(700, 1000 - (Date.now() - dirtySince.current))));
    api.history.clear();
  }
  async function reconcileSave() {
    if (saving.current) return;
    await work(async () => {
      const result = await meetingRequest<{ state: NonNullable<typeof state> }>(`/${meetingId}/collaboration`);
      const remote = result.state.pages.find(page => page.id === pendingPage.current);
      if (!remote) throw new Error(allowExport ? 'The shared page was deleted. Download your unsaved copy before choosing another page.' : 'The shared page was deleted. Your unsaved changes are still visible here.');
      const recovery = reconcileDrawingChanges([...pending.current.values()], remote.elements);
      if (recovery.conflicts.length) throw new Error(`${recovery.conflicts.length} object(s) have competing edits. Your local version is preserved. Reloading the shared board will discard your unsaved changes.`);
      pending.current = new Map(recovery.retry.map(change => [String(change.element.id), change]));
      retryBatch.current = null; needsHydrate.current = true;
      if (!pending.current.size) { applied.current = null; setSave('saved'); await collaboration.refresh(); }
      else await flush();
    });
  }
  function downloadUnsaved() {
    const elements = api?.getSceneElementsIncludingDeleted() || [];
    downloadBlob(new Blob([JSON.stringify({ type: 'excalidraw', version: 2, source: 'Meetivox local recovery', elements, files, appState: { viewBackgroundColor: '#ffffff' } })], { type: 'application/json' }), 'meetivox-unsaved-board.excalidraw');
  }
  async function work(task: () => Promise<unknown>) { if (workingRef.current) return; workingRef.current = true; setWorking(true); setError(''); try { await task(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'The board action failed. Try again.'); } finally { workingRef.current = false; setWorking(false); } }
  async function pageAction(kind: string, extra: Record<string, unknown> = {}) { await work(async () => { await flush(); if (pending.current.size || retryBatch.current) throw new Error('Save or reload your changes before changing pages.'); await command({ kind, pageId: current?.id, ...extra }); }); }
  async function selectPage(id: string) {
    await work(async () => { await flush(); if (pending.current.size) throw new Error('Save your changes before switching pages.'); setPageId(id); if (host && room) await command({ kind: 'present', stage: state?.stage || 'board', pageId: id }); else setFollow(false); });
  }
  async function undo(redo = false) {
    if (!editable) return;
    await work(async () => {
      await flush(); if (pending.current.size) throw new Error('Save your changes first.');
      const stack = redo ? redoStack : undoStack; const item = stack.at(-1); if (!item) return;
      const page = latest.current.state?.pages.find(page => page.id === item.pageId); if (!page) throw new Error('That page has been deleted.');
      if (item.after.some(element => page.elements.find(current => current.id === element.id)?.revision !== element.revision)) throw new Error('Another person changed these objects. Undo is unavailable to protect their work.');
      const result = await command({ kind: 'elements', pageId: item.pageId, changes: item.before.map(element => ({ element, expected: item.after.find(after => after.id === element.id)!.revision })) });
      const nextPage = result.state!.pages.find(page => page.id === item.pageId)!;
      const inverse = { pageId: item.pageId, before: item.after, after: item.before.map(element => nextPage.elements.find(next => next.id === element.id)!) };
      if (redo) { setRedoStack(items => items.slice(0, -1)); setUndoStack(items => [...items, inverse]); } else { setUndoStack(items => items.slice(0, -1)); setRedoStack(items => [...items, inverse]); }
    });
  }
  async function insertImage(image: { dataURL: string; width: number; height: number }, source?: string) {
    if (!api || !editable) return;
    const file = await meetingRequest<BinaryFileData>(`/${meetingId}/collaboration/assets`, { dataURL: image.dataURL });
    setFiles(previous => ({ ...previous, [file.id]: file })); api.addFiles([file]);
    const view = api.getAppState(); const candidate = equationTarget.current ? api.getSceneElements().find(element => element.id === equationTarget.current) : null;
    const existing = candidate?.type === 'image' ? candidate : null;
    const preferred = tools.getStyle(source ? 'equation' : 'image');
    const style = existing && source ? styleFromElement(existing, preferred) : preferred;
    const scale = Math.min(1, 600 / image.width) * (source ? style.fontSize / 20 : 1);
    const width = image.width * scale, height = image.height * scale;
    const x = source ? style.textAlign === 'center' ? (1600 - width) / 2 : style.textAlign === 'right' ? 1560 - width : 40 : -view.scrollX + 80;
    const values = { type: 'image' as const, x: existing?.x ?? x, y: existing?.y ?? -view.scrollY + 80, width, height, opacity: existing?.opacity ?? style.opacity, fileId: file.id, status: 'saved' as const, customData: source ? { equation: source, equationStyle: { color: style.strokeColor, size: style.fontSize, align: style.textAlign } } : undefined };
    const element = existing ? { ...existing, ...values, id: existing.id, version: existing.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 30) } : convertToExcalidrawElements([values])[0];
    api.updateScene({ elements: existing ? api.getSceneElementsIncludingDeleted().map(item => item.id === existing.id ? element : item) : [...api.getSceneElementsIncludingDeleted(), element], appState: { selectedElementIds: { [element.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER }); equationTarget.current = null;
  }
  function editEquation() {
    const selected = api ? selectedElements(api).find(element => element.customData?.equation) : null;
    equationTarget.current = selected?.id || null; setEquation(String(selected?.customData?.equation || ''));
  }
  async function saveEquation() {
    if (equation === null || !api) return;
    const existing = api.getSceneElements().find(element => element.id === equationTarget.current);
    const style = existing ? styleFromElement(existing, tools.getStyle('equation')) : tools.getStyle('equation');
    await insertImage(await equationImage(equation, style.strokeColor), equation);
    setEquation(null);
  }
  function focusEditor() { boardContainer.current?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true }); }
  function chooseTool(tool: BoardTool) {
    if (!api || !editable) return;
    tools.choose(tool);
    if (tool === 'image') { equationTarget.current = null; fileInput.current?.click(); }
    else if (tool === 'equation') editEquation();
    else if (tool === 'triangle') {
      const view = api.getAppState(), style = tools.getStyle('triangle');
      const elements = convertToExcalidrawElements([{ type: 'line', x: -view.scrollX + 100, y: -view.scrollY + 100, width: 160, height: 140, points: [[0,140],[80,0],[160,140],[0,140]], ...style, roundness: style.roundness === 'round' ? {type:2} : null, customData: { meetivoxTool: 'triangle' } }]);
      api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...elements], appState: { selectedElementIds: { [elements[0].id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
      focusEditor();
    } else focusEditor();
  }
  function changeStyle(patch: StylePatch) {
    if (!api || !editable) return;
    tools.change(patch);
    if (!patch.strokeColor) return;
    const equations = selectedElements(api).filter(element => !element.locked && element.customData?.equation);
    if (!equations.length) return;
    const targetPage = current?.id;
    for (const target of equations) {
      const request = Symbol(); equationColors.current.set(target.id, request);
      // Color inputs emit continuously. Let the last choice win without locking
      // unrelated board controls while an equation image is being generated.
      void (async () => {
        await new Promise(resolve => setTimeout(resolve, 150));
        if (!mounted.current || equationColors.current.get(target.id) !== request) return;
        const source = String(target.customData!.equation);
        const image = await equationImage(source, patch.strokeColor);
        const file = await meetingRequest<BinaryFileData>(`/${meetingId}/collaboration/assets`, { dataURL: image.dataURL });
        if (!mounted.current || !latest.current.editable || latest.current.current?.id !== targetPage || equationColors.current.get(target.id) !== request) return;
        const currentElement = api.getSceneElements().find(item => item.id === target.id);
        if (!currentElement || currentElement.locked || currentElement.customData?.equation !== source) return;
        setFiles(previous => ({ ...previous, [file.id]: file })); api.addFiles([file]);
        api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map(item => item.id === target.id ? newElementWith<ExcalidrawElement>(item, { fileId: file.id, customData: { ...item.customData, equationStyle: { ...item.customData?.equationStyle, color: patch.strokeColor } } } as Partial<ExcalidrawElement>) : item), captureUpdate: CaptureUpdateAction.NEVER });
      })().catch(cause => { if (mounted.current && equationColors.current.get(target.id) === request) setError(cause instanceof Error ? cause.message : 'Could not update the equation color. Try again.'); });
    }
  }
  function finishDrawing() {
    // Invoke the engine's Enter shortcut, including multi-point cleanup.
    const editor = boardContainer.current?.querySelector<HTMLElement>('.excalidraw');
    editor?.focus(); editor?.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',code:'Enter',bubbles:true}));
  }
  async function exportPage(pdf: boolean) { await work(async () => {
    if (!allowExport) return;
    await flush(); if (pending.current.size || retryBatch.current) throw new Error('Save your changes before exporting.');
    const permission = await meetingRequest<{ state: NonNullable<typeof state>; assetIds: string[] }>(`/${meetingId}/collaboration`);
    const exportFiles: BinaryFiles = { ...files }; for (const id of permission.assetIds) if (!exportFiles[id]) exportFiles[id] = await meetingRequest<BinaryFileData>(`/${meetingId}/collaboration/assets/${id}`);
    const pages = pdf ? permission.state.pages : permission.state.pages.filter(page => page.id === current?.id);
    if (pdf) { const { jsPDF } = await import('jspdf'); const document = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' }); for (let index = 0; index < pages.length; index++) { const canvas = await renderBoardPage(pages[index], exportFiles); if (index) document.addPage(); const width = document.internal.pageSize.getWidth(), height = document.internal.pageSize.getHeight(); const scale = Math.min((width - 48) / canvas.width, (height - 72) / canvas.height); document.setFontSize(12); document.text(`${index + 1}. ${pages[index].title}`, 24, 25); document.addImage(canvas.toDataURL('image/png'), 'PNG', (width - canvas.width * scale) / 2, 42, canvas.width * scale, canvas.height * scale); } document.save('meetivox-whiteboard.pdf'); }
    else if (pages[0]) { const canvas = await renderBoardPage(pages[0], exportFiles); const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve)); if (blob) downloadBlob(blob, 'meetivox-whiteboard.png'); }
  }); }
  async function stopPresentation() { const track = published.current; published.current = null; if (track && room) { await room.localParticipant.unpublishTrack(track, true); track.stop(); } capture.current = null; setPresenting(false); }
  async function present() { await work(async () => {
    if (!host || !room || !current) return;
    if (presenting) { await stopPresentation(); await command({ kind: 'present', stage: 'video' }); return; }
    if (!('captureStream' in HTMLCanvasElement.prototype)) throw new Error('This browser cannot present a canvas. Share the whiteboard tab using Share screen instead.');
    if (room.localParticipant.isScreenShareEnabled) { if (!window.confirm('Stop your current screen share and present the whiteboard instead?')) return; await room.localParticipant.setScreenShareEnabled(false); }
    await flush(); if (pending.current.size) throw new Error('Save your board before presenting.');
    const canvas = document.createElement('canvas'); canvas.width = 1920; canvas.height = 1080; const context = canvas.getContext('2d')!; const image = await renderBoardPage(current, files); context.fillStyle = 'white'; context.fillRect(0, 0, 1920, 1080); const scale = Math.min(1920 / image.width, 1080 / image.height); context.drawImage(image, (1920 - image.width * scale) / 2, (1080 - image.height * scale) / 2, image.width * scale, image.height * scale);
    const stream = canvas.captureStream(5); const native = stream.getVideoTracks()[0];
    try { const publication = await room.localParticipant.publishTrack(native, { source: Track.Source.ScreenShare, name: 'meetivox-whiteboard', simulcast: false }); published.current = publication.videoTrack!; capture.current = canvas; await command({ kind: 'present', stage: 'board', pageId: current.id }); setPresenting(true); } catch (cause) { native.stop(); if (published.current) await stopPresentation(); throw cause; }
  }); }
  useEffect(() => {
    if (!presenting || !capture.current || !state) return; let alive = true;
    const teacherPage = state.pages.find(page => page.id === state.teacherPage); if (!teacherPage) return;
    void renderBoardPage(teacherPage, files).then(image => { if (!alive || !capture.current) return; const canvas = capture.current, ctx = canvas.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); const scale = Math.min(canvas.width / image.width, canvas.height / image.height); ctx.drawImage(image, (canvas.width - image.width * scale) / 2, (canvas.height - image.height * scale) / 2, image.width * scale, image.height * scale); }).catch(() => { if (alive) setError('The presented board could not be refreshed. Stop presenting and retry.'); });
    return () => { alive = false; };
  }, [state?.pages, state?.teacherPage, files, presenting]);
  useEffect(() => { if (presenting && state?.stage !== 'board') void stopPresentation(); }, [state?.stage, presenting]);
  useEffect(() => {
    if (!room) return;
    const check = () => { const track = published.current; if (track && ![...room.localParticipant.videoTrackPublications.values()].some(publication => publication.track === track)) { published.current = null; capture.current = null; setPresenting(false); track.stop(); if (host) void command({ kind: 'present', stage: 'video' }).catch(() => setError('Presentation stopped, but the shared stage could not be updated.')); } };
    room.on(RoomEvent.LocalTrackUnpublished, check); return () => { room.off(RoomEvent.LocalTrackUnpublished, check); };
  }, [room, host, command]);
  useEffect(() => () => { const track = published.current; published.current = null; if (track && room) { void room.localParticipant.unpublishTrack(track, true); track.stop(); } }, [room]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => api?.refresh()); return () => cancelAnimationFrame(frame);
  }, [api]);
  const toggleMenu = (kind: 'pages' | 'access' | 'export' | 'tools' | 'view' | 'options', anchor: HTMLElement) => setMenu(previous => previous?.kind === kind ? null : { kind, anchor });
  function changeZoom(factor: number) { if (!api) return; pageFit.current = false; const zoom = Math.min(4,Math.max(.1,api.getAppState().zoom.value * factor)); api.updateScene({ appState: { zoom: { value: zoom as AppState['zoom']['value'] } } }); setViewVersion(value => value + 1); }
  function fit(all: boolean) { if (!api) return; if (all) fitPage(); else { pageFit.current = false; const selected = api.getAppState().selectedElementIds; const items = api.getSceneElements().filter(element => selected[element.id]); api.scrollToContent(items.length ? items : api.getSceneElements(), { fitToContent: true, viewportZoomFactor: .85, animate: false }); } setMenu(null); }
  if (!state || !current) return <div className="board-loading" role="status">{collaboration.error || 'Loading saved board…'}</div>;
  const pageIndex = state.pages.findIndex(page => page.id === current.id);
  const saveLabel = save === 'saved' ? 'Saved' : save === 'saving' ? 'Saving…' : 'Save failed';
  return <section className={`teaching-board ${visible ? '' : 'board-hidden'}`} aria-label="Teaching whiteboard">
    {(error || fileError) && <div className="board-error" role="alert">{error || fileError}{fileError && <button onClick={() => { setFileError(''); setAssetAttempt(value => value + 1); }}>Retry images</button>}{save === 'failed' && <><button onClick={() => flush()}>Retry save</button><button onClick={reconcileSave}>Reconcile changes</button>{allowExport && <button onClick={downloadUnsaved}>Download unsaved copy</button>}<button onClick={() => { if (window.confirm('Discard your unsaved changes and reload the shared board?')) { pending.current.clear(); retryBatch.current = null; applied.current = null; rendered.current = null; setSave('saved'); setError(''); void collaboration.refresh(); } }}>Reload shared board</button></>}</div>}
    {!follow && !host && <div className="board-follow">You are browsing independently.<button onClick={() => { setFollow(true); setPageId(state.teacherPage); }}>Return to teacher</button></div>}
    <div className="board-workspace">
      <div className="board-side board-left">
        <section className="board-control-panel board-pages-panel" aria-label="Page navigation">
          <h2 className="board-panel-label">Pages</h2>
          <div className="board-page-navigation">
            <button className="board-page-step" aria-label="Previous page" title="Previous page" disabled={working || pageIndex === 0} onClick={() => void selectPage(state.pages[pageIndex - 1].id)}><ChevronLeft size={18} /></button>
            <button className="board-page-picker" aria-label={`Pages: ${current.title}, ${pageIndex + 1} of ${state.pages.length}`} title={`${current.title} · ${pageIndex + 1} / ${state.pages.length}`} aria-expanded={menu?.kind === 'pages'} onClick={event => toggleMenu('pages',event.currentTarget)}><span className="board-page-title">{current.title}</span><span className="board-page-count">{pageIndex + 1}<span aria-hidden="true"> / </span>{state.pages.length}</span></button>
            <button className="board-page-step" aria-label="Next page" title="Next page" disabled={working || pageIndex === state.pages.length - 1} onClick={() => void selectPage(state.pages[pageIndex + 1].id)}><ChevronRight size={18} /></button>
          </div>
        </section>
        {editable && <section className="board-control-panel board-tools-panel" aria-label="Board tools">
          <h2 className="board-panel-label">Board tools</h2>
          <WhiteboardTools controls={tools} section={toolSection} onSection={setToolSection} onTool={chooseTool} />
          <button className="board-compact-tools" title="Board tools" aria-label="Board tools" aria-expanded={menu?.kind === 'tools'} onClick={event => toggleMenu('tools',event.currentTarget)}><PenLine size={18} /></button>
        </section>}
      </div>
      <div className="board-side board-right">
        <section className="board-control-panel board-session-panel" aria-label="Board status and presentation">
          <span role="status" aria-label={saveLabel} title={saveLabel} className={`board-save ${save}`}>{save === 'saved' ? <Check size={16} /> : save === 'saving' ? <Clock3 size={16} /> : <AlertCircle size={16} />}<span className="board-action-label">{saveLabel}</span></span>
          {host && room && <button className="board-panel-action board-present" aria-label={presenting ? 'Stop presenting' : 'Present board'} title={presenting ? 'Stop presenting' : 'Present board'} disabled={working || save !== 'saved'} onClick={present} aria-pressed={presenting}><Presentation size={18} /><span className="board-action-label">{presenting ? 'Stop presenting' : 'Present board'}</span></button>}
          <button className="board-panel-action board-access" aria-label="Editing access" title={editable ? 'You can draw' : 'View only'} aria-expanded={menu?.kind === 'access'} onClick={event => toggleMenu('access',event.currentTarget)}><LockKeyhole size={18} /><span className="board-action-label">{editable ? 'You can draw' : 'View only'}</span></button>
          {allowExport && <button className="board-panel-action board-export" aria-label="Export whiteboard" title="Export whiteboard" onClick={event => toggleMenu('export',event.currentTarget)}><Download size={18} /><span className="board-action-label">Download</span></button>}
          <button className="board-mobile-options" aria-label="Whiteboard options" title="Whiteboard options" aria-expanded={menu?.kind === 'options'} onClick={event => toggleMenu('options',event.currentTarget)}><MoreHorizontal size={18} /></button>
        </section>
      </div>
      <div className={`board-canvas paper-${current.background}`} ref={boardContainer} onPointerDownCapture={event => { if (event.target instanceof HTMLCanvasElement) drawingPointers.current.add(event.pointerId); }} onKeyDownCapture={event => { if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target as HTMLElement).isContentEditable) return; if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.stopPropagation(); void undo(event.shiftKey); } }} onDropCapture={event => { event.preventDefault(); event.stopPropagation(); const file = event.dataTransfer.files[0]; if (file && editable) void work(async () => insertImage(await rasterImage(file))); }}>
        <Excalidraw excalidrawAPI={setApi} onChange={changed} viewModeEnabled={!editable} zenModeEnabled theme="light" handleKeyboardGlobally={false} aiEnabled={false} validateEmbeddable={false} gridModeEnabled={current.background === 'grid'} initialData={{ elements: asElements(current.elements), scrollToContent: false, appState: { viewBackgroundColor: 'transparent', currentItemFontFamily: 2, currentItemRoughness: 0, currentItemStrokeColor: '#17191e', currentItemStrokeWidth: 2 } }} UIOptions={{ dockedSidebarBreakpoint: 100000, canvasActions: { loadScene: false, saveToActiveFile: false, clearCanvas: false, export: false, saveAsImage: false, changeViewBackgroundColor: false, toggleTheme: false }, tools: { image: false } }} onPaste={(_data, event) => { const file = event?.clipboardData?.files[0]; if (file) { if (editable) void work(async () => insertImage(await rasterImage(file))); return false; } return editable; }} onPointerUpdate={({ pointer, button }) => { if (pointer.tool === 'laser' && button === 'down' && editable && Date.now() - pointerAt.current > 350) { pointerAt.current = Date.now(); void meetingRequest(`/${meetingId}/collaboration/laser`, { pageId: current.id, x: pointer.x, y: pointer.y }).catch(() => {}); } }} onScrollChange={(scrollX, scrollY, zoom) => {
          const canvas = boardContainer.current;
          if (canvas && pageFit.current) { const view = boardPageView(canvas.clientWidth, canvas.clientHeight); if (Math.abs(zoom.value - view.zoom.value) > .002 || Math.abs(scrollX - view.scrollX) > 1 || Math.abs(scrollY - view.scrollY) > 1) pageFit.current = false; }
          setViewVersion(value => value + 1);
        }}><MainMenu /></Excalidraw>
        {api && (snapshot?.lasers || []).filter(laser => laser.pageId === current.id && laser.actor !== room?.localParticipant.identity && laser.until > Date.now()).map(laser => { const position = sceneCoordsToViewportCoords({ sceneX: laser.x, sceneY: laser.y }, api.getAppState()); const bounds = boardContainer.current?.getBoundingClientRect(); return <span key={laser.actor} className="board-laser" style={{ left: position.x - (bounds?.left || 0), top: position.y - (bounds?.top || 0) }}><i />{laser.name}</span>; })}
      </div>
    {editable && <WhiteboardStylePanel controls={tools} canvasRef={boardContainer} visible={visible} onChange={changeStyle} onEditEquation={editEquation} onFinish={finishDrawing} />}
    <div className="board-corner-controls">
      <div className="board-corner-slot"><div className="board-history"><button disabled={!editable || working || !undoStack.length || save !== 'saved'} title="Undo my change (Ctrl+Z)" aria-label="Undo my change" onClick={() => undo()}><Undo2 size={17} /></button><button disabled={!editable || working || !redoStack.length || save !== 'saved'} title="Redo my change (Ctrl+Shift+Z)" aria-label="Redo my change" onClick={() => undo(true)}><Redo2 size={17} /></button></div></div>
      <div className="board-corner-slot"><div className="board-zoom"><button className="board-zoom-step" aria-label="Zoom out" title="Zoom out" onClick={() => changeZoom(.8)}><ZoomOut size={17} /></button><button aria-label="Zoom and fit options" title="Zoom and fit options" onClick={event => toggleMenu('view',event.currentTarget)}>{Math.round((api?.getAppState().zoom.value || 1)*100)}%</button><button className="board-zoom-step" aria-label="Zoom in" title="Zoom in" onClick={() => changeZoom(1.25)}><ZoomIn size={17} /></button>{onToggleFullscreen ? <button aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={onToggleFullscreen}>{fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}</button> : <button aria-label="Fit page" title="Fit page" onClick={() => fit(true)}><Maximize size={17} /></button>}</div></div>
    </div>
    </div>
    {menu && <MeetingPopover anchor={menu.anchor} title={{pages:'Pages',access:'Editing access',export:'Export',tools:'Board tools',view:'Zoom and fit',options:'Whiteboard options'}[menu.kind]} className={`board-popover ${menu.kind === 'tools' ? 'board-tools-popover' : ''}`} onClose={() => setMenu(null)}>
      {menu.kind === 'options' && <div className="board-menu-actions">{editable && <button onClick={() => setMenu({kind:'tools',anchor:menu.anchor})}><PenLine size={18} />Board tools</button>}{host && room && <button disabled={working || save !== 'saved'} onClick={() => { void present(); setMenu(null); }}><Presentation size={18} />{presenting ? 'Stop presenting' : 'Present board'}</button>}<p>{saveLabel} · {editable ? 'You can draw' : 'View only'}</p><button onClick={() => setMenu({kind:'access',anchor:menu.anchor})}><LockKeyhole size={18} />Editing access</button>{allowExport && <button onClick={() => setMenu({kind:'export',anchor:menu.anchor})}><Download size={18} />Export whiteboard</button>}<button onClick={() => setMenu({kind:'view',anchor:menu.anchor})}><Maximize size={18} />Zoom and fit</button></div>}
      {menu.kind === 'pages' && <><nav className="board-pages" aria-label="Whiteboard pages">{state.pages.map((page,index) => <button className={page.id === current.id ? 'selected' : ''} aria-current={page.id === current.id ? 'page' : undefined} key={page.id} onClick={() => { void selectPage(page.id); setMenu(null); }}><PageThumbnail page={page} files={files} /><span>{index+1}. {page.title}</span></button>)}</nav>{host && room && <div className="board-menu-actions"><button disabled={working} onClick={() => { void pageAction('page-add',{title:`Page ${state.pages.length+1}`}); setMenu(null); }}><Plus size={16} />Add page</button><label>Background<select value={current.background} onChange={event => pageAction('background', { value: event.target.value })}><option value="plain">Plain</option><option value="ruled">Ruled</option><option value="grid">Grid</option></select></label><button disabled={working} onClick={() => { const title = prompt('Page title', current.title); if (title?.trim()) void pageAction('page-rename', { title }); }}>Rename page</button><button disabled={working} onClick={() => pageAction('page-duplicate', { title: `${current.title.slice(0, 70)} (copy)` })}><Copy size={16} />Duplicate page</button><button disabled={working || state.pages[0].id === current.id} onClick={() => { const ids = state.pages.map(page => page.id), index = ids.indexOf(current.id); [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]]; void pageAction('page-order', { ids }); }}><ChevronLeft size={16} />Move page earlier</button><button disabled={working} onClick={() => { if (confirm('Clear all objects on this page for everyone?')) void pageAction('page-clear'); }}>Clear page</button><button disabled={working || state.pages.length < 2} onClick={() => { if (confirm('Delete this page for everyone?')) void pageAction('page-delete'); }}><Trash2 size={16} />Delete page</button></div>}</>}
      {menu.kind === 'access' && <div className="board-menu-actions"><p>{editable ? 'You can draw' : 'View only'}</p>{host && room ? <><button disabled={working} onClick={() => pageAction('permission', { locked: !state.locked })}><LockKeyhole size={16} />{state.locked ? 'Unlock editing' : 'Lock student editing'}</button><button disabled={working} onClick={() => pageAction('permission', { everyone: !state.everyone })}>{state.everyone ? 'Revoke everyone’s drawing permission' : 'Let everyone draw'}</button><p>Individual drawing permissions are in Participants.</p></> : <p>The host manages drawing access. Your zoom and panel choices are private to you.</p>}</div>}
      {allowExport && menu.kind === 'export' && <div className="board-menu-actions"><button aria-label="Export current page as PNG" disabled={working || save !== 'saved'} onClick={() => { void exportPage(false); setMenu(null); }}>Current page · PNG</button><button aria-label="Export all pages as PDF" disabled={working || save !== 'saved'} onClick={() => { void exportPage(true); setMenu(null); }}>All pages · PDF</button></div>}
      {menu.kind === 'tools' && editable && <WhiteboardTools controls={tools} section={toolSection} onSection={setToolSection} onTool={chooseTool} />}
      {menu.kind === 'view' && <div className="board-menu-actions"><button onClick={() => changeZoom(1.25)}><ZoomIn size={18} />Zoom in</button><button onClick={() => changeZoom(.8)}><ZoomOut size={18} />Zoom out</button><button onClick={() => fit(true)}>Fit page</button><button onClick={() => fit(false)}>Fit content / selection</button><button onClick={() => { pageFit.current = false; if (api) api.updateScene({appState:{zoom:{value:1 as AppState['zoom']['value']}}}); setMenu(null); setViewVersion(value=>value+1); }}>Reset zoom · 100%</button><p>Fit page shows the same 16:9 writing area on every device. Zoom for detail, or fit content to find drawings outside this area. Neither changes your drawing.</p></div>}
    </MeetingPopover>}
    <input ref={fileInput} type="file" accept="image/png,image/jpeg" hidden onChange={event => { const file=event.target.files?.[0]; event.target.value=''; if(file) void work(async()=>insertImage(await rasterImage(file))); }} />
    {equation !== null && <Dialog title="Mathematical equation" onClose={() => setEquation(null)} className="board-equation-dialog"><label>TeX source<textarea value={equation} maxLength={2000} onChange={event => setEquation(event.target.value)} placeholder={'E = mc^2 or \\frac{a}{b}'} rows={4} /></label><p>Select an equation and choose Equation to edit its source.</p><button disabled={working || !equation.trim()} onClick={() => work(saveEquation)}>{working ? 'Rendering…' : equationTarget.current ? 'Save equation' : 'Insert equation'}</button></Dialog>}
  </section>;
}
function PageThumbnail({ page, files }: { page: BoardPage; files: BinaryFiles }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let alive = true; const timer = setTimeout(() => { void renderBoardPage(page, files).then(image => { const canvas = ref.current; if (!alive || !canvas) return; const ctx = canvas.getContext('2d')!; ctx.clearRect(0, 0, canvas.width, canvas.height); const scale = Math.min(canvas.width / image.width, canvas.height / image.height); ctx.drawImage(image, (canvas.width - image.width * scale) / 2, (canvas.height - image.height * scale) / 2, image.width * scale, image.height * scale); }).catch(() => {}); }, 200); return () => { alive = false; clearTimeout(timer); }; }, [page, files]);
  return <canvas width={160} height={90} ref={ref} aria-label={`${page.title} thumbnail`} />;
}







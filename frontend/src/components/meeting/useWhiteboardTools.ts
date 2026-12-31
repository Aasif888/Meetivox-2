'use client';
import { useEffect, useRef, useState } from 'react';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { applyElementStyle, elementTool, initialStyle, moveLayer, nativeTool, selectedElements, styleFromApp, styleFromElement, styleToApp, supportedStyles, toolNames, type BoardStyle, type BoardTool, type LayerMove, type StyleKey, type StylePatch } from './whiteboard-tool-state';

export function useWhiteboardTools(api: ExcalidrawImperativeAPI | null, editable: boolean) {
  const preferences = useRef(new Map<BoardTool, BoardStyle>());
  const active = useRef<BoardTool>('selection');
  const lastStyle = useRef(initialStyle('selection'));
  const [view, setView] = useState({ tool: 'selection' as BoardTool, context: 'selection' as BoardTool, style: initialStyle('selection'), supported: [] as StyleKey[], mixed: [] as StyleKey[], selected: 0, unlocked: 0, locked: false, multi: false, library: false });
  const signature = useRef('');
  const getStyle = (tool: BoardTool) => preferences.current.get(tool) || initialStyle(tool);
  useEffect(() => {
    if (!api) return;
    const sync = (_elements: unknown, app: AppState) => {
      const incoming = app.activeTool.type;
      if (incoming !== nativeTool(active.current) && incoming in toolNames) {
        preferences.current.set(active.current, lastStyle.current);
        active.current = incoming as BoardTool;
        if (incoming !== 'selection' && incoming !== 'hand' && incoming !== 'eraser') {
          const style = preferences.current.get(active.current) || initialStyle(active.current);
          lastStyle.current = style;
          api.updateScene({ appState: styleToApp(style) });
        }
      } else {
        lastStyle.current = styleFromApp(app);
        if (!Object.keys(app.selectedElementIds).length) preferences.current.set(active.current, lastStyle.current);
      }
      const selected = selectedElements(api), first = selected[0];
      const context = first ? elementTool(first) : active.current;
      const style = first ? styleFromElement(first, lastStyle.current) : getStyle(active.current);
      const supported = selected.length ? [...new Set(selected.flatMap(item => supportedStyles(elementTool(item))))] : supportedStyles(context);
      // Mixed selections expose each supported property and apply it only to
      // compatible objects (for example fill on a shape and font on its label).
      const mixed: StyleKey[] = [];
      for (const key of supported) {
        const compatible = selected.filter(item => supportedStyles(elementTool(item)).includes(key));
        if (!compatible.length) continue;
        Object.assign(style, { [key]: styleFromElement(compatible[0], style)[key] });
        if (compatible.some(item => styleFromElement(item, style)[key] !== style[key])) mixed.push(key);
      }
      const next = { tool: active.current, context, style, supported, mixed, selected: selected.length, unlocked: selected.filter(item => !item.locked).length, locked: app.activeTool.locked, multi: !!app.multiElement, library: app.openSidebar?.name === 'library' };
      const key = JSON.stringify(next);
      if (signature.current !== key) { signature.current = key; setView(next); }
    };
    sync(api.getSceneElements(), api.getAppState());
    return api.onChange(sync);
  }, [api]);
  function choose(tool: BoardTool) {
    if (!api || !editable) return;
    preferences.current.set(active.current, lastStyle.current);
    active.current = tool;
    const style = getStyle(tool); lastStyle.current = style;
    api.setActiveTool({ type: nativeTool(tool) as Exclude<AppState['activeTool']['type'], 'custom' | 'image'> });
    api.updateScene({ appState: { ...styleToApp(style), selectedElementIds: tool !== 'selection' && tool !== 'image' && tool !== 'equation' ? {} : api.getAppState().selectedElementIds } });
  }
  function change(patch: StylePatch) {
    if (!api || !editable) return;
    const key = view.selected ? view.context : active.current;
    preferences.current.set(key, { ...getStyle(key), ...patch });
    lastStyle.current = { ...lastStyle.current, ...patch };
    applyElementStyle(api, patch);
  }
  function layer(direction: LayerMove) { if (api && editable) moveLayer(api, direction); }
  function toggleLock() { if (api && editable) api.setActiveTool({ ...api.getAppState().activeTool, locked: !api.getAppState().activeTool.locked }); }
  return { ...view, choose, change, layer, toggleLock, getStyle, activeTool: () => active.current, openLibrary: () => { if (api && editable) api.toggleSidebar({ name: 'library', tab: 'library', force: !view.library }); } };
}
export type WhiteboardToolsController = ReturnType<typeof useWhiteboardTools>;

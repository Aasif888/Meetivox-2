import { CaptureUpdateAction, newElementWith, restoreElements } from '@excalidraw/excalidraw';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types';
import { BOARD_PAGE } from './whiteboard-utils';

export type BoardTool = 'selection' | 'hand' | 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'freedraw' | 'text' | 'eraser' | 'highlighter' | 'triangle' | 'image' | 'equation';
export const toolNames: Record<BoardTool, string> = { selection: 'Selection', hand: 'Hand / Pan', rectangle: 'Rectangle', diamond: 'Diamond', ellipse: 'Ellipse', arrow: 'Arrow', line: 'Line', freedraw: 'Pen', text: 'Text', eraser: 'Eraser', highlighter: 'Highlighter', triangle: 'Triangle', image: 'Image', equation: 'Equation' };
export type BoardStyle = Pick<ExcalidrawElement, 'strokeColor' | 'backgroundColor' | 'fillStyle' | 'strokeWidth' | 'strokeStyle' | 'roughness' | 'opacity'> & {
  roundness: 'sharp' | 'round'; fontFamily: number; fontSize: number; textAlign: 'left' | 'center' | 'right';
  startArrowhead: AppState['currentItemStartArrowhead']; endArrowhead: AppState['currentItemEndArrowhead'];
};
export type StyleKey = keyof BoardStyle;
export type StylePatch = Partial<BoardStyle>;
export const defaultStyle: BoardStyle = { strokeColor: '#17191e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 0, opacity: 100, roundness: 'round', fontFamily: 2, fontSize: 20, textAlign: 'left', startArrowhead: null, endArrowhead: 'arrow' };
export function initialStyle(tool: BoardTool): BoardStyle {
  return { ...defaultStyle, ...(tool === 'highlighter' ? { strokeColor: '#f8e45c', strokeWidth: 12, opacity: 50 } : {}) };
}
export function nativeTool(tool: BoardTool): AppState['activeTool']['type'] {
  return tool === 'highlighter' ? 'freedraw' : ['triangle', 'equation', 'image'].includes(tool) ? 'selection' : tool as AppState['activeTool']['type'];
}
export function elementTool(element: ExcalidrawElement): BoardTool {
  if (element.customData?.equation) return 'equation';
  if (element.customData?.meetivoxTool === 'triangle') return 'triangle';
  if (element.customData?.meetivoxTool === 'highlighter') return 'highlighter';
  return element.type in toolNames ? element.type as BoardTool : 'selection';
}
export function styleFromApp(app: AppState): BoardStyle {
  return { strokeColor: app.currentItemStrokeColor, backgroundColor: app.currentItemBackgroundColor, fillStyle: app.currentItemFillStyle, strokeWidth: app.currentItemStrokeWidth, strokeStyle: app.currentItemStrokeStyle, roughness: app.currentItemRoughness, opacity: app.currentItemOpacity, roundness: app.currentItemRoundness, fontFamily: app.currentItemFontFamily, fontSize: app.currentItemFontSize, textAlign: app.currentItemTextAlign as BoardStyle['textAlign'], startArrowhead: app.currentItemStartArrowhead, endArrowhead: app.currentItemEndArrowhead };
}
export function styleToApp(style: BoardStyle) {
  return { currentItemStrokeColor: style.strokeColor, currentItemBackgroundColor: style.backgroundColor, currentItemFillStyle: style.fillStyle, currentItemStrokeWidth: style.strokeWidth, currentItemStrokeStyle: style.strokeStyle, currentItemRoughness: style.roughness, currentItemOpacity: style.opacity, currentItemRoundness: style.roundness, currentItemFontFamily: style.fontFamily, currentItemFontSize: style.fontSize, currentItemTextAlign: style.textAlign, currentItemStartArrowhead: style.startArrowhead, currentItemEndArrowhead: style.endArrowhead };
}
export function styleFromElement(element: ExcalidrawElement, fallback: BoardStyle): BoardStyle {
  const text = element.type === 'text' ? element : null;
  const linear = element.type === 'line' || element.type === 'arrow' ? element : null;
  const equation = element.customData?.equationStyle;
  return { ...fallback, strokeColor: equation?.color || element.strokeColor, backgroundColor: element.backgroundColor, fillStyle: element.fillStyle, strokeWidth: element.strokeWidth, strokeStyle: element.strokeStyle, roughness: element.roughness, opacity: element.opacity, roundness: element.roundness ? 'round' : 'sharp', ...(text ? { fontFamily: text.fontFamily, fontSize: text.fontSize, textAlign: text.textAlign } : {}), ...(linear ? { startArrowhead: linear.startArrowhead, endArrowhead: linear.endArrowhead } : {}), ...(equation ? { fontSize: equation.size || 20, textAlign: equation.align || 'left' } : {}) };
}
const color: StyleKey[] = ['strokeColor'];
const stroke: StyleKey[] = [...color, 'strokeWidth', 'strokeStyle', 'roughness'];
export function supportedStyles(tool: BoardTool): StyleKey[] {
  switch (tool) {
    case 'rectangle': case 'diamond': case 'triangle': return [...stroke, 'backgroundColor', 'fillStyle', 'roundness', 'opacity'];
    case 'ellipse': return [...stroke, 'backgroundColor', 'fillStyle', 'opacity'];
    case 'arrow': return [...stroke, 'startArrowhead', 'endArrowhead', 'opacity'];
    case 'line': return [...stroke, 'roundness', 'opacity'];
    case 'freedraw': case 'highlighter': return [...color, 'strokeWidth', 'opacity'];
    case 'text': return [...color, 'fontFamily', 'fontSize', 'textAlign', 'opacity'];
    case 'equation': return [...color, 'fontSize', 'textAlign', 'opacity'];
    case 'image': return ['opacity'];
    default: return [];
  }
}
export function selectedElements(api: ExcalidrawImperativeAPI) {
  const selected = api.getAppState().selectedElementIds;
  const elements = api.getSceneElements();
  return elements.filter(element => selected[element.id] || (element.type === 'text' && element.containerId && selected[element.containerId]));
}
/** Public immutable element updates retain engine versions, bindings and scene coordinates. */
export function applyElementStyle(api: ExcalidrawImperativeAPI, patch: StylePatch) {
  const ids = new Set(selectedElements(api).filter(item => !item.locked).map(item => item.id));
  let elements: ExcalidrawElement[] = api.getSceneElementsIncludingDeleted().map(element => {
    if (!ids.has(element.id)) return element;
    const supported = supportedStyles(elementTool(element));
    const update: Record<string, unknown> = Object.fromEntries(Object.entries(patch).filter(([key]) => supported.includes(key as StyleKey)));
    if (element.customData?.equation) {
      // Equation color is re-rendered through the existing image asset path.
      delete update.strokeColor;
      if (patch.fontSize !== undefined) {
        const scale = patch.fontSize / (element.customData.equationStyle?.size || 20);
        update.width = element.width * scale; update.height = element.height * scale;
      }
      if (patch.textAlign !== undefined) update.x = patch.textAlign === 'left' ? 40 : patch.textAlign === 'center' ? (BOARD_PAGE.width - Number(update.width || element.width)) / 2 : BOARD_PAGE.width - 40 - Number(update.width || element.width);
      update.customData = { ...element.customData, equationStyle: { color: '#17191e', size: 20, align: 'left', ...element.customData.equationStyle, ...(patch.fontSize !== undefined ? { size: patch.fontSize } : {}), ...(patch.textAlign !== undefined ? { align: patch.textAlign } : {}) } };
      delete update.fontSize; delete update.textAlign;
    }
    if (patch.roundness !== undefined && supported.includes('roundness')) update.roundness = patch.roundness === 'sharp' ? null : { type: element.type === 'rectangle' ? 3 : 2 };
    return Object.keys(update).length ? newElementWith<ExcalidrawElement>(element, update as Partial<ExcalidrawElement>) : element;
  });
  if (patch.fontSize !== undefined || patch.fontFamily !== undefined) {
    // Let the engine measure text and bound labels instead of approximating glyphs.
    const measured = restoreElements(elements, null, { repairBindings: true, refreshDimensions: true });
    const byId = new Map(measured.map(element => [element.id, element]));
    elements = elements.map(element => element.type === 'text' && ids.has(element.id) ? newElementWith<ExcalidrawElement>(element, byId.get(element.id) as Partial<ExcalidrawTextElement>) : element);
  }
  api.updateScene({ elements, appState: styleToApp({ ...styleFromApp(api.getAppState()), ...patch }), captureUpdate: CaptureUpdateAction.NEVER });
}
export type LayerMove = 'back' | 'backward' | 'forward' | 'front';
export function moveLayer(api: ExcalidrawImperativeAPI, direction: LayerMove) {
  const ids = new Set(selectedElements(api).filter(item => !item.locked).map(item => item.id));
  if (!ids.size) return;
  const elements = [...api.getSceneElementsIncludingDeleted()];
  let ordered = elements;
  if (direction === 'back' || direction === 'front') {
    const chosen = elements.filter(item => ids.has(item.id)), rest = elements.filter(item => !ids.has(item.id));
    ordered = direction === 'back' ? [...chosen, ...rest] : [...rest, ...chosen];
  } else if (direction === 'backward') {
    for (let index = 1; index < ordered.length; index++) if (ids.has(ordered[index].id) && !ids.has(ordered[index - 1].id)) [ordered[index - 1], ordered[index]] = [ordered[index], ordered[index - 1]];
  } else {
    for (let index = ordered.length - 2; index >= 0; index--) if (ids.has(ordered[index].id) && !ids.has(ordered[index + 1].id)) [ordered[index + 1], ordered[index]] = [ordered[index], ordered[index + 1]];
  }
  // updateScene assigns valid fractional indices; those are saved and shared.
  api.updateScene({ elements: ordered.map(element => ids.has(element.id) ? newElementWith<ExcalidrawElement>(element, { index: null }) : element), captureUpdate: CaptureUpdateAction.NEVER });
}

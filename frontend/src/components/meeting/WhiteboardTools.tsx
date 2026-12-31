'use client';
import { useId } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Circle, Diamond, Eraser, Hand, Highlighter, ImagePlus, LockKeyhole, Minus, MousePointer2, PenLine, Shapes, Sigma, Square, Triangle, Type, UnlockKeyhole } from 'lucide-react';
import { toolNames, type BoardTool } from './whiteboard-tool-state';
import type { WhiteboardToolsController } from './useWhiteboardTools';

export type ToolSection = 'drawing' | 'teaching' | null;
const drawingTools = [
  { tool: 'hand', icon: Hand, shortcut: 'H' }, { tool: 'selection', icon: MousePointer2, shortcut: 'V / 1' }, { tool: 'rectangle', icon: Square, shortcut: 'R / 2' },
  { tool: 'diamond', icon: Diamond, shortcut: 'D / 3' }, { tool: 'ellipse', icon: Circle, shortcut: 'O / 4' }, { tool: 'arrow', icon: ArrowRight, shortcut: 'A / 5' }, { tool: 'line', icon: Minus, shortcut: 'L / 6' },
  { tool: 'freedraw', icon: PenLine, shortcut: 'P / 7' }, { tool: 'text', icon: Type, shortcut: 'T / 8' }, { tool: 'eraser', icon: Eraser, shortcut: 'E / 0' },
] as const;
const teachingTools = [{ tool: 'highlighter', icon: Highlighter }, { tool: 'triangle', icon: Triangle }, { tool: 'image', icon: ImagePlus }, { tool: 'equation', icon: Sigma }] as const;
export function WhiteboardTools({ controls, section, onSection, onTool }: {
  controls: WhiteboardToolsController; section: ToolSection; onSection: (section: ToolSection) => void; onTool: (tool: BoardTool) => void;
}) {
  const id = useId();
  return <div className="board-tool-accordion" data-board-tool-controls>
    <button type="button" className="board-panel-action board-drawing-tools" aria-expanded={section === 'drawing'} aria-controls={`${id}-drawing`} onClick={() => onSection(section === 'drawing' ? null : 'drawing')}>
      <PenLine size={18} /><span>Drawing tools</span>{section === 'drawing' ? <ChevronDown className="board-action-chevron" size={15} /> : <ChevronRight className="board-action-chevron" size={15} />}
    </button>
    <div id={`${id}-drawing`} hidden={section !== 'drawing'} className="board-tool-section">
      <div className="board-drawing-grid" role="group" aria-label="Drawing tools">
        <button type="button" title="Tool lock (Q)" aria-label="Tool lock" aria-keyshortcuts="Q" aria-pressed={controls.locked} onClick={controls.toggleLock}>{controls.locked ? <LockKeyhole size={18} /> : <UnlockKeyhole size={18} />}</button>
        {drawingTools.map(({ tool, icon: Icon, shortcut }) => <button type="button" key={tool} title={`${toolNames[tool]} (${shortcut})`} aria-label={toolNames[tool]} aria-keyshortcuts={shortcut.replace(' / ', ' ')} aria-pressed={controls.tool === tool} onClick={() => onTool(tool)}><Icon size={18} /></button>)}
        <button type="button" title="More shapes / Library (9)" aria-label="More shapes / Library" aria-keyshortcuts="9" aria-pressed={controls.library} onClick={controls.openLibrary}><Shapes size={18} /></button>
      </div>
      <p className="board-tool-selected">Selected: {toolNames[controls.tool]}</p>
    </div>
    <button type="button" className="board-panel-action board-teaching-tools" aria-expanded={section === 'teaching'} aria-controls={`${id}-teaching`} onClick={() => onSection(section === 'teaching' ? null : 'teaching')}>
      <Sigma size={18} /><span>Teaching tools</span>{section === 'teaching' ? <ChevronDown className="board-action-chevron" size={15} /> : <ChevronRight className="board-action-chevron" size={15} />}
    </button>
    <div id={`${id}-teaching`} hidden={section !== 'teaching'} className="board-tool-section">
      <div className="board-teaching-list" role="group" aria-label="Teaching tools">
        {teachingTools.map(({ tool, icon: Icon }) => <button type="button" key={tool} title={toolNames[tool]} aria-pressed={controls.tool === tool} onClick={() => onTool(tool)}><Icon size={18} /><span>{toolNames[tool]}</span></button>)}
      </div>
      <p className="board-tool-selected">Selected: {toolNames[controls.tool]}</p>
    </div>
  </div>;
}

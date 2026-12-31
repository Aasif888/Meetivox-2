'use client';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Palette, Plus, X } from 'lucide-react';
import type { WhiteboardToolsController } from './useWhiteboardTools';
import { toolNames, type BoardStyle, type StyleKey, type StylePatch } from './whiteboard-tool-state';

function Choices<T extends string | number | null>({ label, value, options, onChange, mixed = false }: { label: string; value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (value: T) => void; mixed?: boolean }) {
  return <fieldset className="board-style-field"><legend>{label}{mixed && <span className="board-style-mixed">Mixed</span>}</legend><div className="board-style-choices">
    {options.map(option => <button type="button" key={String(option.value)} title={option.label} aria-label={option.label} aria-pressed={!mixed && value === option.value} onClick={() => onChange(option.value)}>{option.icon || option.label}</button>)}
  </div></fieldset>;
}
function ColorField({ label, value, colors, onChange, mixed }: { label: string; value: string; colors: string[]; onChange: (color: string) => void; mixed: boolean }) {
  const [custom, setCustom] = useState(false);
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  return <fieldset className="board-style-field"><legend>{label}{mixed && <span className="board-style-mixed">Mixed</span>}</legend><div className="board-color-swatches">
    {colors.map(color => <button type="button" key={color} className={color === 'transparent' ? 'is-transparent' : ''} style={{ '--swatch': color } as CSSProperties} title={color === 'transparent' ? 'Transparent fill' : color} aria-label={`${label}: ${color}`} aria-pressed={!mixed && value.toLowerCase() === color.toLowerCase()} onClick={() => onChange(color)} />)}
    <button type="button" className="board-custom-color" title={`Custom ${label.toLowerCase()} color`} aria-label={`Custom ${label.toLowerCase()} color`} aria-expanded={custom} onClick={() => setCustom(!custom)}><Plus size={16} /></button>
  </div>{custom && <div className="board-color-custom"><input type="color" aria-label={`${label} color picker`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#17191e'} onChange={event => onChange(event.target.value)} /><input aria-label={`${label} hex color`} value={hex} maxLength={7} spellCheck={false} onChange={event => { setHex(event.target.value); if (/^#[0-9a-f]{6}$/i.test(event.target.value)) onChange(event.target.value); }} onBlur={() => { if (!/^#[0-9a-f]{6}$/i.test(hex)) setHex(value); }} /></div>}</fieldset>;
}
const lineIcon = (width: number, dash?: string) => <svg width="30" height="16" viewBox="0 0 30 16" aria-hidden="true"><path d="M3 8H27" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeDasharray={dash} /></svg>;
const roughIcon = (amount: number) => <svg width="30" height="16" viewBox="0 0 30 16" aria-hidden="true"><path d={amount === 0 ? 'M2 12 Q8 1 15 8 T28 4' : amount === 1 ? 'M2 12 L9 3 L17 10 L28 4' : 'M2 12 L8 2 L14 13 L20 3 L28 11'} fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>;

export function WhiteboardStylePanel({ controls, canvasRef, visible, onChange, onEditEquation, onFinish }: {
  controls: WhiteboardToolsController; canvasRef: RefObject<HTMLDivElement | null>; visible: boolean; onChange: (patch: StylePatch) => void; onEditEquation: () => void; onFinish: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 12, right: 12, height: 400, sheet: false, bottom: 56, sheetHeight: 400 });
  const panel = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), close = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current, workspace = canvas?.parentElement;
    if (!canvas || !workspace) return;
    const corners = workspace.querySelector<HTMLElement>('.board-corner-controls');
    const place = () => {
      const bottom = (corners?.offsetHeight || 48) + 8;
      setPosition({ top: canvas.offsetTop + 12, right: workspace.clientWidth - canvas.offsetLeft - canvas.clientWidth + 12, height: canvas.clientHeight - 24, sheet: canvas.clientWidth < 540 || canvas.clientHeight < 380, bottom, sheetHeight: workspace.clientHeight - bottom - 8 });
    };
    place(); const observer = new ResizeObserver(place); observer.observe(canvas); observer.observe(workspace); if (corners) observer.observe(corners);
    return () => observer.disconnect();
  }, [canvasRef, visible]);
  useEffect(() => { if (!visible) setOpen(false); }, [visible]);
  useEffect(() => {
    if (!open) return;
    close.current?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Element;
      if (panel.current?.contains(target) || trigger.current?.contains(target) || target.closest('[data-board-tool-controls],.board-tools-popover,.board-compact-tools,dialog[open]')) return;
      setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open],.board-tools-popover')) return;
      event.preventDefault(); event.stopImmediatePropagation(); setOpen(false); requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    };
    document.addEventListener('pointerdown', dismiss); document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  const { style, supported, context, mixed } = controls;
  const has = (key: StyleKey) => supported.includes(key);
  const choose = <K extends StyleKey>(key: K, value: BoardStyle[K]) => onChange({ [key]: value });
  const highlighter = context === 'highlighter';
  const name = controls.selected > 1 ? `${controls.selected} selected objects` : toolNames[context];
  const positioned = { top: position.top, right: position.right, maxHeight: Math.max(100, position.height) };
  if (!visible) return null;
  return <>
    {!open && <button ref={trigger} type="button" className="board-style-launcher" style={{ top: position.top, right: position.right }} title="Style" aria-label="Open Style panel" aria-haspopup="dialog" onPointerUp={event => {
      // Touch browsers may suppress the compatibility click immediately after
      // a canvas pan. Keep pointer and keyboard activation equally reliable.
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.pointerType === 'touch' && event.isPrimary && event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom) setOpen(true);
    }} onClick={() => setOpen(true)}><Palette size={20} /></button>}
    {open && <div ref={panel} className={`board-style-panel${position.sheet ? ' board-style-sheet' : ''}`} style={position.sheet ? { bottom: position.bottom, maxHeight: Math.min(440, position.sheetHeight) } : positioned} role="dialog" aria-label="Whiteboard style">
      <header><div><Palette size={17} /><h2>Style</h2></div><button ref={close} type="button" aria-label="Close Style panel" onClick={() => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()); }}><X size={17} /></button></header>
      <p className="board-style-context">{name}</p>
      <div className="board-style-body">
        {has('strokeColor') && <ColorField label={highlighter || ['freedraw','text','equation'].includes(context) ? 'Color' : 'Stroke'} value={style.strokeColor} mixed={mixed.includes('strokeColor')} colors={highlighter ? ['#f8e45c','#f3a7cb','#9be2ad','#a5d8f3','#c7b4f4'] : ['#17191e','#e04444','#2b944c','#2f80c9','#f29d19']} onChange={value => choose('strokeColor',value)} />}
        {has('backgroundColor') && <ColorField label="Background / fill" value={style.backgroundColor} mixed={mixed.includes('backgroundColor')} colors={['transparent','#ffc9c9','#b2f2bb','#a5d8ff','#fff3bf']} onChange={value => choose('backgroundColor',value)} />}
        {has('fillStyle') && style.backgroundColor !== 'transparent' && <Choices label="Fill" value={style.fillStyle} mixed={mixed.includes('fillStyle')} options={[{value:'solid',label:'Solid fill'},{value:'hachure',label:'Hatched fill'},{value:'cross-hatch',label:'Cross-hatched fill'}]} onChange={value => choose('fillStyle',value)} />}
        {has('strokeWidth') && <Choices label={highlighter || context === 'freedraw' ? 'Thickness' : 'Stroke width'} value={style.strokeWidth} mixed={mixed.includes('strokeWidth')} options={(highlighter ? [6,12,20] : [1,2,4]).map((value,index) => ({value,label:`${highlighter ? 'Highlight thickness' : 'Stroke width'} ${value}`,icon:lineIcon([1.5,3,5][index])}))} onChange={value => choose('strokeWidth',value)} />}
        {has('strokeStyle') && <Choices label="Stroke style" value={style.strokeStyle} mixed={mixed.includes('strokeStyle')} options={[{value:'solid',label:'Solid stroke',icon:lineIcon(1.5)},{value:'dashed',label:'Dashed stroke',icon:lineIcon(1.5,'5 4')},{value:'dotted',label:'Dotted stroke',icon:lineIcon(1.5,'1 3')}]} onChange={value => choose('strokeStyle',value)} />}
        {has('roughness') && <Choices label="Sloppiness" value={style.roughness} mixed={mixed.includes('roughness')} options={[0,1,2].map(value => ({value,label:['Precise','Sketchy','Rough'][value],icon:roughIcon(value)}))} onChange={value => choose('roughness',value)} />}
        {has('roundness') && <Choices label="Edges" value={style.roundness} mixed={mixed.includes('roundness')} options={(['sharp','round'] as const).map(value => ({value,label:value === 'sharp' ? 'Sharp edges' : 'Rounded edges',icon:<svg width="26" height="20" aria-hidden="true"><rect x="5" y="3" width="16" height="14" rx={value === 'sharp' ? 0 : 5} fill="none" stroke="currentColor" strokeDasharray="2 2" /></svg>}))} onChange={value => choose('roundness',value)} />}
        {has('fontFamily') && <label className="board-style-field">Font family<select aria-label="Font family" value={style.fontFamily} onChange={event => choose('fontFamily',Number(event.target.value))}><option value={2}>Sans serif</option><option value={1}>Handwritten</option><option value={3}>Monospace</option></select></label>}
        {has('fontSize') && <label className="board-style-field">{context === 'equation' ? 'Equation size' : 'Font size'}<input aria-label={context === 'equation' ? 'Equation size' : 'Font size'} type="number" min={8} max={144} value={style.fontSize} onChange={event => { const value = Number(event.target.value); if (value >= 8 && value <= 144) choose('fontSize',value); }} /></label>}
        {has('textAlign') && <Choices label={context === 'equation' ? 'Alignment on page' : 'Alignment'} value={style.textAlign} mixed={mixed.includes('textAlign')} options={[{value:'left',label:'Align left',icon:<AlignLeft size={17} />},{value:'center',label:'Align center',icon:<AlignCenter size={17} />},{value:'right',label:'Align right',icon:<AlignRight size={17} />}]} onChange={value => choose('textAlign',value)} />}
        {(['startArrowhead','endArrowhead'] as const).filter(has).map(key => <label key={key} className="board-style-field">{key === 'startArrowhead' ? 'Arrow start' : 'Arrow end'}<select aria-label={key === 'startArrowhead' ? 'Arrow start' : 'Arrow end'} value={style[key] || 'none'} onChange={event => choose(key,event.target.value === 'none' ? null : event.target.value as BoardStyle[typeof key])}><option value="none">None</option><option value="arrow">Arrow</option><option value="triangle">Triangle</option><option value="dot">Dot</option><option value="bar">Bar</option></select></label>)}
        {has('opacity') && <label className="board-style-field board-opacity"><span>Opacity<output>{mixed.includes('opacity') ? 'Mixed' : `${style.opacity}%`}</output></span><input aria-label="Opacity" type="range" min={0} max={100} value={style.opacity} onChange={event => choose('opacity',Number(event.target.value))} /><span className="board-range-labels"><span>0%</span><span>100%</span></span></label>}
        {(controls.selected > 0 || ['rectangle','diamond','ellipse','triangle','image'].includes(context)) && context !== 'hand' && context !== 'eraser' && <fieldset className="board-style-field"><legend>Layers</legend><div className="board-style-choices board-layer-controls">{([{move:'back',label:'Send to back',icon:ArrowDownToLine},{move:'backward',label:'Send backward',icon:ArrowDown},{move:'forward',label:'Bring forward',icon:ArrowUp},{move:'front',label:'Bring to front',icon:ArrowUpToLine}] as const).map(({move,label,icon:Icon}) => <button type="button" key={move} title={label} aria-label={label} disabled={!controls.unlocked} onClick={() => controls.layer(move)}><Icon size={17} /></button>)}</div></fieldset>}
        {context === 'equation' && <button type="button" className="board-equation-edit" onClick={onEditEquation}>Edit equation</button>}
        {!supported.length && <p className="board-style-empty">{context === 'eraser' ? 'Drag across a drawing to erase it. This eraser has no adjustable settings.' : context === 'hand' ? 'Drag to pan. Pinch or use the zoom controls to zoom.' : 'Select an object to change its style.'}</p>}
      </div>
      {supported.length > 0 && <footer>{controls.selected ? 'Applies to the selected objects.' : highlighter ? 'Applies to the selected teaching tool.' : 'Applies to your next drawing.'}</footer>}
    </div>}
    {controls.multi && <button type="button" className="board-finish-drawing" onClick={onFinish}>Finish drawing</button>}
  </>;
}

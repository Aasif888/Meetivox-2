export type RoomLayout = 'grid' | 'speaker' | 'sidebar';
export const isRoomLayout = (value: unknown): value is RoomLayout => ['grid','speaker','sidebar'].includes(String(value));
type Person = {identity:string;isSpeaking:boolean};
export function resolveRoomLayout<T extends Person>(people:T[], localId:string, hideSelf:boolean, layout:RoomLayout, pin:string, spotlight?:string|null, speaker?:string) {
  const spotlighted=people.find(p=>p.identity===spotlight);
  const visible=people.filter(p=>!hideSelf||p.identity!==localId||p===spotlighted);
  const pinned=visible.find(p=>p.identity===pin);
  const focus=spotlighted||pinned||visible.find(p=>p.identity===speaker)||visible.find(p=>p.identity!==localId)||visible[0];
  const mode=spotlighted||pinned ? (layout==='sidebar'?'sidebar':'speaker') : layout;
  return {visible,focusId:mode==='grid'?'':focus?.identity||'',mode,spotlightId:spotlighted?.identity||''};
}

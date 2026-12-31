'use client';
import dynamic from 'next/dynamic';
import type { Room } from 'livekit-client';
import type { useCollaboration } from './useCollaboration';
// Load the editor skin with the meeting route, before its lazy JavaScript mounts.
import '@excalidraw/excalidraw/index.css';
import './whiteboard.css';
import './whiteboard-controls.css';
export type WhiteboardProps = { meetingId: string; collaboration: ReturnType<typeof useCollaboration>; room?: Room; visible: boolean; onBack?: () => void; onUnsavedChange?: (value: boolean) => void; allowExport?: boolean; onToggleFullscreen?: () => void; fullscreen?: boolean };
const Editor = dynamic(() => import('./WhiteboardEditor'), { ssr: false, loading: () => <div className="board-loading" role="status">Loading whiteboard…</div> });
export function Whiteboard(props: WhiteboardProps) { return <Editor {...props} />; }

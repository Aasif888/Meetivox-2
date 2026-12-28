import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export type BoardElement = Record<string, unknown> & { id: string; type: string; revision: number };
export type BoardPage = { id: string; title: string; background: 'plain' | 'ruled' | 'grid'; elements: BoardElement[] };
export type CollaborationState = {
  spotlightTarget?: string | null;
  pages: BoardPage[]; teacherPage: string; stage: 'video' | 'screen' | 'board';
  editors: string[]; revoked?: string[]; everyone: boolean; locked: boolean;
  messages: { id: string; senderId: string; sender: string; text: string; at: string }[];
  hands: Record<string, boolean>; reactions: Record<string, { value: string; until: number }>;
  unmuteRequests: Record<string, string>;
};
export const initialState = (): CollaborationState => {
  const id = randomUUID();
  return { pages: [{ id, title: 'Page 1', background: 'plain', elements: [] }], teacherPage: id, stage: 'video', editors: [], everyone: false, locked: false, messages: [], hands: {}, reactions: {}, unmuteRequests: {} };
};
export function canDraw(state: CollaborationState, actor: string, host: boolean) { return host || (!state.locked && !(state.revoked || []).includes(actor) && (state.everyone || state.editors.includes(actor))); }
export function shortText(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new BadRequestException(`Use 1–${max} characters.`);
  return value.trim();
}
export function cleanElement(value: unknown): Record<string, unknown> & { id: string; type: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid drawing object.');
  const element = JSON.parse(JSON.stringify(value));
  if (typeof element.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(element.id)) throw new BadRequestException('Invalid object identifier.');
  if (!['freedraw','text','line','arrow','rectangle','ellipse','diamond','image'].includes(element.type)) throw new BadRequestException('Unsupported drawing object.');
  if (JSON.stringify(element).length > 150000) throw new BadRequestException('Drawing object is too large.');
  for (const key of ['x','y','width','height','angle','strokeWidth','opacity']) {
    if (typeof element[key] !== 'number' || !Number.isFinite(element[key]) || Math.abs(element[key]) > 100000) throw new BadRequestException('Invalid drawing dimensions.');
  }
  if (element.width < 0 || element.height < 0 || element.strokeWidth < 0 || element.opacity < 0 || element.opacity > 100) throw new BadRequestException('Invalid drawing style.');
  if (['freedraw', 'line', 'arrow'].includes(element.type)) {
    if (!Array.isArray(element.points) || element.points.length > 12000 || element.points.some((point: unknown) => !Array.isArray(point) || point.length !== 2 || point.some(value => typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 100000))) throw new BadRequestException('Invalid stroke points.');
  }
  if (element.pressures !== undefined && (!Array.isArray(element.pressures) || element.pressures.length > 12000 || element.pressures.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1))) throw new BadRequestException('Invalid pen pressure.');
  if (element.type === 'text' && (typeof element.fontSize !== 'number' || element.fontSize < 1 || element.fontSize > 1000)) throw new BadRequestException('Invalid text size.');
  // No URL navigation, embedded HTML, external media, or client-controlled author.
  element.link = null;
  element.customData = typeof element.customData?.equation === 'string' ? { equation: element.customData.equation.slice(0, 2000) } : undefined;
  if (element.type === 'image' && (typeof element.fileId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(element.fileId))) throw new BadRequestException('Invalid image.');
  if (element.type === 'text' && (typeof element.text !== 'string' || element.text.length > 10000)) throw new BadRequestException('Text is too long.');
  return element;
}

// Every command is applied under the meeting row lock. Object revisions give
// conflict detection without losing another user's edits; commands have UUIDs.
export function applyCommand(state: CollaborationState, command: Record<string, unknown>, actor: string, name: string, host: boolean, revision: number) {
  const kind = command.kind;
  const hostOnly = ['spotlight','page-add','page-rename','page-duplicate','page-delete','page-order','page-clear','background','permission','present','request-unmute'];
  if (hostOnly.includes(String(kind)) && !host) throw new ForbiddenException('Only the host can change this setting.');
  if (kind === 'spotlight') {
    if (command.target !== null && (typeof command.target !== 'string' || !command.target.trim() || command.target.length > 256)) throw new BadRequestException('Choose a valid participant.');
    state.spotlightTarget = command.target as string | null;
    if (state.spotlightTarget) state.stage = 'video';
  } else if (kind === 'elements') {
    if (!canDraw(state, actor, host)) throw new ForbiddenException('Drawing permission has been revoked.');
    const page = state.pages.find(page => page.id === command.pageId);
    if (!page) throw new ConflictException('This page was deleted.');
    if (!Array.isArray(command.changes) || command.changes.length > 500) throw new BadRequestException('Too many drawing changes.');
    const seen = new Set<string>();
    for (const change of command.changes) {
      if (!change || typeof change !== 'object' || !Number.isInteger(change.expected) || change.expected < 0) throw new BadRequestException('Invalid object revision.');
      const element = cleanElement(change.element);
      if (seen.has(element.id)) throw new BadRequestException('Duplicate object in one update.');
      seen.add(element.id);
      const index = page.elements.findIndex(item => item.id === element.id);
      const previous = page.elements[index];
      if ((previous?.revision ?? 0) !== change.expected) throw new ConflictException('Another person changed this object. Reload the latest board before editing it.');
      const next = { ...element, revision } as BoardElement;
      if (index < 0) page.elements.push(next); else page.elements[index] = next;
    }
    if (page.elements.length > 2000) throw new BadRequestException('This page is full. Start another page.');
  } else if (kind === 'page-add' || kind === 'page-duplicate') {
    if (state.pages.length >= 20) throw new BadRequestException('A board can have up to 20 pages.');
    const source = kind === 'page-duplicate' ? state.pages.find(page => page.id === command.pageId) : undefined;
    if (kind === 'page-duplicate' && !source) throw new BadRequestException('Page not found.');
    const page = { id: randomUUID(), title: shortText(command.title, 80), background: source?.background ?? 'plain', elements: source ? structuredClone(source.elements) : [] } as BoardPage;
    state.pages.push(page); state.teacherPage = page.id;
  } else if (kind === 'page-order') {
    if (!Array.isArray(command.ids) || command.ids.length !== state.pages.length || new Set(command.ids).size !== state.pages.length || command.ids.some(id => !state.pages.some(page => page.id === id))) throw new BadRequestException('Invalid page order.');
    state.pages = command.ids.map(id => state.pages.find(page => page.id === id)!);
  } else if (['page-rename','page-delete','page-clear','background'].includes(String(kind))) {
    const page = state.pages.find(page => page.id === command.pageId);
    if (!page) throw new BadRequestException('Page not found.');
    if (kind === 'page-rename') page.title = shortText(command.title, 80);
    if (kind === 'background') {
      if (!['plain','ruled','grid'].includes(String(command.value))) throw new BadRequestException('Invalid background.');
      page.background = command.value as BoardPage['background'];
    }
    if (kind === 'page-clear') page.elements = page.elements.map(element => ({ ...element, isDeleted: true, revision }));
    if (kind === 'page-delete') {
      if (state.pages.length === 1) throw new BadRequestException('Keep at least one page.');
      state.pages = state.pages.filter(item => item.id !== page.id);
      if (state.teacherPage === page.id) state.teacherPage = state.pages[0].id;
    }
  } else if (kind === 'permission') {
    if (typeof command.locked === 'boolean') state.locked = command.locked;
    if (typeof command.everyone === 'boolean') { state.everyone = command.everyone; state.editors = []; state.revoked = []; }
    if (typeof command.target === 'string' && typeof command.allowed === 'boolean') {
      state.editors = state.editors.filter(id => id !== command.target);
      state.revoked = (state.revoked || []).filter(id => id !== command.target);
      if (command.allowed) state.editors.push(command.target);
      else state.revoked.push(command.target);
    }
  } else if (kind === 'present') {
    if (!['video','screen','board'].includes(String(command.stage))) throw new BadRequestException('Invalid presentation.');
    if (command.pageId && !state.pages.some(page => page.id === command.pageId)) throw new BadRequestException('Page not found.');
    state.stage = command.stage as CollaborationState['stage'];
    if (typeof command.pageId === 'string') state.teacherPage = command.pageId;
  } else if (kind === 'chat') {
    state.messages.push({ id: String(command.id), senderId: actor, sender: name, text: shortText(command.text, 2000), at: new Date().toISOString() });
    state.messages = state.messages.slice(-200);
  } else if (kind === 'hand') {
    if (typeof command.raised !== 'boolean') throw new BadRequestException('Invalid hand state.');
    state.hands[actor] = command.raised;
  } else if (kind === 'reaction') {
    if (!['applause','agree','love','celebrate'].includes(String(command.value))) throw new BadRequestException('Invalid reaction.');
    state.reactions[actor] = { value: String(command.value), until: Date.now() + 5000 };
  } else if (kind === 'request-unmute') {
    state.unmuteRequests[shortText(command.target, 128)] = String(command.id);
  } else throw new BadRequestException('Unknown meeting command.');
}

export type Kind = 'todo' | 'note' | 'ask';
export interface Waiting { name: string; since: string; until: string | null; heardLineId: string | null }
export interface Line {
  id: string; taskId: string; kind: Kind; text: string; createdAt: string; editedAt: string | null;
  checkedAt: string | null; answer: string | null; answeredAt: string | null;
}
export interface Task {
  id: string; title: string; status: 'active' | 'done'; position: number; touchedAt: string; stopLineId: string | null;
  waiting: Waiting[]; createdAt: string; doneAt: string | null; deletedAt: string | null; lines: Line[];
}
export type Action =
  | { type: 'create'; title: string }
  | { type: 'rename'; taskId: string; title: string }
  | { type: 'addLine'; taskId: string; text: string }
  | { type: 'editLine'; lineId: string; text: string }
  | { type: 'changeKind'; lineId: string; kind: Kind }
  | { type: 'check'; lineId: string; checked: boolean }
  | { type: 'abandonLine' | 'restoreLine'; lineId: string }
  | { type: 'answer'; lineId: string; answer: string }
  | { type: 'deleteLine'; lineId: string }
  | { type: 'moveLine'; lineId: string; targetId: string }
  | { type: 'stop'; taskId: string; lineId: string | null }
  | { type: 'addWaiting' | 'endWaiting'; taskId: string; name: string }
  | { type: 'reply'; taskId: string; name: string; text: string }
  | { type: 'reorder'; ids: string[]; draggedId: string }
  | { type: 'complete' | 'abandonTask' | 'restore' | 'delete'; taskId: string }
  | { type: 'undo'; token: string };
export interface Mutation { tasks: Task[]; taskId: string | null; lineId: string | null; token: string | null }
export type Target = { id: string } | { new_title: string };
export interface Recognition { task: Target; lines: { kind: Kind; text: string }[]; waiting: string[] }
export interface Capture { token: string; result: Recognition }
export interface SearchHit { taskId: string; lineId: string | null; title: string; status: string; doneAt: string | null; text: string; at: string }
export type Filter = 'all' | 'task' | 'note' | 'answer';
export type Mutate = (action: Action) => Promise<Mutation | null>;

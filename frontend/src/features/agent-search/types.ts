import type { ModelProfile } from '../../components/model-config/types';

export interface Config { version: number; modelProfile: ModelProfile | null; searchApiKey: string }
export interface Official { entity: string; aliases: string[]; domain: string; evidenceUrl: string; manual: boolean }
export interface Source { id: number; title: string; url: string; date: string | null; official: boolean; excerpt: string }
export interface Query { query: string; count: number | null; error: string | null }
export interface ReadAttempt { method: string; url: string; finalUrl: string | null; statusCode: number | null; elapsedMs: number; error: string | null }
export interface PageRecord {
  url: string; title: string; queries: string[]; status: string; purpose: string; official: boolean; excerpt: string; sourceId: number | null;
  readMethod?: string | null; finalUrl?: string | null; readAttempts?: ReadAttempt[];
}
export interface Stage { name: string; elapsedMs: number }
export interface DiagnosticAttempt { elapsedMs: number; result: string; parseError: string | null; responseText: string | null }
export interface Diagnostic { stage: string; attempts: DiagnosticAttempt[] }
export interface Trace {
  startedAt: string | null; requestId: string | null; model: string | null; protocol: string | null;
  reason?: string | null; diagnostics: Diagnostic[]; search: boolean | null; entity: string | null; queries: Query[];
  pages: PageRecord[]; stages: Stage[]; official: string; historyCount: number;
}
export type Status = 'running' | 'done' | 'stopped' | 'error';
export type RunEvent = { type: 'progress'; stage: string } | { type: 'sources'; sources: Source[] } | { type: 'trace'; trace: Trace }
  | { type: 'delta'; text: string } | { type: 'done' | 'stopped' } | { type: 'error'; message: string };
export interface Message {
  id: string; parentId: string; children: string[]; activeChild: string | null; role: 'user' | 'assistant'; text: string; deleted: boolean;
  status: Status; error: string; stage: string; requestId?: string; model?: string; protocol?: string;
  historyCount?: number; sources: Source[]; trace: Trace | null; startedAt: number; elapsedMs: number;
}
export interface Conversation { nodes: Record<string, Message>; roots: string[]; activeRoot: string | null }

import { Channel, invoke } from '@tauri-apps/api/core';

export type Mode = 'chatCompletions' | 'responses' | 'messages';
export const modes: { value: Mode; label: string }[] = [
  { value: 'chatCompletions', label: 'ChatCompletions' },
  { value: 'responses', label: 'Responses' },
  { value: 'messages', label: 'Messages' },
];
export interface ModelConfig {
  id: string; name: string; baseUrl: string; apiKey: string; model: string; mode: Mode; selected: boolean;
}
export interface Config { version: number; models: ModelConfig[] }
export type RunEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; firstTokenMs: number | null; totalMs: number }
  | { type: 'error'; message: string }
  | { type: 'stopped'; firstTokenMs: number | null; totalMs: number };

export const loadConfig = () => invoke<Config>('pd_load');
export const saveConfig = (config: Config) => invoke<Config>('pd_save', { config });
export function runPrompt(request: { modelId: string; system: string; user: string }, onEvent: (event: RunEvent) => void) {
  const channel = new Channel<RunEvent>();
  channel.onmessage = onEvent;
  return invoke<string>('pd_run', { request, channel });
}
export const stopPrompt = (runId: string) => invoke('pd_stop', { runId });

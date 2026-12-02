import { Channel, invoke } from '@tauri-apps/api/core';
import { createConfigStore } from '../../components/settings/config-store';

import type { ModelProfile } from '../../components/model-config/types';
export { modes } from '../../components/model-config/types';
export type { Mode } from '../../components/model-config/types';
export interface ModelConfig extends ModelProfile { id: string; name: string; selected: boolean }
export interface Config { version: number; models: ModelConfig[] }
export type RunEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; firstTokenMs: number | null; totalMs: number }
  | { type: 'error'; message: string }
  | { type: 'stopped'; firstTokenMs: number | null; totalMs: number };

export const configStore = createConfigStore(() => invoke<Config>('pd_load'), (config: Config) => invoke<Config>('pd_save', { config }));
export const loadConfig = configStore.load;
export const saveConfig = configStore.save;
export function runPrompt(request: { modelId: string; system: string; user: string }, onEvent: (event: RunEvent) => void) {
  const channel = new Channel<RunEvent>();
  channel.onmessage = onEvent;
  return invoke<string>('pd_run', { request, channel });
}
export const stopPrompt = (runId: string) => invoke('pd_stop', { runId });

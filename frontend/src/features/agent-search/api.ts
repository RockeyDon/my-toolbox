import { Channel, invoke } from '@tauri-apps/api/core';
import { createConfigStore } from '../../components/settings/config-store';
import type { Config, Official, RunEvent } from './types';

export const configStore = createConfigStore(() => invoke<Config>('search_load_config'), (config: Config) => invoke<Config>('search_save_config', { config }));
export const loadConfig = configStore.load;
export const saveConfig = configStore.save;
export const listOfficial = () => invoke<Official[]>('search_list_official');
export const saveOfficial = (item: Official) => invoke('search_save_official', { item });
export const deleteOfficial = (item: Official) => invoke('search_delete_official', { entity: item.entity, domain: item.domain });
export const listBlacklist = () => invoke<string[]>('search_list_blacklist');
export const saveBlacklist = (domain: string) => invoke('search_save_blacklist', { domain });
export const deleteBlacklist = (domain: string) => invoke('search_delete_blacklist', { domain });
export const stop = (requestId: string) => invoke('search_stop', { requestId });
export const openUrl = (url: string) => invoke('search_open_url', { url });
export const exportFile = (markdown: string) => invoke('search_export_markdown', { markdown });
export function run(request: { requestId: string; text: string; history: { role: string; content: string }[] }, onEvent: (event: RunEvent) => void) {
  const channel = new Channel<RunEvent>(); channel.onmessage = onEvent;
  return invoke('search_run', { request, channel });
}

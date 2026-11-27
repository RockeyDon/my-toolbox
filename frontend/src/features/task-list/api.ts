import { invoke } from '@tauri-apps/api/core';
import type { ModelProfile } from '../../components/model-config/types';
import type { Action, Capture, Filter, Mutation, SearchHit, Target, Task } from './types';
export interface Config { version: number; modelProfile: ModelProfile | null }
export const load = () => invoke<Task[]>('tl_load');
export const mutate = (action: Action) => invoke<Mutation>('tl_mutate', { action });
export const loadConfig = () => invoke<Config>('tl_load_config');
export const saveConfig = (config: Config) => invoke<Config>('tl_save_config', { config });
export const recognizeLine = (lineId: string) => invoke<Mutation | null>('tl_recognize_line', { lineId });
export const recognizeCapture = (text: string) => invoke<Capture>('tl_recognize_capture', { text });
export const confirmCapture = (token: string, target: Target) => invoke<Mutation>('tl_confirm_capture', { token, target });
export const cancelCapture = (token: string) => invoke<void>('tl_cancel_capture', { token });
export const search = (query: string, filter: Filter) => invoke<SearchHit[]>('tl_search', { query, filter });

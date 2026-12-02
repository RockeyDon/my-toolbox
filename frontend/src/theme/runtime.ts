import { useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { createThemeStore, type ThemeConfig } from './store';

export const themeStore = createThemeStore({
  load: () => isTauri() ? invoke<ThemeConfig>('theme_load') : Promise.resolve({ version: 1, mode: 'light' }),
  save: (config) => isTauri() ? invoke<ThemeConfig>('theme_save', { config }) : Promise.resolve(config),
  media: matchMedia('(prefers-color-scheme: dark)'),
  apply: (theme) => { document.documentElement.dataset.theme = theme; },
});
export function useTheme() { return useSyncExternalStore(themeStore.subscribe, themeStore.getSnapshot); }

import { useLayoutEffect } from 'react';
import type { SettingsContentProps, SettingsSection } from './types';

export function useSettingsSection(onChange: SettingsContentProps['onChange'], section: SettingsSection | null) {
  useLayoutEffect(() => { onChange(section); });
  useLayoutEffect(() => () => onChange(null), [onChange]);
}

export interface SettingsSection {
  dirty: boolean;
  prepare: () => () => Promise<void>;
}
export interface SettingsContentProps {
  disabled: boolean;
  onChange: (section: SettingsSection | null) => void;
}

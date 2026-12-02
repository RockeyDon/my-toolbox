import { useConfigStore } from '../../components/settings/config-store';
import type { SettingsContentProps } from '../../components/settings/types';
import { configStore } from './api';
import { ModelDialog } from './ModelDialog';

export function Settings(props: SettingsContentProps) {
  const { config, error } = useConfigStore(configStore);
  if (!config) return <div>{error ? <><p role="alert" className="error-message">{error}</p>
    <button className="button" onClick={() => void configStore.load().catch(() => undefined)}>重试</button></> : <p role="status">加载中…</p>}</div>;
  return <ModelDialog {...props} config={config} onSave={configStore.save} />;
}

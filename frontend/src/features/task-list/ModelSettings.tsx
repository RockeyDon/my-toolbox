import { useEffect, useState } from 'react';
import { ModelFields } from '../../components/model-config/ModelFields';
import { emptyProfile, type ModelProfile } from '../../components/model-config/types';
import { validateModelProfile } from '../../components/model-config/validate';
import type { SettingsContentProps } from '../../components/settings/types';
import { useSettingsSection } from '../../components/settings/useSettingsSection';
import * as api from './api';

export function ModelSettings({ disabled, onChange }: SettingsContentProps) {
  const [model, setModel] = useState<ModelProfile>(emptyProfile);
  const [saved, setSaved] = useState<api.Config | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void api.loadConfig().then((config) => {
      if (current) { setModel(config.modelProfile ?? emptyProfile()); setSaved(config); setLoading(false); }
    }).catch((failure: unknown) => { if (current) { setError(String(failure)); setLoading(false); } });
    return () => { current = false; };
  }, [attempt]);
  useSettingsSection(onChange, saved ? {
    dirty: JSON.stringify(model) !== JSON.stringify(saved.modelProfile ?? emptyProfile()),
    prepare: () => {
      validateModelProfile(model);
      return async () => { const result = await api.saveConfig({ ...saved, modelProfile: model }); setSaved(result); setModel(result.modelProfile ?? emptyProfile()); };
    },
  } : null);
  return <div className="settings-content"><div className="settings-scroll"><div className="tl-model-fields">
    <ModelFields value={model} disabled={disabled || !saved} onChange={(patch) => setModel((current) => ({ ...current, ...patch }))} />
  </div>{loading && <p role="status">加载中…</p>}{error && <p role="alert" className="error-message">{error}</p>}
    {!saved && !loading && <button type="button" className="button" onClick={() => { setLoading(true); setError(''); setAttempt(attempt + 1); }}>重试</button>}
  </div></div>;
}

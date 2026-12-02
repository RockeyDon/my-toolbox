import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { useImeGuard } from '../../components/useImeGuard';
import { useState } from 'react';
import type { SettingsContentProps } from '../../components/settings/types';
import { useSettingsSection } from '../../components/settings/useSettingsSection';
import { ModelFields } from '../../components/model-config/ModelFields';
import { validateModelProfile } from '../../components/model-config/validate';
import { modes, type Config, type ModelConfig } from './api';

const blank = (): ModelConfig => ({ id: crypto.randomUUID(), name: '', baseUrl: '', apiKey: '', model: '', mode: 'chatCompletions', selected: false });

export function ModelDialog({ config, onSave, disabled, onChange }: SettingsContentProps & {
  config: Config; onSave: (config: Config) => Promise<Config>;
}) {
  const [models, setModels] = useState(config.models);
  const ime = useImeGuard();
  const [saved, setSaved] = useState(config.models);
  const [editing, setEditing] = useState<ModelConfig | null>(() => config.models.length ? null : blank());
  const [baseline, setBaseline] = useState(() => JSON.stringify(editing));
  const [error, setError] = useState('');
  const editingDirty = !!editing && JSON.stringify(editing) !== baseline;
  const apply = (model: ModelConfig) => {
    if (!model.name.trim()) throw new Error('模型名称不可为空');
    validateModelProfile(model);
    return models.some((item) => item.id === model.id) ? models.map((item) => item.id === model.id ? model : item)
      : [...models, { ...model, selected: models.length === 0 }];
  };
  useSettingsSection(onChange, {
    dirty: editingDirty || JSON.stringify(models) !== JSON.stringify(saved),
    prepare: () => {
      const next = editingDirty && editing ? apply(editing) : models;
      for (const model of next) { if (!model.name.trim()) throw new Error('模型名称不可为空'); validateModelProfile(model); }
      return async () => {
        const result = await onSave({ ...config, models: next });
        setModels(result.models); setSaved(result.models); setEditing(null); setError('');
      };
    },
  });
  const finishEditing = () => {
    if (!editing) return;
    try { setModels(apply(editing)); setEditing(null); setError(''); } catch (failure) { setError(String(failure)); }
  };
  const edit = (model: ModelConfig) => { setError(''); setBaseline(JSON.stringify(model)); setEditing(model); };
  const remove = (id: string) => setModels((current) => {
    const remaining = current.filter((model) => model.id !== id);
    return current.find((model) => model.id === id)?.selected ? remaining.map((model, index) => ({ ...model, selected: index === 0 })) : remaining;
  });
  const update = (patch: Partial<ModelConfig>) => setEditing((current) => current && { ...current, ...patch });
  return <div className="settings-content">
    {editing ? <form {...ime.formProps} onSubmit={(event) => { event.preventDefault(); finishEditing(); }}>
      <div className="settings-scroll"><h4>{models.some((model) => model.id === editing.id) ? '编辑模型' : '添加模型'}</h4>
        <div className="pd-fields">
          <label className="wide">名称<input autoFocus value={editing.name} placeholder="如 GPT-4.1" disabled={disabled}
            onChange={(event) => update({ name: event.target.value })} /></label>
          <ModelFields value={editing} disabled={disabled} onChange={update} />
        </div>{error && <p className="error-message" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="button" disabled={disabled}>完成编辑</button></div>
      </div>
    </form> : <div className="settings-scroll">
      <div className="pd-model-list" role="radiogroup" aria-label="选择模型">
        {models.map((model) => <div key={model.id} className={`pd-model-row ${model.selected ? 'selected' : ''}`}>
          <label className="pd-model-choice">
            <input type="radio" className="pd-radio" name="pd-model" checked={model.selected} disabled={disabled}
              onChange={() => setModels((current) => current.map((item) => ({ ...item, selected: item.id === model.id })))} />
            <span><strong>{model.name}</strong><small>{modes.find((mode) => mode.value === model.mode)?.label} · {model.model}</small></span>
          </label>
          <IconButton icon="edit" compact disabled={disabled} label={`编辑 ${model.name}`} title="编辑" onClick={() => edit(model)} />
          <IconButton icon="trash" compact danger disabled={disabled} label={`删除 ${model.name}`} title="删除" onClick={() => remove(model.id)} />
        </div>)}
      </div>
      <div className="dialog-actions"><button className="button pd-add" type="button" disabled={disabled} onClick={() => edit(blank())}>
        <Icon name="plus" />添加模型</button></div>
    </div>}
  </div>;
}

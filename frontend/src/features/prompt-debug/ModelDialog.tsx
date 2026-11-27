import { useState } from 'react';
import { Modal } from '../../components/Modal';
import { ModelFields } from '../../components/model-config/ModelFields';
import { modes, type Config, type ModelConfig } from './api';

const blank = (): ModelConfig => ({ id: crypto.randomUUID(), name: '', baseUrl: '', apiKey: '', model: '', mode: 'chatCompletions', selected: false });

export function ModelDialog({ config, onSave, onClose }: {
  config: Config; onSave: (config: Config) => Promise<void>; onClose: () => void;
}) {
  const [editing, setEditing] = useState<ModelConfig | null>(config.models.length ? null : blank());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const persist = async (models: ModelConfig[]) => {
    setSaving(true); setError('');
    try { await onSave({ ...config, models }); return true; }
    catch (failure) { setError(String(failure)); return false; }
    finally { setSaving(false); }
  };
  const select = (id: string) => void persist(config.models.map((model) => ({ ...model, selected: model.id === id })));
  const remove = async (id: string) => {
    const removed = config.models.find((model) => model.id === id);
    let models = config.models.filter((model) => model.id !== id);
    if (removed?.selected && models.length) models = models.map((model, index) => ({ ...model, selected: index === 0 }));
    await persist(models);
  };
  const submit = async (model: ModelConfig) => {
    if (!model.name.trim() || !model.baseUrl.trim() || !model.apiKey.trim() || !model.model.trim()) { setError('所有字段均为必填'); return; }
    const exists = config.models.some((item) => item.id === model.id);
    const models = exists ? config.models.map((item) => item.id === model.id ? model : item)
      : [...config.models, { ...model, selected: config.models.length === 0 }];
    if (await persist(models)) { setEditing(null); }
  };
  const back = () => { setError(''); if (config.models.length) setEditing(null); else onClose(); };
  const update = (patch: Partial<ModelConfig>) => setEditing((current) => current && { ...current, ...patch });
  const isNew = editing && !config.models.some((model) => model.id === editing.id);
  const title = editing ? `配置模型 · ${isNew ? '添加模型' : '编辑模型'}` : '配置模型';

  return <Modal title={title} className="pd-dialog" onCancel={() => { if (saving) return; if (editing && config.models.length) back(); else onClose(); }}>
    {editing ? <form onSubmit={(event) => { event.preventDefault(); void submit(editing); }}>
      <div className="pd-fields">
        <label className="wide">名称<input autoFocus value={editing.name} placeholder="如 GPT-4.1" disabled={saving}
          onChange={(event) => update({ name: event.target.value })} /></label>
        <ModelFields value={editing} disabled={saving} onChange={update} />
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="button" type="button" disabled={saving} onClick={back}>取消</button>
        <button className="button primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
      </div>
    </form> : <>
      <div className="pd-model-list" role="radiogroup" aria-label="选择模型">
        {config.models.map((model) => <div key={model.id} className={`pd-model-row ${model.selected ? 'selected' : ''}`}>
          <label className="pd-model-choice">
            <input type="radio" className="pd-radio" name="pd-model" checked={model.selected} disabled={saving} onChange={() => select(model.id)} />
            <span><strong>{model.name}</strong><small>{modes.find((mode) => mode.value === model.mode)?.label} · {model.model}</small></span>
          </label>
          <button type="button" className="pd-icon-button" disabled={saving} aria-label={`编辑 ${model.name}`} title="编辑"
            onClick={() => { setError(''); setEditing(model); }}><Pencil /></button>
          <button type="button" className="pd-icon-button danger" disabled={saving} aria-label={`删除 ${model.name}`} title="删除"
            onClick={() => void remove(model.id)}><Trash /></button>
        </div>)}
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="button pd-add" type="button" disabled={saving} onClick={() => { setError(''); setEditing(blank()); }}><Plus />添加模型</button>
        <button className="button primary" type="button" disabled={saving} onClick={onClose}>完成</button>
      </div>
    </>}
  </Modal>;
}

const icon = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
function Pencil() {
  return <svg {...icon} aria-hidden="true"><path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z" /></svg>;
}
function Trash() {
  return <svg {...icon} aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></svg>;
}
function Plus() {
  return <svg {...icon} width={13} height={13} strokeWidth={2.4} aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}

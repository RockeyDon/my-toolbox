import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { ModelFields } from '../../components/model-config/ModelFields';
import { emptyProfile, type ModelProfile } from '../../components/model-config/types';
import * as api from './api';
export function ModelSettings({ onClose }: { onClose: () => void }) {
  const [model, setModel] = useState<ModelProfile>(emptyProfile); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { let current = true; void api.loadConfig().then((config) => {
    if (current) { setModel(config.modelProfile ?? emptyProfile()); setLoading(false); }
  }).catch((e: unknown) => { if (current) setError(String(e)); }); return () => { current = false; }; }, []);
  const save = async () => { setBusy(true); setError(''); try { await api.saveConfig({ version: 1, modelProfile: model }); onClose(); }
    catch (e) { setError(String(e)); } finally { setBusy(false); } };
  return <Modal title="任务清单 · 模型设置" onCancel={() => { if (!busy) onClose(); }} className="tl-dialog">
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}><div className="tl-model-fields">
      <ModelFields value={model} disabled={busy || loading} onChange={(patch) => setModel((current) => ({ ...current, ...patch }))} />
    </div>{error && <p role="alert" className="error-message">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button" onClick={onClose} disabled={busy}>取消</button>
        <button className="button primary" disabled={loading || busy}>{busy ? '保存中…' : '保存'}</button></div>
    </form>
  </Modal>;
}

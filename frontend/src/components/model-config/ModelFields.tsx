import { useState } from 'react';
import { Select } from '../Select';
import { IconButton } from '../IconButton';
import { modes, type ModelProfile } from './types';
import './model-config.css';

export function ModelFields({ value, onChange, disabled }: {
  value: ModelProfile; onChange: (patch: Partial<ModelProfile>) => void; disabled?: boolean;
}) {
  const [reveal, setReveal] = useState(false);
  return <>
    <label className="wide">BASE_URL<input value={value.baseUrl} placeholder="https://api.example.com/v1" disabled={disabled} spellCheck={false}
      onChange={(event) => onChange({ baseUrl: event.target.value })} /></label>
    <label className="wide">API Key<div className="model-secret">
      <input aria-label="API Key" type={reveal ? 'text' : 'password'} value={value.apiKey} placeholder="sk-…" disabled={disabled} spellCheck={false} autoComplete="off"
        onChange={(event) => onChange({ apiKey: event.target.value })} />
      <IconButton icon={reveal ? 'eyeOff' : 'eye'} label={reveal ? '隐藏 API Key' : '显示 API Key'} aria-pressed={reveal}
        disabled={disabled} onClick={() => setReveal(!reveal)} />
    </div></label>
    <label>Model<input value={value.model} placeholder="模型名称" disabled={disabled} spellCheck={false}
      onChange={(event) => onChange({ model: event.target.value })} /></label>
    <div className="select-field"><span>模式</span>
      <Select label="模式" value={value.mode} options={modes} disabled={disabled} onChange={(mode) => onChange({ mode })} /></div>
  </>;
}

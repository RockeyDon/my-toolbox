import { useCallback, useEffect, useRef, useState } from 'react';
import { loadConfig, runPrompt, saveConfig, stopPrompt, type Config, type RunEvent } from './api';
import { ModelDialog } from './ModelDialog';
import { emptyTypewriter, enqueue, flush, formatSeconds, step, type Typewriter } from './typewriter';
import './prompt-debug.css';

type Timing = { firstTokenMs: number | null; totalMs: number; stopped: boolean };

export function PromptDebug() {
  const [config, setConfig] = useState<Config>({ version: 1, models: [] });
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState(false);
  const [system, setSystem] = useState('');
  const [user, setUser] = useState('');
  const [shown, setShown] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [timing, setTiming] = useState<Timing | null>(null);
  const writer = useRef<Typewriter>(emptyTypewriter());
  const frame = useRef<number | null>(null);
  const runId = useRef<string | null>(null);
  const output = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => { loadConfig().then(setConfig, (failure) => setLoadError(String(failure))); }, []);
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);
  useEffect(() => {
    const element = output.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [shown]);

  const schedule = useCallback(() => {
    function loop() {
      writer.current = step(writer.current);
      setShown(writer.current.shown);
      frame.current = writer.current.pending ? requestAnimationFrame(loop) : null;
    }
    if (frame.current === null) frame.current = requestAnimationFrame(loop);
  }, []);
  const finish = useCallback(() => {
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; }
    writer.current = flush(writer.current);
    setShown(writer.current.shown);
    runId.current = null;
    setRunning(false);
  }, []);
  const onEvent = useCallback((event: RunEvent) => {
    if (event.type === 'delta') {
      writer.current = enqueue(writer.current, event.text);
      schedule();
      return;
    }
    if (event.type === 'error') setError(event.message);
    else setTiming({ firstTokenMs: event.firstTokenMs, totalMs: event.totalMs, stopped: event.type === 'stopped' });
    finish();
  }, [finish, schedule]);

  const selected = config.models.find((model) => model.selected);
  const save = async (next: Config) => setConfig(await saveConfig(next));
  const run = async () => {
    if (!selected) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    writer.current = emptyTypewriter();
    following.current = true;
    setShown(''); setError(''); setTiming(null); setRunning(true);
    try { runId.current = await runPrompt({ modelId: selected.id, system, user }, onEvent); }
    catch (failure) { setError(String(failure)); setRunning(false); }
  };
  const stop = () => { if (runId.current) void stopPrompt(runId.current); };

  return <main className="workspace prompt-debug">
    <div className="pd-toolbar">
      <button className="button pd-square" type="button" disabled={running} aria-label="配置模型"
        title={selected ? `配置模型（当前：${selected.name}）` : '配置模型'} onClick={() => setDialog(true)}><Gear /></button>
      {running ? <button className="button primary" type="button" onClick={stop}><span aria-hidden="true">■</span> 停止</button>
        : <button className="button primary" type="button" disabled={!selected || !user.trim()} onClick={() => void run()}
          title={!selected ? '请先配置模型' : !user.trim() ? 'USER 不可为空' : undefined}><span aria-hidden="true">▶</span> 运行</button>}
    </div>
    {loadError && <p className="error-message" role="alert">{loadError}</p>}
    <section className="pd-box pd-system">
      <header><span>SYSTEM</span><CopyButton text={system} /></header>
      <textarea aria-label="SYSTEM" placeholder="系统提示词（选填）" value={system} spellCheck={false}
        onChange={(event) => setSystem(event.target.value)} />
    </section>
    <section className="pd-box pd-user">
      <header><span>USER <em aria-hidden="true">*</em></span><CopyButton text={user} /></header>
      <textarea aria-label="USER" placeholder="用户提示词（必填）" value={user} spellCheck={false}
        onChange={(event) => setUser(event.target.value)} />
    </section>
    <section className="pd-box pd-assistant">
      <header><span>ASSISTANT{running && <i className="pd-live" aria-label="生成中" />}
        {timing && <span className="pd-timing" aria-label="耗时">
          {timing.stopped && <b className="pd-stopped">已停止</b>}
          {timing.firstTokenMs !== null && <><span className="pd-metric" title="首字时间"><Bolt />{formatSeconds(timing.firstTokenMs)}</span>
            <span className="pd-arrow" aria-hidden="true">→</span></>}
          <span className="pd-metric" title="完整时间"><Sigma />{formatSeconds(timing.totalMs)}</span>
        </span>}</span><CopyButton text={shown} /></header>
      <div className="pd-output" ref={output} role="log" aria-label="ASSISTANT" tabIndex={0}
        onScroll={(event) => { const element = event.currentTarget; following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 8; }}>
        {shown}{error && <p className="pd-error" role="alert">{error}</p>}
      </div>
    </section>
    {dialog && <ModelDialog config={config} onSave={save} onClose={() => setDialog(false)} />}
  </main>;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="pd-copy" disabled={!text}
    onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></svg>{copied ? '已复制' : 'Copy'}
  </button>;
}
const gearPath = Array.from({ length: 8 }, (_, index) => {
  const angle = (index * Math.PI) / 4;
  const point = (offset: number, radius: number) => `${(12 + radius * Math.cos(angle + offset)).toFixed(2)} ${(12 + radius * Math.sin(angle + offset)).toFixed(2)}`;
  return `${index ? 'L' : 'M'}${point(-0.2, 10)} L${point(0.2, 10)} L${point(0.36, 7.4)} L${point(Math.PI / 4 - 0.36, 7.4)}`;
}).join(' ') + ' Z';
function Gear() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d={gearPath} /><circle cx="12" cy="12" r="3" /></svg>;
}
function Bolt() {
  return <svg className="pd-glyph" width="9" height="11" viewBox="4 2 15 20" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>;
}
function Sigma() {
  return <svg className="pd-glyph" width="8" height="10" viewBox="0 0 8 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true"><path d="M7 1.2H1l3 3.8-3 3.8h6" /></svg>;
}

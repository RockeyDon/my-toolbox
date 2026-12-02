import { IconButton } from '../../components/IconButton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { configStore, runPrompt, stopPrompt, type RunEvent } from './api';
import { useConfigStore } from '../../components/settings/config-store';
import { emptyTypewriter, enqueue, flush, formatSeconds, step, type Typewriter } from './typewriter';
import './prompt-debug.css';

type Timing = { firstTokenMs: number | null; totalMs: number; stopped: boolean };

export function PromptDebug() {
  const { config, error: loadError } = useConfigStore(configStore);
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

  const selected = config?.models.find((model) => model.selected);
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
      <span className="pd-current-model">{selected ? `当前模型：${selected.name}` : '尚未配置模型'}</span>
      {running ? <IconButton icon="stop" primary label="停止" onClick={stop} />
        : <IconButton icon="play" primary label="运行" disabled={!selected || !user.trim()} onClick={() => void run()}
          title={!selected ? '请先配置模型' : !user.trim() ? 'USER 不可为空' : undefined} />}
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
  </main>;
}

function CopyButton({ text }: { text: string }) {
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const copied = copiedText === text;
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return <span className="pd-copy-control"><IconButton icon={copied ? 'check' : 'copy'} compact className="pd-copy" label="复制" title={copied ? '已复制' : '复制'} disabled={!text}
    onClick={() => void navigator.clipboard.writeText(text).then(() => {
      setCopiedText(text); setError(''); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setCopiedText(null), 1200);
    }).catch(() => setError('复制失败'))} />
    <span className="sr-only" role="status">{error || (copied ? '已复制' : '')}</span></span>;
}
function Bolt() {
  return <svg className="pd-glyph" width="9" height="11" viewBox="4 2 15 20" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>;
}
function Sigma() {
  return <svg className="pd-glyph" width="8" height="10" viewBox="0 0 8 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true"><path d="M7 1.2H1l3 3.8-3 3.8h6" /></svg>;
}

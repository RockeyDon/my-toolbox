import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import type { Configuration, Shell } from './types';

export function ShellSelector({ configuration, busy, scanning, onSelect, onScan, onEdit, onRemove }: {
  configuration: Configuration; busy: boolean; scanning: boolean;
  onSelect: (id: string) => void; onScan: () => void; onEdit: (shell?: Shell) => void; onRemove: (shell: Shell) => void;
}) {
  const { config, defaultShell, defaultError, unavailableIds } = configuration;
  const all = [...config.shells.discovered, ...config.shells.manual];
  const selected = all.find((shell) => shell.id === config.shells.selectedId);
  const defaultSelected = config.shells.selectedId === 'system-default';
  const unavailable = defaultSelected ? !!defaultError : unavailableIds.includes(config.shells.selectedId);
  const label = defaultSelected ? `系统默认 · ${defaultShell?.name ?? '不可用'}` : `${selected?.name ?? '不可用'}${unavailable ? ' · 不可用' : ''}`;
  const close = (element: HTMLElement) => element.closest('details')?.removeAttribute('open');
  return <details className="shell-selector" role="group" aria-label="选择执行 Shell"><summary className="button"
    title={unavailable ? defaultError ?? selected?.path : `${label}\n${defaultSelected ? defaultShell?.path ?? '' : selected?.path ?? ''}`}>
    <span className="shell-trigger-caption">Shell</span><span className="shell-trigger-label">{label}</span><Icon name="chevronDown" size={12} /></summary>
    <div className="qc-popover shell-options">
      <div className={`shell-option${defaultSelected ? ' selected' : ''}`}>
        <button className="shell-choice" title={defaultError ?? defaultShell?.path} aria-pressed={defaultSelected} disabled={busy}
          onClick={(event) => { close(event.currentTarget); onSelect('system-default'); }}>
          <span className="shell-check">{defaultSelected && <Icon name="check" size={14} />}</span>
          <span className="shell-choice-text"><span className="shell-choice-heading"><span>系统默认{defaultShell ? ` · ${defaultShell.name}` : ''}</span>
            {defaultError && <span className="shell-unavailable">不可用</span>}</span><small>{defaultShell?.path ?? '无法读取系统默认 Shell'}</small></span>
        </button>
      </div>
      {all.map((shell) => <div className={`shell-option${selected?.id === shell.id ? ' selected' : ''}`} key={shell.id}>
        <button className="shell-choice" title={shell.path} aria-pressed={selected?.id === shell.id} disabled={busy}
          onClick={(event) => { close(event.currentTarget); onSelect(shell.id); }}>
          <span className="shell-check">{selected?.id === shell.id && <Icon name="check" size={14} />}</span>
          <span className="shell-choice-text"><span className="shell-choice-heading"><span>{shell.name}</span>
            {unavailableIds.includes(shell.id) && <span className="shell-unavailable">不可用</span>}</span><small>{shell.path}</small></span></button>
        {config.shells.manual.some((item) => item.id === shell.id) && <>
          <IconButton icon="edit" compact label={`编辑 Shell ${shell.name}`} disabled={busy} onClick={(event) => {
            close(event.currentTarget); onEdit(shell);
          }} />
          <IconButton icon="trash" compact danger label={`移除 Shell ${shell.name}`} disabled={busy} onClick={(event) => {
            close(event.currentTarget); onRemove(shell);
          }} />
        </>}
      </div>)}
      <hr /><div className="shell-actions">
        <button disabled={busy || scanning} onClick={(event) => { close(event.currentTarget); onScan(); }}>{scanning ? '扫描中…' : '重新扫描'}</button>
        <button disabled={busy} onClick={(event) => { close(event.currentTarget); onEdit(); }}><Icon name="plus" size={14} /> 手动添加…</button>
      </div>
    </div>
  </details>;
}

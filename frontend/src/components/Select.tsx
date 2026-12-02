import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import './Select.css';

export interface SelectOption<T extends string> { value: T; label: string }

export function Select<T extends string>({ label, value, options, onChange, disabled, className, triggerText }: {
  label: string; value: T; options: SelectOption<T>[]; onChange: (value: T) => void; disabled?: boolean; className?: string;
  triggerText?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [style, setStyle] = useState<CSSProperties>({});
  const current = options.find((option) => option.value === value);

  const show = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const below = innerHeight - rect.bottom;
    const up = below < Math.min(240, options.length * 32 + 10) && rect.top > below;
    setStyle({ left: rect.left, minWidth: rect.width, ...(up ? { bottom: innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }) });
    setActive(Math.max(0, options.findIndex((option) => option.value === value)));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    setOpen(false);
    if (option && option.value !== value) onChange(option.value);
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !list.current?.contains(target)) setOpen(false);
    };
    const dismiss = () => setOpen(false);
    const dialog = trigger.current?.closest('dialog');
    const cancel = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); setOpen(false); };
    dialog?.addEventListener('cancel', cancel, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', outside, true);
    addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', outside, true);
      removeEventListener('resize', dismiss);
      dialog?.removeEventListener('cancel', cancel, true);
    };
  }, [open]);
  useEffect(() => { if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [open, active]);

  const keydown = (event: KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); show(); }
      return;
    }
    const last = options.length - 1;
    const moves: Record<string, () => number> = {
      ArrowDown: () => Math.min(last, active + 1), ArrowUp: () => Math.max(0, active - 1), Home: () => 0, End: () => last,
    };
    const move = moves[event.key] as (() => number) | undefined;
    if (move) { event.preventDefault(); setActive(move()); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(active); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); }
    else if (event.key === 'Tab') setOpen(false);
  };

  return <>
    <button ref={trigger} type="button" role="combobox" className={`select-trigger ${className ?? ''}`} aria-label={label} aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open ? `${id}-${active}` : undefined} disabled={disabled}
      onClick={() => (open ? setOpen(false) : show())} onKeyDown={keydown}>
      <span>{triggerText ?? current?.label ?? ''}</span>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    {open && <ul ref={list} id={id} role="listbox" aria-label={label} className="select-list" style={style}>
      {options.map((option, index) => <li key={option.value} id={`${id}-${index}`} role="option" aria-selected={option.value === value}
        className={index === active ? 'active' : undefined} onPointerEnter={() => setActive(index)} onPointerDown={(event) => event.preventDefault()}
        onClick={() => choose(index)}>
        <span>{option.label}</span>
        {option.value === value && <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
          <path d="M5 12.5 10 17 19 7" /></svg>}
      </li>)}
    </ul>}
  </>;
}

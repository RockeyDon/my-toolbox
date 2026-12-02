import type { ButtonHTMLAttributes, Ref } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icon-paths';
import './IconButton.css';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>; icon: IconName; label: string; compact?: boolean; primary?: boolean; danger?: boolean; busy?: boolean;
};

export function IconButton({ icon, label, compact = false, primary = false, danger = false, busy = false, className = '', type = 'button', title, disabled,
  ...props }: Props) {
  return <button {...props} type={type} className={`ui-icon-button ${compact ? 'compact' : ''} ${primary ? 'primary' : ''} ${danger ? 'danger' : ''} ${className}`}
    aria-label={label} title={title ?? label} disabled={disabled || busy} aria-busy={busy || undefined}>
    <Icon name={busy ? 'loader' : icon} className={busy ? 'ui-icon-spinning' : ''} />
  </button>;
}

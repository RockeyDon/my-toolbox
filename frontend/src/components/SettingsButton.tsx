import './SettingsButton.css';
const gearPath = Array.from({ length: 8 }, (_, index) => {
  const angle = (index * Math.PI) / 4;
  const point = (offset: number, radius: number) => `${(12 + radius * Math.cos(angle + offset)).toFixed(2)} ${(12 + radius * Math.sin(angle + offset)).toFixed(2)}`;
  return `${index ? 'L' : 'M'}${point(-0.2, 10)} L${point(0.2, 10)} L${point(0.36, 7.4)} L${point(Math.PI / 4 - 0.36, 7.4)}`;
}).join(' ') + ' Z';
function Gear() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d={gearPath} /><circle cx="12" cy="12" r="3" /></svg>;
}
export function SettingsButton({ label, title = label, disabled, onClick }: {
  label: string; title?: string; disabled?: boolean; onClick: () => void;
}) {
  return <button className="button settings-button" type="button" aria-label={label} title={title} disabled={disabled} onClick={onClick}><Gear /></button>;
}

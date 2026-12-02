import { iconPaths, type IconName } from './icon-paths';

export function createIcon(name: IconName, size = 16) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const attributes = { width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'ui-icon' };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
  for (const definition of iconPaths[name]) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', definition); svg.append(path);
  }
  return svg;
}

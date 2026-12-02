import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../../../frontend/src');
const theme = join(root, 'styles', 'theme.css');
const color = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/;

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(css|tsx?)$/.test(entry.name) && path !== theme ? [path] : [];
  });
}

describe('theme', () => {
  it('defines a complete dark palette with the same semantic tokens as light', () => {
    const css = readFileSync(theme, 'utf8');
    const [light, dark] = css.split(':root[data-theme="dark"]');
    const tokens = (text: string) => [...text.matchAll(/(--[\w-]+):/g)].map((match) => match[1]).sort();
    expect(tokens(dark!)).toEqual(tokens(light!));
    expect(dark).toContain('color-scheme: dark');
  });
  it('keeps color values in theme.css only', () => {
    const violations = sources(root).flatMap((path) => readFileSync(path, 'utf8').split('\n')
      .flatMap((line, index) => color.test(line) ? [`${relative(root, path)}:${index + 1}`] : []));
    expect(violations).toEqual([]);
  });
});

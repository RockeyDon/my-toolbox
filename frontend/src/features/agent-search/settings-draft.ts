import type { Official } from './types';

export function normalizeDomain(value: string) {
  const domain = value.trim().replace(/\.+$/, '').toLowerCase();
  let parsed: URL;
  try { parsed = new URL(`https://${domain}/`); } catch { throw new Error('域名无效'); }
  if (parsed.hostname !== domain || !domain.includes('.') || domain.includes(':') || domain.includes('/')) throw new Error('域名无效');
  return domain;
}

export const officialKey = (item: Official) => `${item.entity.toLowerCase()}\n${item.domain}`;

export function applyOfficial(officials: Official[], item: Official, original: Official | null) {
  if (!item.entity.trim()) throw new Error('实体名称不可为空');
  const next = { ...item, entity: item.entity.trim(), domain: normalizeDomain(item.domain), manual: true,
    aliases: item.aliases.map((alias) => alias.trim()).filter(Boolean) };
  const remaining = original ? officials.filter((entry) => officialKey(entry) !== officialKey(original)) : officials;
  const exists = remaining.some((entry) => officialKey(entry) === officialKey(next));
  return exists ? remaining.map((entry) => officialKey(entry) === officialKey(next) ? next : entry) : [...remaining, next];
}

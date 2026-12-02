import { describe, expect, it } from 'vitest';
import { applyOfficial, normalizeDomain, officialKey } from '../../../frontend/src/features/agent-search/settings-draft';
import type { Official } from '../../../frontend/src/features/agent-search/types';

describe('search rule drafts', () => {
  const original: Official = { entity: 'Redis', domain: 'redis.io', aliases: [], evidenceUrl: '', manual: true };
  it('normalizes hostnames and rejects non-domain input', () => {
    expect(normalizeDomain(' Example.COM. ')).toBe('example.com');
    for (const domain of ['', 'localhost', 'https://example.com', 'example.com/path', 'example.com:443', 'user@example.com']) {
      expect(() => normalizeDomain(domain)).toThrow('域名无效');
    }
  });
  it('renames a staged rule without changing the original list', () => {
    const input = [original];
    const next = applyOfficial(input, { ...original, entity: ' Redis OSS ', domain: 'Example.COM.', aliases: [' Redis ', ''] }, original);
    expect(input).toEqual([original]);
    expect(next).toEqual([{ ...original, entity: 'Redis OSS', domain: 'example.com', aliases: ['Redis'] }]);
  });
  it('updates duplicate identities and validates pending rules', () => {
    const next = applyOfficial([original], { ...original, entity: 'REDIS', aliases: ['cache'] }, null);
    expect(next).toHaveLength(1); expect(officialKey(next[0]!)).toBe(officialKey(original));
    expect(() => applyOfficial([], { ...original, entity: ' ' }, null)).toThrow('实体名称不可为空');
  });
});

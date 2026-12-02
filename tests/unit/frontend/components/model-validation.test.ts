import { describe, expect, it } from 'vitest';
import { validateModelProfile } from '../../../../frontend/src/components/model-config/validate';

describe('settings model validation', () => {
  const profile = { baseUrl: 'https://api.example.com/v1', apiKey: 'test-key', model: 'test-model', mode: 'chatCompletions' as const };
  it('accepts a complete HTTP or HTTPS connection', () => {
    expect(() => validateModelProfile(profile)).not.toThrow();
    expect(() => validateModelProfile({ ...profile, baseUrl: 'http://localhost:8080/v1' })).not.toThrow();
  });
  it('rejects incomplete or invalid connections before any module is written', () => {
    for (const field of ['baseUrl', 'apiKey', 'model'] as const) {
      expect(() => validateModelProfile({ ...profile, [field]: ' ' })).toThrow('均不可为空');
    }
    for (const baseUrl of ['example.com', 'file:///tmp/config', 'ftp://example.com']) {
      expect(() => validateModelProfile({ ...profile, baseUrl })).toThrow('HTTP 或 HTTPS');
    }
  });
});

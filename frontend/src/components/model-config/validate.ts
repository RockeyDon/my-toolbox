import type { ModelProfile } from './types';

export function validateModelProfile(profile: ModelProfile) {
  if (!profile.baseUrl.trim() || !profile.apiKey.trim() || !profile.model.trim()) throw new Error('BASE_URL、API Key、Model 均不可为空');
  let url: URL;
  try { url = new URL(profile.baseUrl); } catch { throw new Error('BASE_URL 必须是有效的 HTTP 或 HTTPS 地址'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) throw new Error('BASE_URL 必须是有效的 HTTP 或 HTTPS 地址');
}

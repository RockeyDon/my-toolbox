export type Mode = 'chatCompletions' | 'responses' | 'messages';
export const modes: { value: Mode; label: string }[] = [
  { value: 'chatCompletions', label: 'ChatCompletions' },
  { value: 'responses', label: 'Responses' },
  { value: 'messages', label: 'Messages' },
];
export interface ModelProfile { baseUrl: string; apiKey: string; model: string; mode: Mode }
export const emptyProfile = (): ModelProfile => ({ baseUrl: '', apiKey: '', model: '', mode: 'chatCompletions' });

export function dayNumber(value: string | Date): number {
  const date = typeof value === 'string' ? new Date(value) : value;
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}
export const daysAgo = (value: string, now: Date) => Math.max(0, dayNumber(now) - dayNumber(value));
export function weekStart(now: Date): Date {
  const date = new Date(now); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - (date.getDay() + 6) % 7); return date;
}
export function addDays(now: Date, days: number): Date { const date = new Date(now); date.setDate(date.getDate() + days); return date; }
export const shortDate = (value: string | Date) => new Date(value).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
export const age = (value: string, now: Date) => daysAgo(value, now) === 0 ? '今天' : `${daysAgo(value, now)} 天`;

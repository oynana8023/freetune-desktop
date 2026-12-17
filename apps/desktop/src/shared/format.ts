/** 人类可读的分钟时长：0 分钟 / 不到 1 分钟 / N 分钟 / H 小时 R 分 */

export function fmtMinutes(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  if (s < 60) return s > 0 ? "不到 1 分钟" : "0 分钟";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} 小时 ${rem} 分` : `${h} 小时`;
}

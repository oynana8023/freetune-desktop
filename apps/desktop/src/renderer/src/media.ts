/* 远端音频/封面走主进程缓存协议（封面兼容 http/https，避免被 CSP 拦截）；本地 / data: 原样返回 */

export function cacheAudioUrl(url: string): string {
  if (!url) return url;
  return /^https:\/\//i.test(url) ? `ft-media://audio?u=${encodeURIComponent(url)}` : url;
}

export function coverSrc(url?: string | null): string | undefined {
  if (!url) return undefined;
  return /^https?:\/\//i.test(url) ? `ft-cover://img?u=${encodeURIComponent(url)}` : url;
}

export { fmtMinutes } from "../../shared/format";

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** 大数缩写：12345 → 1.2 万 */
export function fmtCount(n: unknown): string {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v) || v <= 0) return "";
  if (v >= 100000000) return `${(v / 100000000).toFixed(1)} 亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(1)} 万`;
  return String(Math.round(v));
}

/** 把底层/上游错误转成面向用户的中文提示；无法识别时记录原始信息并给出兜底文案 */
export function friendlyError(e: unknown, fallback = "请稍后重试"): string {
  let code = "";
  let message = "";
  if (typeof e === "string") message = e;
  else if (e && typeof e === "object") {
    const o = e as { code?: unknown; message?: unknown };
    if (typeof o.code === "string") code = o.code;
    if (typeof o.message === "string") message = o.message;
  }
  const upper = code.toUpperCase();
  if (upper === "AUTH_REQUIRED") return "这首歌需要会员或付费，当前音源无法免费播放";
  if (upper === "AUTH_EXPIRED") return "登录状态已失效，请重新登录";
  if (upper === "RATE_LIMITED") return "音源请求过于频繁，请稍后重试";
  if (upper === "NOT_FOUND") return "没有找到这首歌的资源";
  if (upper === "NETWORK_ERROR") return "音频加载失败，请稍后重试或切换音源";
  const text = message.trim();
  if (/rate.?limit|too many requests|429|风控|限流|频繁/i.test(text)) return "音源请求过于频繁，请稍后重试";
  if (/no supported sources?|failed to load|network|timeout|timed out|econn|enotfound|err_|abort|hls/i.test(text)) {
    return "音频加载失败，请稍后重试或切换音源";
  }
  if (/not.?found|404|不存在|未找到|找不到|没有找到/i.test(text)) return "没有找到这首歌的资源";
  if (text && /[\u4e00-\u9fff]/.test(text) && !/failed|error|exception|timeout|network/i.test(text)) return text;
  if (text) console.warn("[friendlyError]", text, e);
  return fallback;
}

/** 评论时间：兼容秒/毫秒时间戳；近一天用相对时间，其余用日期 */
export function fmtCommentDate(ts: unknown): string {
  const n = typeof ts === "number" ? ts : Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "";
  const ms = n < 1e12 ? n * 1000 : n;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const diff = now.getTime() - ms;
  if (diff >= 0 && diff < 60_000) return "刚刚";
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff >= 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}年${md}`;
}

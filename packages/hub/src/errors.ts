export type HubErrorCode =
  | "AUTH_REQUIRED"
  | "AUTH_EXPIRED"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "PLUGIN_ERROR"
  | "UNKNOWN";

export interface HubErrorInfo {
  code: HubErrorCode;
  message: string;
  /** 调用方应如何处置 */
  action: "login" | "next" | "cooldown" | "retry" | "stop";
  /** 冷却/退避时长（仅 RATE_LIMITED 有值） */
  cooldownMs: number;
}

const KNOWN: readonly HubErrorCode[] = [
  "AUTH_REQUIRED",
  "AUTH_EXPIRED",
  "NOT_FOUND",
  "RATE_LIMITED",
  "PLUGIN_ERROR",
];

const ACTION: Record<HubErrorCode, HubErrorInfo["action"]> = {
  AUTH_REQUIRED: "login",
  AUTH_EXPIRED: "login",
  NOT_FOUND: "next",
  RATE_LIMITED: "cooldown",
  PLUGIN_ERROR: "retry",
  UNKNOWN: "stop",
};

function codeFromType(raw: unknown): HubErrorCode | null {
  const t = String(raw ?? "").toUpperCase();
  return (KNOWN as readonly string[]).includes(t) ? (t as HubErrorCode) : null;
}

/** 仅用于没有 error.type 的老插件：退回文案关键词 */
export function codeFromMessage(message: string): HubErrorCode | null {
  if (/(登录态|已过期|登录.*(过期|失效)|token.*(失效|过期))/i.test(message)) return "AUTH_EXPIRED";
  if (/(登录|登陆|未授权|需要付费|会员|开通)/.test(message)) return "AUTH_REQUIRED";
  if (/(频繁|限流|too many|rate limit|429|风控)/i.test(message)) return "RATE_LIMITED";
  if (/(不存在|未找到|没有找到|找不到)/.test(message)) return "NOT_FOUND";
  return null;
}

export function classifyError(e: unknown): HubErrorInfo {
  const message =
    e instanceof Error
      ? e.message
      : typeof e === "string"
        ? e
        : e && typeof e === "object" && "message" in e
          ? String((e as { message: unknown }).message)
          : "未知错误";
  const bag = e && typeof e === "object" ? (e as { type?: unknown; code?: unknown }) : undefined;
  // 契约主字段是 error.type；插件生态里普遍用 error.code，两者都认
  const rawType = bag ? (bag.type ?? bag.code) : undefined;
  const code = codeFromType(rawType) ?? codeFromMessage(message) ?? "UNKNOWN";
  return { code, message, action: ACTION[code], cooldownMs: code === "RATE_LIMITED" ? 2000 : 0 };
}

/** 指数退避：第 n 次限流后的冷却时长，2s 起、封顶 30s */
export function backoffMs(attempt: number, base = 2000, cap = 30000): number {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(cap, base * 2 ** (n - 1));
}

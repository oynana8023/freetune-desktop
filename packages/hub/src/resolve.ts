import type { HubErrorInfo } from "./errors";

export type ResolveDecision =
  | { kind: "stop"; reason: string }
  | { kind: "next" }
  | { kind: "cooldown"; waitMs: number };

/** 取流 / 换源决策：只依据错误契约，不猜文案 */
export function decideAfterError(info: Pick<HubErrorInfo, "code" | "cooldownMs">): ResolveDecision {
  switch (info.code) {
    case "AUTH_REQUIRED":
      return { kind: "stop", reason: "需要登录或会员" };
    case "AUTH_EXPIRED":
      return { kind: "stop", reason: "登录已过期，请重新登录" };
    case "NOT_FOUND":
      return { kind: "next" };
    case "RATE_LIMITED":
      return { kind: "cooldown", waitMs: info.cooldownMs > 0 ? info.cooldownMs : 2000 };
    default:
      return { kind: "next" };
  }
}

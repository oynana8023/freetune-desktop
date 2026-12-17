const IMMUTABLE = ["id", "platform", "url", "duration"] as const;

function isHttpUrl(v: unknown): v is string {
  return typeof v === "string" && /^https?:\/\//i.test(v);
}

/**
 * 合并元数据补丁：
 * - 身份字段（id / platform / url / duration）永不被覆盖；
 * - 空值不覆盖已有值；
 * - 封面只接受 http(s) 有效地址，且不能用无效值替换已有的有效封面。
 */
export function mergeMusicInfo<T extends Record<string, unknown>>(
  base: T,
  patch: Partial<T> | null | undefined
): T {
  if (!patch) return base;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if ((IMMUTABLE as readonly string[]).includes(k)) continue;
    if (v === undefined || v === null || v === "") continue;
    if (k === "artwork") {
      if (!isHttpUrl(v)) continue;
      if (isHttpUrl(out.artwork)) continue;
    }
    out[k] = v;
  }
  return out as T;
}

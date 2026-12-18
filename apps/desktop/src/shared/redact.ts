/* 日志/诊断包脱敏：把疑似 token / cookie / key 的片段替换为 [已隐藏] */

const SECRET_JSON =
  /"([A-Za-z0-9_]*(?:token|ticket|credential|cookie|secret|password|passwd|session|skey|uin|music_u|csrf)[A-Za-z0-9_]*)"\s*:\s*"((?:[^"\\]|\\.)*)"/gi;
const SECRET_KV =
  /\b([A-Za-z0-9_]*(?:token|ticket|key|uin|skey|sid|auth|credential|cookie|session|pwd|pass|music_u|csrf)[A-Za-z0-9_]*)=([^;\s"'&]+)/gi;
const SECRET_HEADER = /((?:authorization|cookie)\s*[:=]\s*)([^\r\n"']+)/gi;
const SECRET_FIELD = /(token|ticket|credential|cookie|secret|password|passwd|session|skey|uin|music_u|csrf|authorization)/i;

export function redactSecrets(input: string): string {
  return input
    .replace(SECRET_JSON, (_m, key: string) => `"${key}":"[已隐藏]"`)
    .replace(SECRET_KV, (_m, key: string) => `${key}=[已隐藏]`)
    .replace(SECRET_HEADER, (_m, key: string) => `${key}[已隐藏]`);
}

const MAX_DEPTH = 4;

function redactEntry(value: unknown, depth: number): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[已省略]";
  if (Array.isArray(value)) return value.map((v) => redactEntry(v, depth + 1));
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSecrets(value.message),
      stack: value.stack ? redactSecrets(value.stack) : undefined,
    };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_FIELD.test(k) ? "[已隐藏]" : redactEntry(v, depth + 1);
  }
  return out;
}

/** 结构化日志/诊断附加字段脱敏：按敏感键名隐藏，字符串值再做模式脱敏，带深度上限防循环引用 */
export function redactValue<T>(value: T): unknown {
  return redactEntry(value, 0);
}

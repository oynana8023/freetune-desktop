/* 日志/诊断包脱敏：把疑似 token / cookie / key 的片段替换为 [已隐藏] */

const SECRET_JSON =
  /"([A-Za-z0-9_]*(?:token|ticket|credential|cookie|secret|password|passwd|session|skey|uin)[A-Za-z0-9_]*)"\s*:\s*"((?:[^"\\]|\\.)*)"/gi;
const SECRET_KV =
  /\b([A-Za-z0-9_]*(?:token|ticket|key|uin|skey|sid|auth|credential|cookie|session|pwd|pass)[A-Za-z0-9_]*)=([^;\s"'&]+)/gi;
const SECRET_HEADER = /((?:authorization|cookie)\s*[:=]\s*)([^\r\n"']+)/gi;

export function redactSecrets(input: string): string {
  return input
    .replace(SECRET_JSON, (_m, key: string) => `"${key}":"[已隐藏]"`)
    .replace(SECRET_KV, (_m, key: string) => `${key}=[已隐藏]`)
    .replace(SECRET_HEADER, (_m, key: string) => `${key}[已隐藏]`);
}

import { app, safeStorage } from "electron";
import fs from "node:fs";
import path from "node:path";
import { log } from "./logger";

/* 登录凭据只存本机 userData/credentials.json，按平台存插件约定的 cookie 串；不上传、不写日志明文。
 * 新格式用 Electron safeStorage（Windows DPAPI / macOS Keychain / Linux keyring）加密整个凭据 map：
 *   { "v": 1, "enc": true, "data": "<base64 of safeStorage.encryptString(JSON.stringify(map))>" }
 * 旧版明文 map（{ "kg-lite": "..." }）仍可读取，下次写入时自动升级为加密格式；
 * safeStorage 不可用（如 Linux 无 keyring）时回退明文并保持兼容。 */

const MAX_LEN = 8192;

interface EncryptedCredentialFile {
  v: 1;
  enc: true;
  data: string;
}

function credFile(): string {
  return path.join(app.getPath("userData"), "credentials.json");
}

function canEncrypt(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function asMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === "string") out[k] = v;
  return out;
}

function readAll(): Record<string, string> {
  try {
    const parsed = JSON.parse(fs.readFileSync(credFile(), "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const rec = parsed as Record<string, unknown>;
    if (rec.enc === true) {
      if (typeof rec.data !== "string" || !canEncrypt()) return {};
      try {
        return asMap(JSON.parse(safeStorage.decryptString(Buffer.from(rec.data, "base64"))));
      } catch {
        log("auth", "凭据文件解密失败，按未登录处理");
        return {};
      }
    }
    // 旧版明文 map：直接兼容读取，下次写入后升级为加密格式
    return asMap(rec);
  } catch {
    return {};
  }
}

function writeAll(data: Record<string, string>): void {
  const file = credFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let payload: unknown;
  if (canEncrypt()) {
    try {
      const encrypted: EncryptedCredentialFile = {
        v: 1,
        enc: true,
        data: safeStorage.encryptString(JSON.stringify(data)).toString("base64"),
      };
      payload = encrypted;
    } catch {
      payload = undefined;
    }
  }
  // safeStorage 不可用时回退明文 map，保持旧格式兼容
  if (payload === undefined) payload = data;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function getCredential(platform: string): string {
  return readAll()[platform] ?? "";
}

export function setCredential(platform: string, cookie: string): void {
  const value = cookie.trim();
  if (!value) {
    clearCredential(platform);
    return;
  }
  if (value.length > MAX_LEN) throw new Error(`凭据过长（上限 ${MAX_LEN} 字符）`);
  const all = readAll();
  all[platform] = value;
  writeAll(all);
  log("auth", `${platform} 凭据已更新（${value.length} 字符）`);
}

export function clearCredential(platform: string): void {
  const all = readAll();
  if (!(platform in all)) return;
  delete all[platform];
  writeAll(all);
  log("auth", `${platform} 凭据已清除`);
}

/** 只返回存有凭据的平台名（键），绝不返回凭据内容；供诊断包使用 */
export function listCredentialPlatforms(): string[] {
  return Object.keys(readAll()).sort();
}

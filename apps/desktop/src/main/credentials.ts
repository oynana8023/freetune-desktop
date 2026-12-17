import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { log } from "./logger";

/* 登录凭据只存本机 userData/credentials.json，按平台存插件约定的 cookie 串；不上传、不写日志明文 */

const MAX_LEN = 8192;

function credFile(): string {
  return path.join(app.getPath("userData"), "credentials.json");
}

function readAll(): Record<string, string> {
  try {
    const raw = JSON.parse(fs.readFileSync(credFile(), "utf8")) as unknown;
    if (!raw || typeof raw !== "object") return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

function writeAll(data: Record<string, string>): void {
  const file = credFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: "utf8", mode: 0o600 });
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

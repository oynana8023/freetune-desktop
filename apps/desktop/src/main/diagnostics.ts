import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { log } from "./logger";
import { getSettings } from "./settings";
import { getLibrary } from "./library";
import { listCredentialPlatforms } from "./credentials";
import { listSkins } from "./skins";
import { getStatsTotals } from "./stats";
import { getCacheStats } from "./media";
import { writeZip, type ZipEntry } from "./zip";
import type { AppInfo, DiagResult, PluginMeta } from "../shared/types";

/* 诊断包：一键把运行环境、设置摘要、插件状态和脱敏日志打成 zip；绝不包含凭据明文 */

const MAX_KEEP = 5;
const LOG_TAIL_LINES = 400;

import { redactSecrets } from "../shared/redact";

export { redactSecrets };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function tailLines(file: string, maxLines: number): string {
  try {
    const stat = fs.statSync(file);
    const maxBytes = 512 * 1024;
    const start = Math.max(0, stat.size - maxBytes);
    const len = stat.size - start;
    if (len <= 0) return "";
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(file, "r");
    try {
      fs.readSync(fd, buf, 0, len, start);
    } finally {
      fs.closeSync(fd);
    }
    const lines = buf.toString("utf8").split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines).join("\n");
  } catch {
    return "";
  }
}

function pruneDiag(dir: string, keep: number): void {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((f) => /^FreeTune-diag-.*\.zip$/.test(f))
      .sort();
    while (files.length > keep) {
      const old = files.shift();
      if (old) fs.rmSync(path.join(dir, old), { force: true });
    }
  } catch {
    // 清理旧诊断包失败不影响本次导出
  }
}

let bootMs: number | undefined;
export function setBootMs(ms: number): void {
  bootMs = ms;
}

function memoryMB(): number {
  try {
    return Math.round(app.getAppMetrics().reduce((sum, m) => sum + (m.memory?.workingSetSize ?? 0), 0) / 1024);
  } catch {
    return 0;
  }
}

export function getAppInfo(): AppInfo {
  const dataDir = app.getPath("userData");
  return {
    version: app.getVersion(),
    dataDir,
    logsDir: path.join(dataDir, "logs"),
    diagnosticsDir: path.join(dataDir, "diagnostics"),
    isPackaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron ?? "",
    chrome: process.versions.chrome ?? "",
    node: process.versions.node ?? "",
    bootMs,
    memoryMB: memoryMB(),
  };
}

export function exportDiagnostics(metas: PluginMeta[], manifestVersion: string): DiagResult {
  const now = new Date();
  const dataDir = app.getPath("userData");
  const logsDir = path.join(dataDir, "logs");
  const diagDir = path.join(dataDir, "diagnostics");
  fs.mkdirSync(diagDir, { recursive: true });

  const settings = getSettings();
  const library = getLibrary();
  const skins = listSkins();
  const stats = getStatsTotals();
  const packagedMode = process.env.PORTABLE_EXECUTABLE_DIR ? "portable" : app.isPackaged ? "installed" : "dev";

  const info = {
    generatedAt: now.toISOString(),
    app: {
      name: "FreeTune",
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      packagedMode,
      electron: process.versions.electron ?? "",
      chrome: process.versions.chrome ?? "",
      node: process.versions.node ?? "",
      platform: process.platform,
      arch: process.arch,
      locale: app.getLocale(),
      dataDir,
      logsDir,
      bootMs: bootMs ?? null,
      memoryMB: memoryMB(),
    },
    cache: getCacheStats(),
    settings: {
      locationConsent: settings.locationConsent,
      city: settings.city,
      activeSkin: settings.activeSkin,
      autoTheme: settings.autoTheme,
      daySkinId: settings.daySkinId,
      nightSkinId: settings.nightSkinId,
      desktopLyrics: settings.desktopLyrics,
      closeAction: settings.closeAction,
      appearance: settings.appearance,
    },
    library: {
      favorites: library.favorites.length,
      history: library.history.length,
    },
    stats: {
      totalPlays: stats.totalPlays,
      totalSeconds: stats.totalSeconds,
    },
    plugins: {
      manifestVersion,
      metas: metas.map((m) => ({
        platform: m.platform,
        name: m.name,
        version: m.version,
        capabilities: m.capabilities,
        searchTypes: m.searchTypes,
        failed: Boolean(m.failed),
        error: m.error,
      })),
    },
    skins: {
      activeId: skins.activeId,
      count: skins.skins.length,
      ids: skins.skins.map((s) => s.id),
    },
    credentials: {
      platformsWithSavedCredential: listCredentialPlatforms(),
      note: "只列出平台名，不包含任何凭据内容",
    },
  };

  const logText = redactSecrets(tailLines(path.join(logsDir, "main.jsonl"), LOG_TAIL_LINES));
  const readme = [
    "FreeTune 诊断包",
    "",
    `生成时间：${info.generatedAt}`,
    `版本：${app.getVersion()}（${packagedMode}）`,
    "",
    "包含内容：",
    "- info.json：应用与系统信息、设置摘要、音乐库与统计数量、插件状态、皮肤列表",
    `- logs/main.jsonl：最近 ${LOG_TAIL_LINES} 行运行日志（已对 token / cookie 等敏感片段做隐藏处理）`,
    "- README.txt：本说明",
    "",
    "隐私说明：",
    "- 不包含登录凭据明文（credentials.json 不会打包，仅列出已保存凭据的平台名）",
    "- 不含音频文件、账号密码或聊天内容",
    "- 所有数据只来自本机；是否发送给开发者完全由你决定",
    "",
  ].join("\r\n");

  const entries: ZipEntry[] = [
    { name: "README.txt", data: Buffer.from(readme, "utf8") },
    { name: "info.json", data: Buffer.from(JSON.stringify(info, null, 2), "utf8") },
    { name: "logs/main.jsonl", data: Buffer.from(logText ? `${logText}\n` : "", "utf8") },
  ];
  const buf = writeZip(entries);
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(
    now.getMinutes()
  )}${pad(now.getSeconds())}`;
  const outPath = path.join(diagDir, `FreeTune-diag-${stamp}.zip`);
  fs.writeFileSync(outPath, buf);
  pruneDiag(diagDir, MAX_KEEP);
  log("diag", `已导出诊断包 ${path.basename(outPath)}（${buf.length} 字节，${entries.length} 个文件）`);

  return { path: outPath, bytes: buf.length, entries: entries.map((e) => e.name), at: now.getTime() };
}

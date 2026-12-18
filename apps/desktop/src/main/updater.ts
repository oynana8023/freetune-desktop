import { app } from "electron";
import { autoUpdater } from "electron-updater";
import { log } from "./logger";
import { redactSecrets } from "./diagnostics";
import type { UpdaterStatus } from "../shared/types";

/* 自动更新：
 * - 安装版（NSIS）：electron-updater 走 GitHub Releases（app-update.yml 由 electron-builder 生成）
 * - 便携版（portable exe）：不支持应用内更新，只查最新版本并引导去发布页下载
 * - 开发态：查 GitHub Releases 仅作版本对比，不下载不安装
 */

const RELEASES_URL = "https://github.com/oynana8023/freetune-desktop/releases";
const LATEST_API = "https://api.github.com/repos/oynana8023/freetune-desktop/releases/latest";

let broadcast: (s: UpdaterStatus) => void = () => undefined;
let wired = false;
let status: UpdaterStatus = { state: "idle", currentVersion: app.getVersion() };

function mode(): "dev" | "portable" | "installed" {
  if (!app.isPackaged) return "dev";
  if (process.env.PORTABLE_EXECUTABLE_DIR) return "portable";
  return "installed";
}

function setStatus(patch: Partial<UpdaterStatus>): UpdaterStatus {
  status = { ...status, currentVersion: app.getVersion(), ...patch };
  try {
    broadcast(status);
  } catch {
    // 主窗口还没建好或已关闭
  }
  return status;
}

export function getUpdaterStatus(): UpdaterStatus {
  return status;
}

export function configureUpdater(send: (s: UpdaterStatus) => void): void {
  broadcast = send;
}

function cmpVersion(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/i, "")
      .split(/[.+-]/)
      .map((x) => parseInt(x, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

async function fetchLatestRelease(): Promise<{ version: string; url: string } | null> {
  const res = await fetch(LATEST_API, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "FreeTune-Desktop" },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub Releases 返回 ${res.status}`);
  const data = (await res.json()) as { tag_name?: unknown; html_url?: unknown };
  const tag = typeof data.tag_name === "string" ? data.tag_name : "";
  if (!tag) return null;
  const version = tag.replace(/^v/i, "");
  const url = typeof data.html_url === "string" && data.html_url.startsWith("https://") ? data.html_url : RELEASES_URL;
  return { version, url };
}

function wireAutoUpdater(): void {
  if (wired) return;
  wired = true;
  autoUpdater.autoDownload = true;
  // 下载完成后不自动安装：必须由用户在设置页点击「重启并安装」走 quitAndInstall，避免退出时静默替换
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("checking-for-update", () => setStatus({ state: "checking", message: "正在检查更新…" }));
  autoUpdater.on("update-available", (info) => {
    const version = info?.version ?? "";
    log("updater", `发现新版本 v${version}`);
    setStatus({
      state: "available",
      latestVersion: version,
      message: `发现新版本 v${version}，正在下载…`,
    });
  });
  autoUpdater.on("update-not-available", (info) => {
    setStatus({
      state: "not-available",
      latestVersion: info?.version,
      percent: undefined,
      message: `已是最新版本 v${app.getVersion()}。`,
    });
  });
  autoUpdater.on("download-progress", (p) => {
    const percent = Math.round(p?.percent ?? 0);
    setStatus({ state: "downloading", percent, message: `正在下载更新 ${percent}%` });
  });
  autoUpdater.on("update-downloaded", (info) => {
    const version = info?.version ?? "";
    log("updater", `更新已下载 v${version}`);
    setStatus({
      state: "downloaded",
      latestVersion: version,
      percent: 100,
      message: `v${version} 已下载好，重启即可完成更新。`,
    });
  });
  autoUpdater.on("error", (err) => {
    const message = redactSecrets(err instanceof Error ? err.message : String(err)).slice(0, 200);
    log("updater", `更新出错：${message}`);
    setStatus({ state: "error", message: `检查更新失败：${message}` });
  });
}

async function checkWithoutInstaller(kind: "dev" | "portable"): Promise<UpdaterStatus> {
  setStatus({ state: "checking", message: "正在检查更新…", percent: undefined });
  const current = app.getVersion();
  let latest: { version: string; url: string } | null = null;
  let fetchError: string | null = null;
  try {
    latest = await fetchLatestRelease();
  } catch (e) {
    fetchError = e instanceof Error ? e.message : String(e);
  }
  if (fetchError) {
    const message = `检查更新失败：${redactSecrets(fetchError).slice(0, 160)}`;
    log("updater", message);
    return setStatus({ state: "error", message, releaseUrl: RELEASES_URL });
  }
  const hasNewer = Boolean(latest && cmpVersion(latest.version, current) > 0);
  const releaseUrl = latest?.url ?? RELEASES_URL;
  if (kind === "portable") {
    const message = !latest
      ? `当前已是最新 v${current}（还没有发布版本）。`
      : hasNewer
        ? `发现新版本 v${latest.version}。便携版不支持应用内更新，请到发布页下载新版 exe 替换。`
        : `当前已是最新 v${current}（便携版不支持应用内自动更新）。`;
    return setStatus({
      state: "portable",
      latestVersion: latest?.version,
      message,
      releaseUrl,
    });
  }
  const message = !latest
    ? `开发模式（v${current}），GitHub 上还没有发布版本。`
    : hasNewer
      ? `发现新版本 v${latest.version}。开发模式不自动安装，安装版启动后可自动更新。`
      : `开发模式（v${current}），当前已是最新。`;
  return setStatus({
    state: "dev",
    latestVersion: latest?.version,
    message,
    releaseUrl,
  });
}

const CHECK_TIMEOUT_MS = 20000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export async function checkForUpdates(): Promise<UpdaterStatus> {
  const m = mode();
  if (m !== "installed") return checkWithoutInstaller(m);
  wireAutoUpdater();
  setStatus({ state: "checking", message: "正在检查更新…", percent: undefined });
  try {
    await withTimeout(
      Promise.resolve(autoUpdater.checkForUpdates()),
      CHECK_TIMEOUT_MS,
      "检查更新超时，请检查网络后重试"
    );
  } catch (e) {
    const detail = redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200);
    const message = `检查更新失败：${detail}`;
    log("updater", message);
    setStatus({ state: "error", message });
  }
  return status;
}

export function quitAndInstall(): void {
  if (mode() !== "installed") throw new Error("当前版本不支持应用内安装更新");
  if (status.state !== "downloaded") throw new Error("更新还没有下载好");
  setImmediate(() => {
    try {
      autoUpdater.quitAndInstall();
    } catch (e) {
      log("updater", `安装更新失败：${e instanceof Error ? e.message : e}`);
    }
  });
}

export function initUpdater(): void {
  if (mode() === "installed") wireAutoUpdater();
}

import { shell, type WebContents } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { log } from "./logger";

/* 渲染层导航防护：只允许应用自身页面；新窗口一律 deny，仅白名单内的发布页 https 链接交系统浏览器打开 */

export const EXTERNAL_URL_RE = /^https:\/\/github\.com\/oynana8023\/freetune-desktop(\/|$)/;

export function isAllowedExternalUrl(raw: string): boolean {
  return typeof raw === "string" && EXTERNAL_URL_RE.test(raw);
}

export async function openAllowedExternal(raw: string): Promise<boolean> {
  if (!isAllowedExternalUrl(raw)) throw new Error("只允许打开发布页链接");
  await shell.openExternal(raw);
  return true;
}

/** 仅允许应用自身页面：打包态为 renderer 目录内的 file:// 页面，开发态为 ELECTRON_RENDERER_URL 同源页面 */
export function isAppPageUrl(rawUrl: string, rendererDir: string): boolean {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return false;
  }
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    try {
      if (u.origin === new URL(devUrl).origin) return true;
    } catch {
      // 开发地址异常则忽略
    }
  }
  if (u.protocol !== "file:") return false;
  try {
    u.hash = "";
    u.search = "";
    const target = path.resolve(fileURLToPath(u));
    const root = path.resolve(rendererDir);
    const rel = path.relative(root, target);
    return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

export function attachNavigationGuards(webContents: WebContents, rendererDir: string): void {
  webContents.on("will-navigate", (event, url) => {
    if (isAppPageUrl(url, rendererDir)) return;
    event.preventDefault();
    log("security", `拦截页面导航：${String(url).slice(0, 160)}`);
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url).catch(() => undefined);
    }
  });
  webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url).catch(() => undefined);
    }
    return { action: "deny" };
  });
}

import { app, Menu, nativeImage, Tray } from "electron";
import path from "node:path";
import { log } from "./logger";

export interface TrayHandlers {
  show(): void;
  send(action: string): void;
  quit(): void;
}

export interface TrayNowPlaying {
  title: string;
  artist: string;
  playing: boolean;
}

let tray: Tray | null = null;
let handlersRef: TrayHandlers | null = null;
let nowPlaying: TrayNowPlaying | null = null;

function clip(text: string, max = 48): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function buildMenu(): Menu {
  const handlers = handlersRef;
  const items: Electron.MenuItemConstructorOptions[] = [];
  if (nowPlaying?.title) {
    items.push({
      label: `♪ ${clip(nowPlaying.title, 32)} — ${clip(nowPlaying.artist || "未知歌手", 20)}`,
      enabled: false,
    });
    items.push({ type: "separator" });
  }
  items.push({ label: "显示主窗口", click: () => handlers?.show() });
  items.push({ type: "separator" });
  items.push({
    label: nowPlaying ? (nowPlaying.playing ? "暂停" : "播放") : "播放 / 暂停",
    click: () => handlers?.send("toggle-play"),
  });
  items.push({ label: "上一首", click: () => handlers?.send("prev") });
  items.push({ label: "下一首", click: () => handlers?.send("next") });
  items.push({ type: "separator" });
  items.push({ label: "退出 FreeTune", click: () => handlers?.quit() });
  return Menu.buildFromTemplate(items);
}

function applyTray(): void {
  if (!tray) return;
  if (nowPlaying?.title) {
    const suffix = nowPlaying.playing ? "" : "（已暂停）";
    tray.setToolTip(`FreeTune · ${clip(nowPlaying.title, 36)} - ${clip(nowPlaying.artist || "未知歌手", 24)}${suffix}`);
  } else {
    tray.setToolTip("FreeTune");
  }
  tray.setContextMenu(buildMenu());
}

export function initTray(handlers: TrayHandlers): void {
  if (tray) return;
  handlersRef = handlers;
  try {
    const iconPath = path.join(app.getAppPath(), "resources", "tray.png");
    let img = nativeImage.createFromPath(iconPath);
    if (img.isEmpty()) img = nativeImage.createEmpty();
    tray = new Tray(img);
    applyTray();
    tray.on("click", () => handlers.show());
    tray.on("double-click", () => handlers.show());
    log("tray", "托盘已创建");
  } catch (e) {
    log("tray", `托盘创建失败：${(e as Error).message}`);
  }
}

export function updateTrayNowPlaying(info: TrayNowPlaying | null): void {
  nowPlaying = info ? { title: String(info.title ?? ""), artist: String(info.artist ?? ""), playing: Boolean(info.playing) } : null;
  applyTray();
}

export function destroyTray(): void {
  try {
    tray?.destroy();
  } catch {
    // 忽略销毁失败
  }
  tray = null;
  nowPlaying = null;
}

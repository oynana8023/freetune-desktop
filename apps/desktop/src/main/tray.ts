import { app, Menu, nativeImage, Tray } from "electron";
import path from "node:path";
import { log } from "./logger";

export interface TrayHandlers {
  show(): void;
  send(action: string): void;
  quit(): void;
}

let tray: Tray | null = null;

export function initTray(handlers: TrayHandlers): void {
  if (tray) return;
  try {
    const iconPath = path.join(app.getAppPath(), "resources", "tray.png");
    let img = nativeImage.createFromPath(iconPath);
    if (img.isEmpty()) img = nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip("FreeTune");
    const menu = Menu.buildFromTemplate([
      { label: "显示主窗口", click: () => handlers.show() },
      { type: "separator" },
      { label: "播放 / 暂停", click: () => handlers.send("toggle-play") },
      { label: "上一首", click: () => handlers.send("prev") },
      { label: "下一首", click: () => handlers.send("next") },
      { type: "separator" },
      { label: "退出 FreeTune", click: () => handlers.quit() },
    ]);
    tray.setContextMenu(menu);
    tray.on("click", () => handlers.show());
    tray.on("double-click", () => handlers.show());
    log("tray", "托盘已创建");
  } catch (e) {
    log("tray", `托盘创建失败：${(e as Error).message}`);
  }
}

export function destroyTray(): void {
  try {
    tray?.destroy();
  } catch {
    // 忽略销毁失败
  }
  tray = null;
}

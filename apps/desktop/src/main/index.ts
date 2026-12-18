import { app, BrowserWindow, dialog, globalShortcut, ipcMain, screen, shell, type IpcMainInvokeEvent } from "electron";
import fs from "node:fs";
import path from "node:path";
import { classifyError } from "@freetune/hub";
import { initLogger, log } from "./logger";
import { getSettings, patchSettings } from "./settings";
import { fetchWeather, geocodeCity, resolveLocationByIp } from "./weather";
import { PluginManager } from "./pluginManager";
import {
  checkPluginUpdates,
  importLocalPluginFiles,
  installSubscription,
  parseSubscription,
  pickLocalPluginFiles,
  setPluginEnabled,
  syncPlugins,
  uninstallPlugin,
} from "./plugins";
import { attachNavigationGuards, openAllowedExternal } from "./navigation";
import { clearCredential, setCredential } from "./credentials";
import {
  addHistory,
  addToPlaylist,
  clearHistory,
  createPlaylist,
  deletePlaylist,
  exportPlaylist,
  getLibrary,
  importPlaylistFile,
  isLocalTrack,
  pickLocalFolder,
  pickLocalTracks,
  readLocalLyric,
  removeFromPlaylist,
  removeLocalTrack,
  renamePlaylist,
  toggleFavorite,
  updateLocalTrackMeta,
} from "./library";
import { clearCache, getCacheStats, localMediaUrl, registerMediaSchemes, setupMediaProtocols } from "./media";
import { destroyTray, initTray, updateTrayNowPlaying } from "./tray";
import { recordPlay, resetStats, summarize } from "./stats";
import { exportDiagnostics, getAppInfo, setBootMs } from "./diagnostics";
import { checkForUpdates, configureUpdater, getUpdaterStatus, initUpdater, quitAndInstall } from "./updater";
import {
  applySkin,
  exportSkinFile,
  getActiveSkin,
  importSkinFile,
  importSkinInteractive,
  listSkins,
  removeSkin,
  resetSkin,
  setSkinBackground,
  updateSkin,
} from "./skins";
import { importFontFile, importFontInteractive, listFonts, readFontData, removeFont } from "./fonts";
import {
  closeLyricWindow,
  configureLyricWindow,
  getLyricPrefs,
  getLyricState,
  isLyricWindowOpen,
  openLyricWindow,
  pushLyricState,
  restoreLyricWindow,
  setLyricClickThrough,
  setLyricPrefs,
  showLyricMenu,
  toggleLyricWindow,
} from "./lyricWindow";
import type {
  City,
  DesktopLyricsPrefs,
  MusicItem,
  PluginSync,
  ResolvedSkin,
  RpcResult,
  Settings,
  StatsRange,
  SkinEditPatch,
} from "../shared/types";

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;
const pluginManager = new PluginManager();
let pluginsReady: Promise<PluginSync> | null = null;
let lastPluginSync: PluginSync | null = null;
let pendingSkinFile: string | null = null;
const bootStart = Date.now();
let windowStateTimer: NodeJS.Timeout | null = null;
let rendererCrashTimes: number[] = [];

registerMediaSchemes();

process.on("uncaughtException", (err) => {
  try {
    log("crash", `uncaughtException: ${err?.stack || err}`);
  } catch {
    // 日志不可写时忽略，避免递归崩溃
  }
});

process.on("unhandledRejection", (reason) => {
  try {
    log("crash", `unhandledRejection: ${reason instanceof Error ? reason.stack : String(reason)}`);
  } catch {
    // 日志不可写时忽略
  }
});

function sendAppAction(action: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("ft:app:action", action);
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

const pluginLoader = (platform: string, code: string, credential: string) => pluginManager.load(platform, code, credential);

function bootstrapPlugins(): Promise<PluginSync> {
  if (!pluginsReady) {
    pluginsReady = syncPlugins(pluginLoader, false)
      .then((s) => {
        lastPluginSync = s;
        return s;
      })
      .catch((e) => {
        pluginsReady = null;
        throw e;
      });
  }
  return pluginsReady;
}

function reloadPlugins(): Promise<PluginSync> {
  pluginsReady = syncPlugins(pluginLoader, false)
    .then((s) => {
      lastPluginSync = s;
      return s;
    })
    .catch((e) => {
      pluginsReady = null;
      throw e;
    });
  return pluginsReady;
}

function refreshPlugins() {
  return checkPluginUpdates(pluginLoader)
    .then((res) => {
      pluginsReady = Promise.resolve(res.sync);
      lastPluginSync = res.sync;
      return res;
    })
    .catch((e) => {
      pluginsReady = null;
      throw e;
    });
}

const TITLEBAR_HEIGHT = 36;

function titleBarColors(skin: ResolvedSkin): { color: string; symbolColor: string } {
  return { color: skin.tokens.background, symbolColor: skin.tokens.textSecondary };
}

/** 窗口按钮 overlay 由系统绘制，但底色/图标色由我们控制：跟随当前皮肤同步 */
function applyTitleBarTheme(skin: ResolvedSkin): void {
  if (process.platform === "darwin") return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setTitleBarOverlay({ ...titleBarColors(skin), height: TITLEBAR_HEIGHT });
}

function validSavedWindowBounds(b: Settings["windowBounds"]): { x: number; y: number; width: number; height: number } | null {
  if (!b) return null;
  try {
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      const overlapW = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
      const overlapH = Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
      return overlapW >= 160 && overlapH >= 120;
    });
    return visible ? b : null;
  } catch {
    return null;
  }
}

function saveWindowStateNow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isFullScreen()) return;
  const b = mainWindow.getNormalBounds();
  patchSettings({
    windowBounds: { x: b.x, y: b.y, width: b.width, height: b.height },
    windowMaximized: mainWindow.isMaximized(),
  });
}

function scheduleSaveWindowState(): void {
  if (windowStateTimer) clearTimeout(windowStateTimer);
  windowStateTimer = setTimeout(() => {
    windowStateTimer = null;
    saveWindowStateNow();
  }, 400);
}

function createWindow(): void {
  let initialSkin: ResolvedSkin | null = null;
  try {
    initialSkin = getActiveSkin();
  } catch {
    initialSkin = null;
  }
  const initialColors = initialSkin ? titleBarColors(initialSkin) : { color: "#F6F8F7", symbolColor: "#5C6B67" };
  const savedSettings = getSettings();
  const savedBounds = validSavedWindowBounds(savedSettings.windowBounds);
  mainWindow = new BrowserWindow({
    ...(savedBounds ?? { width: 1280, height: 800 }),
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: initialColors.color,
    title: "FreeTune",
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset" as const }
      : {
          titleBarStyle: "hidden" as const,
          titleBarOverlay: { ...initialColors, height: TITLEBAR_HEIGHT },
        }),
    icon: path.join(app.getAppPath(), "resources", "icon.ico"),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const win = mainWindow;
  attachNavigationGuards(win.webContents, path.join(__dirname, "../renderer"));
  win.once("ready-to-show", () => {
    setBootMs(Date.now() - bootStart);
    log("boot", `主窗口就绪 ${Date.now() - bootStart}ms`);
    if (win.isDestroyed()) return;
    if (savedBounds && savedSettings.windowMaximized) win.maximize();
    win.show();
  });
  win.on("resize", scheduleSaveWindowState);
  win.on("move", scheduleSaveWindowState);
  win.on("maximize", scheduleSaveWindowState);
  win.on("unmaximize", scheduleSaveWindowState);
  win.on("close", (e) => {
    saveWindowStateNow();
    if (isQuitting) return;
    const action = getSettings().closeAction;
    if (action === "quit") return;
    e.preventDefault();
    if (action === "tray") {
      mainWindow?.hide();
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("ft:app:close-request");
  });
  win.on("closed", () => {
    if (windowStateTimer) {
      clearTimeout(windowStateTimer);
      windowStateTimer = null;
    }
    mainWindow = null;
    closeLyricWindow();
  });
  win.webContents.on("render-process-gone", (_e, details) => {
    log("crash", `渲染进程退出：${details.reason}（exitCode ${details.exitCode}）`);
    if (details.reason === "clean-exit" || isQuitting) return;
    const now = Date.now();
    rendererCrashTimes = rendererCrashTimes.filter((t) => now - t < 60000);
    rendererCrashTimes.push(now);
    if (rendererCrashTimes.length > 3) {
      log("crash", "渲染进程短时间内多次崩溃，暂停自动恢复");
      return;
    }
    setTimeout(() => {
      if (isQuitting || win.isDestroyed()) return;
      log("crash", `尝试自动恢复窗口（第 ${rendererCrashTimes.length} 次）`);
      win.webContents.reload();
    }, 600);
  });
  win.webContents.on("unresponsive", () => log("crash", "主窗口无响应"));
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) log("crash", `页面加载失败 [${code}] ${desc} ${String(url).slice(0, 160)}`);
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

type Handler = (...args: never[]) => unknown | Promise<unknown>;

async function runSafe(channel: string, run: () => unknown | Promise<unknown>): Promise<RpcResult<unknown>> {
  try {
    const data = await run();
    return { ok: true, data };
  } catch (e) {
    const info = classifyError(e);
    log("ipc", `${channel} 失败 [${info.code}] ${info.message}`);
    return { ok: false, error: { code: info.code, message: info.message } };
  }
}

function safeHandle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, (_event, ...args) => runSafe(channel, () => fn(...(args as never[]))));
}

function safeHandleWithEvent(
  channel: string,
  fn: (event: IpcMainInvokeEvent, ...args: never[]) => unknown | Promise<unknown>
): void {
  ipcMain.handle(channel, (event, ...args) => runSafe(channel, () => fn(event, ...(args as never[]))));
}

function registerIpc(): void {
  safeHandle("ft:settings:get", () => getSettings());
  safeHandle("ft:settings:set", (patch: Partial<Settings>) => patchSettings(patch ?? {}));
  safeHandle("ft:weather:resolve-location", () => resolveLocationByIp());
  safeHandle("ft:weather:geocode", (q: string) => geocodeCity(q));
  safeHandle("ft:weather:forecast", (city: City) => fetchWeather(city));
  safeHandle("ft:plugins:bootstrap", () => bootstrapPlugins());
  safeHandle("ft:plugins:search", (platform: string, query: string, page = 1, type = "music") =>
    pluginManager.call(platform, "search", [query, page, type])
  );
  safeHandle("ft:plugins:media-source", (platform: string, item: unknown, quality = "high") =>
    pluginManager.call(platform, "getMediaSource", [item, quality])
  );
  safeHandle("ft:plugins:lyric", (platform: string, item: unknown) =>
    pluginManager.call(platform, "getLyric", [item])
  );
  safeHandle("ft:plugins:refresh", () => refreshPlugins());
  safeHandle("ft:plugins:parse-subscription", (url: string) => parseSubscription(url));
  safeHandleWithEvent("ft:plugins:install-subscription", async (event, url: string, platforms: string[]) => {
    const sender = event.sender;
    const sync = await installSubscription(pluginLoader, url, platforms, (progress) => {
      if (!sender.isDestroyed()) sender.send("ft:plugins:install-progress", progress);
    });
    pluginsReady = Promise.resolve(sync);
    lastPluginSync = sync;
    return sync;
  });
  safeHandle("ft:plugins:import-local", async () => {
    const files = await pickLocalPluginFiles();
    if (files.length === 0) return null;
    const sync = await importLocalPluginFiles(pluginLoader, (code) => pluginManager.inspect(code), files);
    pluginsReady = Promise.resolve(sync);
    lastPluginSync = sync;
    return sync;
  });
  safeHandle("ft:plugins:set-enabled", async (platform: string, enabled: boolean) => {
    setPluginEnabled(platform, enabled);
    if (!enabled) await pluginManager.unload(platform).catch(() => undefined);
    return reloadPlugins();
  });
  safeHandle("ft:plugins:uninstall", async (platform: string) => {
    await pluginManager.unload(platform).catch(() => undefined);
    clearCredential(platform);
    uninstallPlugin(platform);
    return reloadPlugins();
  });
  safeHandle("ft:plugins:comments", (platform: string, item: unknown, page = 1) =>
    pluginManager.call(platform, "getMusicComments", [item, page])
  );
  safeHandle("ft:plugins:mvs", (platform: string, item: unknown, page = 1) =>
    pluginManager.call(platform, "getMusicMVs", [item, page])
  );
  safeHandle("ft:plugins:video-url", (platform: string, video: unknown, quality = "high") =>
    pluginManager.call(platform, "getVideoUrl", [video, quality])
  );
  safeHandle("ft:plugins:top-lists", (platform: string) => pluginManager.call(platform, "getTopLists", []));
  safeHandle("ft:plugins:top-list-detail", (platform: string, list: unknown, page = 1) =>
    pluginManager.call(platform, "getTopListDetail", [list, page])
  );
  safeHandle("ft:plugins:playlist-info", (platform: string, playlist: unknown, page = 1) =>
    pluginManager.call(platform, "getPlaylistInfo", [playlist, page])
  );
  safeHandle("ft:plugins:album-info", (platform: string, album: unknown, page = 1) =>
    pluginManager.call(platform, "getAlbumInfo", [album, page])
  );
  safeHandle("ft:plugins:artist-works", (platform: string, artist: unknown, page = 1, type = "music") =>
    pluginManager.call(platform, "getArtistWorks", [artist, page, type])
  );
  safeHandle("ft:plugins:artist-images", (platform: string, artist: unknown, page = 1) =>
    pluginManager.call(platform, "getArtistImages", [artist, page])
  );
  safeHandle("ft:plugins:recommend-tags", (platform: string) =>
    pluginManager.call(platform, "getRecommendPlaylistTags", [])
  );
  safeHandle("ft:plugins:recommend-playlists", (platform: string, tag: unknown, page = 1) =>
    pluginManager.call(platform, "getRecommendPlaylistsByTag", [tag, page])
  );
  safeHandle("ft:plugins:import-item", (platform: string, url: string) =>
    pluginManager.call(platform, "importMusicItem", [url])
  );
  safeHandle("ft:plugins:import-playlist", (platform: string, url: string) =>
    pluginManager.call(platform, "importPlaylist", [url])
  );

  const saveCredential = async (platform: string, raw: unknown): Promise<void> => {
    const cookie = typeof raw === "string" ? raw.trim() : "";
    if (!cookie) throw new Error("凭据为空");
    if (cookie.length > 8192) throw new Error("凭据过长（上限 8192 字符）");
    setCredential(platform, cookie);
    await pluginManager.setCredential(platform, cookie).catch((e) => {
      log("auth", `凭据同步到插件宿主失败：${(e as Error).message}`);
    });
  };
  safeHandle("ft:plugins:auth-status", (platform: string) => pluginManager.call(platform, "getAuthStatus", []));
  safeHandle("ft:plugins:login-qr-create", (platform: string) => pluginManager.call(platform, "loginQrCreate", []));
  safeHandle("ft:plugins:login-qr-poll", async (platform: string, key: string) => {
    const res = (await pluginManager.call(platform, "loginQrPoll", [key])) as
      | { status?: string; credential?: unknown }
      | null;
    if (res && res.status === "success" && typeof res.credential === "string" && res.credential.trim()) {
      await saveCredential(platform, res.credential);
    }
    return res;
  });
  safeHandle("ft:plugins:login-wx-create", (platform: string) => pluginManager.call(platform, "loginWxCreate", []));
  safeHandle("ft:plugins:login-wx-poll", (platform: string, uuid: string) =>
    pluginManager.call(platform, "loginWxPoll", [uuid])
  );
  safeHandle("ft:plugins:login-wx-finish", async (platform: string, code: string) => {
    const res = (await pluginManager.call(platform, "loginByWx", [code])) as Record<string, unknown> | null;
    if (res && typeof res === "object" && res.token) await saveCredential(platform, JSON.stringify(res));
    return res;
  });
  safeHandle("ft:plugins:set-credential", async (platform: string, cookie: string) => {
    await saveCredential(platform, cookie);
    return true;
  });
  safeHandle("ft:plugins:logout", async (platform: string) => {
    try {
      await pluginManager.call(platform, "logout", []);
    } finally {
      clearCredential(platform);
      await pluginManager.setCredential(platform, "").catch(() => undefined);
    }
    return true;
  });
  safeHandle("ft:plugins:account-info", (platform: string) => pluginManager.call(platform, "getAccountInfo", []));
  safeHandle("ft:plugins:check-in", (platform: string, force = false) =>
    pluginManager.call(platform, "checkIn", [Boolean(force)])
  );
  safeHandle("ft:library:get", () => getLibrary());
  safeHandle("ft:library:toggle-favorite", (item: MusicItem) => toggleFavorite(item));
  safeHandle("ft:library:add-history", (item: MusicItem) => addHistory(item));
  safeHandle("ft:library:clear-history", () => clearHistory());
  safeHandle("ft:library:create-playlist", (name: unknown) => createPlaylist(name));
  safeHandle("ft:library:rename-playlist", (id: string, name: unknown) => renamePlaylist(id, name));
  safeHandle("ft:library:delete-playlist", (id: string) => deletePlaylist(id));
  safeHandle("ft:library:add-to-playlist", (id: string, items: MusicItem | MusicItem[]) => addToPlaylist(id, items));
  safeHandle("ft:library:remove-from-playlist", (id: string, item: MusicItem) => removeFromPlaylist(id, item));
  safeHandle("ft:library:pick-local", () => pickLocalTracks());
  safeHandle("ft:library:pick-local-folder", () => pickLocalFolder());
  safeHandle("ft:library:remove-local", (item: MusicItem) => removeLocalTrack(item));
  safeHandle("ft:library:update-local-meta", (item: MusicItem, patch: { duration?: number }) =>
    updateLocalTrackMeta(item, patch ?? {})
  );
  safeHandle("ft:library:export-playlist", (id: string, format: string) =>
    exportPlaylist(id, format === "json" ? "json" : "m3u")
  );
  safeHandle("ft:library:import-playlist", (filePath?: string) => importPlaylistFile(filePath));
  safeHandle("ft:library:local-url", (item: MusicItem) => {
    if (!isLocalTrack(item)) throw new Error("本地曲目不在音乐库中");
    return { url: localMediaUrl(item.id) };
  });
  safeHandle("ft:library:local-lyric", (item: MusicItem) => readLocalLyric(item));
  safeHandle("ft:cache:stats", () => getCacheStats());
  safeHandle("ft:cache:clear", () => clearCache());
  safeHandle("ft:skin:list", () => listSkins());
  safeHandle("ft:skin:active", () => getActiveSkin());
  safeHandle("ft:skin:apply", (id: string) => {
    const res = applySkin(id);
    broadcastSkin(res.skin);
    return res;
  });
  safeHandle("ft:skin:import", async (filePath?: string) => {
    const res = filePath ? importSkinFile(filePath) : await importSkinInteractive();
    if (res) broadcastSkin(res.skin);
    return res;
  });
  safeHandle("ft:skin:export", (id: string) => exportSkinFile(id));
  safeHandle("ft:skin:remove", (id: string) => {
    const res = removeSkin(id);
    broadcastSkin(res.skin);
    return res;
  });
  safeHandle("ft:skin:update", (id: string, patch: SkinEditPatch) => {
    const res = updateSkin(id, patch);
    broadcastSkin(res.skin);
    return res;
  });
  safeHandle("ft:skin:set-background", async (filePath?: string) => {
    const res = await setSkinBackground(filePath);
    if (res) broadcastSkin(res.skin);
    return res;
  });
  safeHandle("ft:skin:reset", (id: string) => {
    const res = resetSkin(id);
    broadcastSkin(res.skin);
    return res;
  });
  safeHandle("ft:fonts:list", () => listFonts());
  safeHandle("ft:fonts:import", async (filePath?: string) => (filePath ? importFontFile(filePath) : await importFontInteractive()));
  safeHandle("ft:fonts:remove", (file: string) => removeFont(file));
  safeHandle("ft:fonts:data", (file: string) => readFontData(file));
  safeHandle("ft:lyrics-window:open", () => openLyricWindow());
  safeHandle("ft:lyrics-window:close", () => closeLyricWindow());
  safeHandle("ft:lyrics-window:toggle", () => toggleLyricWindow());
  safeHandle("ft:lyrics-window:is-open", () => isLyricWindowOpen());
  safeHandle("ft:lyrics-window:get-state", () => getLyricState());
  safeHandle("ft:lyrics-window:get-prefs", () => getLyricPrefs());
  safeHandle("ft:lyrics-window:set-prefs", (patch: Partial<DesktopLyricsPrefs>) => setLyricPrefs(patch ?? {}));
  safeHandle("ft:lyrics-window:menu", () => showLyricMenu());
  ipcMain.on("ft:lyrics-window:push", (_event, state: unknown) => pushLyricState(state));
  ipcMain.on("ft:lyrics-window:click-through", (_event, on: unknown) => setLyricClickThrough(Boolean(on)));

  // ---- P3 温度：听歌统计 / 应用信息 / 诊断包 / 自动更新 ----
  safeHandle("ft:stats:record", (item: MusicItem) => recordPlay(item));
  safeHandle("ft:stats:summary", (range: StatsRange) => summarize(range === "month" || range === "all" ? range : "week"));
  safeHandle("ft:stats:reset", () => resetStats());
  safeHandle("ft:stats:export-image", async (dataUrl: string, rangeLabel?: string) => {
    const prefix = "data:image/png;base64,";
    if (typeof dataUrl !== "string" || !dataUrl.startsWith(prefix)) throw new Error("仅支持 PNG 图片");
    const buffer = Buffer.from(dataUrl.slice(prefix.length), "base64");
    if (!buffer.length || buffer.length > 15 * 1024 * 1024) throw new Error("图片数据无效");
    const safeLabel = String(rangeLabel ?? "").replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 20) || "分享图";
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog({
      title: "导出听歌报告",
      defaultPath: `FreeTune-听歌报告-${safeLabel}-${stamp}.png`,
      filters: [{ name: "PNG 图片", extensions: ["png"] }],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, buffer);
    return { saved: true, path: res.filePath };
  });
  ipcMain.on("ft:app:now-playing", (_event, info: unknown) => {
    if (!info || typeof info !== "object") {
      updateTrayNowPlaying(null);
      return;
    }
    const rec = info as Record<string, unknown>;
    const title = String(rec.title ?? "").trim().slice(0, 120);
    if (!title) {
      updateTrayNowPlaying(null);
      return;
    }
    updateTrayNowPlaying({
      title,
      artist: String(rec.artist ?? "").trim().slice(0, 120),
      playing: Boolean(rec.playing),
    });
  });
  safeHandle("ft:app:info", () => getAppInfo());
  safeHandle("ft:app:reveal", async (target: string, filePath?: string) => {
    if (typeof filePath === "string" && filePath) {
      shell.showItemInFolder(filePath);
      return true;
    }
    const info = getAppInfo();
    const dir = target === "logs" ? info.logsDir : target === "diagnostics" ? info.diagnosticsDir : info.dataDir;
    fs.mkdirSync(dir, { recursive: true });
    const err = await shell.openPath(dir);
    if (err) throw new Error(`打不开目录：${err}`);
    return true;
  });
  safeHandle("ft:app:close-choice", (action: "tray" | "quit" | "cancel", remember?: boolean) => {
    if (action !== "tray" && action !== "quit" && action !== "cancel") return false;
    if (remember && action !== "cancel") patchSettings({ closeAction: action });
    if (action === "tray") {
      mainWindow?.hide();
    } else if (action === "quit") {
      isQuitting = true;
      app.quit();
    }
    return true;
  });
  safeHandle("ft:app:open-external", async (url: string) => openAllowedExternal(url));
  safeHandle("ft:diag:export", () =>
    exportDiagnostics(lastPluginSync?.metas ?? [], lastPluginSync?.manifestVersion ?? "")
  );
  safeHandle("ft:updater:status", () => getUpdaterStatus());
  safeHandle("ft:updater:check", () => checkForUpdates());
  safeHandle("ft:updater:install", () => {
    quitAndInstall();
    return true;
  });
}

function broadcastSkin(skin: ResolvedSkin): void {
  applyTitleBarTheme(skin);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("ft:skin:changed", skin);
}

function skinFileFromArgv(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!/\.fskin$/i.test(arg)) continue;
    const full = path.resolve(arg);
    try {
      if (fs.existsSync(full)) return full;
    } catch {
      // 忽略无法访问的参数
    }
  }
  return null;
}

/** 双击 .fskin（或命令行带文件参数启动）时安装并即时换肤 */
function installSkinFromArgv(argv: string[]): void {
  const file = skinFileFromArgv(argv);
  if (!file) return;
  try {
    const res = importSkinFile(file);
    broadcastSkin(res.skin);
    log("skin", `外部打开皮肤包：${res.skin.name}`);
  } catch (e) {
    log("skin", `外部打开皮肤包失败：${e instanceof Error ? e.message : e}`);
  }
}

app.setName("FreeTune");

// 运行数据不落 C 盘：显式指定，打包后放 exe 旁边的 FreeTuneData/，开发态放 apps/desktop/.userdata/
function resolveDataDir(): string {
  if (process.env.FREETUNE_DATA_DIR) return process.env.FREETUNE_DATA_DIR;
  if (app.isPackaged) {
    const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
    return path.join(portableDir || path.dirname(app.getPath("exe")), "FreeTuneData");
  }
  return path.join(app.getAppPath(), ".userdata");
}
app.setPath("userData", resolveDataDir());

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    installSkinFromArgv(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on("open-file", (event, filePath) => {
    event.preventDefault();
    if (/\.fskin$/i.test(filePath)) {
      if (app.isReady() && mainWindow) installSkinFromArgv(["", filePath]);
      else pendingSkinFile = filePath;
    }
  });

  void app.whenReady().then(() => {
    initLogger();
    setupMediaProtocols();
    configureLyricWindow({ getMainWindow: () => mainWindow });
    configureUpdater((s) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("ft:updater:status", s);
    });
    initUpdater();
    registerIpc();
    createWindow();
    initTray({
      show: showMainWindow,
      send: sendAppAction,
      quit: () => app.quit(),
    });
    try {
      globalShortcut.register("CommandOrControl+Alt+Space", () => sendAppAction("toggle-play"));
      globalShortcut.register("CommandOrControl+Alt+M", showMainWindow);
      log("shortcut", "全局快捷键已注册（Ctrl+Alt+Space 播放/暂停，Ctrl+Alt+M 显示窗口）");
    } catch (e) {
      log("shortcut", `全局快捷键注册失败：${(e as Error).message}`);
    }
    installSkinFromArgv(process.argv);
    if (pendingSkinFile) {
      installSkinFromArgv(["", pendingSkinFile]);
      pendingSkinFile = null;
    }
    restoreLyricWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("before-quit", () => {
    isQuitting = true;
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    destroyTray();
  });
}

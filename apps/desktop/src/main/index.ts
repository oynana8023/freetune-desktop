import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { classifyError } from "@freetune/hub";
import { initLogger, log } from "./logger";
import { getSettings, patchSettings } from "./settings";
import { fetchWeather, geocodeCity, resolveLocationByIp } from "./weather";
import { PluginManager } from "./pluginManager";
import { preparePlugins } from "./plugins";
import { addHistory, clearHistory, getLibrary, toggleFavorite } from "./library";
import type { City, MusicItem, PluginMeta, RpcResult, Settings } from "../shared/types";

let mainWindow: BrowserWindow | null = null;
const pluginManager = new PluginManager();
let pluginsReady: Promise<PluginMeta[]> | null = null;

function bootstrapPlugins(): Promise<PluginMeta[]> {
  if (!pluginsReady) {
    pluginsReady = preparePlugins((platform, code) => pluginManager.load(platform, code)).catch((e) => {
      pluginsReady = null;
      throw e;
    });
  }
  return pluginsReady;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#F6F8F7",
    title: "FreeTune",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

type Handler = (...args: never[]) => unknown | Promise<unknown>;

function safeHandle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, async (_event, ...args): Promise<RpcResult<unknown>> => {
    try {
      const data = await fn(...(args as never[]));
      return { ok: true, data };
    } catch (e) {
      const info = classifyError(e);
      log("ipc", `${channel} 失败 [${info.code}] ${info.message}`);
      return { ok: false, error: { code: info.code, message: info.message } };
    }
  });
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
  safeHandle("ft:library:get", () => getLibrary());
  safeHandle("ft:library:toggle-favorite", (item: MusicItem) => toggleFavorite(item));
  safeHandle("ft:library:add-history", (item: MusicItem) => addHistory(item));
  safeHandle("ft:library:clear-history", () => clearHistory());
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
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(() => {
    initLogger();
    registerIpc();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

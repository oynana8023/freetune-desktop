import { BrowserWindow, Menu, screen } from "electron";
import path from "node:path";
import { log } from "./logger";
import { attachNavigationGuards } from "./navigation";
import { getSettings, patchSettings } from "./settings";
import type {
  DesktopLyricLine,
  DesktopLyricsBounds,
  DesktopLyricsPrefs,
  DesktopLyricsState,
} from "../shared/types";

const WIN_WIDTH = 860;
const WIN_HEIGHT = 172;
const FONT_MIN = 16;
const FONT_MAX = 48;
const OPACITY_MIN = 0.25;
const OPACITY_MAX = 1;
const FONT_STEP = 4;
const OPACITY_STEP = 0.1;

const EMPTY_STATE: DesktopLyricsState = {
  title: "",
  artist: "",
  lines: [],
  currentTime: 0,
  playing: false,
  theme: {},
};

let win: BrowserWindow | null = null;
let lastState: DesktopLyricsState = EMPTY_STATE;
let clickThrough = true;
let boundsTimer: NodeJS.Timeout | null = null;
let getMainWindow: () => BrowserWindow | null = () => null;

export function configureLyricWindow(opts: { getMainWindow: () => BrowserWindow | null }): void {
  getMainWindow = opts.getMainWindow;
}

function sendToMain(channel: string, payload: unknown): void {
  const m = getMainWindow();
  if (m && !m.isDestroyed()) m.webContents.send(channel, payload);
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function normalizePrefs(raw: Partial<DesktopLyricsPrefs> | undefined): DesktopLyricsPrefs {
  const r = raw ?? {};
  return {
    open: Boolean(r.open),
    locked: Boolean(r.locked),
    fontSize: clamp(Number.isFinite(r.fontSize) ? Number(r.fontSize) : 28, FONT_MIN, FONT_MAX),
    opacity: clamp(Number.isFinite(r.opacity) ? Number(r.opacity) : 0.85, OPACITY_MIN, OPACITY_MAX),
    bounds: validBounds(r.bounds) ? r.bounds! : null,
    align: r.align === "left" ? "left" : "center",
    showTranslation: r.showTranslation !== false,
    fontWeight: r.fontWeight === "normal" ? "normal" : "bold",
  };
}

function validBounds(b: unknown): b is DesktopLyricsBounds {
  if (!b || typeof b !== "object") return false;
  const r = b as Record<string, unknown>;
  return ["x", "y", "width", "height"].every((k) => typeof r[k] === "number" && Number.isFinite(r[k]));
}

export function getLyricPrefs(): DesktopLyricsPrefs {
  return normalizePrefs(getSettings().desktopLyrics);
}

function sendPrefs(prefs: DesktopLyricsPrefs): void {
  if (win && !win.isDestroyed()) win.webContents.send("ft:lyrics-window:prefs", prefs);
  sendToMain("ft:lyrics-window:prefs", prefs);
}

function applyClickThrough(): void {
  if (!win || win.isDestroyed()) return;
  const locked = getLyricPrefs().locked;
  if (locked) win.setIgnoreMouseEvents(clickThrough, { forward: true });
  else win.setIgnoreMouseEvents(false);
}

export function setLyricPrefs(patch: Partial<DesktopLyricsPrefs>): DesktopLyricsPrefs {
  const next = normalizePrefs({ ...getLyricPrefs(), ...patch });
  patchSettings({ desktopLyrics: next });
  if (patch.locked === true) clickThrough = true;
  if (patch.locked === false) clickThrough = false;
  applyClickThrough();
  sendPrefs(next);
  return next;
}

export function setLyricClickThrough(on: boolean): void {
  clickThrough = Boolean(on);
  applyClickThrough();
}

function saveBounds(w: BrowserWindow): void {
  if (boundsTimer) clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    boundsTimer = null;
    if (w.isDestroyed() || win !== w) return;
    const b = w.getBounds();
    const cur = getLyricPrefs();
    patchSettings({ desktopLyrics: { ...cur, bounds: { x: b.x, y: b.y, width: b.width, height: b.height } } });
  }, 350);
}

function initialPosition(saved: DesktopLyricsBounds | null): { x: number; y: number } {
  const area = screen.getPrimaryDisplay().workArea;
  const fallback = {
    x: Math.round(area.x + (area.width - WIN_WIDTH) / 2),
    y: Math.round(area.y + area.height - WIN_HEIGHT - 88),
  };
  if (!saved) return fallback;
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return (
      saved.x < a.x + a.width - 96 &&
      saved.x + WIN_WIDTH > a.x + 96 &&
      saved.y < a.y + a.height - 48 &&
      saved.y + WIN_HEIGHT > a.y
    );
  });
  return visible ? { x: Math.round(saved.x), y: Math.round(saved.y) } : fallback;
}

function loadLyricRenderer(w: BrowserWindow): void {
  if (process.env.ELECTRON_RENDERER_URL) {
    void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/desktop-lyrics.html`);
  } else {
    void w.loadFile(path.join(__dirname, "../renderer/desktop-lyrics.html"));
  }
}

function createLyricWindow(): BrowserWindow {
  if (win && !win.isDestroyed()) return win;
  const prefs = getLyricPrefs();
  const { x, y } = initialPosition(prefs.bounds);
  const w = new BrowserWindow({
    x,
    y,
    width: WIN_WIDTH,
    height: WIN_HEIGHT,
    minWidth: 420,
    minHeight: 112,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    autoHideMenuBar: true,
    title: "FreeTune 桌面歌词",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win = w;
  attachNavigationGuards(w.webContents, path.join(__dirname, "../renderer"));
  clickThrough = prefs.locked;
  w.setAlwaysOnTop(true, "floating");
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  w.once("ready-to-show", () => {
    if (w.isDestroyed()) return;
    applyClickThrough();
    w.showInactive();
  });
  w.webContents.on("did-finish-load", () => {
    if (w.isDestroyed()) return;
    w.webContents.send("ft:lyrics-window:state", lastState);
    w.webContents.send("ft:lyrics-window:prefs", getLyricPrefs());
  });
  w.on("moved", () => saveBounds(w));
  w.on("resized", () => saveBounds(w));
  w.on("closed", () => {
    if (boundsTimer) {
      clearTimeout(boundsTimer);
      boundsTimer = null;
    }
    if (win !== w) return;
    win = null;
    clickThrough = true;
    const cur = getLyricPrefs();
    if (cur.open) {
      patchSettings({ desktopLyrics: { ...cur, open: false } });
      sendToMain("ft:lyrics-window:open-changed", false);
      log("lyrics-window", "窗口被外部关闭");
    }
  });
  loadLyricRenderer(w);
  return w;
}

export function isLyricWindowOpen(): boolean {
  return Boolean(win && !win.isDestroyed());
}

export function openLyricWindow(): boolean {
  const prefs = getLyricPrefs();
  if (!prefs.open) patchSettings({ desktopLyrics: { ...prefs, open: true } });
  const w = createLyricWindow();
  if (w.isMinimized()) w.restore();
  if (!w.isDestroyed() && !w.webContents.isLoading()) {
    w.webContents.send("ft:lyrics-window:state", lastState);
    w.webContents.send("ft:lyrics-window:prefs", getLyricPrefs());
  }
  w.showInactive();
  sendToMain("ft:lyrics-window:open-changed", true);
  log("lyrics-window", "已打开桌面歌词");
  return true;
}

export function closeLyricWindow(): boolean {
  const w = win;
  win = null;
  clickThrough = true;
  if (w && !w.isDestroyed()) w.close();
  const prefs = getLyricPrefs();
  if (prefs.open) patchSettings({ desktopLyrics: { ...prefs, open: false } });
  sendToMain("ft:lyrics-window:open-changed", false);
  return false;
}

export function toggleLyricWindow(): boolean {
  return isLyricWindowOpen() ? closeLyricWindow() : openLyricWindow();
}

/** 启动时若上次没关，则恢复悬窗 */
export function restoreLyricWindow(): void {
  if (getLyricPrefs().open) openLyricWindow();
}

function sanitizeState(input: unknown): DesktopLyricsState {
  const rec = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const rawLines = Array.isArray(rec.lines) ? rec.lines.slice(0, 500) : [];
  const lines: DesktopLyricLine[] = [];
  for (const l of rawLines) {
    const r = (l && typeof l === "object" ? l : {}) as Record<string, unknown>;
    const time = Number(r.time);
    if (!Number.isFinite(time)) continue;
    const trans = typeof r.trans === "string" && r.trans.trim() ? r.trans.slice(0, 300) : undefined;
    lines.push(trans ? { time, text: String(r.text ?? "").slice(0, 300), trans } : { time, text: String(r.text ?? "").slice(0, 300) });
  }
  const theme: Record<string, string> = {};
  if (rec.theme && typeof rec.theme === "object") {
    for (const [k, v] of Object.entries(rec.theme as Record<string, unknown>)) {
      if (!/^--[a-z0-9-]{1,40}$/.test(k)) continue;
      if (typeof v === "string" && v.length <= 120) theme[k] = v;
    }
  }
  return {
    title: String(rec.title ?? "").slice(0, 200),
    artist: String(rec.artist ?? "").slice(0, 200),
    lines,
    currentTime: Number.isFinite(Number(rec.currentTime)) ? Number(rec.currentTime) : 0,
    playing: Boolean(rec.playing),
    theme,
  };
}

export function pushLyricState(state: unknown): void {
  lastState = sanitizeState(state);
  if (win && !win.isDestroyed()) win.webContents.send("ft:lyrics-window:state", lastState);
}

export function getLyricState(): DesktopLyricsState {
  return lastState;
}

export function showLyricMenu(): void {
  const w = win;
  if (!w || w.isDestroyed()) return;
  const p = getLyricPrefs();
  const menu = Menu.buildFromTemplate([
    {
      label: p.locked ? "解锁（可拖动、可点击）" : "锁定（鼠标穿透）",
      click: () => setLyricPrefs({ locked: !p.locked }),
    },
    { type: "separator" },
    { label: "放大字号", enabled: p.fontSize < FONT_MAX, click: () => setLyricPrefs({ fontSize: p.fontSize + FONT_STEP }) },
    { label: "缩小字号", enabled: p.fontSize > FONT_MIN, click: () => setLyricPrefs({ fontSize: p.fontSize - FONT_STEP }) },
    { label: "更透明", enabled: p.opacity > OPACITY_MIN, click: () => setLyricPrefs({ opacity: p.opacity - OPACITY_STEP }) },
    { label: "更不透明", enabled: p.opacity < OPACITY_MAX, click: () => setLyricPrefs({ opacity: p.opacity + OPACITY_STEP }) },
    { type: "separator" },
    { label: "关闭桌面歌词", click: () => closeLyricWindow() },
  ]);
  menu.popup({ window: w });
}

export const LYRIC_LIMITS = { FONT_MIN, FONT_MAX, OPACITY_MIN, OPACITY_MAX, FONT_STEP, OPACITY_STEP };

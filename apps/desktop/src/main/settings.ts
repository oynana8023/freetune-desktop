import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_DAY_SKIN, DEFAULT_NIGHT_SKIN } from "../shared/defaults";
import type { AppearancePrefs, DesktopLyricsPrefs, Settings, WindowBounds } from "../shared/types";

export const DEFAULT_DESKTOP_LYRICS: DesktopLyricsPrefs = {
  open: false,
  locked: false,
  fontSize: 28,
  opacity: 0.85,
  bounds: null,
  align: "center",
  showTranslation: true,
  fontWeight: "bold",
};

function normalizeWindowBounds(b: unknown): WindowBounds | null {
  if (!b || typeof b !== "object") return null;
  const r = b as Record<string, unknown>;
  const x = Number(r.x);
  const y = Number(r.y);
  const width = Number(r.width);
  const height = Number(r.height);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width < 1024 || height < 680 || width > 8000 || height > 8000) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

export const DEFAULT_APPEARANCE: AppearancePrefs = {
  uiFont: null,
  lyricFont: null,
  uiScale: 1,
  lyricSize: 28,
  lyricColor: null,
  motion: "system",
  lyricAlign: "follow",
  showTranslation: true,
};

const FONT_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function normalizeAppearance(raw: Partial<AppearancePrefs> | null | undefined): AppearancePrefs {
  const base = raw ?? {};
  const clamp = (v: unknown, min: number, max: number, dflt: number): number => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : dflt;
    return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
  };
  const font = (v: unknown): string | null => (typeof v === "string" && FONT_FILE_RE.test(v) ? v : null);
  return {
    uiFont: font(base.uiFont),
    lyricFont: font(base.lyricFont),
    uiScale: clamp(base.uiScale, 0.9, 1.25, 1),
    lyricSize: Math.round(clamp(base.lyricSize, 24, 44, 28)),
    lyricColor:
      typeof base.lyricColor === "string" && /^#[0-9a-f]{6}$/i.test(base.lyricColor)
        ? base.lyricColor.toLowerCase()
        : null,
    motion: base.motion === "reduce" || base.motion === "off" ? base.motion : "system",
    lyricAlign: base.lyricAlign === "center" || base.lyricAlign === "left" ? base.lyricAlign : "follow",
    showTranslation: base.showTranslation !== false,
  };
}

const DEFAULTS: Settings = {
  locationConsent: null,
  city: null,
  activeSkin: DEFAULT_DAY_SKIN,
  desktopLyrics: DEFAULT_DESKTOP_LYRICS,
  autoTheme: false,
  daySkinId: DEFAULT_DAY_SKIN,
  nightSkinId: DEFAULT_NIGHT_SKIN,
  closeAction: "ask",
  appearance: DEFAULT_APPEARANCE,
  windowBounds: null,
  windowMaximized: false,
};
let cached: Settings | null = null;

function settingsFile(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

function normalize(raw: Partial<Settings> | null | undefined): Settings {
  const base = raw ?? {};
  const dl: Partial<DesktopLyricsPrefs> = base.desktopLyrics ?? {};
  const merged: Settings = {
    ...DEFAULTS,
    ...base,
    desktopLyrics: {
      ...DEFAULT_DESKTOP_LYRICS,
      ...dl,
      align: dl.align === "left" ? "left" : "center",
      showTranslation: dl.showTranslation !== false,
      fontWeight: dl.fontWeight === "normal" ? "normal" : "bold",
    },
    appearance: normalizeAppearance({ ...DEFAULT_APPEARANCE, ...(base.appearance ?? {}) }),
    windowBounds: normalizeWindowBounds(base.windowBounds),
    windowMaximized: base.windowMaximized === true,
  };
  if (typeof merged.autoTheme !== "boolean") merged.autoTheme = DEFAULTS.autoTheme;
  if (!merged.daySkinId) merged.daySkinId = DEFAULTS.daySkinId;
  if (!merged.nightSkinId) merged.nightSkinId = DEFAULTS.nightSkinId;
  if (merged.closeAction !== "ask" && merged.closeAction !== "tray" && merged.closeAction !== "quit") {
    merged.closeAction = "ask";
  }
  return merged;
}

export function getSettings(): Settings {
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), "utf8")) as Partial<Settings>;
    cached = normalize(raw);
  } catch {
    cached = normalize(null);
  }
  return cached;
}

export function patchSettings(patch: Partial<Settings>): Settings {
  const cur = getSettings();
  const next = normalize({
    ...cur,
    ...patch,
    desktopLyrics: { ...cur.desktopLyrics, ...(patch.desktopLyrics ?? {}) },
    appearance: { ...cur.appearance, ...(patch.appearance ?? {}) },
  });
  cached = next;
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, file);
  return next;
}

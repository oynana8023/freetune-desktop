import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_DAY_SKIN, DEFAULT_NIGHT_SKIN } from "../shared/defaults";
import type { DesktopLyricsPrefs, Settings } from "../shared/types";

export const DEFAULT_DESKTOP_LYRICS: DesktopLyricsPrefs = {
  open: false,
  locked: false,
  fontSize: 28,
  opacity: 0.85,
  bounds: null,
};

const DEFAULTS: Settings = {
  locationConsent: null,
  city: null,
  activeSkin: DEFAULT_DAY_SKIN,
  desktopLyrics: DEFAULT_DESKTOP_LYRICS,
  autoTheme: false,
  daySkinId: DEFAULT_DAY_SKIN,
  nightSkinId: DEFAULT_NIGHT_SKIN,
  closeAction: "ask",
};
let cached: Settings | null = null;

function settingsFile(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

function normalize(raw: Partial<Settings> | null | undefined): Settings {
  const base = raw ?? {};
  const merged: Settings = {
    ...DEFAULTS,
    ...base,
    desktopLyrics: { ...DEFAULT_DESKTOP_LYRICS, ...(base.desktopLyrics ?? {}) },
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
  });
  cached = next;
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, file);
  return next;
}

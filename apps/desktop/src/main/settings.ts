import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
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
  activeSkin: "morning-fog",
  desktopLyrics: DEFAULT_DESKTOP_LYRICS,
};
let cached: Settings | null = null;

function settingsFile(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

function normalize(raw: Partial<Settings> | null | undefined): Settings {
  const base = raw ?? {};
  return {
    ...DEFAULTS,
    ...base,
    desktopLyrics: { ...DEFAULT_DESKTOP_LYRICS, ...(base.desktopLyrics ?? {}) },
  };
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
  const next: Settings = {
    ...cur,
    ...patch,
    desktopLyrics: { ...cur.desktopLyrics, ...(patch.desktopLyrics ?? {}) },
  };
  cached = next;
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2), "utf8");
  return next;
}

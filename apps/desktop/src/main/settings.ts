import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { Settings } from "../shared/types";

const DEFAULTS: Settings = { locationConsent: null, city: null };
let cached: Settings | null = null;

function settingsFile(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

export function getSettings(): Settings {
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), "utf8")) as Partial<Settings>;
    cached = { ...DEFAULTS, ...raw };
  } catch {
    cached = { ...DEFAULTS };
  }
  return cached;
}

export function patchSettings(patch: Partial<Settings>): Settings {
  const next: Settings = { ...getSettings(), ...patch };
  cached = next;
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2), "utf8");
  return next;
}

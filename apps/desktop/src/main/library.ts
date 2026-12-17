import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { LibraryData, MusicItem } from "../shared/types";

const MAX_HISTORY = 200;
let cached: LibraryData | null = null;

function libraryFile(): string {
  return path.join(app.getPath("userData"), "library.json");
}

function keyOf(item: MusicItem): string {
  return `${item.platform}:${item.id}`;
}

function load(): LibraryData {
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(libraryFile(), "utf8")) as Partial<LibraryData>;
    cached = {
      favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
      history: Array.isArray(raw.history) ? raw.history : [],
    };
  } catch {
    cached = { favorites: [], history: [] };
  }
  return cached;
}

function save(next: LibraryData): LibraryData {
  cached = next;
  const file = libraryFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, file);
  return next;
}

export function getLibrary(): LibraryData {
  return load();
}

export function toggleFavorite(item: MusicItem): LibraryData {
  const data = load();
  const key = keyOf(item);
  const exists = data.favorites.some((f) => keyOf(f) === key);
  const favorites = exists
    ? data.favorites.filter((f) => keyOf(f) !== key)
    : [item, ...data.favorites];
  return save({ ...data, favorites });
}

export function addHistory(item: MusicItem): LibraryData {
  const data = load();
  const key = keyOf(item);
  const history = [item, ...data.history.filter((h) => keyOf(h) !== key)].slice(0, MAX_HISTORY);
  return save({ ...data, history });
}

export function clearHistory(): LibraryData {
  const data = load();
  return save({ ...data, history: [] });
}

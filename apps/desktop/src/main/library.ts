import { app, dialog } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { LibraryData, MusicItem, Playlist } from "../shared/types";

const MAX_HISTORY = 200;
const MAX_PLAYLISTS = 50;
const MAX_PLAYLIST_ITEMS = 2000;
const MAX_LOCAL_TRACKS = 500;
const MAX_NAME_LEN = 40;
export const LOCAL_AUDIO_EXTS = [".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".webm"];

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
      playlists: Array.isArray(raw.playlists)
        ? raw.playlists
            .filter((p) => p && typeof p.id === "string" && typeof p.name === "string")
            .map((p) => ({
              id: p.id,
              name: p.name,
              createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
              items: Array.isArray(p.items) ? p.items : [],
            }))
        : [],
      localTracks: Array.isArray(raw.localTracks) ? raw.localTracks : [],
    };
  } catch {
    cached = { favorites: [], history: [], playlists: [], localTracks: [] };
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

function cleanName(name: unknown): string {
  const text = String(name ?? "").trim();
  if (!text) throw new Error("歌单名不能为空");
  if (text.length > MAX_NAME_LEN) throw new Error(`歌单名最多 ${MAX_NAME_LEN} 个字`);
  return text;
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

/* ---------- 自定义歌单 ---------- */

export function createPlaylist(name: unknown): LibraryData {
  const data = load();
  const clean = cleanName(name);
  if (data.playlists.length >= MAX_PLAYLISTS) throw new Error(`歌单数量已达上限（${MAX_PLAYLISTS} 个）`);
  if (data.playlists.some((p) => p.name === clean)) throw new Error("已经有同名歌单了");
  const playlist: Playlist = {
    id: `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    createdAt: Date.now(),
    items: [],
  };
  return save({ ...data, playlists: [...data.playlists, playlist] });
}

export function renamePlaylist(id: string, name: unknown): LibraryData {
  const data = load();
  const clean = cleanName(name);
  const target = data.playlists.find((p) => p.id === id);
  if (!target) throw new Error("歌单不存在");
  if (data.playlists.some((p) => p.id !== id && p.name === clean)) throw new Error("已经有同名歌单了");
  return save({
    ...data,
    playlists: data.playlists.map((p) => (p.id === id ? { ...p, name: clean } : p)),
  });
}

export function deletePlaylist(id: string): LibraryData {
  const data = load();
  if (!data.playlists.some((p) => p.id === id)) throw new Error("歌单不存在");
  return save({ ...data, playlists: data.playlists.filter((p) => p.id !== id) });
}

export function addToPlaylist(id: string, items: MusicItem | MusicItem[]): LibraryData {
  const data = load();
  const target = data.playlists.find((p) => p.id === id);
  if (!target) throw new Error("歌单不存在");
  const incoming = Array.isArray(items) ? items : [items];
  const seen = new Set(target.items.map(keyOf));
  const added: MusicItem[] = [];
  for (const item of incoming) {
    if (!item || typeof item !== "object") continue;
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(item);
  }
  if (!added.length) return data;
  const merged = [...target.items, ...added].slice(0, MAX_PLAYLIST_ITEMS);
  return save({
    ...data,
    playlists: data.playlists.map((p) => (p.id === id ? { ...p, items: merged } : p)),
  });
}

export function removeFromPlaylist(id: string, item: MusicItem): LibraryData {
  const data = load();
  const target = data.playlists.find((p) => p.id === id);
  if (!target) throw new Error("歌单不存在");
  const key = keyOf(item);
  return save({
    ...data,
    playlists: data.playlists.map((p) =>
      p.id === id ? { ...p, items: p.items.filter((x) => keyOf(x) !== key) } : p
    ),
  });
}

/* ---------- 本地音乐 ---------- */

function localItem(filePath: string): MusicItem {
  const full = path.resolve(filePath);
  const ext = path.extname(full);
  const base = path.basename(full, ext).trim();
  return {
    id: full,
    platform: "local",
    title: base || path.basename(full),
    artist: "本地文件",
    album: "本地音乐",
    duration: 0,
    path: full,
  };
}

export async function pickLocalTracks(): Promise<LibraryData | null> {
  const res = await dialog.showOpenDialog({
    title: "添加本地音乐",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "音频文件", extensions: LOCAL_AUDIO_EXTS.map((e) => e.slice(1)) }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const data = load();
  const seen = new Set(data.localTracks.map((t) => t.id));
  const added: MusicItem[] = [];
  for (const file of res.filePaths) {
    const full = path.resolve(file);
    const ext = path.extname(full).toLowerCase();
    if (!LOCAL_AUDIO_EXTS.includes(ext) || seen.has(full)) continue;
    try {
      if (!fs.statSync(full).isFile()) continue;
    } catch {
      continue;
    }
    seen.add(full);
    added.push(localItem(full));
  }
  if (!added.length) return data;
  return save({ ...data, localTracks: [...added, ...data.localTracks].slice(0, MAX_LOCAL_TRACKS) });
}

export function removeLocalTrack(item: MusicItem): LibraryData {
  const data = load();
  const id = String(item?.id ?? "");
  if (item?.platform !== "local" || !id) throw new Error("不是本地曲目");
  return save({ ...data, localTracks: data.localTracks.filter((t) => t.id !== id) });
}

export function isLocalTrack(item: unknown): item is MusicItem {
  if (!item || typeof item !== "object") return false;
  const it = item as MusicItem;
  if (it.platform !== "local" || typeof it.id !== "string") return false;
  return load().localTracks.some((t) => t.id === it.id);
}

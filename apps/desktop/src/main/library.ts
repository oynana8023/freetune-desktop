import { app, dialog } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { LibraryData, MusicItem, Playlist } from "../shared/types";
import { LOCAL_AUDIO_EXTS } from "./localExts";
import { probeAudioFile } from "./localMeta";
import { parsePlaylistContent, playlistToJson, playlistToM3u } from "./playlistFiles";

export { LOCAL_AUDIO_EXTS };

const MAX_HISTORY = 200;
const MAX_PLAYLISTS = 50;
const MAX_PLAYLIST_ITEMS = 2000;
const MAX_LOCAL_TRACKS = 500;
const MAX_NAME_LEN = 40;
const COVER_MIME_EXT: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png" };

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

export function getLocalCoverDir(): string {
  return path.join(app.getPath("userData"), "local-covers");
}

function saveLocalCover(filePath: string, cover: { data: Buffer; mime: string }): string | null {
  const ext = COVER_MIME_EXT[cover.mime.toLowerCase()];
  if (!ext) return null;
  try {
    const stat = fs.statSync(filePath);
    const dir = getLocalCoverDir();
    fs.mkdirSync(dir, { recursive: true });
    const hash = crypto
      .createHash("sha1")
      .update(`${path.resolve(filePath)}|${stat.size}|${Math.round(stat.mtimeMs)}`)
      .digest("hex")
      .slice(0, 20);
    const out = path.join(dir, `${hash}${ext}`);
    if (!fs.existsSync(out)) fs.writeFileSync(out, cover.data);
    return out;
  } catch {
    return null;
  }
}

const FOLDER_COVER_NAMES = ["cover", "folder"] as const;
const FOLDER_COVER_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};
const MAX_FOLDER_COVER = 6 * 1024 * 1024;

function readFolderCover(filePath: string): string | null {
  for (const name of FOLDER_COVER_NAMES) {
    for (const ext of Object.keys(FOLDER_COVER_MIME)) {
      const candidate = path.join(path.dirname(filePath), `${name}${ext}`);
      try {
        const stat = fs.statSync(candidate);
        if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_FOLDER_COVER) continue;
        const saved = saveLocalCover(candidate, {
          data: fs.readFileSync(candidate),
          mime: FOLDER_COVER_MIME[ext],
        });
        if (saved) return `ft-cover://local?p=${encodeURIComponent(saved)}`;
      } catch {
        /* try next candidate */
      }
    }
  }
  return null;
}

function localItem(filePath: string): MusicItem {
  const full = path.resolve(filePath);
  const ext = path.extname(full);
  const base = path.basename(full, ext).trim();
  const meta = probeAudioFile(full);
  const item: MusicItem = {
    id: full,
    platform: "local",
    title: meta.title?.trim() || base || path.basename(full),
    artist: meta.artist?.trim() || "本地文件",
    album: meta.album?.trim() || "本地音乐",
    duration: meta.duration && meta.duration > 0 ? Math.round(meta.duration * 10) / 10 : 0,
    path: full,
  };
  if (meta.cover) {
    const coverFile = saveLocalCover(full, meta.cover);
    if (coverFile) item.artwork = `ft-cover://local?p=${encodeURIComponent(coverFile)}`;
  }
  if (!item.artwork) {
    const folderCover = readFolderCover(full);
    if (folderCover) item.artwork = folderCover;
  }
  return item;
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

function scanAudioFolder(root: string): string[] {
  const found: string[] = [];
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (queue.length && found.length < MAX_LOCAL_TRACKS && visited < 4000) {
    const { dir, depth } = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      visited += 1;
      if (visited > 4000) break;
      if (entry.isDirectory()) {
        if (depth < 8) queue.push({ dir: full, depth: depth + 1 });
      } else if (entry.isFile() && LOCAL_AUDIO_EXTS.includes(path.extname(entry.name).toLowerCase())) {
        found.push(full);
        if (found.length >= MAX_LOCAL_TRACKS) break;
      }
    }
  }
  return found;
}

export async function pickLocalFolder(): Promise<LibraryData | null> {
  const res = await dialog.showOpenDialog({
    title: "选择音乐文件夹",
    properties: ["openDirectory"],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const data = load();
  const seen = new Set(data.localTracks.map((t) => t.id));
  const added: MusicItem[] = [];
  for (const file of scanAudioFolder(path.resolve(res.filePaths[0]))) {
    if (seen.has(file) || added.length >= MAX_LOCAL_TRACKS) continue;
    seen.add(file);
    added.push(localItem(file));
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

export function updateLocalTrackMeta(item: MusicItem, patch: { duration?: number }): LibraryData {
  const data = load();
  const id = String(item?.id ?? "");
  if (item?.platform !== "local" || !id) return data;
  const duration = Number(patch?.duration);
  if (!Number.isFinite(duration) || duration <= 0) return data;
  const rounded = Math.round(duration * 10) / 10;
  let changed = false;
  const localTracks = data.localTracks.map((t) => {
    if (t.id !== id) return t;
    if (Math.abs((t.duration || 0) - rounded) < 0.2) return t;
    changed = true;
    return { ...t, duration: rounded };
  });
  return changed ? save({ ...data, localTracks }) : data;
}

/* ---------- 歌单导入导出 ---------- */

function safeFileName(name: string): string {
  return (name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "歌单").slice(0, 60);
}

export async function exportPlaylist(id: string, format: string): Promise<{ saved: boolean; path?: string }> {
  const data = load();
  const pl = data.playlists.find((p) => p.id === id);
  if (!pl) throw new Error("歌单不存在");
  const asJson = format === "json";
  const res = await dialog.showSaveDialog({
    title: asJson ? "导出歌单为 JSON" : "导出歌单为 M3U",
    defaultPath: `${safeFileName(pl.name)}.${asJson ? "json" : "m3u"}`,
    filters: asJson
      ? [{ name: "FreeTune 歌单 JSON", extensions: ["json"] }]
      : [{ name: "M3U 播放列表", extensions: ["m3u", "m3u8"] }],
  });
  if (res.canceled || !res.filePath) return { saved: false };
  fs.writeFileSync(res.filePath, asJson ? playlistToJson(pl) : playlistToM3u(pl), "utf8");
  return { saved: true, path: res.filePath };
}

export async function importPlaylistFile(
  filePath?: string
): Promise<{ library: LibraryData; name: string; count: number } | null> {
  let target = typeof filePath === "string" ? filePath : "";
  if (!target) {
    const res = await dialog.showOpenDialog({
      title: "导入歌单",
      properties: ["openFile"],
      filters: [{ name: "歌单文件（M3U / JSON）", extensions: ["m3u", "m3u8", "json"] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    target = res.filePaths[0];
  }
  let content = "";
  try {
    const stat = fs.statSync(target);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error("文件过大或不可读");
    content = fs.readFileSync(target, "utf8");
  } catch {
    throw new Error("歌单文件读不出来");
  }
  const parsed = parsePlaylistContent(content, path.basename(target), (p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (!parsed.items.length) throw new Error("歌单里没有可导入的曲目");
  const data = load();
  if (data.playlists.length >= MAX_PLAYLISTS) throw new Error(`歌单数量已达上限（${MAX_PLAYLISTS} 个）`);
  let name = parsed.name.slice(0, MAX_NAME_LEN);
  const existing = new Set(data.playlists.map((p) => p.name));
  if (existing.has(name)) {
    for (let i = 2; i < 100; i += 1) {
      const suffix = ` (${i})`;
      const candidate = `${parsed.name.slice(0, MAX_NAME_LEN - suffix.length)}${suffix}`;
      if (!existing.has(candidate)) {
        name = candidate;
        break;
      }
    }
  }
  const items: MusicItem[] = [];
  const seen = new Set<string>();
  const localTracks = [...data.localTracks];
  const localSeen = new Set(localTracks.map((t) => t.id));
  for (const it of parsed.items) {
    if (items.length >= MAX_PLAYLIST_ITEMS) break;
    let item = it;
    if (item.platform === "local") {
      const p = typeof item.path === "string" && item.path ? item.path : item.id;
      if (!p || !fs.existsSync(p)) continue;
      if (!localSeen.has(p) && localTracks.length < MAX_LOCAL_TRACKS) {
        localSeen.add(p);
        localTracks.unshift(localItem(p));
      }
      item = { ...item, id: p, path: p };
    }
    const key = `${item.platform}:${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  if (!items.length) throw new Error("歌单里没有可导入的曲目");
  const playlist: Playlist = {
    id: `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    createdAt: Date.now(),
    items,
  };
  const library = save({
    ...data,
    localTracks,
    playlists: [...data.playlists, playlist],
  });
  return { library, name, count: items.length };
}

export function isLocalTrack(item: unknown): item is MusicItem {
  if (!item || typeof item !== "object") return false;
  const it = item as MusicItem;
  if (it.platform !== "local" || typeof it.id !== "string") return false;
  return load().localTracks.some((t) => t.id === it.id);
}

const MAX_SIDECAR_LYRIC_BYTES = 512 * 1024;

/** 读取本地曲目同目录同名 .lrc 歌词（存在且可读时返回原文，否则空串） */
export function readLocalLyric(item: unknown): { rawLrc: string } {
  if (!isLocalTrack(item)) throw new Error("本地曲目不在音乐库中");
  const audio = item.id;
  const base = audio.replace(/\.[^.\\/]+$/, "");
  const candidates = [`${base}.lrc`, `${audio}.lrc`];
  for (const file of candidates) {
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_SIDECAR_LYRIC_BYTES) continue;
      const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
      if (raw.trim()) return { rawLrc: raw };
    } catch {
      // 没有同名歌词文件时继续尝试下一个候选
    }
  }
  return { rawLrc: "" };
}

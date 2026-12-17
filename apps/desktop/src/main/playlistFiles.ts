import type { MusicItem, Playlist } from "../shared/types";
import { LOCAL_AUDIO_EXTS } from "./localExts.ts";

/* 歌单导入导出：M3U（#EXTINF + #FTITEM 携带完整条目，兼容本地路径）与 FreeTune JSON */

export interface ParsedPlaylist {
  name: string;
  items: MusicItem[];
  localPaths: string[];
}

function m3uSafe(s: string): string {
  return String(s ?? "").replace(/[\r\n]+/g, " ").trim();
}

export function playlistToM3u(pl: Playlist): string {
  const lines: string[] = ["#EXTM3U", `#PLAYLIST:${m3uSafe(pl.name)}`];
  for (const it of pl.items) {
    const dur = it.duration > 0 ? Math.round(it.duration) : -1;
    lines.push(`#EXTINF:${dur},${m3uSafe(it.artist)} - ${m3uSafe(it.title)}`);
    if (it.platform === "local" && typeof it.path === "string" && it.path) {
      lines.push(it.path);
    } else {
      lines.push(`#FTITEM:${encodeURIComponent(JSON.stringify(it))}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function playlistToJson(pl: Playlist): string {
  return JSON.stringify(
    { format: "freetune-playlist", version: 1, name: pl.name, createdAt: pl.createdAt, items: pl.items },
    null,
    2
  );
}

function cleanItem(raw: unknown): MusicItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? r.title.trim() : "";
  if (!title) return null;
  const platform = typeof r.platform === "string" && r.platform ? r.platform : "imported";
  const id = r.id !== undefined && r.id !== null ? String(r.id) : `${platform}-${title}`;
  const item: MusicItem = {
    ...r,
    id,
    platform,
    title,
    artist: typeof r.artist === "string" && r.artist ? r.artist : "未知歌手",
    duration: typeof r.duration === "number" && Number.isFinite(r.duration) ? Math.max(0, r.duration) : 0,
  };
  if (typeof r.album !== "string" || !r.album) delete item.album;
  if (typeof r.artwork !== "string" || !r.artwork) delete item.artwork;
  return item;
}

function baseName(fileName: string): string {
  return fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").trim() || "导入的歌单";
}

export function parsePlaylistContent(
  content: string,
  fileName: string,
  localExists?: (filePath: string) => boolean
): ParsedPlaylist {
  const trimmed = content.replace(/^\uFEFF/, "").trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      throw new Error("JSON 歌单文件解析失败");
    }
    const rec = raw as Record<string, unknown>;
    const list = Array.isArray(raw) ? raw : Array.isArray(rec?.items) ? rec.items : Array.isArray(rec?.playlists) ? rec.playlists : null;
    if (!list) throw new Error("JSON 文件里没有可导入的歌单条目");
    const items = list.map(cleanItem).filter((x): x is MusicItem => Boolean(x));
    const name = (!Array.isArray(raw) && typeof rec.name === "string" && rec.name.trim()) || baseName(fileName);
    return { name: name.slice(0, 40), items, localPaths: [] };
  }
  const items: MusicItem[] = [];
  const localPaths: string[] = [];
  let name = "";
  let pending: { artist: string; title: string; duration: number } | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#PLAYLIST:")) {
      if (!name) name = line.slice("#PLAYLIST:".length).trim();
      continue;
    }
    if (line.startsWith("#EXTINF:")) {
      const body = line.slice("#EXTINF:".length);
      const comma = body.indexOf(",");
      const durRaw = Number((comma >= 0 ? body.slice(0, comma) : body).trim());
      const label = (comma >= 0 ? body.slice(comma + 1) : "").trim();
      const sep = label.search(/ - | – | － /);
      const artist = sep >= 0 ? label.slice(0, sep).trim() : "";
      const title = sep >= 0 ? label.slice(sep + 3).trim() : label;
      pending = { artist, title, duration: Number.isFinite(durRaw) && durRaw > 0 ? durRaw : 0 };
      continue;
    }
    if (line.startsWith("#FTITEM:")) {
      try {
        const decoded = decodeURIComponent(line.slice("#FTITEM:".length));
        const item = cleanItem(JSON.parse(decoded));
        if (item) items.push(item);
      } catch {
        // 跳过损坏的扩展行
      }
      pending = null;
      continue;
    }
    if (line.startsWith("#")) continue;
    // 普通路径行（本地文件）
    const full = line;
    const ext = /\.[^.]+$/.exec(full)?.[0]?.toLowerCase() ?? "";
    if (ext && LOCAL_AUDIO_EXTS.includes(ext) && (!localExists || localExists(full))) {
      const base = full.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").trim();
      const title = pending?.title || base;
      const artist = pending?.artist || "本地文件";
      const item: MusicItem = {
        id: full,
        platform: "local",
        title,
        artist,
        album: "本地音乐",
        duration: pending?.duration ?? 0,
        path: full,
      };
      items.push(item);
      localPaths.push(full);
    }
    pending = null;
  }
  return { name: (name || baseName(fileName)).slice(0, 40), items, localPaths };
}

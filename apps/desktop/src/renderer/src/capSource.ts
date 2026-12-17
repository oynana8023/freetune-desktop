import type { MusicItem, PluginMeta } from "../../shared/types";
import { unwrap } from "./api";

export type Cap = "lyric" | "comment" | "mv" | "photo";

export interface CapOverride {
  platform: string;
  item: MusicItem;
  sourceName: string;
}

export const CAP_LABEL: Record<Cap, string> = {
  lyric: "歌词",
  comment: "评论",
  mv: "MV",
  photo: "写真",
};

export interface SourceOption {
  platform: string;
  name: string;
}

const norm = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[\s\-_·.,，。!！?？'"“”‘’()（）[\]【】]/g, "");

export function capKey(item: Pick<MusicItem, "platform" | "id">, cap: Cap): string {
  return `${item.platform}:${item.id}:${cap}`;
}

export function capSupported(p: PluginMeta, cap: Cap): boolean {
  if (p.failed) return false;
  if (cap === "lyric") return p.capabilities.includes("lyric");
  if (cap === "comment") return p.capabilities.includes("comment");
  if (cap === "mv") return p.capabilities.includes("mv");
  return Boolean(p.supportsImages);
}

/** 已装、可搜索且支持该能力的源（排除当前正在用的源） */
export function capOptions(plugins: PluginMeta[], cap: Cap, exclude: string[] = []): SourceOption[] {
  return plugins
    .filter((p) => p.capabilities.includes("search") && capSupported(p, cap) && !exclude.includes(p.platform))
    .map((p) => ({ platform: p.platform, name: p.name }));
}

function scoreMusic(base: MusicItem, cand: MusicItem): number {
  const wt = norm(base.title);
  const ct = norm(cand.title);
  if (!wt || !ct) return 0;
  let score = 0;
  if (wt === ct) score += 100;
  else if (ct.includes(wt) || wt.includes(ct)) score += 60;
  else return 0;
  const wa = norm(base.artist);
  const ca = norm(cand.artist);
  if (wa && ca) {
    if (wa === ca) score += 30;
    else if (ca.includes(wa) || wa.includes(ca)) score += 15;
  }
  return score;
}

function asMusicItem(raw: unknown, platform: string, fallback: MusicItem): MusicItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? r.rawId ?? "");
  if (!id) return null;
  return {
    ...(r as MusicItem),
    platform,
    id,
    rawId: String(r.rawId ?? r.id ?? ""),
    title: String(r.title ?? fallback.title),
    artist: String(r.artist ?? fallback.artist),
    album: typeof r.album === "string" ? r.album : fallback.album,
    artwork: typeof r.artwork === "string" && r.artwork ? r.artwork : fallback.artwork,
    duration: Number(r.duration) || fallback.duration || 0,
  };
}

/** 在指定源按「歌名 + 歌手」搜最佳匹配（不写死跨源 ID） */
export async function matchOnPlatform(platform: string, item: MusicItem, cap: Cap): Promise<MusicItem | null> {
  if (cap === "photo") {
    const artist = item.artist?.trim();
    if (!artist) return null;
    const res = unwrap(await window.freetune.plugins.search(platform, artist, 1, "artist"));
    const list = Array.isArray(res?.data) ? (res.data as Record<string, unknown>[]) : [];
    const want = norm(artist);
    const hit =
      list.find((x) => norm(x.title ?? x.name) === want) ??
      list.find((x) => {
        const t = norm(x.title ?? x.name);
        return t && (t.includes(want) || want.includes(t));
      });
    return asMusicItem(hit, platform, { ...item, title: artist, artist: "" });
  }
  const query = `${item.title} ${item.artist}`.trim();
  if (!query) return null;
  const res = unwrap(await window.freetune.plugins.search(platform, query, 1, "music"));
  const list: MusicItem[] = Array.isArray(res)
    ? (res as MusicItem[])
    : Array.isArray(res?.data)
      ? (res.data as MusicItem[])
      : [];
  let best: MusicItem | null = null;
  let bestScore = 0;
  for (const raw of list) {
    const cand = asMusicItem(raw, platform, item);
    if (!cand) continue;
    if (cap === "mv") {
      if (cand.hasMv === false) continue;
      if ("mvId" in cand && !Number(cand.mvId)) continue;
      if ("mvHash" in cand && !cand.mvHash) continue;
      if ("mv" in cand && !cand.mv) continue;
    }
    const s = scoreMusic(item, cand);
    if (s > bestScore) {
      bestScore = s;
      best = cand;
    }
  }
  return best;
}

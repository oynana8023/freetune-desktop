import type { MusicItem, PluginMeta } from "../../shared/types";

/* 各音源返回字段不统一：artwork/coverImg/coverImgUrl、title/name、artist/author，这里统一读取 */

type Loose = Record<string, unknown> | MusicItem | null | undefined;

function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

export function artworkOf(o: Loose): string {
  if (!o) return "";
  const r = o as Record<string, unknown>;
  return str(r.artwork) || str(r.coverImg) || str(r.coverImgUrl) || str(r.avatar) || str(r.thumbUrl);
}

export function titleOf(o: Loose): string {
  if (!o) return "";
  const r = o as Record<string, unknown>;
  return str(r.title) || str(r.name) || str(r.nickname) || "";
}

export function authorOf(o: Loose): string {
  if (!o) return "";
  const r = o as Record<string, unknown>;
  return str(r.artist) || str(r.author) || str(r.singer);
}

export function platformOf(o: Loose, fallback: string): string {
  if (!o) return fallback;
  const p = (o as Record<string, unknown>).platform;
  return typeof p === "string" && p ? p : fallback;
}

export function worksText(o: Loose): string {
  if (!o) return "";
  const r = o as Record<string, unknown>;
  const n = r.worksNum ?? r.songCount ?? r.musicSize;
  if (typeof n === "number" && n > 0) return `${n} 首`;
  return "";
}

export function findPlugin(plugins: PluginMeta[], platform: string): PluginMeta | undefined {
  return plugins.find((p) => p.platform === platform);
}

export function pluginHas(plugins: PluginMeta[], platform: string, cap: string): boolean {
  return Boolean(findPlugin(plugins, platform)?.capabilities.includes(cap as never));
}

export const CAPABILITY_LABELS: Record<string, string> = {
  search: "搜索",
  play: "播放",
  lyric: "歌词",
  comment: "评论",
  mv: "MV",
  rank: "榜单",
  sheet: "歌单",
  album: "专辑",
  artist: "歌手",
  import: "链接导入",
  login: "登录",
  account: "签到",
};

export const SEARCH_TYPE_LABELS: Record<string, string> = {
  music: "单曲",
  album: "专辑",
  sheet: "歌单",
  artist: "歌手",
  lyric: "歌词",
  mv: "MV",
};

export type DetailKind = "playlist" | "album" | "rank" | "artist";

/** 各页共用的音源偏好顺序：默认优先免费概念版，其次其它源 */
export const PREFERRED_PLATFORMS = ["kg-lite", "ne-source", "qq-source", "kg-source"];

/** 文本标准化：小写并去掉空白、连字符与中英文标点，用于曲目匹配与去重 */
export function normText(s: unknown): string {
  return String(s ?? "")
    .toLowerCase()
    .replace(/[\s\-_·.,，。!！?？'"“”‘’()（）[\]【】]/g, "");
}

const PLATFORM_FALLBACK_LABELS: Record<string, string> = {
  local: "本地音乐",
  "kg-lite": "酷狗概念版",
  "kg-source": "酷狗音乐",
  "ne-source": "网易云音乐",
  "qq-source": "QQ 音乐",
  "demo-full": "示例音源",
};

/** 音源展示名：本地曲目固定「本地音乐」，在线音源取插件名称，插件缺失时用内置兜底名，避免直接露出平台 ID */
export function sourceLabel(platform: string | null | undefined, plugins: PluginMeta[] = []): string {
  const id = String(platform ?? "").trim();
  if (!id) return "未知音源";
  if (id === "local") return "本地音乐";
  const name = plugins.find((p) => p.platform === id)?.name?.trim();
  return name || PLATFORM_FALLBACK_LABELS[id] || "未知音源";
}

/** 列表条目是否带付费/会员标记：只信任归一化后的 payType === 1 */
export function isPaidListItem(item: { payType?: number } | null | undefined): boolean {
  return Boolean(item) && item?.payType === 1;
}

/** 列表条目是否免费可播：付费/会员标记 payType === 1 视为不可免费播放 */
export function isFreeListItem(item: { payType?: number } | null | undefined): boolean {
  return Boolean(item) && !isPaidListItem(item);
}

/** 聚合搜索结果里的音源短标签（如 网易云音乐 → 网易云、QQ 音乐 → QQ） */
export function sourceTagLabel(platform: string | null | undefined, plugins: PluginMeta[] = []): string {
  const label = sourceLabel(platform, plugins);
  const short = label.replace(/\s+/g, "").replace(/音乐$/, "");
  return short || label;
}

function preferredRank(platform: string): number {
  const i = PREFERRED_PLATFORMS.indexOf(platform);
  if (i >= 0) return i;
  if (platform.startsWith("demo")) return 100;
  return 99;
}

export function sortByPreferred<T extends { platform: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => preferredRank(a.platform) - preferredRank(b.platform));
}

export function pickPreferred<T extends { platform: string }>(list: T[]): T | undefined {
  return (
    PREFERRED_PLATFORMS.map((p) => list.find((x) => x.platform === p)).find(Boolean) ??
    list.find((x) => !x.platform.startsWith("demo")) ??
    list[0]
  );
}

export interface DetailTarget {
  kind: DetailKind;
  platform: string;
  item: Record<string, unknown>;
  /** 免费听专区打开的详情：只保留免费曲目 */
  freeOnly?: boolean;
}

export interface MvRequest {
  platform: string;
  /** 已有 MV 条目（从 MV 列表点进来） */
  mv?: Record<string, unknown>;
  /** 从歌曲找 MV */
  item?: MusicItem;
}

/** 宽松列表页 → 歌曲数组 + 是否到底 */
export function songsOf(res: { isEnd?: boolean; musicList?: MusicItem[]; data?: MusicItem[] } | null | undefined): {
  list: MusicItem[];
  isEnd: boolean;
} {
  const list = Array.isArray(res?.musicList) ? res.musicList : Array.isArray(res?.data) ? res.data : [];
  return { list, isEnd: res?.isEnd !== false };
}

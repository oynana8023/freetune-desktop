const FULLWIDTH_OFFSET = 0xfee0;

/**
 * 歌名/歌手归一：全角转半角、去空白、小写、去掉常见版本括号后缀。
 * 只影响匹配，不影响展示文本。
 */
export function normalizeText(input: unknown): string {
  let s = String(input ?? "");
  s = s.replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - FULLWIDTH_OFFSET));
  s = s.replace(/\u3000/g, " ").toLowerCase();
  s = s.replace(
    /[（(\[【]\s*(?:live|现场|伴奏|纯音乐|翻唱|cover|remix|dj|完整版|高清|官方|正式版|电视剧.*|电影.*|动画.*|片头曲|片尾曲|插曲|主题曲|instrumental|inst\.?)\s*[）)\]】]/g,
    ""
  );
  return s.replace(/\s+/g, "");
}

export function splitArtists(artist: unknown): string[] {
  return String(artist ?? "")
    .split(/[、,，/&;；]/)
    .map((x) => normalizeText(x))
    .filter(Boolean);
}

/**
 * 同一首歌判定：歌名归一后相等（或互含，至少 2 字）+ 至少一位歌手互含。
 * 不做时长硬门槛——跨平台同曲版本时长常有差异。
 */
export function isSameSong(
  a: { title?: unknown; artist?: unknown },
  b: { title?: unknown; artist?: unknown }
): boolean {
  const ta = normalizeText(a.title);
  const tb = normalizeText(b.title);
  if (!ta || !tb) return false;
  const titleOk = ta === tb || (Math.min(ta.length, tb.length) >= 2 && (ta.includes(tb) || tb.includes(ta)));
  if (!titleOk) return false;
  const aa = splitArtists(a.artist);
  const bb = splitArtists(b.artist);
  if (!aa.length || !bb.length) return false;
  return aa.some((x) => bb.some((y) => x === y || x.includes(y) || y.includes(x)));
}

/** 候选里挑最像的：身份匹配优先，时长仅在同名重复中做择近排序 */
export function pickBestMatch<T extends { title?: unknown; artist?: unknown; duration?: unknown }>(
  ref: { title?: unknown; artist?: unknown; duration?: unknown },
  candidates: T[]
): T | null {
  const hits = candidates.filter((c) => isSameSong(ref, c));
  if (!hits.length) return null;
  const dur = Number(ref.duration ?? 0);
  return [...hits].sort(
    (x, y) => Math.abs(Number(x.duration ?? 0) - dur) - Math.abs(Number(y.duration ?? 0) - dur)
  )[0];
}

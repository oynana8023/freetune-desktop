export interface LyricLine {
  time: number;
  text: string;
}

/** 解析 LRC：支持一行多时间戳、[mm:ss.xx] / [mm:ss:xxx] 两种小数分隔符 */
export function parseLrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of String(raw || "").split(/\r?\n/)) {
    const stamps = [...rawLine.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = rawLine.replace(/\[[^\]]*\]/g, "").trim();
    if (!text) continue;
    for (const m of stamps) {
      const frac = Number((m[3] ?? "0").padEnd(3, "0").slice(0, 3)) / 1000;
      lines.push({ time: Number(m[1]) * 60 + Number(m[2]) + frac, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** 按时间戳把翻译行对齐到歌词行：取时间差 ≤ 0.8s 内最近的一条，没有则 null */
export function alignTranslations(lines: LyricLine[], trans: LyricLine[]): (LyricLine | null)[] {
  if (!trans.length) return lines.map(() => null);
  return lines.map((line) => {
    let best: LyricLine | null = null;
    let bestDiff = 0.8;
    for (const t of trans) {
      const d = Math.abs(t.time - line.time);
      if (d <= bestDiff) {
        best = t;
        bestDiff = d;
      }
    }
    return best;
  });
}

export interface NormalizedLyric {
  lines: LyricLine[];
  trans: LyricLine[];
}

const INSTRUMENTAL_RE = /纯音乐|instrumental|没有填词/i;

/** 插件原始歌词归一：纯音乐只有一句占位时改用「纯音乐，请欣赏」，译文单独解析 */
export function normalizeLyric(rawLrc: string | null | undefined, translation?: string | null): NormalizedLyric {
  const lines = parseLrc(rawLrc ?? "");
  if (lines.length === 1 && INSTRUMENTAL_RE.test(lines[0].text)) {
    return { lines: [{ time: 0, text: "纯音乐，请欣赏" }], trans: [] };
  }
  return { lines, trans: translation ? parseLrc(translation) : [] };
}

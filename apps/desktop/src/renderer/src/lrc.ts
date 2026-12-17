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

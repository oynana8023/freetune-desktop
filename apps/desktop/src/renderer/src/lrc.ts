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

export interface LyricCredit {
  role: string;
  name: string;
}

const CREDIT_ROLES: Record<string, string> = {
  作词: "作词",
  作詞: "作词",
  填词: "作词",
  词: "作词",
  作曲: "作曲",
  谱曲: "作曲",
  曲: "作曲",
  编曲: "编曲",
  編曲: "编曲",
  编: "编曲",
  制作人: "制作人",
  製作人: "制作人",
  制作: "制作人",
  词曲: "词曲",
  演唱: "演唱",
  原唱: "演唱",
  吉他: "吉他",
  贝斯: "贝斯",
  鼓: "鼓",
  和声: "和声",
  混音: "混音",
  母带: "母带",
  录音: "录音",
  监制: "监制",
  出品: "出品",
  发行: "发行",
  OP: "OP",
  SP: "SP",
};

const CREDIT_PRIORITY = ["作词", "作曲", "编曲", "制作人", "词曲", "演唱"];

function creditRoleOf(label: string): string | undefined {
  const k = label.trim();
  return CREDIT_ROLES[k.toUpperCase()] ?? CREDIT_ROLES[k];
}

/** 判断一行文本是否为「角色：姓名」形式的演职员信息（例如 作词 : 某某） */
function isCreditLine(text: string): boolean {
  const m = text.match(/^([^\s:：]{1,6})\s*[:：]\s*(.+)$/);
  if (!m) return false;
  const role = creditRoleOf(m[1]);
  if (!role) return false;
  const name = m[2].replace(/\s+/g, " ").trim();
  return Boolean(name) && name.length <= 60;
}

/** 从原始 LRC 头部提取「词/曲/编/制作」等演职员行（只认已知角色名，避免把歌词里的冒号当职员） */
export function parseCredits(rawLrc?: string | null): LyricCredit[] {
  const found = new Map<string, string>();
  for (const rawLine of String(rawLrc || "").split(/\r?\n/)) {
    const line = rawLine.replace(/\[[^\]]*\]/g, "").trim();
    if (!line) continue;
    const m = line.match(/^([^\s:：]{1,6})\s*[:：]\s*(.+)$/);
    if (!m) continue;
    const role = creditRoleOf(m[1]);
    const name = m[2].replace(/\s+/g, " ").trim();
    if (!role || !name || name.length > 60) continue;
    if (!found.has(role)) found.set(role, name);
  }
  const ordered: LyricCredit[] = [];
  for (const role of CREDIT_PRIORITY) {
    const name = found.get(role);
    if (name) ordered.push({ role, name });
  }
  for (const [role, name] of found) {
    if (!CREDIT_PRIORITY.includes(role) && ordered.length < 8) ordered.push({ role, name });
  }
  return ordered.slice(0, 8);
}

export interface NormalizedLyric {
  lines: LyricLine[];
  trans: LyricLine[];
}

const INSTRUMENTAL_RE = /纯音乐|instrumental|没有填词/i;

/** 插件原始歌词归一：纯音乐只有一句占位时改用「纯音乐，请欣赏」，译文单独解析，带时间戳的演职员行不进入歌词正文 */
export function normalizeLyric(rawLrc: string | null | undefined, translation?: string | null): NormalizedLyric {
  const raw = parseLrc(rawLrc ?? "");
  const lines = raw.filter((l) => !isCreditLine(l.text));
  if (lines.length === 1 && INSTRUMENTAL_RE.test(lines[0].text)) {
    return { lines: [{ time: 0, text: "纯音乐，请欣赏" }], trans: [] };
  }
  return { lines, trans: translation ? parseLrc(translation) : [] };
}

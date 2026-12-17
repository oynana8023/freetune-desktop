export type Capability =
  | "search"
  | "play"
  | "lyric"
  | "comment"
  | "mv"
  | "rank"
  | "sheet"
  | "album"
  | "artist"
  | "import"
  | "login"
  | "account";

export const CAPABILITY_METHODS: Record<Capability, readonly string[]> = {
  search: ["search"],
  play: ["getMediaSource"],
  lyric: ["getLyric"],
  comment: ["getMusicComments"],
  mv: ["getMusicMVs"],
  rank: ["getTopLists", "getTopListDetail"],
  sheet: ["getPlaylistInfo"],
  album: ["getAlbumInfo"],
  artist: ["getArtistWorks"],
  import: ["importMusicItem", "importMusicSheet", "importPlaylist"],
  login: ["getAuthStatus"],
  account: ["getAccountInfo", "checkIn"],
};

/** 这些能力只要命中任一方法就算实测到（如导入有单曲/歌单多个入口，各源导出不齐） */
const ANY_METHOD: Partial<Record<Capability, true>> = { import: true };

export interface CapabilityEntry {
  /** 插件/清单声明 */
  declared: Capability[];
  /** 沙箱实测 module.exports 方法 */
  probed: Capability[];
  /** 交集：对外只认这个 */
  effective: Capability[];
}

const DECLARED_LABELS: Record<string, Capability> = {
  搜索: "search",
  播放: "play",
  歌词: "lyric",
  评论: "comment",
  MV: "mv",
  mv: "mv",
  榜单: "rank",
  歌单: "sheet",
  专辑: "album",
  歌手: "artist",
  歌手作品: "artist",
  链接导入: "import",
  导入: "import",
  登录: "login",
  扫码登录: "login",
  微信扫码: "login",
  每日签到: "account",
};

export function declareCapabilities(abilities: unknown[]): Capability[] {
  const set = new Set<Capability>();
  for (const a of abilities ?? []) {
    const cap = DECLARED_LABELS[String(a).trim()];
    if (cap) set.add(cap);
  }
  return [...set];
}

/** 传入的是「方法名 → 任意真值」的映射（或真实 module.exports） */
export function probeCapabilities(exported: Record<string, unknown>): Capability[] {
  const out: Capability[] = [];
  for (const [cap, methods] of Object.entries(CAPABILITY_METHODS) as [Capability, readonly string[]][]) {
    const hit = (m: string) => typeof exported[m] === "function" || exported[m] === true;
    if (ANY_METHOD[cap] ? methods.some(hit) : methods.every(hit)) out.push(cap);
  }
  return out;
}

export function mergeCapabilities(declared: Capability[], probed: Capability[]): Capability[] {
  const probedSet = new Set(probed);
  return declared.filter((c) => probedSet.has(c));
}

export interface PluginCapabilitySnapshot {
  version: number;
  entries: Record<string, CapabilityEntry>;
}

/** 唯一能力注册表：装 / 更 / 启用 / 对账后都必须调 recompute 强制重算 */
export class CapabilityRegistry {
  private entries: Record<string, CapabilityEntry> = {};
  private version = 0;

  recompute(pluginId: string, declared: Capability[], exported: Record<string, unknown>): CapabilityEntry {
    const probed = probeCapabilities(exported);
    const entry: CapabilityEntry = { declared, probed, effective: mergeCapabilities(declared, probed) };
    this.entries = { ...this.entries, [pluginId]: entry };
    this.version += 1;
    return entry;
  }

  remove(pluginId: string): void {
    if (!(pluginId in this.entries)) return;
    const next = { ...this.entries };
    delete next[pluginId];
    this.entries = next;
    this.version += 1;
  }

  can(pluginId: string, cap: Capability): boolean {
    return Boolean(this.entries[pluginId]?.effective.includes(cap));
  }

  snapshot(): PluginCapabilitySnapshot {
    return { version: this.version, entries: { ...this.entries } };
  }
}

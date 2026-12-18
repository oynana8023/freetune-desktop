import type { Capability } from "@freetune/hub";

export type CapabilityId = Capability;

export interface MusicItem {
  id: string;
  platform: string;
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  duration: number;
  payType?: number;
  rawId?: string;
  [key: string]: unknown;
}

export interface City {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  timezone?: string;
}

export type LocationConsent = "granted" | "denied" | null;
export type CloseAction = "ask" | "tray" | "quit";

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Settings {
  locationConsent: LocationConsent;
  city: City | null;
  activeSkin: string;
  desktopLyrics: DesktopLyricsPrefs;
  /** 时段主题：白天（6:00–18:00）用 daySkinId，入夜用 nightSkinId */
  autoTheme: boolean;
  daySkinId: string;
  nightSkinId: string;
  /** 点窗口关闭按钮时的行为：ask 每次询问 / tray 最小化到托盘 / quit 彻底退出 */
  closeAction: CloseAction;
  /** 外观 DIY：字体 / 字号 / 动效 / 歌词对齐 */
  appearance: AppearancePrefs;
  /** 上次关闭时的主窗口位置与大小；null 用默认 1280×800 */
  windowBounds: WindowBounds | null;
  windowMaximized: boolean;
}

export interface AppearancePrefs {
  uiFont: string | null;
  lyricFont: string | null;
  /** 界面字号缩放 0.9–1.25 */
  uiScale: number;
  /** 歌词字号 px 24–44 */
  lyricSize: number;
  /** 歌词颜色 #rrggbb；null 跟随主题 */
  lyricColor: string | null;
  /** 动效减弱：system 跟随系统 / reduce 强制减弱 / off 不减弱 */
  motion: "system" | "reduce" | "off";
  /** 歌词对齐：follow 跟随皮肤 / center / left */
  lyricAlign: "follow" | "center" | "left";
  /** 歌词页面与歌词抽屉是否显示译文 */
  showTranslation: boolean;
}

export interface FontInfo {
  file: string;
  label: string;
}

export interface WeatherDay {
  date: string;
  code: number;
  high: number;
  low: number;
  precipProb: number;
}

export interface WeatherNow {
  city: City;
  temperature: number;
  apparent: number;
  code: number;
  isDay: boolean;
  windSpeed: number;
  high: number;
  low: number;
  precipProb: number;
  sunrise: string;
  sunset: string;
  days: WeatherDay[];
  updatedAt: number;
  /** 网络不可用时回退到本地缓存 */
  stale?: boolean;
}

export interface PluginMeta {
  platform: string;
  name: string;
  version: string;
  desc?: string;
  abilities?: string[];
  capabilities: CapabilityId[];
  /** 插件声明的可搜索类型：music / album / artist / sheet / mv / lyric */
  searchTypes: string[];
  /** 是否支持扫码登录 / 微信扫码登录 / 歌手写真 */
  supportsQr: boolean;
  supportsWx: boolean;
  supportsImages: boolean;
  accountRoute?: string;
  /** 加载失败时的原因（此时 capabilities 为空） */
  failed?: boolean;
  error?: string;
}

export interface PluginSync {
  metas: PluginMeta[];
  manifestVersion: string;
  installed?: InstalledPlugin[];
}

export interface InstalledPlugin {
  platform: string;
  name: string;
  version: string;
  desc?: string;
  abilities?: string[];
  enabled: boolean;
  hasUpdate?: boolean;
  latestVersion?: string;
}

export interface SubscriptionPackage {
  platform: string;
  name: string;
  version: string;
  desc?: string;
  abilities?: string[];
  installed: boolean;
  installedVersion?: string;
}

export interface SubscriptionParsed {
  url: string;
  version: string;
  packages: SubscriptionPackage[];
}

export interface PluginUpdateCheck {
  sync: PluginSync;
  updates: { platform: string; name: string; from: string; to: string }[];
}

/* ---------- P2 全能：评论 / MV / 榜单 / 详情 / 导入 / 账号 ---------- */

export interface MusicComment {
  id: string;
  nickName: string;
  avatar?: string;
  comment: string;
  like?: number;
  createdAt?: number;
  location?: string;
  replies?: MusicComment[];
  [key: string]: unknown;
}

export interface CommentPage {
  isEnd?: boolean;
  data?: MusicComment[];
}

export interface MvItem {
  id: string;
  platform?: string;
  title: string;
  artist?: string;
  artwork?: string;
  coverImg?: string;
  duration?: number;
  rawId?: string;
  [key: string]: unknown;
}

export interface VideoSource {
  url: string;
  headers?: Record<string, string>;
  quality?: string;
}

export interface TopListGroup {
  title: string;
  data: MusicItem[];
}

/** 各源 getPlaylistInfo / getAlbumInfo / getTopListDetail / getArtistWorks 的宽松返回 */
export interface ListPage {
  isEnd?: boolean;
  data?: MusicItem[];
  musicList?: MusicItem[];
  playlistItem?: Record<string, unknown>;
  albumItem?: Record<string, unknown>;
}

export interface RecommendTag {
  id: string;
  title: string;
  rawId?: string;
  [key: string]: unknown;
}

export interface RecommendTags {
  pinned?: RecommendTag;
  data?: { title: string; data: RecommendTag[] }[];
}

export interface AuthStatus {
  loggedIn: boolean;
  userName?: string;
  nickname?: string;
  avatar?: string;
  [key: string]: unknown;
}

export interface AccountInfo {
  userid?: string | number;
  nickname?: string;
  avatar?: string;
  vipType?: number;
  vipEndTime?: number;
  [key: string]: unknown;
}

export interface CheckInResult {
  date?: string;
  ok?: boolean;
  message?: string;
  at?: number;
  [key: string]: unknown;
}

export interface QrLoginCreate {
  key?: string;
  qrUrl?: string;
  qrImage?: string;
}

export interface QrLoginPoll {
  status?: "waiting" | "scanned" | "success" | "expired" | "failed" | string;
  credential?: string;
  message?: string;
}

export interface WxLoginCreate {
  uuid?: string;
  content?: string;
}

export interface WxLoginPoll {
  code?: number;
  wxCode?: string;
}

export interface RpcError {
  code: string;
  message: string;
}

export type RpcResult<T> = { ok: true; data: T } | { ok: false; error: RpcError };

export interface SearchResult {
  isEnd: boolean;
  data: MusicItem[];
}

export interface MediaSource {
  url: string;
  quality?: string;
  headers?: Record<string, string>;
  maxAge?: number;
}

export interface LyricResult {
  rawLrc?: string;
  /** 插件提供的翻译 LRC（ne / qq 等支持） */
  translation?: string;
}

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  items: MusicItem[];
}

export interface LibraryData {
  favorites: MusicItem[];
  history: MusicItem[];
  playlists: Playlist[];
  localTracks: MusicItem[];
}

/* ---------- 皮肤包（skin.json 纯数据） ---------- */

export interface SkinTokens {
  accent: string;
  accentTint: string;
  background: string;
  surface: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  danger: string;
  /* 主进程派生：保证对比度 ≥ 4.5:1 的文字/交互色 */
  accentText: string;
  onAccent: string;
  borderStrong: string;
  hover: string;
  activePress: string;
}

export interface SkinBackground {
  type: "solid" | "image";
  value: string;
  image: string | null;
  visibility: number;
  /** 背景图朦胧度（模糊半径 px）0–30 */
  blur: number;
  autoContrast: boolean;
}

export interface SkinPlayer {
  coverShape: "card" | "circle";
  progressStyle: "line" | "bar";
  vinylSpin: boolean;
}

export interface SkinLyrics {
  align: "center" | "left";
  highlight: "karaoke" | "plain";
  fontScale: number;
}

export interface SkinAmbient {
  motion: "none" | "subtle";
}

/** 导入背景图后按 3×3 区域分析出的配色结果（主进程派生，供渲染层做玻璃面板与遮罩） */
export interface SkinBackgroundAnalysis {
  scheme: "light" | "dark";
  /** 9 个区域的平均色（行优先：左上 → 右下） */
  regions: { color: string; luminance: number }[];
  average: string;
  /** 选出的玻璃底色与不透明度 */
  glass: string;
  glassAlpha: number;
  /** 壁纸上的可读性遮罩色 rgba */
  scrim: string;
}

export interface ResolvedSkin {
  id: string;
  name: string;
  author: string;
  scheme: "light" | "dark";
  builtin: boolean;
  tokens: SkinTokens;
  background: SkinBackground;
  backgroundAnalysis: SkinBackgroundAnalysis | null;
  cover: string | null;
  player: SkinPlayer;
  lyrics: SkinLyrics;
  ambient: SkinAmbient;
}

export interface SkinSummary {
  id: string;
  name: string;
  author: string;
  scheme: "light" | "dark";
  builtin: boolean;
  cover: string | null;
}

export interface SkinList {
  activeId: string;
  skins: SkinSummary[];
}

export interface SkinMutation {
  skin: ResolvedSkin;
  list: SkinList;
}

export interface SkinEditPatch {
  name?: string;
  scheme?: "light" | "dark";
  tokens?: Partial<Record<"accent" | "accentTint" | "background" | "surface" | "border" | "text" | "textSecondary" | "textMuted" | "danger", string>>;
  background?: Partial<Pick<SkinBackground, "type" | "value" | "visibility" | "blur" | "autoContrast">>;
  lyrics?: Partial<SkinLyrics>;
}

/* ---------- 桌面歌词悬窗 ---------- */

export interface DesktopLyricsBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopLyricsPrefs {
  open: boolean;
  locked: boolean;
  fontSize: number;
  opacity: number;
  bounds: DesktopLyricsBounds | null;
  align: "center" | "left";
  showTranslation: boolean;
  fontWeight: "normal" | "bold";
}

export interface DesktopLyricLine {
  time: number;
  text: string;
  trans?: string;
}

/* ---------- P3 温度：听歌报告 / 设置 / 更新 / 诊断包 ---------- */

export type StatsRange = "week" | "month" | "all";

export interface PlayRecord {
  key: string;
  platform: string;
  id: string;
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  duration: number;
  at: number;
}

export interface StatsRecordResult {
  totalPlays: number;
  totalSeconds: number;
}

export interface StatsDayBucket {
  date: string;
  label: string;
  count: number;
}

export interface StatsTopSong {
  key: string;
  platform: string;
  id: string;
  title: string;
  artist: string;
  artwork?: string;
  count: number;
  seconds: number;
}

export interface StatsTopArtist {
  name: string;
  count: number;
}

export interface StatsSlotBucket {
  slot: string;
  label: string;
  count: number;
}

export interface StatsSummary {
  range: StatsRange;
  plays: number;
  seconds: number;
  activeDays: number;
  days: StatsDayBucket[];
  topSongs: StatsTopSong[];
  topArtists: StatsTopArtist[];
  slots: StatsSlotBucket[];
  topSlot: string;
  hint: string;
  totalPlays: number;
  totalSeconds: number;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  logsDir: string;
  diagnosticsDir: string;
  isPackaged: boolean;
  platform: string;
  arch: string;
  electron: string;
  chrome: string;
  node: string;
  bootMs?: number;
  memoryMB?: number;
}

export interface DiagResult {
  path: string;
  bytes: number;
  entries: string[];
  at: number;
}

export type UpdaterState =
  | "idle"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "downloaded"
  | "error"
  | "dev"
  | "portable";

export interface UpdaterStatus {
  state: UpdaterState;
  currentVersion: string;
  latestVersion?: string;
  percent?: number;
  message?: string;
  releaseUrl?: string;
}

export interface DesktopLyricsState {
  title: string;
  artist: string;
  lines: DesktopLyricLine[];
  currentTime: number;
  playing: boolean;
  theme: Record<string, string>;
}

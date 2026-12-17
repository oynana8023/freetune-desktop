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

export interface Settings {
  locationConsent: LocationConsent;
  city: City | null;
  activeSkin: string;
  desktopLyrics: DesktopLyricsPrefs;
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
}

export interface PluginMeta {
  platform: string;
  name: string;
  version: string;
  desc?: string;
  abilities?: string[];
  capabilities: CapabilityId[];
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
}

export interface LibraryData {
  favorites: MusicItem[];
  history: MusicItem[];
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

export interface ResolvedSkin {
  id: string;
  name: string;
  author: string;
  scheme: "light" | "dark";
  builtin: boolean;
  tokens: SkinTokens;
  background: SkinBackground;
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
}

export interface DesktopLyricLine {
  time: number;
  text: string;
}

export interface DesktopLyricsState {
  title: string;
  artist: string;
  lines: DesktopLyricLine[];
  currentTime: number;
  playing: boolean;
  theme: Record<string, string>;
}

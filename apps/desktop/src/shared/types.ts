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

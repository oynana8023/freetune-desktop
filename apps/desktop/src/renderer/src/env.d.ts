/// <reference types="vite/client" />
import type {
  City,
  LyricResult,
  MediaSource,
  PluginMeta,
  RpcResult,
  SearchResult,
  Settings,
  WeatherNow,
} from "../../shared/types";

declare global {
  interface Window {
    freetune: {
      settings: {
        get(): Promise<RpcResult<Settings>>;
        set(patch: Partial<Settings>): Promise<RpcResult<Settings>>;
      };
      weather: {
        resolveLocation(): Promise<RpcResult<{ city: City; source: "ip" | "fallback" }>>;
        geocode(q: string): Promise<RpcResult<City[]>>;
        forecast(city: City): Promise<RpcResult<WeatherNow>>;
      };
      plugins: {
        bootstrap(): Promise<RpcResult<PluginMeta[]>>;
        search(platform: string, query: string, page?: number, type?: string): Promise<RpcResult<SearchResult>>;
        mediaSource(platform: string, item: unknown, quality?: string): Promise<RpcResult<MediaSource>>;
        lyric(platform: string, item: unknown): Promise<RpcResult<LyricResult | null>>;
      };
    };
  }
}

export {};

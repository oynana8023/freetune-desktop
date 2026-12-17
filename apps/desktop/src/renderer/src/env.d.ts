/// <reference types="vite/client" />
import type {
  City,
  DesktopLyricsPrefs,
  DesktopLyricsState,
  LibraryData,
  LyricResult,
  MediaSource,
  MusicItem,
  PluginMeta,
  ResolvedSkin,
  RpcResult,
  SearchResult,
  Settings,
  SkinList,
  SkinMutation,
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
      library: {
        get(): Promise<RpcResult<LibraryData>>;
        toggleFavorite(item: MusicItem): Promise<RpcResult<LibraryData>>;
        addHistory(item: MusicItem): Promise<RpcResult<LibraryData>>;
        clearHistory(): Promise<RpcResult<LibraryData>>;
      };
      skin: {
        list(): Promise<RpcResult<SkinList>>;
        active(): Promise<RpcResult<ResolvedSkin>>;
        apply(id: string): Promise<RpcResult<SkinMutation>>;
        import(filePath?: string): Promise<RpcResult<SkinMutation | null>>;
        export(id: string): Promise<RpcResult<{ saved: boolean; path?: string }>>;
        remove(id: string): Promise<RpcResult<SkinMutation>>;
        onChanged(cb: (skin: ResolvedSkin) => void): () => void;
      };
      files: {
        pathForFile(file: File): string;
      };
      lyricWin: {
        open(): Promise<RpcResult<boolean>>;
        close(): Promise<RpcResult<boolean>>;
        toggle(): Promise<RpcResult<boolean>>;
        isOpen(): Promise<RpcResult<boolean>>;
        pushState(state: DesktopLyricsState): void;
        getState(): Promise<RpcResult<DesktopLyricsState>>;
        getPrefs(): Promise<RpcResult<DesktopLyricsPrefs>>;
        setPrefs(patch: Partial<DesktopLyricsPrefs>): Promise<RpcResult<DesktopLyricsPrefs>>;
        menu(): Promise<RpcResult<void>>;
        setClickThrough(on: boolean): void;
        onState(cb: (state: DesktopLyricsState) => void): () => void;
        onPrefs(cb: (prefs: DesktopLyricsPrefs) => void): () => void;
        onOpenChange(cb: (open: boolean) => void): () => void;
      };
    };
  }
}

export {};

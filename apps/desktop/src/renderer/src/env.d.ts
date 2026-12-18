/// <reference types="vite/client" />
import type {
  AccountInfo,
  AppInfo,
  AuthStatus,
  CheckInResult,
  City,
  CommentPage,
  DesktopLyricsPrefs,
  DesktopLyricsState,
  DiagResult,
  FontInfo,
  LibraryData,
  ListPage,
  LyricResult,
  MediaSource,
  MusicItem,
  MvItem,
  PluginSync,
  PluginUpdateCheck,
  SubscriptionParsed,
  QrLoginCreate,
  QrLoginPoll,
  RecommendTags,
  ResolvedSkin,
  RpcResult,
  SearchResult,
  Settings,
  SkinEditPatch,
  SkinList,
  SkinMutation,
  StatsRange,
  StatsRecordResult,
  StatsSummary,
  TopListGroup,
  UpdaterStatus,
  VideoSource,
  WeatherNow,
  WxLoginCreate,
  WxLoginPoll,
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
        bootstrap(): Promise<RpcResult<PluginSync>>;
        search(platform: string, query: string, page?: number, type?: string): Promise<RpcResult<SearchResult>>;
        mediaSource(platform: string, item: unknown, quality?: string): Promise<RpcResult<MediaSource>>;
        lyric(platform: string, item: unknown): Promise<RpcResult<LyricResult | null>>;
        refresh(): Promise<RpcResult<PluginUpdateCheck>>;
        parseSubscription(url: string): Promise<RpcResult<SubscriptionParsed>>;
        installSubscription(url: string, platforms: string[]): Promise<RpcResult<PluginSync>>;
        importLocal(): Promise<RpcResult<PluginSync | null>>;
        setEnabled(platform: string, enabled: boolean): Promise<RpcResult<PluginSync>>;
        uninstall(platform: string): Promise<RpcResult<PluginSync>>;
        comments(platform: string, item: unknown, page?: number): Promise<RpcResult<CommentPage>>;
        mvs(platform: string, item: unknown, page?: number): Promise<RpcResult<{ isEnd?: boolean; data?: MvItem[] }>>;
        videoUrl(platform: string, video: unknown, quality?: string): Promise<RpcResult<VideoSource>>;
        topLists(platform: string): Promise<RpcResult<TopListGroup[]>>;
        topListDetail(platform: string, list: unknown, page?: number): Promise<RpcResult<ListPage>>;
        playlistInfo(platform: string, playlist: unknown, page?: number): Promise<RpcResult<ListPage>>;
        albumInfo(platform: string, album: unknown, page?: number): Promise<RpcResult<ListPage>>;
        artistWorks(platform: string, artist: unknown, page?: number, type?: string): Promise<RpcResult<ListPage>>;
        artistImages(
          platform: string,
          artist: unknown,
          page?: number
        ): Promise<RpcResult<{ isEnd?: boolean; data?: Record<string, unknown>[] }>>;
        recommendTags(platform: string): Promise<RpcResult<RecommendTags>>;
        recommendPlaylists(platform: string, tag: unknown, page?: number): Promise<RpcResult<ListPage>>;
        importItem(platform: string, url: string): Promise<RpcResult<MusicItem | null>>;
        importPlaylist(platform: string, url: string): Promise<RpcResult<MusicItem[] | null>>;
        authStatus(platform: string): Promise<RpcResult<AuthStatus>>;
        loginQrCreate(platform: string): Promise<RpcResult<QrLoginCreate>>;
        loginQrPoll(platform: string, key: string): Promise<RpcResult<QrLoginPoll>>;
        loginWxCreate(platform: string): Promise<RpcResult<WxLoginCreate>>;
        loginWxPoll(platform: string, uuid: string): Promise<RpcResult<WxLoginPoll>>;
        loginWxFinish(platform: string, code: string): Promise<RpcResult<Record<string, unknown> | null>>;
        setCredential(platform: string, cookie: string): Promise<RpcResult<boolean>>;
        logout(platform: string): Promise<RpcResult<boolean>>;
        accountInfo(platform: string): Promise<RpcResult<AccountInfo | null>>;
        checkIn(platform: string, force?: boolean): Promise<RpcResult<CheckInResult>>;
      };
      library: {
        get(): Promise<RpcResult<LibraryData>>;
        toggleFavorite(item: MusicItem): Promise<RpcResult<LibraryData>>;
        addHistory(item: MusicItem): Promise<RpcResult<LibraryData>>;
        clearHistory(): Promise<RpcResult<LibraryData>>;
        createPlaylist(name: string): Promise<RpcResult<LibraryData>>;
        renamePlaylist(id: string, name: string): Promise<RpcResult<LibraryData>>;
        deletePlaylist(id: string): Promise<RpcResult<LibraryData>>;
        addToPlaylist(id: string, items: MusicItem | MusicItem[]): Promise<RpcResult<LibraryData>>;
        removeFromPlaylist(id: string, item: MusicItem): Promise<RpcResult<LibraryData>>;
        pickLocal(): Promise<RpcResult<LibraryData | null>>;
        pickLocalFolder(): Promise<RpcResult<LibraryData | null>>;
        removeLocal(item: MusicItem): Promise<RpcResult<LibraryData>>;
        localUrl(item: MusicItem): Promise<RpcResult<{ url: string }>>;
        localLyric(item: MusicItem): Promise<RpcResult<{ rawLrc: string }>>;
        updateLocalMeta(item: MusicItem, patch: { duration?: number }): Promise<RpcResult<LibraryData>>;
        exportPlaylist(
          id: string,
          format: "m3u" | "json"
        ): Promise<RpcResult<{ saved: boolean; path?: string }>>;
        importPlaylist(
          filePath?: string
        ): Promise<RpcResult<{ library: LibraryData; name: string; count: number } | null>>;
      };
      cache: {
        stats(): Promise<RpcResult<{ audioMB: number; coversMB: number }>>;
        clear(): Promise<RpcResult<{ audioMB: number; coversMB: number }>>;
      };
      skin: {
        list(): Promise<RpcResult<SkinList>>;
        active(): Promise<RpcResult<ResolvedSkin>>;
        apply(id: string): Promise<RpcResult<SkinMutation>>;
        import(filePath?: string): Promise<RpcResult<SkinMutation | null>>;
        export(id: string): Promise<RpcResult<{ saved: boolean; path?: string }>>;
        remove(id: string): Promise<RpcResult<SkinMutation>>;
        update(id: string, patch: SkinEditPatch): Promise<RpcResult<SkinMutation>>;
        setBackground(filePath?: string): Promise<RpcResult<SkinMutation | null>>;
        reset(id: string): Promise<RpcResult<SkinMutation>>;
        onChanged(cb: (skin: ResolvedSkin) => void): () => void;
      };
      fonts: {
        list(): Promise<RpcResult<FontInfo[]>>;
        import(filePath?: string): Promise<RpcResult<{ fonts: FontInfo[]; added: FontInfo } | null>>;
        remove(file: string): Promise<RpcResult<FontInfo[]>>;
        data(file: string): Promise<RpcResult<{ file: string; label: string; dataUrl: string } | null>>;
      };
      files: {
        pathForFile(file: File): string;
      };
      stats: {
        record(item: MusicItem): Promise<RpcResult<StatsRecordResult>>;
        summary(range: StatsRange): Promise<RpcResult<StatsSummary>>;
        reset(): Promise<RpcResult<StatsRecordResult>>;
        exportImage(
          dataUrl: string,
          rangeLabel?: string
        ): Promise<RpcResult<{ saved: boolean; path?: string }>>;
      };
      app: {
        info(): Promise<RpcResult<AppInfo>>;
        reveal(target: "data" | "logs" | "diagnostics", filePath?: string): Promise<RpcResult<boolean>>;
        openExternal(url: string): Promise<RpcResult<boolean>>;
        onAction(cb: (action: string) => void): () => void;
        setNowPlaying(info: { title: string; artist: string; playing: boolean } | null): void;
        closeChoice(action: "tray" | "quit" | "cancel", remember?: boolean): Promise<RpcResult<boolean>>;
        onCloseRequest(cb: () => void): () => void;
      };
      diag: {
        export(): Promise<RpcResult<DiagResult>>;
      };
      updater: {
        status(): Promise<RpcResult<UpdaterStatus>>;
        check(): Promise<RpcResult<UpdaterStatus>>;
        install(): Promise<RpcResult<boolean>>;
        onStatus(cb: (status: UpdaterStatus) => void): () => void;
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

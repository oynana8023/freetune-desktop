import { contextBridge, ipcRenderer, webUtils } from "electron";

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: unknown, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener as never);
  return () => ipcRenderer.removeListener(channel, listener as never);
}

const api = {
  settings: {
    get: () => ipcRenderer.invoke("ft:settings:get"),
    set: (patch: unknown) => ipcRenderer.invoke("ft:settings:set", patch),
  },
  weather: {
    resolveLocation: () => ipcRenderer.invoke("ft:weather:resolve-location"),
    geocode: (q: string) => ipcRenderer.invoke("ft:weather:geocode", q),
    forecast: (city: unknown) => ipcRenderer.invoke("ft:weather:forecast", city),
  },
  plugins: {
    bootstrap: () => ipcRenderer.invoke("ft:plugins:bootstrap"),
    search: (platform: string, query: string, page = 1, type = "music") =>
      ipcRenderer.invoke("ft:plugins:search", platform, query, page, type),
    mediaSource: (platform: string, item: unknown, quality = "high") =>
      ipcRenderer.invoke("ft:plugins:media-source", platform, item, quality),
    lyric: (platform: string, item: unknown) => ipcRenderer.invoke("ft:plugins:lyric", platform, item),
    refresh: () => ipcRenderer.invoke("ft:plugins:refresh"),
    parseSubscription: (url: string) => ipcRenderer.invoke("ft:plugins:parse-subscription", url),
    installSubscription: (url: string, platforms: string[]) =>
      ipcRenderer.invoke("ft:plugins:install-subscription", url, platforms),
    onInstallProgress: (cb: (progress: unknown) => void) => on("ft:plugins:install-progress", cb),
    importLocal: () => ipcRenderer.invoke("ft:plugins:import-local"),
    setEnabled: (platform: string, enabled: boolean) => ipcRenderer.invoke("ft:plugins:set-enabled", platform, enabled),
    uninstall: (platform: string) => ipcRenderer.invoke("ft:plugins:uninstall", platform),
    comments: (platform: string, item: unknown, page = 1) =>
      ipcRenderer.invoke("ft:plugins:comments", platform, item, page),
    mvs: (platform: string, item: unknown, page = 1) => ipcRenderer.invoke("ft:plugins:mvs", platform, item, page),
    videoUrl: (platform: string, video: unknown, quality = "high") =>
      ipcRenderer.invoke("ft:plugins:video-url", platform, video, quality),
    topLists: (platform: string) => ipcRenderer.invoke("ft:plugins:top-lists", platform),
    topListDetail: (platform: string, list: unknown, page = 1) =>
      ipcRenderer.invoke("ft:plugins:top-list-detail", platform, list, page),
    playlistInfo: (platform: string, playlist: unknown, page = 1) =>
      ipcRenderer.invoke("ft:plugins:playlist-info", platform, playlist, page),
    albumInfo: (platform: string, album: unknown, page = 1) =>
      ipcRenderer.invoke("ft:plugins:album-info", platform, album, page),
    artistWorks: (platform: string, artist: unknown, page = 1, type = "music") =>
      ipcRenderer.invoke("ft:plugins:artist-works", platform, artist, page, type),
    artistImages: (platform: string, artist: unknown, page = 1) =>
      ipcRenderer.invoke("ft:plugins:artist-images", platform, artist, page),
    recommendTags: (platform: string) => ipcRenderer.invoke("ft:plugins:recommend-tags", platform),
    recommendPlaylists: (platform: string, tag: unknown, page = 1) =>
      ipcRenderer.invoke("ft:plugins:recommend-playlists", platform, tag, page),
    importItem: (platform: string, url: string) => ipcRenderer.invoke("ft:plugins:import-item", platform, url),
    importPlaylist: (platform: string, url: string) => ipcRenderer.invoke("ft:plugins:import-playlist", platform, url),
    authStatus: (platform: string) => ipcRenderer.invoke("ft:plugins:auth-status", platform),
    loginQrCreate: (platform: string) => ipcRenderer.invoke("ft:plugins:login-qr-create", platform),
    loginQrPoll: (platform: string, key: string) => ipcRenderer.invoke("ft:plugins:login-qr-poll", platform, key),
    loginWxCreate: (platform: string) => ipcRenderer.invoke("ft:plugins:login-wx-create", platform),
    loginWxPoll: (platform: string, uuid: string) => ipcRenderer.invoke("ft:plugins:login-wx-poll", platform, uuid),
    loginWxFinish: (platform: string, code: string) => ipcRenderer.invoke("ft:plugins:login-wx-finish", platform, code),
    setCredential: (platform: string, cookie: string) =>
      ipcRenderer.invoke("ft:plugins:set-credential", platform, cookie),
    logout: (platform: string) => ipcRenderer.invoke("ft:plugins:logout", platform),
    accountInfo: (platform: string) => ipcRenderer.invoke("ft:plugins:account-info", platform),
    checkIn: (platform: string, force = false) => ipcRenderer.invoke("ft:plugins:check-in", platform, force),
  },
  library: {
    get: () => ipcRenderer.invoke("ft:library:get"),
    toggleFavorite: (item: unknown) => ipcRenderer.invoke("ft:library:toggle-favorite", item),
    addHistory: (item: unknown) => ipcRenderer.invoke("ft:library:add-history", item),
    clearHistory: () => ipcRenderer.invoke("ft:library:clear-history"),
    createPlaylist: (name: string) => ipcRenderer.invoke("ft:library:create-playlist", name),
    renamePlaylist: (id: string, name: string) => ipcRenderer.invoke("ft:library:rename-playlist", id, name),
    deletePlaylist: (id: string) => ipcRenderer.invoke("ft:library:delete-playlist", id),
    addToPlaylist: (id: string, items: unknown) => ipcRenderer.invoke("ft:library:add-to-playlist", id, items),
    removeFromPlaylist: (id: string, item: unknown) =>
      ipcRenderer.invoke("ft:library:remove-from-playlist", id, item),
    pickLocal: () => ipcRenderer.invoke("ft:library:pick-local"),
    pickLocalFolder: () => ipcRenderer.invoke("ft:library:pick-local-folder"),
    removeLocal: (item: unknown) => ipcRenderer.invoke("ft:library:remove-local", item),
    localUrl: (item: unknown) => ipcRenderer.invoke("ft:library:local-url", item),
    localLyric: (item: unknown) => ipcRenderer.invoke("ft:library:local-lyric", item),
    updateLocalMeta: (item: unknown, patch: unknown) =>
      ipcRenderer.invoke("ft:library:update-local-meta", item, patch),
    exportPlaylist: (id: string, format: string) =>
      ipcRenderer.invoke("ft:library:export-playlist", id, format),
    importPlaylist: (filePath?: string) => ipcRenderer.invoke("ft:library:import-playlist", filePath),
  },
  cache: {
    stats: () => ipcRenderer.invoke("ft:cache:stats"),
    clear: () => ipcRenderer.invoke("ft:cache:clear"),
  },
  skin: {
    list: () => ipcRenderer.invoke("ft:skin:list"),
    active: () => ipcRenderer.invoke("ft:skin:active"),
    apply: (id: string) => ipcRenderer.invoke("ft:skin:apply", id),
    import: (filePath?: string) => ipcRenderer.invoke("ft:skin:import", filePath),
    export: (id: string) => ipcRenderer.invoke("ft:skin:export", id),
    remove: (id: string) => ipcRenderer.invoke("ft:skin:remove", id),
    update: (id: string, patch: unknown) => ipcRenderer.invoke("ft:skin:update", id, patch),
    setBackground: (filePath?: string) => ipcRenderer.invoke("ft:skin:set-background", filePath),
    reset: (id: string) => ipcRenderer.invoke("ft:skin:reset", id),
    onChanged: (cb: (skin: unknown) => void) => on("ft:skin:changed", cb),
  },
  fonts: {
    list: () => ipcRenderer.invoke("ft:fonts:list"),
    import: (filePath?: string) => ipcRenderer.invoke("ft:fonts:import", filePath),
    remove: (file: string) => ipcRenderer.invoke("ft:fonts:remove", file),
    data: (file: string) => ipcRenderer.invoke("ft:fonts:data", file),
  },
  files: {
    pathForFile: (file: File) => webUtils.getPathForFile(file),
  },
  stats: {
    record: (item: unknown) => ipcRenderer.invoke("ft:stats:record", item),
    summary: (range = "week") => ipcRenderer.invoke("ft:stats:summary", range),
    reset: () => ipcRenderer.invoke("ft:stats:reset"),
    exportImage: (dataUrl: string, rangeLabel?: string) =>
      ipcRenderer.invoke("ft:stats:export-image", dataUrl, rangeLabel),
  },
  app: {
    info: () => ipcRenderer.invoke("ft:app:info"),
    reveal: (target: string, filePath?: string) => ipcRenderer.invoke("ft:app:reveal", target, filePath),
    openExternal: (url: string) => ipcRenderer.invoke("ft:app:open-external", url),
    onAction: (cb: (action: string) => void) => on("ft:app:action", cb),
    setNowPlaying: (info: unknown) => ipcRenderer.send("ft:app:now-playing", info),
    closeChoice: (action: "tray" | "quit" | "cancel", remember = false) =>
      ipcRenderer.invoke("ft:app:close-choice", action, remember),
    onCloseRequest: (cb: () => void) => on("ft:app:close-request", cb),
  },
  diag: {
    export: () => ipcRenderer.invoke("ft:diag:export"),
  },
  updater: {
    status: () => ipcRenderer.invoke("ft:updater:status"),
    check: () => ipcRenderer.invoke("ft:updater:check"),
    install: () => ipcRenderer.invoke("ft:updater:install"),
    onStatus: (cb: (status: unknown) => void) => on("ft:updater:status", cb),
  },
  lyricWin: {
    open: () => ipcRenderer.invoke("ft:lyrics-window:open"),
    close: () => ipcRenderer.invoke("ft:lyrics-window:close"),
    toggle: () => ipcRenderer.invoke("ft:lyrics-window:toggle"),
    isOpen: () => ipcRenderer.invoke("ft:lyrics-window:is-open"),
    pushState: (state: unknown) => ipcRenderer.send("ft:lyrics-window:push", state),
    getState: () => ipcRenderer.invoke("ft:lyrics-window:get-state"),
    getPrefs: () => ipcRenderer.invoke("ft:lyrics-window:get-prefs"),
    setPrefs: (patch: unknown) => ipcRenderer.invoke("ft:lyrics-window:set-prefs", patch),
    menu: () => ipcRenderer.invoke("ft:lyrics-window:menu"),
    setClickThrough: (onNow: boolean) => ipcRenderer.send("ft:lyrics-window:click-through", onNow),
    onState: (cb: (state: unknown) => void) => on("ft:lyrics-window:state", cb),
    onPrefs: (cb: (prefs: unknown) => void) => on("ft:lyrics-window:prefs", cb),
    onOpenChange: (cb: (open: boolean) => void) => on("ft:lyrics-window:open-changed", cb),
  },
};

contextBridge.exposeInMainWorld("freetune", api);

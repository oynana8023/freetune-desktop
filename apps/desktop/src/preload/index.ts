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
  },
  library: {
    get: () => ipcRenderer.invoke("ft:library:get"),
    toggleFavorite: (item: unknown) => ipcRenderer.invoke("ft:library:toggle-favorite", item),
    addHistory: (item: unknown) => ipcRenderer.invoke("ft:library:add-history", item),
    clearHistory: () => ipcRenderer.invoke("ft:library:clear-history"),
  },
  skin: {
    list: () => ipcRenderer.invoke("ft:skin:list"),
    active: () => ipcRenderer.invoke("ft:skin:active"),
    apply: (id: string) => ipcRenderer.invoke("ft:skin:apply", id),
    import: (filePath?: string) => ipcRenderer.invoke("ft:skin:import", filePath),
    export: (id: string) => ipcRenderer.invoke("ft:skin:export", id),
    remove: (id: string) => ipcRenderer.invoke("ft:skin:remove", id),
    onChanged: (cb: (skin: unknown) => void) => on("ft:skin:changed", cb),
  },
  files: {
    pathForFile: (file: File) => webUtils.getPathForFile(file),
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

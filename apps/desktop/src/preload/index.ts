import { contextBridge, ipcRenderer } from "electron";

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
};

contextBridge.exposeInMainWorld("freetune", api);

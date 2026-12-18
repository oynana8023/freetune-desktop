import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { decideAfterError, type HubErrorCode } from "@freetune/hub";
import type {
  City,
  AppearancePrefs,
  CloseAction,
  DesktopLyricsPrefs,
  FontInfo,
  InstalledPlugin,
  PluginSync,
  LibraryData,
  MusicItem,
  Playlist,
  PluginMeta,
  ResolvedSkin,
  Settings,
  SkinEditPatch,
  SkinSummary,
  WeatherNow,
} from "../../shared/types";
import { DEFAULT_CITY } from "../../shared/defaults";
import { cityLabel, isChineseCity, normalizeCity } from "../../shared/city";
import { ApiError, unwrap } from "./api";
import { normalizeLyric, alignTranslations, parseCredits, type LyricCredit, type LyricLine } from "./lrc";
import { cacheAudioUrl } from "./media";
import { useMediaSession } from "./hooks/useMediaSession";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useDesktopLyricsState } from "./hooks/useDesktopLyricsState";
import { applyAppearancePrefs, applyCustomFonts, applySkinVariables } from "./skin";
import { fmtTime, friendlyError } from "./format";
import { normText, pluginHas, sourceLabel, type DetailTarget, type MvRequest } from "./normalize";
import {
  capKey,
  capOptions,
  capSupported,
  CAP_LABEL,
  matchOnPlatform,
  type Cap,
  type CapOverride,
} from "./capSource";
import { Sidebar, type View } from "./components/Sidebar";
import { MiniPlayer } from "./components/MiniPlayer";
import { SongMenuProvider } from "./components/SongMenu";
import { LyricDrawer } from "./components/LyricDrawer";
import { QueueDrawer } from "./components/QueueDrawer";
import { CommentsDrawer } from "./components/CommentsDrawer";
import { MvTheater } from "./components/MvTheater";
import { ImportDialog } from "./components/ImportDialog";
import { LoginDialog } from "./components/LoginDialog";
import { NowPlaying, QUALITY_LABEL, type QualityTier, type RepeatMode } from "./components/NowPlaying";
import { Toasts, type ToastItem } from "./components/Toasts";
import { CloseDialog } from "./components/CloseDialog";
import { DiscoverPage } from "./pages/DiscoverPage";
import { SearchPage } from "./pages/SearchPage";
import { LibraryPage } from "./pages/LibraryPage";
import { DetailPage } from "./pages/DetailPage";
import { PluginCenterPage } from "./pages/PluginCenterPage";
import { AppearancePage } from "./pages/AppearancePage";
import { SettingsPage } from "./pages/SettingsPage";
import { FreeListenPage } from "./pages/FreeListenPage";
import { LocationDialog } from "./weather/LocationDialog";
import logoUrl from "./assets/logo.png";

const QUALITY_KEY = "ft.quality";
const VOLUME_KEY = "ft.volume";
const SHUFFLE_KEY = "ft.shuffle";
const REPEAT_KEY = "ft.repeat";
const LYRIC_OFFSET_KEY = "ft.lyricOffset";
const RESUME_KEY = "ft.resume.v1";
const RESUME_MAX_AGE = 30 * 24 * 3600 * 1000;
const RESUME_MAX_ENTRIES = 200;
/** 递增播放代际并取消上一次仍在等待的 HLS 初始化，返回本次请求的 token */
function bumpPlayToken(
  tokenRef: { current: number },
  cancelRef: { current: (() => void) | null }
): number {
  const next = tokenRef.current + 1;
  tokenRef.current = next;
  const cancel = cancelRef.current;
  cancelRef.current = null;
  if (cancel) {
    try {
      cancel();
    } catch {
      // 上一次等待已结束
    }
  }
  return next;
}

const SESSION_KEY = "ft.session.v1";
const MAX_SESSION_QUEUE = 300;

interface PlayerSession {
  queue: MusicItem[];
  index: number;
}

function readPlayerSession(): PlayerSession | null {
  try {
    const raw = JSON.parse(readPref(SESSION_KEY) || "null") as unknown;
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (!Array.isArray(r.queue)) return null;
    const queue = r.queue.filter((it): it is MusicItem => {
      if (!it || typeof it !== "object") return false;
      const x = it as Record<string, unknown>;
      return typeof x.id === "string" && typeof x.platform === "string" && typeof x.title === "string";
    }).slice(0, MAX_SESSION_QUEUE);
    if (!queue.length) return null;
    const idx = Number(r.index);
    const index = Number.isInteger(idx) && idx >= 0 && idx < queue.length ? idx : 0;
    return { queue, index };
  } catch {
    return null;
  }
}

function serializePlayerSession(queue: MusicItem[], index: number): string {
  if (!queue.length) return "";
  const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
  let start = 0;
  let items = queue;
  if (queue.length > MAX_SESSION_QUEUE) {
    start = Math.max(0, Math.min(safeIndex - 100, queue.length - MAX_SESSION_QUEUE));
    items = queue.slice(start, start + MAX_SESSION_QUEUE);
  }
  return JSON.stringify({ queue: items, index: safeIndex - start });
}

interface ResumeEntry {
  t: number;
  d: number;
  at: number;
}

let resumeCache: Record<string, ResumeEntry> | null = null;

function resumeStore(): Record<string, ResumeEntry> {
  if (resumeCache) return resumeCache;
  const out: Record<string, ResumeEntry> = {};
  try {
    const raw = JSON.parse(readPref(RESUME_KEY) || "{}") as unknown;
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!v || typeof v !== "object") continue;
        const r = v as Record<string, unknown>;
        const t = Number(r.t);
        const d = Number(r.d);
        const at = Number(r.at);
        if (Number.isFinite(t) && t >= 5 && Number.isFinite(at)) {
          out[k] = { t, d: Number.isFinite(d) ? Math.max(0, d) : 0, at };
        }
      }
    }
  } catch {
    // 损坏的续播记录当作空
  }
  resumeCache = out;
  return out;
}

function getResumeSeconds(key: string): number {
  const entry = resumeStore()[key];
  if (!entry) return 0;
  if (Date.now() - entry.at > RESUME_MAX_AGE) return 0;
  if (entry.d > 0 && entry.t >= entry.d - 5) return 0;
  return entry.t;
}

function saveResumeEntry(key: string, t: number, d: number): void {
  if (!key) return;
  const store = resumeStore();
  if (!Number.isFinite(t) || t < 5) return;
  if (d > 0 && t >= d - 3) {
    clearResumeEntry(key);
    return;
  }
  store[key] = { t: Math.round(t * 10) / 10, d: Math.round((Number.isFinite(d) ? d : 0) * 10) / 10, at: Date.now() };
  const keys = Object.keys(store);
  if (keys.length > RESUME_MAX_ENTRIES) {
    keys.sort((a, b) => store[a].at - store[b].at);
    for (const old of keys.slice(0, keys.length - RESUME_MAX_ENTRIES)) delete store[old];
  }
  persistPref(RESUME_KEY, JSON.stringify(store));
}

function clearResumeEntry(key: string): void {
  const store = resumeStore();
  if (!(key in store)) return;
  delete store[key];
  persistPref(RESUME_KEY, JSON.stringify(store));
}

/** 听满阈值才计入听歌报告：最长 15 秒，或半首歌，至少 3 秒 */
function statsThreshold(durationSec: number): number {
  if (Number.isFinite(durationSec) && durationSec > 0) return Math.min(15, Math.max(3, durationSec * 0.5));
  return 15;
}

type SleepState = { mode: "time"; endAt: number } | { mode: "afterCurrent" } | null;

function persistPref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 存储不可用时仅在本次会话生效
  }
}

function readPref(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export default function App() {
  const [view, setView] = useState<View>("discover");
  const [searchFocusTick, setSearchFocusTick] = useState(0);

  const [plugins, setPlugins] = useState<PluginMeta[]>([]);
  const [pluginsLoaded, setPluginsLoaded] = useState(false);
  const [installedPlugins, setInstalledPlugins] = useState<InstalledPlugin[]>([]);
  const [manifestVersion, setManifestVersion] = useState("");
  const [pluginsError, setPluginsError] = useState(false);
  const [refreshingPlugins, setRefreshingPlugins] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [fontHint, setFontHint] = useState<string | null>(null);
  const [systemReduce, setSystemReduce] = useState(false);
  const [weather, setWeather] = useState<WeatherNow | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimers = useRef<Map<number, number>>(new Map());

  const readyPlugins = useMemo(() => plugins.filter((p) => !p.failed), [plugins]);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimers.current.delete(id);
    }
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const toast = useCallback(
    (text: string) => {
      const msg = text.trim();
      if (!msg) return;
      const id = Date.now() + Math.random();
      setToasts((t) => {
        if (t.some((x) => x.text === msg)) return t;
        return [...t, { id, text: msg }].slice(-3);
      });
      const timer = window.setTimeout(() => dismissToast(id), 3200);
      toastTimers.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = toastTimers.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => window.freetune.app.onCloseRequest(() => setCloseOpen(true)), []);

  const handleCloseChoice = (action: "tray" | "quit", remember: boolean) => {
    setCloseOpen(false);
    void window.freetune.app.closeChoice(action, remember);
  };

  const handleSetCloseAction = useCallback(
    async (closeAction: CloseAction) => {
      try {
        setSettings(unwrap(await window.freetune.settings.set({ closeAction })));
      } catch (e) {
        toast(`保存设置失败：${friendlyError(e)}`);
      }
    },
    [toast]
  );

  const loadWeather = useCallback(async (city: City) => {
    try {
      setWeather(unwrap(await window.freetune.weather.forecast(city)));
    } catch {
      // 网络失败保留同城市旧数据（主进程已优先回退本地缓存）；换城市失败则不显示
      setWeather((prev) => (prev && cityLabel(prev.city) === cityLabel(city) ? prev : null));
    }
  }, []);

  // 天气每 30 分钟刷新一次（主进程另有 30 分钟缓存，离线时回退缓存）
  useEffect(() => {
    if (!settings || settings.locationConsent === null) return;
    const city = settings.city ?? DEFAULT_CITY;
    const timer = window.setInterval(() => {
      void loadWeather(city);
    }, 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [settings, loadWeather]);

  // ---- 皮肤包 ----
  const [skins, setSkins] = useState<SkinSummary[]>([]);
  const [activeSkinId, setActiveSkinId] = useState("morning-fog");
  const [skin, setSkin] = useState<ResolvedSkin | null>(null);

  const applySkinState = useCallback((s: ResolvedSkin) => {
    applySkinVariables(s);
    setSkin(s);
    setActiveSkinId(s.id);
  }, []);

  const refreshSkins = useCallback(async () => {
    try {
      const list = unwrap(await window.freetune.skin.list());
      setSkins(list.skins);
      setActiveSkinId(list.activeId);
    } catch {
      // 列表刷新失败不打断主流程
    }
  }, []);

  const handleApplySkin = useCallback(
    async (id: string) => {
      try {
        const r = unwrap(await window.freetune.skin.apply(id));
        if (settings?.autoTheme) {
          const hour = new Date().getHours();
          const patch = hour >= 6 && hour < 18 ? { daySkinId: id } : { nightSkinId: id };
          try {
            setSettings(unwrap(await window.freetune.settings.set(patch)));
          } catch {
            // 时段偏好保存失败不影响本次换肤
          }
        }
        applySkinState(r.skin);
        setSkins(r.list.skins);
        setActiveSkinId(r.list.activeId);
        toast(`已切换到「${r.skin.name}」`);
      } catch (e) {
        toast(`切换皮肤失败：${friendlyError(e)}`);
      }
    },
    [applySkinState, settings?.autoTheme, toast]
  );

  const handleImportSkin = useCallback(
    async (filePath?: string) => {
      try {
        const r = unwrap(await window.freetune.skin.import(filePath));
        if (!r) return;
        applySkinState(r.skin);
        setSkins(r.list.skins);
        setActiveSkinId(r.list.activeId);
        toast(`已安装并应用皮肤「${r.skin.name}」`);
      } catch (e) {
        toast(`导入皮肤失败：${friendlyError(e)}`);
      }
    },
    [applySkinState, toast]
  );

  const handleExportSkin = useCallback(
    async (id: string) => {
      try {
        const r = unwrap(await window.freetune.skin.export(id));
        if (r.saved) toast("皮肤包已导出");
      } catch (e) {
        toast(`导出失败：${friendlyError(e)}`);
      }
    },
    [toast]
  );

  const handleRemoveSkin = useCallback(
    async (id: string) => {
      try {
        const r = unwrap(await window.freetune.skin.remove(id));
        applySkinState(r.skin);
        setSkins(r.list.skins);
        setActiveSkinId(r.list.activeId);
        toast("已删除皮肤");
      } catch (e) {
        toast(`删除失败：${friendlyError(e)}`);
      }
    },
    [applySkinState, toast]
  );

  const handleUpdateSkin = useCallback(
    async (id: string, patch: SkinEditPatch): Promise<boolean> => {
      try {
        const r = unwrap(await window.freetune.skin.update(id, patch));
        applySkinState(r.skin);
        setSkins(r.list.skins);
        setActiveSkinId(r.list.activeId);
        return true;
      } catch (e) {
        toast(friendlyError(e, "保存皮肤失败，请稍后重试"));
        return false;
      }
    },
    [applySkinState, toast]
  );

  const handleSetBackground = useCallback(
    async (filePath?: string) => {
      try {
        const r = unwrap(await window.freetune.skin.setBackground(filePath));
        if (!r) return;
        applySkinState(r.skin);
        setSkins(r.list.skins);
        setActiveSkinId(r.list.activeId);
      } catch (e) {
        toast(`设置背景失败：${friendlyError(e)}`);
      }
    },
    [applySkinState, toast]
  );

  const handleResetSkin = useCallback(
    async (id: string) => {
      try {
        const r = unwrap(await window.freetune.skin.reset(id));
        applySkinState(r.skin);
        setSkins(r.list.skins);
        setActiveSkinId(r.list.activeId);
        toast("已重置为默认外观");
      } catch (e) {
        toast(`重置失败：${friendlyError(e)}`);
      }
    },
    [applySkinState, toast]
  );

  const handleAppearance = useCallback(
    async (patch: Partial<AppearancePrefs>) => {
      if (!settings) return;
      try {
        const next = unwrap(await window.freetune.settings.set({ appearance: { ...settings.appearance, ...patch } }));
        setSettings(next);
      } catch (e) {
        toast(`保存外观失败：${friendlyError(e)}`);
      }
    },
    [settings, toast]
  );

  const handleImportFont = useCallback(
    async (filePath?: string) => {
      try {
        const r = unwrap(await window.freetune.fonts.import(filePath));
        if (!r) return;
        setFonts(r.fonts);
        toast(`已导入字体「${r.added.label}」`);
      } catch (e) {
        toast(`导入字体失败：${friendlyError(e)}`);
      }
    },
    [toast]
  );

  const handleRemoveFont = useCallback(
    async (file: string) => {
      try {
        const list = unwrap(await window.freetune.fonts.remove(file));
        setFonts(list);
        const app = settings?.appearance;
        if (app && (app.uiFont === file || app.lyricFont === file)) {
          const nextApp: AppearancePrefs = {
            ...app,
            uiFont: app.uiFont === file ? null : app.uiFont,
            lyricFont: app.lyricFont === file ? null : app.lyricFont,
          };
          const next = unwrap(await window.freetune.settings.set({ appearance: nextApp }));
          setSettings(next);
        }
        toast("已移除字体");
      } catch (e) {
        toast(`移除字体失败：${friendlyError(e)}`);
      }
    },
    [settings?.appearance, toast]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = unwrap(await window.freetune.fonts.list());
        if (!cancelled) setFonts(list);
      } catch {
        // 字体列表读取失败不阻塞界面
      }
    })();
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setSystemReduce(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => {
      cancelled = true;
      mq.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    const prefs = settings?.appearance;
    if (!prefs) return;
    applyAppearancePrefs(prefs, systemReduce);
  }, [settings?.appearance, systemReduce]);

  const uiFontPref = settings?.appearance.uiFont ?? null;
  const lyricFontPref = settings?.appearance.lyricFont ?? null;
  useEffect(() => {
    if (!settings) return;
    let cancelled = false;
    setFontHint(null);
    void applyCustomFonts(
      { uiFont: uiFontPref, lyricFont: lyricFontPref },
      async (file) => unwrap(await window.freetune.fonts.data(file)),
      (kind, file) => {
        if (cancelled) return;
        setFontHint(`字体文件「${file}」无法加载，${kind === "ui" ? "界面" : "歌词"}已回退默认字体`);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [settings, uiFontPref, lyricFontPref]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const active = unwrap(await window.freetune.skin.active());
        if (!cancelled) applySkinState(active);
      } catch (e) {
        if (!cancelled) toast(`读取皮肤失败：${friendlyError(e)}`);
      }
      try {
        const list = unwrap(await window.freetune.skin.list());
        if (!cancelled) {
          setSkins(list.skins);
          setActiveSkinId(list.activeId);
        }
      } catch {
        // 忽略
      }
    })();
    const offSkin = window.freetune.skin.onChanged((s) => {
      applySkinState(s);
      void refreshSkins();
    });
    return () => {
      cancelled = true;
      offSkin();
    };
  }, [applySkinState, refreshSkins, toast]);

  // ---- 时段主题：白天 6–18 点用 daySkinId，其余用 nightSkinId ----
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!settings?.autoTheme) return;
    const hour = clock.getHours();
    const desired = hour >= 6 && hour < 18 ? settings.daySkinId : settings.nightSkinId;
    if (!desired || desired === activeSkinId || !skins.some((s) => s.id === desired)) return;
    let cancelled = false;
    void (async () => {
      try {
        const r = unwrap(await window.freetune.skin.apply(desired));
        if (cancelled) return;
        applySkinState(r.skin);
        setSkins(r.list.skins);
        setActiveSkinId(r.list.activeId);
      } catch {
        // 自动换肤失败保持当前皮肤
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [settings?.autoTheme, settings?.daySkinId, settings?.nightSkinId, clock, activeSkinId, skins, applySkinState]);

  const handleAutoTheme = useCallback(
    async (patch: { autoTheme?: boolean; daySkinId?: string; nightSkinId?: string }) => {
      try {
        setSettings(unwrap(await window.freetune.settings.set(patch)));
      } catch (e) {
        toast(`保存时段主题失败：${friendlyError(e)}`);
      }
    },
    [toast]
  );

  // ---- 桌面歌词悬窗 ----
  const [lyricWinOpen, setLyricWinOpen] = useState(false);
  const [lyricPrefs, setLyricPrefs] = useState<DesktopLyricsPrefs | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.freetune.lyricWin
      .isOpen()
      .then((r) => {
        if (!cancelled && r.ok) setLyricWinOpen(r.data);
      })
      .catch(() => {});
    void window.freetune.lyricWin
      .getPrefs()
      .then((r) => {
        if (!cancelled && r.ok) setLyricPrefs(r.data);
      })
      .catch(() => {});
    const off = window.freetune.lyricWin.onOpenChange((open) => setLyricWinOpen(open));
    const offPrefs = window.freetune.lyricWin.onPrefs((prefs) => setLyricPrefs(prefs));
    return () => {
      cancelled = true;
      off();
      offPrefs();
    };
  }, []);

  const handleDesktopLyrics = useCallback(
    async (patch: Partial<DesktopLyricsPrefs>) => {
      try {
        setLyricPrefs(unwrap(await window.freetune.lyricWin.setPrefs(patch)));
      } catch (e) {
        toast(`保存桌面歌词设置失败：${friendlyError(e)}`);
      }
    },
    [toast]
  );

  const toggleDesktopLyrics = useCallback(async () => {
    try {
      setLyricWinOpen(unwrap(await window.freetune.lyricWin.toggle()));
    } catch (e) {
      toast(`桌面歌词开关失败：${friendlyError(e)}`);
    }
  }, [toast]);

  // ---- 音乐库 ----
  const [favorites, setFavorites] = useState<MusicItem[]>([]);
  const [history, setHistory] = useState<MusicItem[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [localTracks, setLocalTracks] = useState<MusicItem[]>([]);
  const favoriteKeys = useMemo(() => new Set(favorites.map((f) => `${f.platform}:${f.id}`)), [favorites]);

  const applyLibrary = useCallback((lib: LibraryData) => {
    setFavorites(lib.favorites);
    setHistory(lib.history);
    setPlaylists(lib.playlists ?? []);
    setLocalTracks(lib.localTracks ?? []);
  }, []);

  const toggleFavorite = useCallback(
    async (item: MusicItem) => {
      try {
        applyLibrary(unwrap(await window.freetune.library.toggleFavorite(item)));
      } catch (e) {
        toast(`收藏失败：${friendlyError(e)}`);
      }
    },
    [applyLibrary, toast]
  );

  const clearHistory = useCallback(async () => {
    try {
      applyLibrary(unwrap(await window.freetune.library.clearHistory()));
      toast("播放历史已清空");
    } catch (e) {
      toast(`清空记录失败：${friendlyError(e)}`);
    }
  }, [applyLibrary, toast]);

  const createPlaylist = useCallback(
    async (name: string): Promise<boolean> => {
      try {
        applyLibrary(unwrap(await window.freetune.library.createPlaylist(name)));
        toast(`已新建歌单「${name.trim()}」`);
        return true;
      } catch (e) {
        toast(`新建歌单失败：${friendlyError(e)}`);
        return false;
      }
    },
    [applyLibrary, toast]
  );

  const renamePlaylist = useCallback(
    async (id: string, name: string): Promise<boolean> => {
      try {
        applyLibrary(unwrap(await window.freetune.library.renamePlaylist(id, name)));
        return true;
      } catch (e) {
        toast(`重命名失败：${friendlyError(e)}`);
        return false;
      }
    },
    [applyLibrary, toast]
  );

  const deletePlaylist = useCallback(
    async (id: string) => {
      try {
        applyLibrary(unwrap(await window.freetune.library.deletePlaylist(id)));
        toast("已删除歌单");
      } catch (e) {
        toast(`删除歌单失败：${friendlyError(e)}`);
      }
    },
    [applyLibrary, toast]
  );

  const addToPlaylist = useCallback(
    async (playlistId: string, item: MusicItem) => {
      const target = playlists.find((p) => p.id === playlistId);
      const before = target?.items.length ?? 0;
      try {
        const lib = unwrap(await window.freetune.library.addToPlaylist(playlistId, item));
        applyLibrary(lib);
        const after = lib.playlists.find((p) => p.id === playlistId)?.items.length ?? before;
        toast(after > before ? `已添加到歌单「${target?.name ?? ""}」` : `「${item.title}」已经在歌单里了`);
      } catch (e) {
        toast(`添加到歌单失败：${friendlyError(e)}`);
      }
    },
    [applyLibrary, playlists, toast]
  );

  const removeFromPlaylist = useCallback(
    async (playlistId: string, item: MusicItem) => {
      try {
        applyLibrary(unwrap(await window.freetune.library.removeFromPlaylist(playlistId, item)));
        toast("已从歌单移除");
      } catch (e) {
        toast(`移除失败：${friendlyError(e)}`);
      }
    },
    [applyLibrary, toast]
  );

  const pickLocal = useCallback(async () => {
    try {
      const lib = unwrap(await window.freetune.library.pickLocal());
      if (!lib) return;
      applyLibrary(lib);
      toast(`本地音乐已更新（共 ${lib.localTracks.length} 首）`);
    } catch (e) {
      toast(`添加本地音乐失败：${friendlyError(e)}`);
    }
  }, [applyLibrary, toast]);

  const removeLocal = useCallback(
    async (item: MusicItem) => {
      try {
        applyLibrary(unwrap(await window.freetune.library.removeLocal(item)));
        toast("已从本地音乐移除");
      } catch (e) {
        toast(`移除失败：${friendlyError(e)}`);
      }
    },
    [applyLibrary, toast]
  );

  const scanLocalFolder = useCallback(async () => {
    try {
      const lib = unwrap(await window.freetune.library.pickLocalFolder());
      if (!lib) return;
      applyLibrary(lib);
      toast(`已扫描文件夹，本地音乐共 ${lib.localTracks.length} 首`);
    } catch (e) {
      toast(`扫描文件夹失败：${friendlyError(e)}`);
    }
  }, [applyLibrary, toast]);

  const exportPlaylist = useCallback(
    async (id: string, format: "m3u" | "json") => {
      try {
        const res = unwrap(await window.freetune.library.exportPlaylist(id, format));
        if (!res.saved) return;
        toast(`歌单已导出：${res.path ?? ""}`);
      } catch (e) {
        toast(`导出歌单失败：${friendlyError(e)}`);
      }
    },
    [toast]
  );

  const importPlaylist = useCallback(async () => {
    try {
      const res = unwrap(await window.freetune.library.importPlaylist());
      if (!res) return;
      applyLibrary(res.library);
      toast(`已导入歌单「${res.name}」· ${res.count} 首`);
    } catch (e) {
      toast(`导入歌单失败：${friendlyError(e)}`);
    }
  }, [applyLibrary, toast]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const s0 = unwrap(await window.freetune.settings.get());
        if (cancelled) return;
        if (s0.locationConsent === null) setConsentOpen(true);
        let s = s0;
        if (s.city && !isChineseCity(s.city)) {
          // 旧版本保存了英文/拼音城市（如 Yuzhong）：已授权则用中文重新定位，否则回退默认城市
          let fixed: City = DEFAULT_CITY;
          if (s.locationConsent === "granted") {
            try {
              const resolved = unwrap(await window.freetune.weather.resolveLocation()).city;
              if (isChineseCity(resolved)) fixed = normalizeCity(resolved);
            } catch {
              // 定位失败回退默认城市
            }
          }
          try {
            s = unwrap(await window.freetune.settings.set({ city: fixed }));
          } catch {
            s = { ...s, city: fixed };
          }
          if (cancelled) return;
        }
        setSettings(s);
        if (s.locationConsent !== null) {
          void loadWeather(s.city ?? DEFAULT_CITY);
        }
      } catch (e) {
        if (!cancelled) toast(`读取设置失败：${friendlyError(e)}`);
      }
      try {
        const lib = unwrap(await window.freetune.library.get());
        if (!cancelled) applyLibrary(lib);
      } catch (e) {
        if (!cancelled) toast(`读取音乐库失败：${friendlyError(e)}`);
      }
      try {
        const sync = unwrap(await window.freetune.plugins.bootstrap());
        if (!cancelled) setPluginsLoaded(true);
        if (!cancelled) {
          setPlugins(sync.metas);
          setInstalledPlugins(sync.installed ?? []);
          setManifestVersion(sync.manifestVersion);
          setPluginsError(sync.metas.length > 0 && !sync.metas.some((m) => !m.failed));
        }
      } catch (e) {
        if (!cancelled) {
          setPluginsLoaded(true);
          setPluginsError(true);
          toast(`音源加载失败：${friendlyError(e)}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyLibrary, loadWeather, toast]);

  const allowLocation = useCallback(async () => {
    setConsentOpen(false);
    let city: City = DEFAULT_CITY;
    try {
      const resolved = unwrap(await window.freetune.weather.resolveLocation()).city;
      city = isChineseCity(resolved) ? normalizeCity(resolved) : DEFAULT_CITY;
    } catch {
      // 定位失败回退默认城市
    }
    try {
      setSettings(unwrap(await window.freetune.settings.set({ locationConsent: "granted", city })));
    } catch (e) {
      toast(`保存设置失败：${friendlyError(e)}`);
    }
    void loadWeather(city);
  }, [loadWeather, toast]);

  const denyLocation = useCallback(async () => {
    setConsentOpen(false);
    try {
      setSettings(unwrap(await window.freetune.settings.set({ locationConsent: "denied", city: DEFAULT_CITY })));
    } catch (e) {
      toast(`保存设置失败：${friendlyError(e)}`);
    }
    void loadWeather(DEFAULT_CITY);
  }, [loadWeather, toast]);

  const pickCity = useCallback(
    async (city: City) => {
      const normalized = normalizeCity(city);
      try {
        setSettings(unwrap(await window.freetune.settings.set({ city: normalized })));
      } catch (e) {
        toast(`保存城市失败：${friendlyError(e)}`);
      }
      void loadWeather(normalized);
    },
    [loadWeather, toast]
  );

  const handleAutoLocate = useCallback(async () => {
    let city: City = DEFAULT_CITY;
    let ok = true;
    try {
      const resolved = unwrap(await window.freetune.weather.resolveLocation()).city;
      if (isChineseCity(resolved)) {
        city = normalizeCity(resolved);
      } else {
        ok = false;
      }
    } catch {
      ok = false;
    }
    try {
      setSettings(unwrap(await window.freetune.settings.set({ locationConsent: "granted", city })));
    } catch (e) {
      toast(`保存设置失败：${friendlyError(e)}`);
    }
    await loadWeather(city);
    toast(ok ? `已定位到 ${cityLabel(city)}` : `定位失败，先使用 ${cityLabel(city)}`);
  }, [loadWeather, toast]);

  // ---- 播放器 ----
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sessionInitRef = useRef<PlayerSession | null | undefined>(undefined);
  if (sessionInitRef.current === undefined) sessionInitRef.current = readPlayerSession();
  const [queue, setQueue] = useState<MusicItem[]>(() => sessionInitRef.current?.queue ?? []);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(() => readPref(SHUFFLE_KEY) === "1");
  const [repeat, setRepeat] = useState<RepeatMode>(() => {
    const v = readPref(REPEAT_KEY);
    return v === "all" || v === "one" ? v : "off";
  });
  const [volume, setVolume] = useState(() => {
    const n = Number(readPref(VOLUME_KEY));
    return Number.isFinite(n) && readPref(VOLUME_KEY) !== "" ? Math.min(1, Math.max(0, n)) : 1;
  });
  const lastVolumeRef = useRef(0.8);
  const [qualityPref, setQualityPref] = useState<QualityTier>(() => {
    try {
      const v = window.localStorage.getItem(QUALITY_KEY);
      return v === "standard" || v === "high" || v === "super" ? v : "high";
    } catch {
      return "high";
    }
  });
  const [qualityActual, setQualityActual] = useState<QualityTier>("high");
  const [sleep, setSleep] = useState<SleepState>(null);
  const [sleepNow, setSleepNow] = useState(() => Date.now());
  const currentItem = currentIndex >= 0 ? (queue[currentIndex] ?? null) : null;
  const currentTimeRef = useRef(0);
  const qualityPrefRef = useRef(qualityPref);
  qualityPrefRef.current = qualityPref;

  const queueRef = useRef<MusicItem[]>([]);
  const indexRef = useRef(-1);
  const playTokenRef = useRef(0);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeat);
  const volumeRef = useRef(volume);
  const sleepRef = useRef<SleepState>(sleep);
  const durationRef = useRef(0);
  const committedDurationRef = useRef(0);
  const statsSessionRef = useRef<{
    key: string;
    item: MusicItem;
    listened: number;
    recorded: boolean;
    lastTime: number;
  } | null>(null);
  const resumeLastSaveRef = useRef(0);
  queueRef.current = queue;
  indexRef.current = currentIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;
  volumeRef.current = volume;
  sleepRef.current = sleep;
  durationRef.current = duration;

  const hlsRef = useRef<{ destroy: () => void } | null>(null);
  const switchingSourceRef = useRef(false);
  const loadingStreamRef = useRef<number | null>(null);
  const switchPendingRef = useRef(false);
  const committedSrcRef = useRef("");
  const pendingPlayCancelRef = useRef<(() => void) | null>(null);

  /** 在其它可搜索音源里找同名歌曲，用于「换个源试试」与失败自动回退 */
      const findAltSource = useCallback(
    async (item: MusicItem): Promise<{ item: MusicItem; pluginName: string } | null> => {
      if (item.platform === "local") return null;
      const query = `${item.title} ${item.artist}`.trim();
      if (!query) return null;
      const norm = normText;
      const want = norm(item.title);
      if (!want) return null;
      const candidates = readyPlugins.filter((p) => p.platform !== item.platform && p.capabilities.includes("search"));
      for (const p of candidates) {
        try {
          const res = unwrap(await window.freetune.plugins.search(p.platform, query, 1, "music"));
          const list: MusicItem[] = Array.isArray(res)
            ? (res as MusicItem[])
            : Array.isArray((res as { data?: MusicItem[] })?.data)
              ? ((res as { data: MusicItem[] }).data)
              : [];
          const hit = list.find((x) => x && norm(String(x.title ?? "")) === want);
          if (hit) {
            return {
              pluginName: p.name,
              item: {
                ...hit,
                platform: p.platform,
                id: String(hit.id ?? `${p.platform}-${hit.rawId ?? hit.title}`),
                title: String(hit.title ?? item.title),
                artist: String(hit.artist ?? item.artist),
                album: hit.album ?? item.album,
                artwork: hit.artwork || item.artwork,
                duration: Number(hit.duration) || item.duration,
              },
            };
          }
        } catch {
          // 某个源搜索失败，继续试下一个
        }
      }
      return null;
    },
    [readyPlugins]
  );

  const playAt = useCallback(
    async (
      list: MusicItem[],
      idx: number,
      opts?: { autoSwitched?: boolean; retried?: boolean; keepTime?: boolean; quality?: QualityTier; explicitQuality?: boolean }
    ) => {
      const item = list[idx];
      if (!item) return;
      const token = ++playTokenRef.current;
      const isLocal = item.platform === "local";
      const wantQuality = opts?.quality ?? qualityPrefRef.current;
      const tierOf = (raw: string | undefined): QualityTier =>
        raw === "super" ? "super" : raw === "high" ? "high" : raw === "standard" || raw === "low" ? "standard" : wantQuality;
      const rank: Record<QualityTier, number> = { standard: 1, high: 2, super: 3 };
      const itemKey = `${item.platform}:${item.id}`;
      const keepTime = Boolean(opts?.keepTime);
      let resumeAt = keepTime ? currentTimeRef.current : 0;
      let resumedFromSaved = false;
      if (!keepTime) {
        const saved = getResumeSeconds(itemKey);
        if (saved > 0) {
          resumeAt = saved;
          resumedFromSaved = true;
        }
      }
      const audio = audioRef.current;
      if (!audio) return;
      loadingStreamRef.current = token;
      let touched = false;
      let hls: { destroy: () => void } | null = null;
      let oldSrc = "";
      let oldTime = 0;
      let oldWasPlaying = false;
      let prevDuration = 0;
      try {
        const oldHls = hlsRef.current;
        let streamUrl: string | null = null;
        let actual: QualityTier = wantQuality;
        if (isLocal) {
          const { url } = unwrap(await window.freetune.library.localUrl(item));
          if (token !== playTokenRef.current) return;
          streamUrl = url;
        } else {
          // 先取流成功再提交队列/曲目状态：取流失败（如 VIP 曲）时上一首的舞台、进度、音频保持不动
          const src = unwrap(await window.freetune.plugins.mediaSource(item.platform, item, wantQuality));
          if (token !== playTokenRef.current) return;
          if (!src?.url) throw new Error("no playable source");
          streamUrl = src.url;
          actual = tierOf(src.quality);
        }
        if (token !== playTokenRef.current) return;
        // 记录旧音频状态：触碰 audio 之后若失败，尽量恢复旧曲目
        oldSrc = audio.src;
        oldTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        oldWasPlaying = !audio.paused;
        prevDuration = durationRef.current;
        touched = true;
        switchPendingRef.current = true;
        // 本地曲目 duration 为 0 时先占位，避免 play() 期间 loadedmetadata 被切换守卫吞掉后进度条丢总时长
        setDuration(item.duration ?? 0);
        if (/\.m3u8(\?|#|$)/i.test(streamUrl)) {
          const { default: Hls } = await import("hls.js");
          if (token !== playTokenRef.current) return;
          oldHls?.destroy();
          hlsRef.current = null;
          if (Hls.isSupported()) {
            const hlsInstance = new Hls({ enableWorker: true });
            hls = hlsInstance;
            hlsRef.current = hlsInstance;
            await new Promise<void>((resolve, reject) => {
              let settled = false;
              let timer = 0;
              const finish = (fn: () => void) => {
                if (settled) return;
                settled = true;
                if (timer) window.clearTimeout(timer);
                if (pendingPlayCancelRef.current === cancel) pendingPlayCancelRef.current = null;
                try {
                  hlsInstance.off(Hls.Events.MANIFEST_PARSED, onParsed);
                } catch {
                  // 实例已销毁
                }
                try {
                  hlsInstance.off(Hls.Events.ERROR, onErr);
                } catch {
                  // 实例已销毁
                }
                fn();
              };
              function onParsed() {
                finish(() => resolve());
              }
              function onErr(_evt: unknown, data: { fatal?: boolean; details?: string }) {
                if (data?.fatal) finish(() => reject(new Error(String(data.details || "hls fatal error"))));
              }
              function cancel() {
                finish(() => reject(new Error("play cancelled")));
              }
              pendingPlayCancelRef.current = cancel;
              timer = window.setTimeout(() => finish(() => reject(new Error("hls manifest timeout"))), 10000);
              hlsInstance.on(Hls.Events.MANIFEST_PARSED, onParsed);
              hlsInstance.on(Hls.Events.ERROR, onErr);
              hlsInstance.loadSource(streamUrl);
              hlsInstance.attachMedia(audio);
            });
            if (token !== playTokenRef.current) return;
            await audio.play();
          } else {
            audio.src = streamUrl;
            await audio.play();
          }
        } else {
          oldHls?.destroy();
          hlsRef.current = null;
          audio.src = isLocal ? streamUrl : cacheAudioUrl(streamUrl);
          await audio.play();
        }
        if (token !== playTokenRef.current) return;
        switchPendingRef.current = false;
        loadingStreamRef.current = null;
        committedSrcRef.current = audio.src;
        audioErrorTriedRef.current.delete(itemKey);
        if (resumeAt > 0) {
          try {
            audio.currentTime = resumeAt;
            currentTimeRef.current = resumeAt;
          } catch {
            // 流不支持直接定位，从头播放
          }
        }
        setQueue(list);
        setCurrentIndex(idx);
        setCurrentTime(resumeAt);
        currentTimeRef.current = resumeAt;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
          committedDurationRef.current = audio.duration;
          if (isLocal && !item.duration && !localMetaUpdatedRef.current.has(item.id)) {
            localMetaUpdatedRef.current.add(item.id);
            void window.freetune.library
              .updateLocalMeta(item, { duration: audio.duration })
              .then((r) => {
                if (r.ok) applyLibrary(r.data);
              })
              .catch(() => {});
          }
        }
        committedDurationRef.current =
          Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : item.duration ?? 0;
        setPlaying(true);
        const prevSession = statsSessionRef.current;
        if (!prevSession || prevSession.key !== itemKey || !keepTime) {
          statsSessionRef.current = { key: itemKey, item, listened: 0, recorded: false, lastTime: resumeAt };
        } else {
          prevSession.item = item;
          prevSession.lastTime = resumeAt;
        }
        resumeLastSaveRef.current = resumeAt;
        if (resumedFromSaved) toast(`已续播至 ${fmtTime(resumeAt)}`);
        if (!isLocal) {
          setQualityActual(actual);
          if (opts?.explicitQuality) {
            toast(
              rank[actual] < rank[wantQuality]
                ? `当前音源只提供到「${QUALITY_LABEL[actual]}」，已按实际音质播放`
                : `已切换到「${QUALITY_LABEL[actual]}」`
            );
          }
        }
        void window.freetune.library
          .addHistory(item)
          .then((r) => {
            if (r.ok) applyLibrary(r.data);
          })
          .catch(() => {});
      } catch (e) {
        if (token === playTokenRef.current) {
          switchPendingRef.current = false;
          loadingStreamRef.current = null;
        }
        if (hls && hlsRef.current === hls) {
          try {
            hls.destroy();
          } catch {
            // 忽略销毁异常
          }
          hlsRef.current = null;
        }
        if (token !== playTokenRef.current) return;
        if (touched) {
          setDuration(prevDuration);
          committedDurationRef.current = prevDuration;
          const canRestore = Boolean(oldSrc && !oldSrc.startsWith("blob:"));
          if (canRestore) {
            try {
              audio.src = oldSrc;
              committedSrcRef.current = audio.src;
              if (oldTime > 0) {
                try {
                  audio.currentTime = oldTime;
                } catch {
                  // 旧源不支持定位
                }
              }
              if (oldWasPlaying) void audio.play().catch(() => setPlaying(false));
              else setPlaying(false);
            } catch {
              setPlaying(false);
            }
          } else {
            try {
              audio.pause();
              audio.removeAttribute("src");
              audio.load();
            } catch {
              // 忽略清理异常
            }
            committedSrcRef.current = "";
            setPlaying(false);
          }
        }
        const message = friendlyError(e, "播放失败，请稍后重试");
        if (!(e instanceof ApiError)) {
          toast(message);
          return;
        }
        const known: readonly HubErrorCode[] = ["AUTH_REQUIRED", "AUTH_EXPIRED", "NOT_FOUND", "RATE_LIMITED", "PLUGIN_ERROR"];
        const code: HubErrorCode = known.includes(e.code as HubErrorCode) ? (e.code as HubErrorCode) : "UNKNOWN";
        const decision = decideAfterError({ code, cooldownMs: 0 });
        if (code === "AUTH_REQUIRED" || code === "AUTH_EXPIRED") {
          toast(opts?.explicitQuality ? "该音质需要会员或登录，保持原音质播放" : "这首歌需要会员或付费，当前音源无法免费播放");
          return;
        }
        if (decision.kind === "cooldown" && !opts?.retried) {
          toast("音源限流了，稍等一下再试");
          await new Promise((r) => window.setTimeout(r, decision.waitMs));
          if (token !== playTokenRef.current) return;
          void playAtRef.current(list, idx, { ...opts, retried: true });
          return;
        }
        if (decision.kind === "next" && !opts?.explicitQuality) {
          if (!isLocal && !opts?.autoSwitched) {
            const alt = await findAltSource(item);
            if (token !== playTokenRef.current) return;
            if (alt) {
              const replaced = list.map((x, i) => (i === idx ? alt.item : x));
              toast(`已自动换源：${alt.pluginName}`);
              void playAtRef.current(replaced, idx, { autoSwitched: true });
              return;
            }
          }
          toast("这首歌暂时没有可用音源，换一首试试");
          return;
        }
        toast(message);
      } finally {
        if (hls && token !== playTokenRef.current && hlsRef.current === hls) {
          try {
            hls.destroy();
          } catch {
            // 忽略销毁异常
          }
          hlsRef.current = null;
        }
        if (loadingStreamRef.current === token) loadingStreamRef.current = null;
        if (token === playTokenRef.current) switchPendingRef.current = false;
      }
    },
    [applyLibrary, findAltSource, toast]
  );

  /** 切换音质档位：持久化偏好并在当前曲目上保进度重取流 */
  const changeQuality = useCallback(async (q: QualityTier) => {
    if (q === qualityPrefRef.current) return;
    setQualityPref(q);
    qualityPrefRef.current = q;
    try {
      window.localStorage.setItem(QUALITY_KEY, q);
    } catch {
      // 存储不可用时仅在本次会话生效
    }
    const list = queueRef.current;
    const idx = indexRef.current;
    const item = idx >= 0 ? list[idx] : null;
    if (!item || item.platform === "local") return;
    await playAtRef.current(list, idx, { keepTime: true, quality: q, explicitQuality: true, autoSwitched: true });
  }, []);

  /** 「换个源试试」：手动在其它可搜索音源里找同名歌并替换队列中的当前项 */
  const handleSwitchSource = useCallback(async () => {
    if (switchingSourceRef.current) return;
    const list = queueRef.current;
    const idx = indexRef.current;
    const item = idx >= 0 ? list[idx] : null;
    if (!item || item.platform === "local") return;
    switchingSourceRef.current = true;
    setSwitchingSource(true);
    try {
      const alt = await findAltSource(item);
      if (!alt) {
        toast("没找到其他音源，先听这首");
        return;
      }
      const replaced = list.map((x, i) => (i === idx ? alt.item : x));
      toast(`已换源：${alt.pluginName}`);
      await playAt(replaced, idx, { autoSwitched: true });
    } finally {
      switchingSourceRef.current = false;
      setSwitchingSource(false);
    }
  }, [findAltSource, playAt, toast]);

  const playAtRef = useRef(playAt);
  playAtRef.current = playAt;
  const fallbackApiRef = useRef<{ find: typeof findAltSource; play: typeof playAt } | null>(null);
  fallbackApiRef.current = { find: findAltSource, play: playAt };
  const audioErrorTriedRef = useRef<Set<string>>(new Set());
  const localMetaUpdatedRef = useRef<Set<string>>(new Set());
  const playerSessionReadyRef = useRef(false);

  // 恢复上次会话队列（暂停态，不自动播流）：等用户点播放/切歌时再取流
  useEffect(() => {
    const init = sessionInitRef.current;
    if (init && init.queue.length && indexRef.current < 0) {
      const item = init.queue[init.index];
      const saved = item ? getResumeSeconds(`${item.platform}:${item.id}`) : 0;
      queueRef.current = init.queue;
      indexRef.current = init.index;
      setQueue(init.queue);
      setCurrentIndex(init.index);
      if (item?.duration) {
        setDuration(item.duration);
        committedDurationRef.current = item.duration;
      }
      if (saved > 0) {
        currentTimeRef.current = saved;
        setCurrentTime(saved);
      }
    }
    playerSessionReadyRef.current = true;
  }, []);

  useEffect(() => {
    if (!playerSessionReadyRef.current) return;
    if (!queue.length) {
      persistPref(SESSION_KEY, "");
      return;
    }
    if (currentIndex < 0) return;
    persistPref(SESSION_KEY, serializePlayerSession(queue, currentIndex));
  }, [queue, currentIndex]);

  useEffect(() => {
    persistPref(VOLUME_KEY, String(Math.round(volume * 100) / 100));
  }, [volume]);
  useEffect(() => {
    if (volume > 0) lastVolumeRef.current = volume;
  }, [volume]);
  useEffect(() => {
    persistPref(SHUFFLE_KEY, shuffle ? "1" : "0");
  }, [shuffle]);
  useEffect(() => {
    persistPref(REPEAT_KEY, repeat);
  }, [repeat]);

  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = volumeRef.current;
    audioRef.current = audio;
    const onTime = () => {
      if (switchPendingRef.current || audio.src !== committedSrcRef.current) return;
      const t = audio.currentTime;
      currentTimeRef.current = t;
      setCurrentTime(t);
      const session = statsSessionRef.current;
      if (!session) return;
      const delta = t - session.lastTime;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : session.item.duration || 0;
      if (!session.recorded) {
        if (delta > 0 && delta <= 1.5) session.listened += delta;
        if (session.listened >= statsThreshold(dur)) {
          session.recorded = true;
          void window.freetune.stats.record(session.item).catch(() => {});
        }
      }
      session.lastTime = t;
      if (t >= 5 && t - resumeLastSaveRef.current >= 5) {
        resumeLastSaveRef.current = t;
        if (!dur || t < dur - 3) saveResumeEntry(session.key, t, dur);
      }
    };
    const onMeta = () => {
      if (switchPendingRef.current || audio.src !== committedSrcRef.current) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        committedDurationRef.current = audio.duration;
      }
      const cur = queueRef.current[indexRef.current];
      if (
        cur &&
        cur.platform === "local" &&
        Number.isFinite(audio.duration) &&
        audio.duration > 0 &&
        !cur.duration &&
        !localMetaUpdatedRef.current.has(cur.id)
      ) {
        localMetaUpdatedRef.current.add(cur.id);
        void window.freetune.library
          .updateLocalMeta(cur, { duration: audio.duration })
          .then((r) => {
            if (r.ok) applyLibrary(r.data);
          })
          .catch(() => {});
      }
    };
    const onPlay = () => {
      if (switchPendingRef.current || audio.src !== committedSrcRef.current) return;
      setPlaying(true);
    };
    const onPause = () => {
      if (switchPendingRef.current || audio.src !== committedSrcRef.current) return;
      setPlaying(false);
      const session = statsSessionRef.current;
      if (session && audio.currentTime >= 5) {
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : session.item.duration || 0;
        if (!dur || audio.currentTime < dur - 3) {
          resumeLastSaveRef.current = audio.currentTime;
          saveResumeEntry(session.key, audio.currentTime, dur);
        }
      }
    };
    const onEnded = () => {
      if (switchPendingRef.current || audio.src !== committedSrcRef.current) return;
      const session = statsSessionRef.current;
      if (session) {
        if (!session.recorded) {
          session.recorded = true;
          void window.freetune.stats.record(session.item).catch(() => {});
        }
        clearResumeEntry(session.key);
      }
      if (sleepRef.current?.mode === "afterCurrent") {
        setSleep(null);
        sleepRef.current = null;
        setPlaying(false);
        return;
      }
      const list = queueRef.current;
      const cur = indexRef.current;
      if (!list.length) {
        setPlaying(false);
        return;
      }
      if (repeatRef.current === "one") {
        audio.currentTime = 0;
        void audio.play().catch(() => setPlaying(false));
        return;
      }
      let next: number;
      if (shuffleRef.current && list.length > 1) {
        do {
          next = Math.floor(Math.random() * list.length);
        } while (next === cur);
      } else {
        next = cur + 1;
      }
      if (next >= list.length) {
        if (repeatRef.current === "all") next = 0;
        else {
          setPlaying(false);
          return;
        }
      }
      void playAtRef.current(list, next);
    };
    const onError = () => {
      if (!audio.src || switchPendingRef.current || loadingStreamRef.current) return;
      if (audio.src !== committedSrcRef.current) return;
      const errorToken = playTokenRef.current;
      setPlaying(false);
      const list = queueRef.current;
      const idx = indexRef.current;
      const item = idx >= 0 ? (list[idx] ?? null) : null;
      if (!item || item.platform === "local") {
        toast("这首歌暂时播不了，换一首试试");
        return;
      }
      const key = `${item.platform}:${item.id}`;
      if (audioErrorTriedRef.current.has(key)) {
        toast("这首歌暂时播不了，换一首试试");
        return;
      }
      audioErrorTriedRef.current.add(key);
      void (async () => {
        const api = fallbackApiRef.current;
        if (!api) return;
        const alt = await api.find(item);
        if (errorToken !== playTokenRef.current) return;
        if (!alt) {
          toast("这首歌暂时播不了，换一首试试");
          return;
        }
        const cur = queueRef.current;
        const ci = indexRef.current;
        const curItem = ci >= 0 ? cur[ci] : null;
        if (!curItem || `${curItem.platform}:${curItem.id}` !== key) return;
        const replaced = cur.map((x, i) => (i === ci ? alt.item : x));
        toast(`已自动换源：${alt.pluginName}`);
        void api.play(replaced, ci, { autoSwitched: true });
      })();
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("durationchange", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    return () => {
      bumpPlayToken(playTokenRef, pendingPlayCancelRef);
      loadingStreamRef.current = null;
      switchPendingRef.current = false;
      committedSrcRef.current = "";
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      hlsRef.current?.destroy();
      hlsRef.current = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (audioRef.current === audio) audioRef.current = null;
    };
  }, [toast, applyLibrary]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = Math.min(1, Math.max(0, volume));
  }, [volume]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    const list = queueRef.current;
    const idx = indexRef.current;
    if (audio && audio.src) {
      if (switchPendingRef.current || (committedSrcRef.current && audio.src !== committedSrcRef.current)) {
        // 取流/切歌途中暂停：取消本次请求并回到已提交的旧源（保留播放位置与时长）
        bumpPlayToken(playTokenRef, pendingPlayCancelRef);
        loadingStreamRef.current = null;
        switchPendingRef.current = false;
        const resumeAt = currentTimeRef.current;
        try {
          audio.pause();
          if (committedSrcRef.current) {
            audio.src = committedSrcRef.current;
            const restoreTime = () => {
              if (resumeAt <= 0) return;
              try {
                audio.currentTime = resumeAt;
              } catch {
                // 旧源不支持定位
              }
            };
            if (audio.readyState >= 1) restoreTime();
            else audio.addEventListener("loadedmetadata", restoreTime, { once: true });
            setCurrentTime(resumeAt);
            setDuration(committedDurationRef.current);
          } else {
            audio.removeAttribute("src");
            audio.load();
          }
        } catch {
          // 忽略回退异常
        }
        setPlaying(false);
        return;
      }
      if (audio.paused) {
        const token = bumpPlayToken(playTokenRef, pendingPlayCancelRef);
        loadingStreamRef.current = null;
        switchPendingRef.current = false;
        void audio.play().catch((e) => {
          if (token === playTokenRef.current) toast(friendlyError(e, "播放失败，请稍后重试"));
        });
      } else {
        bumpPlayToken(playTokenRef, pendingPlayCancelRef);
        loadingStreamRef.current = null;
        switchPendingRef.current = false;
        audio.pause();
      }
      return;
    }
    if (idx >= 0 && list[idx]) void playAtRef.current(list, idx);
  }, [toast]);

  const toggleMute = useCallback(() => {
    setVolume((v) => {
      if (v > 0) {
        lastVolumeRef.current = v;
        return 0;
      }
      return lastVolumeRef.current > 0 ? lastVolumeRef.current : 0.8;
    });
  }, []);

  const changeVolumeBy = useCallback((delta: number) => {
    setVolume((v) => Math.min(1, Math.max(0, Math.round((v + delta) * 100) / 100)));
  }, []);

  const step = useCallback(
    (dir: number) => {
      const list = queueRef.current;
      if (!list.length) return;
      const len = list.length;
      const cur = indexRef.current >= 0 ? indexRef.current : 0;
      let next: number;
      if (shuffleRef.current && len > 1) {
        do {
          next = Math.floor(Math.random() * len);
        } while (next === cur);
      } else {
        next = (((cur + dir) % len) + len) % len;
      }
      void playAt(list, next);
    },
    [playAt]
  );

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
  }, []);

  const seek = useCallback((sec: number) => {
    const audio = audioRef.current;
    if (audio) audio.currentTime = sec;
    setCurrentTime(sec);
    currentTimeRef.current = sec;
    if (statsSessionRef.current) statsSessionRef.current.lastTime = sec;
  }, []);

  // 睡眠定时：倒计时到点暂停播放；「播完当前」在 onEnded 里处理
  useEffect(() => {
    if (!sleep || sleep.mode !== "time") return;
    const tick = () => {
      const now = Date.now();
      setSleepNow(now);
      if (now >= sleep.endAt) {
        const audio = audioRef.current;
        if (audio && !audio.paused) audio.pause();
        setSleep(null);
        toast("睡眠定时已到，已暂停播放");
      }
    };
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleep, toast]);

  const setSleepTimer = useCallback((minutes: number | "after" | null) => {
    if (minutes === null) {
      setSleep(null);
      sleepRef.current = null;
      toast("已关闭睡眠定时");
      return;
    }
    if (minutes === "after") {
      const next: SleepState = { mode: "afterCurrent" };
      setSleep(next);
      sleepRef.current = next;
      toast("播完当前这首后暂停");
      return;
    }
    const mins = Math.max(1, Math.round(minutes));
    const next: SleepState = { mode: "time", endAt: Date.now() + mins * 60 * 1000 };
    setSleep(next);
    sleepRef.current = next;
    setSleepNow(Date.now());
    toast(`已设置 ${mins} 分钟后暂停播放`);
  }, [toast]);

  // 播放队列：移出、拖拽排序、下一首播放
  const queueRemove = useCallback((index: number) => {
    const list = queueRef.current;
    const cur = indexRef.current;
    if (index < 0 || index >= list.length) return;
    const next = list.filter((_, i) => i !== index);
    if (!next.length) {
      bumpPlayToken(playTokenRef, pendingPlayCancelRef);
      loadingStreamRef.current = null;
      switchPendingRef.current = false;
      committedSrcRef.current = "";
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      hlsRef.current?.destroy();
      hlsRef.current = null;
      statsSessionRef.current = null;
      queueRef.current = [];
      indexRef.current = -1;
      setQueue([]);
      setCurrentIndex(-1);
      setPlaying(false);
      setCurrentTime(0);
      currentTimeRef.current = 0;
      committedDurationRef.current = 0;
      setDuration(0);
      return;
    }
    if (index === cur) {
      const target = Math.min(index, next.length - 1);
      queueRef.current = next;
      setQueue(next);
      void playAtRef.current(next, target);
      return;
    }
    const nextCur = index < cur ? cur - 1 : cur;
    queueRef.current = next;
    indexRef.current = nextCur;
    setQueue(next);
    setCurrentIndex(nextCur);
  }, []);

  const queueMove = useCallback((from: number, to: number) => {
    const list = queueRef.current;
    const cur = indexRef.current;
    if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    let nextCur = cur;
    if (cur === from) nextCur = to;
    else if (from < cur && to >= cur) nextCur = cur - 1;
    else if (from > cur && to <= cur) nextCur = cur + 1;
    queueRef.current = next;
    indexRef.current = nextCur;
    setQueue(next);
    setCurrentIndex(nextCur);
  }, []);

  const queuePlayNext = useCallback(
    (index: number) => {
      const list = queueRef.current;
      const cur = indexRef.current;
      if (index < 0 || index >= list.length || cur < 0) return;
      if (index === cur) {
        toast("这首正在播放");
        return;
      }
      const item = list[index];
      const rest = list.filter((_, i) => i !== index);
      const curAfterRemove = cur > index ? cur - 1 : cur;
      const insertAt = Math.min(curAfterRemove + 1, rest.length);
      const next = [...rest.slice(0, insertAt), item, ...rest.slice(insertAt)];
      queueRef.current = next;
      indexRef.current = curAfterRemove;
      setQueue(next);
      setCurrentIndex(curAfterRemove);
      toast(`下一首播放：${item.title}`);
    },
    [toast]
  );

  // 托盘菜单、全局快捷键与系统媒体控制（主进程广播 ft:app:action）
  const actionRef = useRef<{
    toggle: () => void;
    prev: () => void;
    next: () => void;
    play: () => void;
    pause: () => void;
    seekTo: (sec: number) => void;
    seekBy: (delta: number) => void;
  }>({
    toggle: () => {},
    prev: () => {},
    next: () => {},
    play: () => {},
    pause: () => {},
    seekTo: () => {},
    seekBy: () => {},
  });
  actionRef.current = {
    toggle: togglePlay,
    prev: () => step(-1),
    next: () => step(1),
    play: () => {
      const a = audioRef.current;
      if (a && a.src && a.src === committedSrcRef.current) {
        if (a.paused) {
          const token = bumpPlayToken(playTokenRef, pendingPlayCancelRef);
          loadingStreamRef.current = null;
          switchPendingRef.current = false;
          void a.play().catch((e) => {
            if (token === playTokenRef.current) toast(friendlyError(e, "播放失败，请稍后重试"));
          });
        }
      } else if (indexRef.current >= 0) {
        void playAtRef.current(queueRef.current, indexRef.current);
      }
    },
    pause: () => {
      bumpPlayToken(playTokenRef, pendingPlayCancelRef);
      loadingStreamRef.current = null;
      switchPendingRef.current = false;
      audioRef.current?.pause();
    },
    seekTo: seek,
    seekBy: (delta: number) => {
      const a = audioRef.current;
      if (!a) return;
      const max = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : durationRef.current || 0;
      const target = Math.max(0, a.currentTime + delta);
      seek(max > 0 ? Math.min(max, target) : target);
    },
  };
  useEffect(() => {
    return window.freetune.app.onAction((action) => {
      if (action === "toggle-play") actionRef.current.toggle();
      else if (action === "prev") actionRef.current.prev();
      else if (action === "next") actionRef.current.next();
    });
  }, []);

  useMediaSession(currentItem, playing, currentTime, duration, actionRef);

  // 托盘显示当前曲目
  useEffect(() => {
    window.freetune.app.setNowPlaying(
      currentItem ? { title: currentItem.title, artist: currentItem.artist, playing } : null
    );
  }, [currentItem, playing]);
  useEffect(() => () => window.freetune.app.setNowPlaying(null), []);

  // ---- 歌词与抽屉 ----
  const [lyricOpen, setLyricOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [stageOpen, setStageOpen] = useState(false);
  const [lyricLoading, setLyricLoading] = useState(false);
  const [lyricError, setLyricError] = useState<string | null>(null);
  const [lyricLines, setLyricLines] = useState<LyricLine[]>([]);
  const [lyricTrans, setLyricTrans] = useState<LyricLine[]>([]);
  const [lyricCredits, setLyricCredits] = useState<LyricCredit[]>([]);
  const lyricReqRef = useRef(0);
  const lyricKeyRef = useRef("");
  const lyricFailedRef = useRef("");
  const lyricRetriedRef = useRef<Set<string>>(new Set());
  const [lyricRetryTick, setLyricRetryTick] = useState(0);
  const [lyricOffset, setLyricOffset] = useState<number>(() => {
    const raw = readPref(LYRIC_OFFSET_KEY);
    const n = Number(raw);
    return raw !== "" && Number.isFinite(n) ? Math.max(-10, Math.min(10, n)) : 0;
  });
  const transAligned = useMemo(() => alignTranslations(lyricLines, lyricTrans), [lyricLines, lyricTrans]);
  useEffect(() => {
    persistPref(LYRIC_OFFSET_KEY, String(lyricOffset));
  }, [lyricOffset]);
  const adjustLyricOffset = useCallback((delta: number) => {
    setLyricOffset((v) => Math.max(-10, Math.min(10, Math.round((v + delta) * 10) / 10)));
  }, []);
  const resetLyricOffset = useCallback(() => setLyricOffset(0), []);
  const lyricSizePref = settings?.appearance.lyricSize ?? 28;
  const lyricColorPref = settings?.appearance.lyricColor ?? null;
  const showTransPref = settings?.appearance.showTranslation ?? true;
  const [switchingSource, setSwitchingSource] = useState(false);
  // 逐能力换源：按 曲目+能力 记在会话内，换歌不串
  const [capOverrides, setCapOverrides] = useState<Record<string, CapOverride>>({});
  const [capBusy, setCapBusy] = useState<string | null>(null);
  const overrideOf = useCallback(
    (cap: Cap): CapOverride | undefined => {
      if (!currentItem || currentItem.platform === "local") return undefined;
      return capOverrides[capKey(currentItem, cap)];
    },
    [currentItem, capOverrides]
  );
  const switchCapability = useCallback(
    async (cap: Cap, platform: string) => {
      if (!currentItem || currentItem.platform === "local" || capBusy) return;
      const target = readyPlugins.find((p) => p.platform === platform);
      if (!target || !capSupported(target, cap)) return;
      setCapBusy(`${cap}:${platform}`);
      try {
        const found = await matchOnPlatform(platform, currentItem, cap);
        if (!found) {
          toast(`「${target.name}」没找到这首歌的${CAP_LABEL[cap]}`);
          return;
        }
        setCapOverrides((prev) => ({
          ...prev,
          [capKey(currentItem, cap)]: { platform, item: found, sourceName: target.name },
        }));
      } catch (e) {
        toast(`换源失败：${friendlyError(e)}`);
      } finally {
        setCapBusy(null);
      }
    },
    [capBusy, currentItem, readyPlugins, toast]
  );

  const toggleLyric = useCallback(() => {
    setLyricOpen((v) => !v);
    setQueueOpen(false);
    setCommentOpen(false);
  }, []);

  const toggleQueue = useCallback(() => {
    setQueueOpen((v) => !v);
    setLyricOpen(false);
    setCommentOpen(false);
  }, []);

  const toggleComments = useCallback(() => {
    setCommentOpen((v) => !v);
    setLyricOpen(false);
    setQueueOpen(false);
  }, []);

  const openStage = useCallback(() => {
    setLyricOpen(false);
    setQueueOpen(false);
    setCommentOpen(false);
    setStageOpen(true);
  }, []);

  const closeStage = useCallback(() => {
    setStageOpen(false);
    setQueueOpen(false);
    setCommentOpen(false);
  }, []);

  // ---- P2 全能：详情 / MV / 导入 / 账号 ----
  const contentRef = useRef<HTMLElement | null>(null);
  const savedScrollRef = useRef(0);
  const detailStackRef = useRef<DetailTarget[]>([]);
  const [detailStack, setDetailStack] = useState<DetailTarget[]>([]);
  const detail = detailStack.length ? detailStack[detailStack.length - 1] : null;
  const [mvRequest, setMvRequest] = useState<MvRequest | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [loginPlatform, setLoginPlatform] = useState<string | null>(null);
  const [authVersion, setAuthVersion] = useState(0);

  const navigate = useCallback((v: View) => {
    setView(v);
    detailStackRef.current = [];
    setDetailStack(detailStackRef.current);
  }, []);

  const focusSearch = useCallback(() => {
    navigate("search");
    setStageOpen(false);
    setLyricOpen(false);
    setQueueOpen(false);
    setCommentOpen(false);
    setSearchFocusTick((t) => t + 1);
  }, [navigate]);

  const seekBy = useCallback((delta: number) => actionRef.current.seekBy(delta), []);
  const toggleShuffle = useCallback(() => setShuffle((v) => !v), []);

  // 本地快捷键：播放/切歌/进度/音量/歌词/队列/随机/循环/搜索
  useKeyboardShortcuts({
    focusSearch,
    togglePlay,
    step,
    seekBy,
    changeVolumeBy,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    toggleLyric,
    toggleQueue,
    volumeRef,
    toast,
  });

  // 详情支持嵌套（歌手 → 专辑 → …）：栈空时记下来处滚动位置，最外层返回时恢复
  const openDetail = useCallback((d: DetailTarget) => {
    if (detailStackRef.current.length === 0) savedScrollRef.current = contentRef.current?.scrollTop ?? 0;
    detailStackRef.current = [...detailStackRef.current, d];
    setDetailStack(detailStackRef.current);
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, []);

  const closeDetail = useCallback(() => {
    const prev = detailStackRef.current;
    if (prev.length <= 1) {
      detailStackRef.current = [];
      setDetailStack(detailStackRef.current);
      const top = savedScrollRef.current;
      window.requestAnimationFrame(() => {
        if (contentRef.current) contentRef.current.scrollTop = top;
      });
      return;
    }
    detailStackRef.current = prev.slice(0, -1);
    setDetailStack(detailStackRef.current);
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, []);

  const applyPluginSync = useCallback((sync: PluginSync) => {
    setPlugins(sync.metas);
    setInstalledPlugins(sync.installed ?? []);
    setManifestVersion(sync.manifestVersion);
    setPluginsError(sync.metas.length > 0 && !sync.metas.some((m) => !m.failed));
  }, []);

  const handleRefreshPlugins = useCallback(async () => {
    setRefreshingPlugins(true);
    try {
      const res = unwrap(await window.freetune.plugins.refresh());
      applyPluginSync(res.sync);
      if (res.updates.length > 0) {
        toast(`已更新 ${res.updates.map((u) => `${u.name} v${u.to}`).join("、")}`);
      } else {
        toast(installedPlugins.length > 0 ? "已是最新" : "还没有安装音源");
      }
    } catch (e) {
      toast(`检查更新失败：${friendlyError(e)}`);
    } finally {
      setRefreshingPlugins(false);
    }
  }, [applyPluginSync, installedPlugins.length, toast]);

  const openLogin = useCallback((platform: string) => setLoginPlatform(platform), []);
  const closeLogin = useCallback(() => setLoginPlatform(null), []);
  const handleLoginSuccess = useCallback(
    (text?: string) => {
      setLoginPlatform(null);
      setAuthVersion((v) => v + 1);
      toast(text || "已登录");
    },
    [toast]
  );

  const handleLogout = useCallback(
    async (platform: string) => {
      try {
        unwrap(await window.freetune.plugins.logout(platform));
        setAuthVersion((v) => v + 1);
        toast("已退出登录");
      } catch (e) {
        toast(`退出登录失败：${friendlyError(e)}`);
      }
    },
    [toast]
  );

  // 进入 MV 剧场先暂停当前歌曲并记位；关闭后续播
  const mvResumeRef = useRef<{ wasPlaying: boolean; at: number } | null>(null);
  const openMv = useCallback((req: MvRequest) => {
    const audio = audioRef.current;
    mvResumeRef.current = audio && audio.src ? { wasPlaying: !audio.paused, at: audio.currentTime } : null;
    if (audio && !audio.paused) audio.pause();
    setCommentOpen(false);
    setMvRequest(req);
  }, []);
  const closeMv = useCallback(() => {
    setMvRequest(null);
    const saved = mvResumeRef.current;
    mvResumeRef.current = null;
    const audio = audioRef.current;
    if (saved?.wasPlaying && audio && audio.src) {
      try {
        audio.currentTime = saved.at;
      } catch {
        // 个别流不支持精确跳转，忽略
      }
      void audio.play().catch(() => undefined);
    }
  }, []);

  const enqueue = useCallback(
    (items: MusicItem[]) => {
      if (!items.length) return;
      if (indexRef.current < 0 || !audioRef.current?.src) {
        void playAt(items, 0);
        toast(`开始播放 · ${items.length} 首`);
        return;
      }
      setQueue([...queueRef.current, ...items]);
      toast(`已加入队列 · ${items.length} 首`);
    },
    [playAt, toast]
  );

  const lyricOverride = overrideOf("lyric");
  const lyricFetchPlatform = currentItem && currentItem.platform !== "local" ? lyricOverride?.platform ?? currentItem.platform : "";
  const lyricFetchItem = lyricOverride?.item ?? currentItem;
  const lyricSourceName = lyricOverride
    ? lyricOverride.sourceName
    : currentItem
      ? sourceLabel(currentItem.platform, plugins)
      : "";
  const lyricOptions = useMemo(
    () => (currentItem && currentItem.platform !== "local" ? capOptions(plugins, "lyric", [lyricFetchPlatform]) : []),
    [plugins, currentItem, lyricFetchPlatform]
  );

  const lyricPluginReady =
    !!currentItem &&
    currentItem.platform !== "local" &&
    readyPlugins.some((p) => p.platform === lyricFetchPlatform && p.capabilities.includes("lyric"));

  useEffect(() => {
    if (!currentItem || !lyricFetchItem) {
      lyricReqRef.current += 1;
      lyricKeyRef.current = "";
      lyricFailedRef.current = "";
      setLyricLines([]);
      setLyricTrans([]);
      setLyricCredits([]);
      setLyricError(null);
      setLyricLoading(false);
      return;
    }
    const isLocal = currentItem.platform === "local";
    if (!isLocal && (!lyricFetchPlatform || !pluginsLoaded)) {
      // 冷启动时插件尚未就绪：保持加载态等待插件元数据，避免首屏误报「暂无歌词」
      lyricReqRef.current += 1;
      setLyricLines([]);
      setLyricTrans([]);
      setLyricCredits([]);
      setLyricError(null);
      setLyricLoading(!lyricFetchPlatform ? false : true);
      return;
    }
    const key = `${currentItem.platform}:${currentItem.id}:${lyricFetchPlatform}`;
    lyricKeyRef.current = key;
    const req = ++lyricReqRef.current;
    setLyricLoading(true);
    setLyricError(null);
    setLyricLines([]);
    setLyricTrans([]);
    setLyricCredits([]);
    void (async () => {
      try {
        if (isLocal) {
          const res = unwrap(await window.freetune.library.localLyric(lyricFetchItem));
          if (req !== lyricReqRef.current) return;
          const raw = res?.rawLrc ?? "";
          lyricFailedRef.current = "";
          if (raw) {
            const { lines } = normalizeLyric(raw);
            setLyricLines(lines);
            setLyricCredits(parseCredits(raw));
          }
        } else {
          const res = unwrap(await window.freetune.plugins.lyric(lyricFetchPlatform, lyricFetchItem));
          if (req !== lyricReqRef.current) return;
          lyricFailedRef.current = "";
          const { lines, trans } = normalizeLyric(res?.rawLrc, res?.translation);
          setLyricLines(lines);
          setLyricTrans(trans);
          setLyricCredits(parseCredits(res?.rawLrc));
        }
      } catch (e) {
        if (req !== lyricReqRef.current || isLocal) return;
        lyricFailedRef.current = key;
        setLyricError(friendlyError(e, "歌词加载失败，请稍后重试"));
      } finally {
        if (req === lyricReqRef.current) setLyricLoading(false);
      }
    })();
    return () => {
      if (lyricReqRef.current === req) lyricReqRef.current += 1;
    };
  }, [currentItem, lyricOverride, lyricFetchPlatform, lyricFetchItem, authVersion, pluginsLoaded, lyricRetryTick]);

  // 插件就绪（或之后订阅成功）后，若该曲首轮歌词加载失败则自动重试一次
  useEffect(() => {
    if (!pluginsLoaded || !lyricPluginReady) return;
    const key = lyricKeyRef.current;
    if (!key || lyricFailedRef.current !== key || lyricRetriedRef.current.has(key)) return;
    lyricRetriedRef.current.add(key);
    setLyricRetryTick((v) => v + 1);
  }, [pluginsLoaded, lyricPluginReady]);

  // 桌面歌词悬窗状态同步（歌词、译文、进度、主题；正值偏移 = 歌词延后显示）
  useDesktopLyricsState({ currentItem, lyricLines, transAligned, currentTime, lyricOffset, playing, skin, lyricColorPref });

  const currentSourceName = useMemo(() => {
    if (!currentItem) return "";
    return sourceLabel(currentItem.platform, plugins);
  }, [plugins, currentItem]);

  const currentFavorite = currentItem ? favoriteKeys.has(`${currentItem.platform}:${currentItem.id}`) : false;
  const commentOverride = overrideOf("comment");
  const mvOverride = overrideOf("mv");
  const photoOverride = overrideOf("photo");
  const commentFetchPlatform = currentItem ? commentOverride?.platform ?? currentItem.platform : "";
  const commentFetchItem = commentOverride?.item ?? currentItem;
  const commentSourceName = commentOverride?.sourceName ?? currentSourceName;
  const commentOptions = useMemo(
    () => (currentItem && currentItem.platform !== "local" ? capOptions(plugins, "comment", [commentFetchPlatform]) : []),
    [plugins, currentItem, commentFetchPlatform]
  );
  const canComment = Boolean(
    currentItem &&
      (commentOverride ? pluginHas(plugins, commentOverride.platform, "comment") : pluginHas(plugins, currentItem.platform, "comment"))
  );
  /** 有 MV 能力且该曲明确带 MV 才显示入口 */
  const itemHasMv = useCallback(
    (it: MusicItem | null | undefined): boolean => {
      if (!it || !pluginHas(plugins, it.platform, "mv")) return false;
      if (it.hasMv === false) return false;
      if ("mvId" in it && !Number(it.mvId)) return false;
      if ("mvHash" in it && !it.mvHash) return false;
      if ("mv" in it && !it.mv) return false;
      return true;
    },
    [plugins]
  );
  const canMv = itemHasMv(mvOverride?.item ?? currentItem);
  const upcoming = useMemo(() => {
    if (shuffle || currentIndex < 0 || queue.length <= 1) return [];
    const out: MusicItem[] = [];
    for (let i = 1; i < queue.length && out.length < 4; i += 1) {
      const idx = currentIndex + i;
      if (idx < queue.length) out.push(queue[idx]);
      else if (repeat === "all") out.push(queue[idx % queue.length]);
      else break;
    }
    return out;
  }, [queue, currentIndex, shuffle, repeat]);
  const jumpToItem = useCallback((it: MusicItem) => {
    const list = queueRef.current;
    const idx = list.findIndex((x) => x.id === it.id);
    if (idx >= 0) void playAtRef.current(list, idx);
  }, []);
  const openMvSafe = useCallback(
    (req: MvRequest) => {
      if (req.item && !itemHasMv(req.item)) return;
      openMv(req);
    },
    [itemHasMv, openMv]
  );
  const loginPlugin = loginPlatform ? plugins.find((p) => p.platform === loginPlatform) ?? null : null;
  const mvSourceName = mvRequest ? sourceLabel(mvRequest.platform, plugins) : "";
  const mvSourceOptions = useMemo(
    () => (mvRequest?.item ? capOptions(plugins, "mv", [mvRequest.platform]) : []),
    [plugins, mvRequest]
  );
  const switchMvSource = useCallback(
    async (platform: string) => {
      const base = mvRequest?.item ?? (currentItem && currentItem.platform !== "local" ? currentItem : null);
      if (!base || capBusy) return;
      const target = readyPlugins.find((p) => p.platform === platform);
      if (!target || !capSupported(target, "mv")) return;
      setCapBusy(`mv:${platform}`);
      try {
        const found = await matchOnPlatform(platform, base, "mv");
        if (!found) {
          toast(`「${target.name}」没找到这首歌的 MV`);
          return;
        }
        setCapOverrides((prev) => ({ ...prev, [capKey(base, "mv")]: { platform, item: found, sourceName: target.name } }));
        setMvRequest({ platform, item: found });
      } catch (e) {
        toast(`换源失败：${friendlyError(e)}`);
      } finally {
        setCapBusy(null);
      }
    },
    [capBusy, currentItem, mvRequest, readyPlugins, toast]
  );

  // 歌手写真（唱片内页，可逐能力换源）
  const [railPhotos, setRailPhotos] = useState<{ url: string; label: string }[]>([]);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoFetchPlatform =
    currentItem && currentItem.platform !== "local" ? photoOverride?.platform ?? currentItem.platform : "";
  const photoPlugin = useMemo(
    () => plugins.find((p) => p.platform === photoFetchPlatform),
    [plugins, photoFetchPlatform]
  );
  const photoCapable = Boolean(photoPlugin?.supportsImages);
  const photoSourceName = photoOverride?.sourceName ?? photoPlugin?.name ?? "";
  const photoOptions = useMemo(
    () => (currentItem && currentItem.platform !== "local" ? capOptions(plugins, "photo", [photoFetchPlatform]) : []),
    [plugins, currentItem, photoFetchPlatform]
  );
  useEffect(() => {
    if (!currentItem || currentItem.platform === "local" || !photoFetchPlatform || !photoCapable) {
      setRailPhotos([]);
      setPhotoError(null);
      setPhotoLoading(false);
      return;
    }
    let cancelled = false;
    setPhotoLoading(true);
    setPhotoError(null);
    setRailPhotos([]);
    void (async () => {
      try {
        let artist = photoOverride?.item ?? null;
        if (!artist) {
          const name = currentItem.artist || currentItem.title;
          if (!name) {
            if (!cancelled) setRailPhotos([]);
            return;
          }
          const res = unwrap(await window.freetune.plugins.search(photoFetchPlatform, name, 1, "artist"));
          const list = Array.isArray(res?.data) ? (res.data as Record<string, unknown>[]) : [];
          const want = name.toLowerCase().trim();
          const hit =
            list.find((x) => String(x.title ?? x.name ?? "").toLowerCase().trim() === want) ?? list[0];
          artist = hit
            ? ({
                ...(hit as object),
                platform: photoFetchPlatform,
                id: String(hit.id ?? ""),
                title: String(hit.title ?? name),
                artist: "",
                duration: 0,
              } as MusicItem)
            : null;
        }
        if (!artist) {
          if (!cancelled) setRailPhotos([]);
          return;
        }
        const res = unwrap(await window.freetune.plugins.artistImages(photoFetchPlatform, artist, 1));
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? (res.data as Record<string, unknown>[]) : [];
        const list = rows
          .map((ph, i) => ({
            url: String(ph.url ?? ph.thumbUrl ?? ph.artwork ?? ""),
            label: String(ph.title ?? `写真 ${i + 1}`),
          }))
          .filter((x) => x.url)
          .slice(0, 6);
        setRailPhotos(list);
      } catch (e) {
        if (!cancelled) setPhotoError(friendlyError(e, "封面加载失败，请稍后重试"));
      } finally {
        if (!cancelled) setPhotoLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentItem, photoOverride, photoFetchPlatform, photoCapable, authVersion]);

  const playFromList = (item: MusicItem, list: MusicItem[]) => {
    const idx = list.indexOf(item);
    void playAt(list, idx >= 0 ? idx : 0);
  };
  const playList = (list: MusicItem[]) => {
    if (list.length) void playAt(list, 0);
  };

  const switchSourceHandler =
    currentItem && currentItem.platform !== "local" ? () => void handleSwitchSource() : undefined;
  const menuApi = {
    favoriteKeys,
    playlists: playlists.map((p) => ({ id: p.id, name: p.name })),
    canMv: (it: MusicItem) => itemHasMv(it),
    onPlayItem: (it: MusicItem) => playFromList(it, [it]),
    onToggleFavorite: (it: MusicItem) => void toggleFavorite(it),
    onOpenMv: (it: MusicItem) => {
      if (itemHasMv(it)) openMv({ platform: it.platform, item: it });
    },
    onAddToPlaylist: (playlistId: string, it: MusicItem) => void addToPlaylist(playlistId, it),
  };

  return (
    <SongMenuProvider api={menuApi}>
    <div className="titlebar">
      <span className="titlebar-brand">
        <img className="titlebar-logo" src={logoUrl} alt="" width={20} height={20} draggable={false} />
        <span className="titlebar-name">FreeTune</span>
      </span>
      <span className="titlebar-slogan" aria-label="你喜欢音乐，我喜欢你~">
        <span className="titlebar-slogan-a">你喜欢音乐，</span>
        <span className="titlebar-slogan-b">我喜欢你~</span>
      </span>
    </div>
    <div
      className="app"
      data-scheme={skin?.scheme ?? "light"}
      data-cover-shape={skin?.player.coverShape ?? "card"}
      data-vinyl-spin={skin?.player.vinylSpin ? "on" : "off"}
      data-progress-style={skin?.player.progressStyle ?? "line"}
      data-lyrics-align={
        settings?.appearance.lyricAlign === "follow" || !settings?.appearance.lyricAlign
          ? skin?.lyrics.align ?? "center"
          : settings.appearance.lyricAlign
      }
      data-lyrics-highlight={skin?.lyrics.highlight ?? "karaoke"}
      data-motion={skin?.ambient.motion ?? "none"}
      data-wallpaper={skin?.background.image ? "true" : "false"}
    >
      {skin?.background.image && (
        <div
          className="skin-wallpaper"
          aria-hidden
          style={{
            backgroundImage: `url("${skin.background.image}")`,
            opacity: skin.background.visibility,
            filter: skin.background.blur ? `blur(${skin.background.blur}px)` : undefined,
            transform: skin.background.blur ? `scale(${1 + skin.background.blur * 0.004})` : undefined,
          }}
        />
      )}
      {skin?.background.image && skin.backgroundAnalysis?.scrim && (
        <div className="skin-scrim" aria-hidden style={{ background: skin.backgroundAnalysis.scrim }} />
      )}
      <div className="workspace">
        <Sidebar view={view} pluginCount={readyPlugins.length} pluginsLoaded={pluginsLoaded} onNavigate={navigate} />
        <main className="content" ref={contentRef}>
          <div className="content-view" hidden={Boolean(detail)}>
          {view === "discover" ? (
            <DiscoverPage
              weather={weather}
              plugins={plugins}
              pluginsLoaded={pluginsLoaded}
              pluginsError={pluginsError}
              onPickCity={pickCity}
              onOpenImport={() => setImportOpen(true)}
              onOpenDetail={openDetail}
              onPlayList={playList}
              history={history}
              onPlayItem={playFromList}
              onGoPlugins={() => navigate("plugins")}
            />
          ) : view === "free" ? (
            <FreeListenPage
              plugins={plugins}
              pluginsLoaded={pluginsLoaded}
              activeItemId={currentItem?.id}
              favoriteKeys={favoriteKeys}
              onPlay={playFromList}
              onToggleFavorite={(item) => void toggleFavorite(item)}
              onOpenDetail={openDetail}
              onGoPlugins={() => navigate("plugins")}
            />
          ) : view === "search" ? (
            <SearchPage
              plugins={plugins}
              pluginsLoaded={pluginsLoaded}
              initialQuery=""
              focusTick={searchFocusTick}
              activeItemId={currentItem?.id}
              favoriteKeys={favoriteKeys}
              onPlay={playFromList}
              onToggleFavorite={(item) => void toggleFavorite(item)}
              onOpenDetail={openDetail}
              onOpenMv={openMvSafe}
              onNeedLogin={openLogin}
              onGoPlugins={() => navigate("plugins")}
              canMv={itemHasMv}
            />
          ) : view === "library" ? (
            <LibraryPage
              favorites={favorites}
              history={history}
              playlists={playlists}
              localTracks={localTracks}
              activeItemId={currentItem?.id}
              favoriteKeys={favoriteKeys}
              onPlay={playFromList}
              onPlayList={playList}
              onToggleFavorite={(item) => void toggleFavorite(item)}
              onOpenMv={(item) => {
                if (itemHasMv(item)) openMv({ platform: item.platform, item });
              }}
              canMv={itemHasMv}
              onClearHistory={() => void clearHistory()}
              onCreatePlaylist={createPlaylist}
              onRenamePlaylist={renamePlaylist}
              onDeletePlaylist={(id) => void deletePlaylist(id)}
              onRemoveFromPlaylist={(id, item) => void removeFromPlaylist(id, item)}
              onPickLocal={() => void pickLocal()}
              onScanLocalFolder={() => void scanLocalFolder()}
              onRemoveLocal={(item) => void removeLocal(item)}
              onExportPlaylist={(id, format) => void exportPlaylist(id, format)}
              onImportPlaylist={() => void importPlaylist()}
            />
          ) : view === "plugins" ? (
            <PluginCenterPage
              plugins={plugins}
              installed={installedPlugins}
              manifestVersion={manifestVersion}
              refreshing={refreshingPlugins}
              authVersion={authVersion}
              onRefresh={() => void handleRefreshPlugins()}
              onSync={applyPluginSync}
              onOpenLogin={openLogin}
              onLogout={(p) => void handleLogout(p)}
            />
          ) : view === "settings" ? (
            <SettingsPage
              settings={settings}
              activeSkin={skin}
              weather={weather}
              historyCount={history.length}
              onPickCity={pickCity}
              onAutoLocate={handleAutoLocate}
              onOpenAppearance={() => navigate("appearance")}
              onClearHistory={clearHistory}
              onSetCloseAction={handleSetCloseAction}
              onToast={toast}
              desktopLyrics={lyricPrefs ?? settings?.desktopLyrics ?? null}
              onDesktopLyrics={handleDesktopLyrics}
            />
          ) : (
            <AppearancePage
              skins={skins}
              activeId={activeSkinId}
              activeSkin={skin}
              autoTheme={settings?.autoTheme ?? false}
              daySkinId={settings?.daySkinId ?? "morning-fog"}
              nightSkinId={settings?.nightSkinId ?? "ink-night"}
              appearance={
                settings?.appearance ?? {
                  uiFont: null,
                  lyricFont: null,
                  uiScale: 1,
                  lyricSize: 28,
                  lyricColor: null,
                  motion: "system",
                  lyricAlign: "follow",
                  showTranslation: true,
                }
              }
              fonts={fonts}
              fontHint={fontHint}
              onApply={(id) => void handleApplySkin(id)}
              onImport={() => void handleImportSkin()}
              onImportPath={(p) => void handleImportSkin(p)}
              onExport={(id) => void handleExportSkin(id)}
              onRemove={(id) => void handleRemoveSkin(id)}
              onAutoTheme={(patch) => void handleAutoTheme(patch)}
              onUpdateSkin={handleUpdateSkin}
              onSetBackground={() => void handleSetBackground()}
              onSetBackgroundPath={(p) => void handleSetBackground(p)}
              onResetSkin={(id) => void handleResetSkin(id)}
              onAppearance={(patch) => void handleAppearance(patch)}
              onImportFont={(p) => void handleImportFont(p)}
              onRemoveFont={(file) => void handleRemoveFont(file)}
            />
          )}
          </div>
          {detail && (
            <DetailPage
              target={detail}
              plugins={plugins}
              activeItemId={currentItem?.id}
              favoriteKeys={favoriteKeys}
              authVersion={authVersion}
              onBack={closeDetail}
              onPlay={playFromList}
              onToggleFavorite={(item) => void toggleFavorite(item)}
              onOpenDetail={openDetail}
              onOpenMv={openMvSafe}
              onNeedLogin={openLogin}
              onGoPlugins={() => navigate("plugins")}
            />
          )}
        </main>
      </div>

      <MiniPlayer
        item={currentItem}
        playing={playing}
        currentTime={currentTime}
        duration={duration}
        favorite={currentFavorite}
        lyricOpen={lyricOpen}
        queueOpen={queueOpen}
        commentsOpen={commentOpen}
        canComment={canComment}
        lyricOffset={lyricOffset}
        hasLyrics={lyricLines.length > 0}
        onAdjustLyricOffset={adjustLyricOffset}
        onResetLyricOffset={resetLyricOffset}
        lyricSize={lyricSizePref}
        lyricColor={lyricColorPref}
        onAppearance={(patch) => void handleAppearance(patch)}
        sourceName={currentSourceName}
        switchingSource={switchingSource}
        onSwitchSource={switchSourceHandler}
        quality={currentItem && currentItem.platform !== "local" ? qualityActual : undefined}
        onPickQuality={(q) => void changeQuality(q)}
        lyricSourceName={lyricSourceName}
        lyricOverrideActive={Boolean(lyricOverride)}
        lyricOptions={lyricOptions}
        onSwitchLyric={(p) => void switchCapability("lyric", p)}
        lyricSwitching={Boolean(capBusy && capBusy.startsWith("lyric:"))}
        photoSourceName={photoSourceName}
        photoOverrideActive={Boolean(photoOverride)}
        photoOptions={photoOptions}
        photoCapable={photoCapable}
        photoSwitching={Boolean(capBusy && capBusy.startsWith("photo:"))}
        onSwitchPhoto={(p) => void switchCapability("photo", p)}
        onToggle={togglePlay}
        onPrev={() => step(-1)}
        onNext={() => step(1)}
        onSeek={seek}
        onToggleFavorite={() => currentItem && void toggleFavorite(currentItem)}
        onToggleLyric={toggleLyric}
        onToggleComments={toggleComments}
        onToggleQueue={toggleQueue}
        onOpenStage={openStage}
      />

      <LyricDrawer
        open={lyricOpen}
        title={currentItem ? `${currentItem.title} · ${currentItem.artist}` : ""}
        loading={lyricLoading}
        error={lyricError}
        lines={lyricLines}
        trans={transAligned}
        showTrans={showTransPref}
        currentTime={currentTime}
        offset={lyricOffset}
        switchingSource={switchingSource}
        onSwitchSource={switchSourceHandler}
        onClose={() => setLyricOpen(false)}
        onSeek={seek}
      />

      <QueueDrawer
        open={queueOpen}
        elevated={stageOpen}
        items={queue}
        currentIndex={currentIndex}
        onClose={() => setQueueOpen(false)}
        onJump={(i) => void playAt(queue, i)}
        onRemove={queueRemove}
        onMove={queueMove}
        onPlayNext={queuePlayNext}
      />

      <CommentsDrawer
        open={commentOpen}
        elevated={stageOpen}
        item={currentItem}
        sourcePlatform={commentFetchPlatform}
        sourceItem={commentFetchItem}
        sourceName={commentSourceName}
        overrideActive={Boolean(commentOverride)}
        options={commentOptions}
        switching={Boolean(capBusy && capBusy.startsWith("comment:"))}
        onSwitch={(p) => void switchCapability("comment", p)}
        authVersion={authVersion}
        onClose={() => setCommentOpen(false)}
        onNeedLogin={openLogin}
      />

      {stageOpen && (
        <NowPlaying
          track={{
            item: currentItem,
            playing,
            currentTime,
            duration,
            volume,
            shuffle,
            repeat,
            favorite: currentFavorite,
            sourceName: currentSourceName,
            quality: currentItem && currentItem.platform !== "local" ? qualityActual : undefined,
            switchingSource,
          }}
          lyric={{
            loading: lyricLoading,
            error: lyricError,
            lines: lyricLines,
            trans: lyricTrans,
            offset: lyricOffset,
            onAdjustOffset: adjustLyricOffset,
            onResetOffset: resetLyricOffset,
            size: lyricSizePref,
            color: lyricColorPref,
            onAppearance: (patch) => void handleAppearance(patch),
            showTrans: showTransPref,
            onToggleTrans: () => void handleAppearance({ showTranslation: !showTransPref }),
            credits: lyricCredits,
            sourceName: lyricSourceName,
            overrideActive: Boolean(lyricOverride),
            options: lyricOptions,
            onSwitch: (p) => void switchCapability("lyric", p),
            switching: Boolean(capBusy && capBusy.startsWith("lyric:")),
          }}
          photo={{
            photos: railPhotos,
            sourceName: photoSourceName,
            overrideActive: Boolean(photoOverride),
            loading: photoLoading,
            error: photoError,
            options: photoOptions,
            capable: photoCapable,
            switching: Boolean(capBusy && capBusy.startsWith("photo:")),
            onSwitch: (p) => void switchCapability("photo", p),
          }}
          ui={{
            queueOpen,
            desktopLyricsOpen: lyricWinOpen,
            commentsOpen: commentOpen,
            canComment,
            hasWallpaper: Boolean(skin?.background.image),
            sleepRemainingSec: sleep?.mode === "time" ? Math.max(0, Math.ceil((sleep.endAt - sleepNow) / 1000)) : 0,
            sleepAfterCurrent: sleep?.mode === "afterCurrent",
          }}
          stage={{
            upcoming,
            playlists: playlists.map((p) => ({ id: p.id, name: p.name })),
          }}
          actions={{
            onPickQuality: (q) => void changeQuality(q),
            onSetSleep: setSleepTimer,
            onOpenMv:
              canMv && currentItem
                ? () =>
                    openMv(
                      mvOverride
                        ? { platform: mvOverride.platform, item: mvOverride.item }
                        : { platform: currentItem.platform, item: currentItem }
                    )
                : undefined,
            onClose: closeStage,
            onToggle: togglePlay,
            onPrev: () => step(-1),
            onNext: () => step(1),
            onSeek: seek,
            onVolume: setVolume,
            onToggleShuffle: toggleShuffle,
            onCycleRepeat: cycleRepeat,
            onToggleFavorite: () => currentItem && void toggleFavorite(currentItem),
            onToggleQueue: toggleQueue,
            onToggleComments: toggleComments,
            onToggleDesktopLyrics: () => void toggleDesktopLyrics(),
            onSwitchSource: switchSourceHandler,
            onAddToPlaylist: (playlistId) => {
              if (currentItem) void addToPlaylist(playlistId, currentItem);
            },
            onJumpTo: jumpToItem,
          }}
        />
      )}

      {mvRequest && (
        <MvTheater
          request={mvRequest}
          sourceName={mvSourceName}
          sourceOptions={mvSourceOptions}
          switching={Boolean(capBusy && capBusy.startsWith("mv:"))}
          onSwitchSource={(p) => void switchMvSource(p)}
          volume={volume}
          authVersion={authVersion}
          onClose={closeMv}
          onNeedLogin={openLogin}
        />
      )}

      {importOpen && (
        <ImportDialog
          plugins={plugins}
          onClose={() => setImportOpen(false)}
          onPlayList={playList}
          onEnqueue={enqueue}
        />
      )}

      {loginPlugin && <LoginDialog plugin={loginPlugin} onClose={closeLogin} onSuccess={handleLoginSuccess} />}

      {consentOpen && <LocationDialog onAllow={() => void allowLocation()} onDeny={() => void denyLocation()} />}

      {closeOpen && <CloseDialog onCancel={() => setCloseOpen(false)} onConfirm={handleCloseChoice} />}

      <Toasts items={toasts} />
    </div>
    </SongMenuProvider>
  );
}

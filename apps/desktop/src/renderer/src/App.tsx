import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  City,
  DesktopLyricsState,
  LibraryData,
  MusicItem,
  PluginMeta,
  ResolvedSkin,
  Settings,
  SkinSummary,
  WeatherNow,
} from "../../shared/types";
import { DEFAULT_CITY } from "../../shared/defaults";
import { ApiError, errMessage, unwrap } from "./api";
import { parseLrc, type LyricLine } from "./lrc";
import { applySkinVariables, lyricTheme } from "./skin";
import { pluginHas, type DetailTarget, type MvRequest } from "./normalize";
import { Sidebar, type View } from "./components/Sidebar";
import { MiniPlayer } from "./components/MiniPlayer";
import { LyricDrawer } from "./components/LyricDrawer";
import { QueueDrawer } from "./components/QueueDrawer";
import { CommentsDrawer } from "./components/CommentsDrawer";
import { MvTheater } from "./components/MvTheater";
import { ImportDialog } from "./components/ImportDialog";
import { LoginDialog } from "./components/LoginDialog";
import { NowPlaying, type RepeatMode } from "./components/NowPlaying";
import { Toasts, type ToastItem } from "./components/Toasts";
import { DiscoverPage } from "./pages/DiscoverPage";
import { SearchPage } from "./pages/SearchPage";
import { LibraryPage } from "./pages/LibraryPage";
import { DetailPage } from "./pages/DetailPage";
import { PluginCenterPage } from "./pages/PluginCenterPage";
import { AppearancePage } from "./pages/AppearancePage";
import { SettingsPage } from "./pages/SettingsPage";
import { LocationDialog } from "./weather/LocationDialog";

export default function App() {
  const [view, setView] = useState<View>("discover");
  const [searchSeed, setSearchSeed] = useState("");
  const [plugins, setPlugins] = useState<PluginMeta[]>([]);
  const [manifestVersion, setManifestVersion] = useState("");
  const [pluginsError, setPluginsError] = useState(false);
  const [refreshingPlugins, setRefreshingPlugins] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [weather, setWeather] = useState<WeatherNow | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const readyPlugins = useMemo(() => plugins.filter((p) => !p.failed), [plugins]);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const loadWeather = useCallback(async (city: City) => {
    try {
      setWeather(unwrap(await window.freetune.weather.forecast(city)));
    } catch {
      // 天气失败静默降级：当天不显示天气行
      setWeather(null);
    }
  }, []);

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
        toast(`切换皮肤失败：${errMessage(e)}`);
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
        toast(`导入皮肤失败：${errMessage(e)}`);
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
        toast(`导出失败：${errMessage(e)}`);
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
        toast(`删除失败：${errMessage(e)}`);
      }
    },
    [applySkinState, toast]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const active = unwrap(await window.freetune.skin.active());
        if (!cancelled) applySkinState(active);
      } catch (e) {
        if (!cancelled) toast(`读取皮肤失败：${errMessage(e)}`);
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
        toast(`保存时段主题失败：${errMessage(e)}`);
      }
    },
    [toast]
  );

  // ---- 桌面歌词悬窗 ----
  const [lyricWinOpen, setLyricWinOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.freetune.lyricWin
      .isOpen()
      .then((r) => {
        if (!cancelled && r.ok) setLyricWinOpen(r.data);
      })
      .catch(() => {});
    const off = window.freetune.lyricWin.onOpenChange((open) => setLyricWinOpen(open));
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  const toggleDesktopLyrics = useCallback(async () => {
    try {
      setLyricWinOpen(unwrap(await window.freetune.lyricWin.toggle()));
    } catch (e) {
      toast(`桌面歌词开关失败：${errMessage(e)}`);
    }
  }, [toast]);

  // ---- 音乐库 ----
  const [favorites, setFavorites] = useState<MusicItem[]>([]);
  const [history, setHistory] = useState<MusicItem[]>([]);
  const favoriteKeys = useMemo(() => new Set(favorites.map((f) => `${f.platform}:${f.id}`)), [favorites]);

  const applyLibrary = useCallback((lib: LibraryData) => {
    setFavorites(lib.favorites);
    setHistory(lib.history);
  }, []);

  const toggleFavorite = useCallback(
    async (item: MusicItem) => {
      try {
        applyLibrary(unwrap(await window.freetune.library.toggleFavorite(item)));
      } catch (e) {
        toast(`收藏失败：${errMessage(e)}`);
      }
    },
    [applyLibrary, toast]
  );

  const clearHistory = useCallback(async () => {
    try {
      applyLibrary(unwrap(await window.freetune.library.clearHistory()));
      toast("播放历史已清空");
    } catch (e) {
      toast(`清空记录失败：${errMessage(e)}`);
    }
  }, [applyLibrary, toast]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const s = unwrap(await window.freetune.settings.get());
        if (cancelled) return;
        setSettings(s);
        if (s.locationConsent === null) {
          setConsentOpen(true);
        } else {
          void loadWeather(s.city ?? DEFAULT_CITY);
        }
      } catch (e) {
        if (!cancelled) toast(`读取设置失败：${errMessage(e)}`);
      }
      try {
        const lib = unwrap(await window.freetune.library.get());
        if (!cancelled) applyLibrary(lib);
      } catch (e) {
        if (!cancelled) toast(`读取音乐库失败：${errMessage(e)}`);
      }
      try {
        const sync = unwrap(await window.freetune.plugins.bootstrap());
        if (!cancelled) {
          setPlugins(sync.metas);
          setManifestVersion(sync.manifestVersion);
          if (!sync.metas.some((m) => !m.failed)) setPluginsError(true);
        }
      } catch (e) {
        if (!cancelled) {
          setPluginsError(true);
          toast(`音源加载失败：${errMessage(e)}`);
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
      city = unwrap(await window.freetune.weather.resolveLocation()).city;
    } catch {
      // 定位失败回退默认城市
    }
    try {
      setSettings(unwrap(await window.freetune.settings.set({ locationConsent: "granted", city })));
    } catch (e) {
      toast(`保存设置失败：${errMessage(e)}`);
    }
    void loadWeather(city);
  }, [loadWeather, toast]);

  const denyLocation = useCallback(async () => {
    setConsentOpen(false);
    try {
      setSettings(unwrap(await window.freetune.settings.set({ locationConsent: "denied", city: DEFAULT_CITY })));
    } catch (e) {
      toast(`保存设置失败：${errMessage(e)}`);
    }
    void loadWeather(DEFAULT_CITY);
  }, [loadWeather, toast]);

  const pickCity = useCallback(
    async (city: City) => {
      try {
        setSettings(unwrap(await window.freetune.settings.set({ city })));
      } catch (e) {
        toast(`保存城市失败：${errMessage(e)}`);
      }
      void loadWeather(city);
    },
    [loadWeather, toast]
  );

  const handleAutoLocate = useCallback(async () => {
    let city: City = DEFAULT_CITY;
    let ok = true;
    try {
      city = unwrap(await window.freetune.weather.resolveLocation()).city;
    } catch {
      ok = false;
    }
    try {
      setSettings(unwrap(await window.freetune.settings.set({ locationConsent: "granted", city })));
    } catch (e) {
      toast(`保存设置失败：${errMessage(e)}`);
    }
    await loadWeather(city);
    toast(ok ? `已定位到 ${city.name}` : `定位失败，先使用 ${city.name}`);
  }, [loadWeather, toast]);

  // ---- 播放器 ----
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [queue, setQueue] = useState<MusicItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [volume, setVolume] = useState(1);
  const currentItem = currentIndex >= 0 ? (queue[currentIndex] ?? null) : null;

  const queueRef = useRef<MusicItem[]>([]);
  const indexRef = useRef(-1);
  const playTokenRef = useRef(0);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeat);
  const volumeRef = useRef(volume);
  queueRef.current = queue;
  indexRef.current = currentIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;
  volumeRef.current = volume;

  const playAt = useCallback(
    async (list: MusicItem[], idx: number) => {
      const item = list[idx];
      if (!item) return;
      setQueue(list);
      setCurrentIndex(idx);
      setCurrentTime(0);
      setDuration(item.duration ?? 0);
      const token = ++playTokenRef.current;
      try {
        const src = unwrap(await window.freetune.plugins.mediaSource(item.platform, item, "high"));
        if (token !== playTokenRef.current) return;
        const audio = audioRef.current;
        if (!audio) return;
        if (!src?.url) throw new Error("没有拿到可播放的地址");
        audio.src = src.url;
        await audio.play();
        if (token !== playTokenRef.current) return;
        void window.freetune.library
          .addHistory(item)
          .then((r) => {
            if (r.ok) applyLibrary(r.data);
          })
          .catch(() => {});
        void window.freetune.stats
          .record(item)
          .catch(() => {});
      } catch (e) {
        if (token !== playTokenRef.current) return;
        setPlaying(false);
        if (e instanceof ApiError && (e.code === "AUTH_REQUIRED" || e.code === "AUTH_EXPIRED")) {
          toast("这首歌需要会员或登录，换一首免费的歌试试");
        } else if (e instanceof ApiError && e.code === "NOT_FOUND") {
          toast("这首歌暂时没有可用音源，换一首试试");
        } else {
          toast(`播放失败：${errMessage(e)}`);
        }
      }
    },
    [applyLibrary, toast]
  );

  const playAtRef = useRef(playAt);
  playAtRef.current = playAt;

  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = volumeRef.current;
    audioRef.current = audio;
    const onTime = () => setCurrentTime(audio.currentTime);
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnded = () => {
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
      if (audio.src) {
        setPlaying(false);
        toast("这首歌暂时播不了，换一首试试");
      }
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("durationchange", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      if (audioRef.current === audio) audioRef.current = null;
    };
  }, [toast]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = Math.min(1, Math.max(0, volume));
  }, [volume]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audio.src) return;
    if (audio.paused) void audio.play().catch(() => toast("播放失败，请重试"));
    else audio.pause();
  }, [toast]);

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
  }, []);

  // ---- 歌词与抽屉 ----
  const [lyricOpen, setLyricOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [stageOpen, setStageOpen] = useState(false);
  const [lyricLoading, setLyricLoading] = useState(false);
  const [lyricError, setLyricError] = useState<string | null>(null);
  const [lyricLines, setLyricLines] = useState<LyricLine[]>([]);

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

  const handleRefreshPlugins = useCallback(async () => {
    setRefreshingPlugins(true);
    const sig = (list: PluginMeta[]) => list.map((p) => `${p.platform}@${p.version}${p.failed ? "!" : ""}`).join(",");
    const prevSig = sig(plugins);
    try {
      const sync = unwrap(await window.freetune.plugins.refresh());
      setPlugins(sync.metas);
      setManifestVersion(sync.manifestVersion);
      setPluginsError(!sync.metas.some((m) => !m.failed));
      toast(
        sig(sync.metas) !== prevSig
          ? `音源已更新（清单 v${sync.manifestVersion}）`
          : `已是最新（清单 v${sync.manifestVersion}）`
      );
    } catch (e) {
      toast(`检查更新失败：${errMessage(e)}`);
    } finally {
      setRefreshingPlugins(false);
    }
  }, [plugins, toast]);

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
        toast(`退出登录失败：${errMessage(e)}`);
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

  useEffect(() => {
    if (!currentItem) {
      setLyricLines([]);
      return;
    }
    let cancelled = false;
    setLyricLoading(true);
    setLyricError(null);
    setLyricLines([]);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.lyric(currentItem.platform, currentItem));
        if (cancelled) return;
        setLyricLines(parseLrc(res?.rawLrc ?? ""));
      } catch (e) {
        if (!cancelled) setLyricError(errMessage(e));
      } finally {
        if (!cancelled) setLyricLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentItem]);

  // 桌面歌词悬窗状态同步（歌词、进度、主题）
  useEffect(() => {
    const state: DesktopLyricsState = {
      title: currentItem?.title ?? "",
      artist: currentItem?.artist ?? "",
      lines: lyricLines,
      currentTime,
      playing,
      theme: skin ? lyricTheme(skin) : {},
    };
    window.freetune.lyricWin.pushState(state);
  }, [currentItem, lyricLines, currentTime, playing, skin]);

  const currentSourceName = useMemo(() => {
    if (!currentItem) return "";
    return plugins.find((p) => p.platform === currentItem.platform)?.name ?? currentItem.platform;
  }, [plugins, currentItem]);

  const currentFavorite = currentItem ? favoriteKeys.has(`${currentItem.platform}:${currentItem.id}`) : false;
  const canComment = Boolean(currentItem && pluginHas(plugins, currentItem.platform, "comment"));
  const canMv = Boolean(currentItem && pluginHas(plugins, currentItem.platform, "mv"));
  const loginPlugin = loginPlatform ? plugins.find((p) => p.platform === loginPlatform) ?? null : null;
  const mvSourceName = mvRequest ? plugins.find((p) => p.platform === mvRequest.platform)?.name ?? mvRequest.platform : "";

  const playFromList = (item: MusicItem, list: MusicItem[]) => {
    const idx = list.indexOf(item);
    void playAt(list, idx >= 0 ? idx : 0);
  };
  const playList = (list: MusicItem[]) => {
    if (list.length) void playAt(list, 0);
  };

  return (
    <div
      className="app"
      data-scheme={skin?.scheme ?? "light"}
      data-cover-shape={skin?.player.coverShape ?? "card"}
      data-vinyl-spin={skin?.player.vinylSpin ? "on" : "off"}
      data-progress-style={skin?.player.progressStyle ?? "line"}
      data-lyrics-align={skin?.lyrics.align ?? "center"}
      data-lyrics-highlight={skin?.lyrics.highlight ?? "karaoke"}
      data-motion={skin?.ambient.motion ?? "none"}
    >
      {skin?.background.image && (
        <div
          className="skin-wallpaper"
          aria-hidden
          style={{ backgroundImage: `url("${skin.background.image}")`, opacity: skin.background.visibility }}
        />
      )}
      <div className="workspace">
        <Sidebar view={view} pluginCount={readyPlugins.length} onNavigate={navigate} />
        <main className="content" ref={contentRef}>
          <div className="content-view" hidden={Boolean(detail)}>
          {view === "discover" ? (
            <DiscoverPage
              weather={weather}
              plugins={plugins}
              pluginCount={readyPlugins.length}
              pluginsError={pluginsError}
              onPickCity={pickCity}
              onStartSearch={(q) => {
                setSearchSeed(q);
                setView("search");
              }}
              onOpenImport={() => setImportOpen(true)}
              onOpenDetail={openDetail}
              onPlayList={playList}
            />
          ) : view === "search" ? (
            <SearchPage
              plugins={plugins}
              initialQuery={searchSeed}
              activeItemId={currentItem?.id}
              favoriteKeys={favoriteKeys}
              onPlay={playFromList}
              onToggleFavorite={(item) => void toggleFavorite(item)}
              onOpenDetail={openDetail}
              onOpenMv={openMv}
              onNeedLogin={openLogin}
            />
          ) : view === "library" ? (
            <LibraryPage
              favorites={favorites}
              history={history}
              activeItemId={currentItem?.id}
              favoriteKeys={favoriteKeys}
              onPlay={playFromList}
              onToggleFavorite={(item) => void toggleFavorite(item)}
              onOpenMv={(item) => {
                if (pluginHas(plugins, item.platform, "mv")) openMv({ platform: item.platform, item });
              }}
              onClearHistory={() => void clearHistory()}
            />
          ) : view === "plugins" ? (
            <PluginCenterPage
              plugins={plugins}
              manifestVersion={manifestVersion}
              refreshing={refreshingPlugins}
              authVersion={authVersion}
              onRefresh={() => void handleRefreshPlugins()}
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
              onToast={toast}
            />
          ) : (
            <AppearancePage
              skins={skins}
              activeId={activeSkinId}
              activeSkin={skin}
              autoTheme={settings?.autoTheme ?? false}
              daySkinId={settings?.daySkinId ?? "morning-fog"}
              nightSkinId={settings?.nightSkinId ?? "ink-night"}
              onApply={(id) => void handleApplySkin(id)}
              onImport={() => void handleImportSkin()}
              onImportPath={(p) => void handleImportSkin(p)}
              onExport={(id) => void handleExportSkin(id)}
              onRemove={(id) => void handleRemoveSkin(id)}
              onAutoTheme={(patch) => void handleAutoTheme(patch)}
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
              onOpenMv={openMv}
              onNeedLogin={openLogin}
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
        currentTime={currentTime}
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
      />

      <CommentsDrawer
        open={commentOpen}
        elevated={stageOpen}
        item={currentItem}
        platformName={currentSourceName}
        authVersion={authVersion}
        onClose={() => setCommentOpen(false)}
        onNeedLogin={openLogin}
      />

      {stageOpen && (
        <NowPlaying
          item={currentItem}
          playing={playing}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          shuffle={shuffle}
          repeat={repeat}
          favorite={currentFavorite}
          sourceName={currentSourceName}
          lyricLoading={lyricLoading}
          lyricError={lyricError}
          lyricLines={lyricLines}
          queueOpen={queueOpen}
          commentsOpen={commentOpen}
          canComment={canComment}
          desktopLyricsOpen={lyricWinOpen}
          onOpenMv={canMv && currentItem ? () => openMv({ platform: currentItem.platform, item: currentItem }) : undefined}
          onClose={closeStage}
          onToggle={togglePlay}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onSeek={seek}
          onVolume={setVolume}
          onToggleShuffle={() => setShuffle((v) => !v)}
          onCycleRepeat={cycleRepeat}
          onToggleFavorite={() => currentItem && void toggleFavorite(currentItem)}
          onToggleQueue={toggleQueue}
          onToggleComments={toggleComments}
          onToggleDesktopLyrics={() => void toggleDesktopLyrics()}
        />
      )}

      {mvRequest && (
        <MvTheater
          request={mvRequest}
          sourceName={mvSourceName}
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

      <Toasts items={toasts} />
    </div>
  );
}

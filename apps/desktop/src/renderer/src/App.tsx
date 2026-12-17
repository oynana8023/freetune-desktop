import { useCallback, useEffect, useRef, useState } from "react";
import type { City, MusicItem, PluginMeta, Settings, WeatherNow } from "../../shared/types";
import { DEFAULT_CITY } from "../../shared/defaults";
import { ApiError, errMessage, unwrap } from "./api";
import { parseLrc, type LyricLine } from "./lrc";
import { Sidebar, type View } from "./components/Sidebar";
import { MiniPlayer } from "./components/MiniPlayer";
import { LyricDrawer } from "./components/LyricDrawer";
import { Toasts, type ToastItem } from "./components/Toasts";
import { DiscoverPage } from "./pages/DiscoverPage";
import { SearchPage } from "./pages/SearchPage";
import { LocationDialog } from "./weather/LocationDialog";

export default function App() {
  const [view, setView] = useState<View>("discover");
  const [searchSeed, setSearchSeed] = useState("");
  const [plugins, setPlugins] = useState<PluginMeta[]>([]);
  const [pluginsError, setPluginsError] = useState(false);
  const [, setSettings] = useState<Settings | null>(null);
  const [weather, setWeather] = useState<WeatherNow | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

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
        const list = unwrap(await window.freetune.plugins.bootstrap());
        if (!cancelled) setPlugins(list);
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
  }, [loadWeather, toast]);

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

  // ---- 播放器 ----
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [queue, setQueue] = useState<MusicItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const currentItem = currentIndex >= 0 ? (queue[currentIndex] ?? null) : null;

  const queueRef = useRef<MusicItem[]>([]);
  const indexRef = useRef(-1);
  const playTokenRef = useRef(0);
  queueRef.current = queue;
  indexRef.current = currentIndex;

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
    [toast]
  );

  const playAtRef = useRef(playAt);
  playAtRef.current = playAt;

  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    audioRef.current = audio;
    const onTime = () => setCurrentTime(audio.currentTime);
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnded = () => {
      const next = indexRef.current + 1;
      if (next < queueRef.current.length) void playAtRef.current(queueRef.current, next);
      else setPlaying(false);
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
      const next = (((cur + dir) % len) + len) % len;
      void playAt(list, next);
    },
    [playAt]
  );

  const seek = useCallback((sec: number) => {
    const audio = audioRef.current;
    if (audio) audio.currentTime = sec;
    setCurrentTime(sec);
  }, []);

  // ---- 歌词 ----
  const [lyricOpen, setLyricOpen] = useState(false);
  const [lyricLoading, setLyricLoading] = useState(false);
  const [lyricError, setLyricError] = useState<string | null>(null);
  const [lyricLines, setLyricLines] = useState<LyricLine[]>([]);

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

  return (
    <div className="app">
      <div className="workspace">
        <Sidebar view={view} pluginCount={plugins.length} onNavigate={setView} />
        <main className="content">
          {view === "discover" ? (
            <DiscoverPage
              weather={weather}
              pluginCount={plugins.length}
              pluginsError={pluginsError}
              onPickCity={pickCity}
              onStartSearch={(q) => {
                setSearchSeed(q);
                setView("search");
              }}
            />
          ) : (
            <SearchPage
              plugins={plugins}
              initialQuery={searchSeed}
              activeItemId={currentItem?.id}
              onPlay={(item, list) => {
                const idx = list.indexOf(item);
                void playAt(list, idx >= 0 ? idx : 0);
              }}
            />
          )}
        </main>
      </div>

      <MiniPlayer
        item={currentItem}
        playing={playing}
        currentTime={currentTime}
        duration={duration}
        lyricOpen={lyricOpen}
        onToggle={togglePlay}
        onPrev={() => step(-1)}
        onNext={() => step(1)}
        onSeek={seek}
        onToggleLyric={() => setLyricOpen((v) => !v)}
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

      {consentOpen && <LocationDialog onAllow={() => void allowLocation()} onDeny={() => void denyLocation()} />}

      <Toasts items={toasts} />
    </div>
  );
}

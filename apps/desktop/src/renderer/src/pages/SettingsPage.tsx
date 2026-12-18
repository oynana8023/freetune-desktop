import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Download,
  FileArchive,
  FolderOpen,
  LocateFixed,
  Palette,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import type {
  AppInfo,
  City,
  CloseAction,
  DesktopLyricsPrefs,
  DiagResult,
  ResolvedSkin,
  Settings,
  StatsRecordResult,
  UpdaterStatus,
  WeatherNow,
} from "../../../shared/types";
import { unwrap } from "../api";
import { friendlyError } from "../format";
import { cityLabel, citySubLabel } from "../../../shared/city";
import { fmtMinutes } from "../format";
import { scrollTargetIntoView } from "../scroll";
import logoUrl from "../assets/logo.png";

interface Props {
  settings: Settings | null;
  activeSkin: ResolvedSkin | null;
  weather: WeatherNow | null;
  historyCount: number;
  onPickCity: (city: City) => void;
  onAutoLocate: () => Promise<void>;
  onOpenAppearance: () => void;
  onClearHistory: () => Promise<void>;
  onSetCloseAction: (action: CloseAction) => void | Promise<void>;
  onToast: (text: string) => void;
  desktopLyrics: DesktopLyricsPrefs | null;
  onDesktopLyrics: (patch: Partial<DesktopLyricsPrefs>) => void | Promise<void>;
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} 字节`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

const SHORTCUTS: [string, string][] = [
  ["Space", "播放 / 暂停"],
  ["← / →", "快退 / 快进 5 秒"],
  ["Ctrl + ← / →", "上一首 / 下一首"],
  ["↑ / ↓", "音量 ±5%"],
  ["M", "静音 / 取消静音"],
  ["L", "歌词抽屉"],
  ["Q", "播放队列"],
  ["S", "随机播放"],
  ["R", "切换循环模式"],
  ["Ctrl + F", "聚焦搜索框"],
  ["Ctrl + Alt + Space", "全局播放 / 暂停"],
  ["Ctrl + Alt + M", "显示主窗口"],
];

const SECTIONS = [
  { id: "general", label: "通用" },
  { id: "shortcuts", label: "快捷键" },
  { id: "weather", label: "天气与位置" },
  { id: "appearance", label: "外观" },
  { id: "lyricswin", label: "桌面歌词" },
  { id: "data", label: "数据与播放" },
  { id: "update", label: "更新" },
  { id: "diag", label: "诊断包" },
  { id: "about", label: "关于" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

function updaterText(s: UpdaterStatus | null): string {
  if (!s) return "还没有检查过更新。";
  if (s.message) return s.message;
  switch (s.state) {
    case "checking":
      return "正在检查更新…";
    case "not-available":
      return `已是最新版本 v${s.currentVersion}。`;
    case "downloaded":
      return "更新已下载好，重启即可安装。";
    case "downloading":
      return `正在下载更新 ${s.percent ?? 0}%`;
    default:
      return "还没有检查过更新。";
  }
}

/** 设置页：天气与位置 / 外观入口 / 数据与播放 / 更新 / 诊断包 / 关于 */
export function SettingsPage({
  settings,
  activeSkin,
  weather,
  historyCount,
  onPickCity,
  onAutoLocate,
  onOpenAppearance,
  onClearHistory,
  onSetCloseAction,
  onToast,
  desktopLyrics,
  onDesktopLyrics,
}: Props) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [totals, setTotals] = useState<StatsRecordResult | null>(null);
  const [q, setQ] = useState("");
  const [cities, setCities] = useState<City[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [cityError, setCityError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [confirm, setConfirm] = useState<"stats" | "history" | "cache" | null>(null);
  const [cache, setCache] = useState<{ audioMB: number; coversMB: number } | null>(null);
  const confirmTimer = useRef<number | null>(null);
  const [updater, setUpdater] = useState<UpdaterStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [diag, setDiag] = useState<DiagResult | null>(null);
  const [activeSec, setActiveSec] = useState<SectionId>("general");
  const pageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = pageRef.current?.closest(".content") as HTMLElement | null;
    const target: HTMLElement | Window = root ?? window;
    const onScroll = () => {
      let cur: SectionId = SECTIONS[0].id;
      if (root && root.scrollTop + root.clientHeight >= root.scrollHeight - 4) {
        // 滚动到底时末尾分组可能到不了顶部，直接高亮最后一组
        cur = SECTIONS[SECTIONS.length - 1].id;
      } else {
        const base = (root ? root.getBoundingClientRect().top : 0) + 110;
        for (const s of SECTIONS) {
          const el = document.getElementById(`settings-sec-${s.id}`);
          if (el && el.getBoundingClientRect().top <= base) cur = s.id;
        }
      }
      setActiveSec(cur);
    };
    onScroll();
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, []);

  const jumpTo = (id: SectionId) => {
    setActiveSec(id);
    const root = pageRef.current?.closest(".content") as HTMLElement | null;
    scrollTargetIntoView(root, document.getElementById(`settings-sec-${id}`), {
      block: "start",
      smooth: true,
      marginTop: 52,
    });
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const i = unwrap(await window.freetune.app.info());
        if (!cancelled) setInfo(i);
      } catch {
        // 信息读取失败时页面仍可用，只是少显示路径/版本
      }
      try {
        const s = unwrap(await window.freetune.stats.summary("all"));
        if (!cancelled) setTotals({ totalPlays: s.totalPlays, totalSeconds: s.totalSeconds });
      } catch {
        // 忽略
      }
      try {
        const u = unwrap(await window.freetune.updater.status());
        if (!cancelled) setUpdater(u);
      } catch {
        // 忽略
      }
      try {
        const c = unwrap(await window.freetune.cache.stats());
        if (!cancelled) setCache(c);
      } catch {
        // 忽略
      }
    })();
    const off = window.freetune.updater.onStatus((s) => setUpdater(s));
    return () => {
      cancelled = true;
      off();
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    };
  }, []);

  const searchCity = async (e: FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    setSearching(true);
    setCityError(null);
    try {
      setCities(unwrap(await window.freetune.weather.geocode(query)));
    } catch (err) {
      setCityError(friendlyError(err, "城市查询失败，请稍后重试"));
      setCities(null);
    } finally {
      setSearching(false);
    }
  };

  const relocate = async () => {
    setLocating(true);
    try {
      await onAutoLocate();
    } finally {
      setLocating(false);
    }
  };

  const askConfirm = (kind: "stats" | "history" | "cache") => {
    if (confirm === kind) {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
      setConfirm(null);
      if (kind === "stats") void clearStats();
      else if (kind === "history") void clearHistory();
      else void clearCacheNow();
      return;
    }
    setConfirm(kind);
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    confirmTimer.current = window.setTimeout(() => setConfirm(null), 3000);
  };

  const clearCacheNow = async () => {
    try {
      const res = unwrap(await window.freetune.cache.clear());
      setCache(res);
      onToast("媒体缓存已清理");
    } catch (e) {
      onToast(`清理缓存失败：${friendlyError(e)}`);
    }
  };

  const clearStats = async () => {
    try {
      const res = unwrap(await window.freetune.stats.reset());
      setTotals(res);
      onToast("听歌统计已清空");
    } catch (e) {
      onToast(`清空统计失败：${friendlyError(e)}`);
    }
  };

  const clearHistory = async () => {
    await onClearHistory();
  };

  const reveal = async (target: "data" | "logs" | "diagnostics", filePath?: string) => {
    try {
      unwrap(await window.freetune.app.reveal(target, filePath));
    } catch (e) {
      onToast(`打不开：${friendlyError(e)}`);
    }
  };

  const checkUpdate = async () => {
    setChecking(true);
    try {
      const s = unwrap(await window.freetune.updater.check());
      setUpdater(s);
    } catch (e) {
      onToast(`检查更新失败：${friendlyError(e)}`);
    } finally {
      setChecking(false);
    }
  };

  const installUpdate = async () => {
    try {
      unwrap(await window.freetune.updater.install());
    } catch (e) {
      onToast(`安装更新失败：${friendlyError(e)}`);
    }
  };

  const exportDiag = async () => {
    setExporting(true);
    try {
      setDiag(unwrap(await window.freetune.diag.export()));
      onToast("诊断包已导出");
    } catch (e) {
      onToast(`导出诊断包失败：${friendlyError(e)}`);
    } finally {
      setExporting(false);
    }
  };

  const openRelease = async (url: string) => {
    try {
      unwrap(await window.freetune.app.openExternal(url));
    } catch (e) {
      onToast(`打不开链接：${friendlyError(e)}`);
    }
  };

  const city = settings?.city ?? weather?.city ?? null;
  const cityLine = city ? cityLabel(city) : "重庆市";
  const busyUpdate = checking || updater?.state === "checking" || updater?.state === "downloading";
  const showRelease = Boolean(updater?.releaseUrl && (updater.state === "dev" || updater.state === "portable" || updater.state === "error"));

  return (
    <div className="page settings-page" ref={pageRef}>
      <header className="lib-head">
        <h1 className="lib-title">设置</h1>
      </header>

      <nav className="settings-nav" aria-label="设置分组">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`settings-nav-btn${activeSec === s.id ? " is-active" : ""}`}
            aria-current={activeSec === s.id ? "true" : undefined}
            onClick={() => jumpTo(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>

      <section className="settings-sec" id="settings-sec-general" aria-label="通用">
        <h2 className="settings-sec-title">通用</h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">关闭窗口时</span>
            </div>
            <div className="settings-row-act">
              <div className="settings-seg" role="radiogroup" aria-label="关闭窗口时">
                {(
                  [
                    ["ask", "每次询问"],
                    ["tray", "最小化到托盘"],
                    ["quit", "彻底退出"],
                  ] as [CloseAction, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={(settings?.closeAction ?? "ask") === value}
                    className={`settings-seg-btn${(settings?.closeAction ?? "ask") === value ? " is-active" : ""}`}
                    onClick={() => void onSetCloseAction(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-shortcuts" aria-label="快捷键">
        <h2 className="settings-sec-title">快捷键</h2>
        <div className="settings-card settings-keys">
          {SHORTCUTS.map(([keys, label]) => (
            <div className="settings-key-row" key={keys}>
              <span className="settings-key-label">{label}</span>
              <kbd className="settings-kbd">{keys}</kbd>
            </div>
          ))}
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-weather" aria-label="天气与位置">
        <h2 className="settings-sec-title">天气与位置</h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">当前城市</span>
              <span className="settings-row-desc">{cityLine} · 数据来自 Open-Meteo</span>
            </div>
            <div className="settings-row-act">
              <button type="button" className="btn-quiet" disabled={locating} onClick={() => void relocate()}>
                <LocateFixed size={14} strokeWidth={1.5} aria-hidden />
                {locating ? "定位中…" : "重新自动定位"}
              </button>
            </div>
          </div>
          <div className="settings-row is-block">
            <div className="settings-row-main">
              <span className="settings-row-label">换个城市</span>
            </div>
            <form className="settings-city-form" onSubmit={searchCity}>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="城市名"
                aria-label="搜索城市"
              />
              <button type="submit" className="btn-quiet" disabled={searching || !q.trim()}>
                <Search size={14} strokeWidth={1.5} aria-hidden />
                {searching ? "搜索中" : "搜索"}
              </button>
            </form>
            {cityError && <p className="form-error">{cityError}</p>}
            {cities &&
              (cities.length ? (
                <ul className="city-list">
                  {cities.map((c) => (
                    <li key={`${c.latitude},${c.longitude}`}>
                      <button
                        type="button"
                        className="city-item"
                        onClick={() => {
                          onPickCity(c);
                          setCities(null);
                          setQ("");
                        }}
                      >
                        <span>{c.name}</span>
                        <span className="city-sub">{citySubLabel(c)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="form-hint">没找到这个地方，换个说法试试</p>
              ))}
          </div>
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-appearance" aria-label="外观">
        <h2 className="settings-sec-title">外观</h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">当前皮肤 · {activeSkin?.name ?? "晨雾"}</span>
              <span className="settings-row-desc">
                时段主题{settings?.autoTheme ? "已开启" : "未开启"}
              </span>
            </div>
            <div className="settings-row-act">
              <button type="button" className="btn-quiet" onClick={onOpenAppearance}>
                <Palette size={14} strokeWidth={1.5} aria-hidden />
                去外观页
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-lyricswin" aria-label="桌面歌词">
        <h2 className="settings-sec-title">桌面歌词</h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">对齐方式</span>
            </div>
            <div className="settings-row-act">
              <div className="settings-seg" role="radiogroup" aria-label="桌面歌词对齐方式">
                {(
                  [
                    ["center", "居中"],
                    ["left", "左对齐"],
                  ] as [DesktopLyricsPrefs["align"], string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={(desktopLyrics?.align ?? "center") === value}
                    className={`settings-seg-btn${(desktopLyrics?.align ?? "center") === value ? " is-active" : ""}`}
                    onClick={() => void onDesktopLyrics({ align: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">字体粗细</span>
            </div>
            <div className="settings-row-act">
              <div className="settings-seg" role="radiogroup" aria-label="桌面歌词字体粗细">
                {(
                  [
                    ["bold", "加粗"],
                    ["normal", "常规"],
                  ] as [DesktopLyricsPrefs["fontWeight"], string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={(desktopLyrics?.fontWeight ?? "bold") === value}
                    className={`settings-seg-btn${(desktopLyrics?.fontWeight ?? "bold") === value ? " is-active" : ""}`}
                    onClick={() => void onDesktopLyrics({ fontWeight: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">译文</span>
            </div>
            <div className="settings-row-act">
              <div className="settings-seg" role="radiogroup" aria-label="桌面歌词译文">
                {(
                  [
                    [true, "显示"],
                    [false, "隐藏"],
                  ] as [boolean, string][]
                ).map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={(desktopLyrics?.showTranslation ?? true) === value}
                    className={`settings-seg-btn${(desktopLyrics?.showTranslation ?? true) === value ? " is-active" : ""}`}
                    onClick={() => void onDesktopLyrics({ showTranslation: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-data" aria-label="数据与播放">
        <h2 className="settings-sec-title">数据与播放</h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">数据目录</span>
              <span className="settings-row-desc settings-path" title={info?.dataDir ?? ""}>
                {info?.dataDir ?? "读取中…"}
              </span>
            </div>
            <div className="settings-row-act">
              <button type="button" className="btn-quiet" onClick={() => void reveal("data")}>
                <FolderOpen size={14} strokeWidth={1.5} aria-hidden />
                打开
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">日志目录</span>
              <span className="settings-row-desc settings-path" title={info?.logsDir ?? ""}>
                {info?.logsDir ?? "读取中…"}
              </span>
            </div>
            <div className="settings-row-act">
              <button type="button" className="btn-quiet" onClick={() => void reveal("logs")}>
                <FolderOpen size={14} strokeWidth={1.5} aria-hidden />
                打开
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">听歌统计</span>
              <span className="settings-row-desc">
                {totals
                  ? `累计播放 ${totals.totalPlays} 次 · 约 ${fmtMinutes(totals.totalSeconds)}`
                  : "读取中…"}
              </span>
            </div>
            <div className="settings-row-act">
              <button
                type="button"
                className={`btn-quiet settings-danger${confirm === "stats" ? " is-confirming" : ""}`}
                disabled={!totals || totals.totalPlays === 0}
                onClick={() => askConfirm("stats")}
              >
                <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                {confirm === "stats" ? "再点一次确认" : "清空统计"}
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">媒体缓存</span>
              <span className="settings-row-desc">
                {cache ? `音频 ${cache.audioMB} MB · 封面 ${cache.coversMB} MB` : "读取中…"}
              </span>
            </div>
            <div className="settings-row-act">
              <button
                type="button"
                className={`btn-quiet settings-danger${confirm === "cache" ? " is-confirming" : ""}`}
                disabled={!cache || (cache.audioMB === 0 && cache.coversMB === 0)}
                onClick={() => askConfirm("cache")}
              >
                <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                {confirm === "cache" ? "再点一次确认" : "清理缓存"}
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">播放历史</span>
              <span className="settings-row-desc">
                最近播放 {historyCount} 条
              </span>
            </div>
            <div className="settings-row-act">
              <button
                type="button"
                className={`btn-quiet settings-danger${confirm === "history" ? " is-confirming" : ""}`}
                disabled={historyCount === 0}
                onClick={() => askConfirm("history")}
              >
                <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                {confirm === "history" ? "再点一次确认" : "清空历史"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-update" aria-label="更新">
        <h2 className="settings-sec-title">更新</h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">当前版本 v{info?.version ?? "…"}</span>
            </div>
            <div className="settings-row-act">
              <button type="button" className="btn-quiet" disabled={busyUpdate} onClick={() => void checkUpdate()}>
                <RefreshCw size={14} strokeWidth={1.5} aria-hidden className={busyUpdate ? "spin" : undefined} />
                {busyUpdate ? "检查中…" : "检查更新"}
              </button>
            </div>
          </div>
          <div className="settings-update">
            <p className={`settings-update-status${updater?.state === "error" ? " is-error" : ""}`} role="status">
              {updaterText(updater)}
            </p>
            {updater?.state === "downloaded" && (
              <button type="button" className="btn-primary settings-update-act" onClick={() => void installUpdate()}>
                <Download size={14} strokeWidth={1.5} aria-hidden />
                重启并安装
              </button>
            )}
            {showRelease && updater?.releaseUrl && (
              <button
                type="button"
                className="btn-quiet settings-update-act"
                onClick={() => void openRelease(updater.releaseUrl ?? "")}
              >
                <Download size={14} strokeWidth={1.5} aria-hidden />
                打开发布页
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-diag" aria-label="诊断包">
        <h2 className="settings-sec-title">诊断包</h2>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-main">
              <span className="settings-row-label">一键导出诊断包</span>
              <span className="settings-row-desc">
                运行环境、插件状态与最近 400 行日志 · 不含凭据明文
              </span>
            </div>
            <div className="settings-row-act">
              <button type="button" className="btn-quiet" disabled={exporting} onClick={() => void exportDiag()}>
                <FileArchive size={14} strokeWidth={1.5} aria-hidden />
                {exporting ? "打包中…" : "导出诊断包"}
              </button>
            </div>
          </div>
          {diag && (
            <div className="settings-diag">
              <p className="settings-diag-path settings-path" title={diag.path}>
                {diag.path}
              </p>
              <p className="settings-diag-meta num">
                {fmtBytes(diag.bytes)} · 包含 {diag.entries.join("、")}
              </p>
              <button type="button" className="btn-quiet" onClick={() => void reveal("diagnostics", diag.path)}>
                <FolderOpen size={14} strokeWidth={1.5} aria-hidden />
                打开所在文件夹
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="settings-sec" id="settings-sec-about" aria-label="关于">
        <h2 className="settings-sec-title">关于</h2>
        <div className="settings-card settings-about">
          <img className="settings-about-logo" src={logoUrl} alt="FreeTune 图标" width={56} height={56} />
          <p className="settings-about-name">
            FreeTune Desktop <span className="num">v{info?.version ?? ""}</span>
          </p>
          <p className="settings-about-desc">本地优先的桌面音乐空间</p>
          {info && (
            <p className="settings-about-meta num">
              Electron {info.electron} · Chromium {info.chrome} · Node {info.node} · {info.platform}/{info.arch}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

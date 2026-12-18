import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import {
  ChevronDown,
  Clapperboard,
  Heart,
  ListMusic,
  ListPlus,
  Maximize2,
  MessageCircle,
  Minimize2,
  Moon,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
} from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import { alignTranslations, type LyricCredit, type LyricLine } from "../lrc";
import { fmtTime } from "../format";
import { coverSrc } from "../media";
import type { SourceOption } from "../capSource";
import { SeekBar } from "./SeekBar";
import { SongSettings, QUALITY_LABEL, type QualityTier } from "./SongSettings";
import { SourceSwitch } from "./SourceSwitch";
import { StageRail } from "./StageRail";
import { scrollTargetIntoView } from "../scroll";
import { useFocusTrap } from "../useFocusTrap";

export { QUALITY_LABEL, type QualityTier } from "./SongSettings";

export type RepeatMode = "off" | "all" | "one";

interface TrackProps {
  item: MusicItem | null;
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  favorite: boolean;
  sourceName: string;
  quality?: QualityTier;
  switchingSource?: boolean;
}

interface LyricProps {
  loading: boolean;
  error: string | null;
  lines: LyricLine[];
  trans: LyricLine[];
  offset?: number;
  onAdjustOffset?: (delta: number) => void;
  onResetOffset?: () => void;
  size?: number;
  color?: string | null;
  onAppearance?: (patch: { lyricSize?: number; lyricColor?: string | null }) => void;
  showTrans?: boolean;
  onToggleTrans?: () => void;
  credits?: LyricCredit[];
  sourceName?: string;
  overrideActive?: boolean;
  options?: SourceOption[];
  onSwitch?: (platform: string) => void;
  switching?: boolean;
}

interface PhotoProps {
  photos?: { url: string; label: string }[];
  sourceName?: string;
  overrideActive?: boolean;
  loading?: boolean;
  error?: string | null;
  options?: SourceOption[];
  capable?: boolean;
  switching?: boolean;
  onSwitch?: (platform: string) => void;
}

interface UiProps {
  queueOpen: boolean;
  desktopLyricsOpen: boolean;
  commentsOpen: boolean;
  canComment: boolean;
  hasWallpaper?: boolean;
  sleepRemainingSec?: number;
  sleepAfterCurrent?: boolean;
}

interface StageProps {
  upcoming?: MusicItem[];
  playlists?: { id: string; name: string }[];
}

interface ActionsProps {
  onPickQuality?: (q: QualityTier) => void;
  onSetSleep?: (minutes: number | "after" | null) => void;
  onOpenMv?: () => void;
  onClose: () => void;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolume: (v: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onToggleQueue: () => void;
  onToggleComments: () => void;
  onToggleDesktopLyrics: () => void;
  onSwitchSource?: () => void;
  onAddToPlaylist?: (playlistId: string) => void;
  onJumpTo?: (item: MusicItem) => void;
}

export interface NowPlayingProps {
  track: TrackProps;
  lyric: LyricProps;
  photo: PhotoProps;
  ui: UiProps;
  stage: StageProps;
  actions: ActionsProps;
}

/** L2 全窗播放舞台：左封面信息 / 中大字歌词 / 右「唱片内页」；可切 L2.5 沉浸歌词 */
export function NowPlaying(props: NowPlayingProps) {
  const { track, lyric, photo, ui, stage, actions } = props;
  const {
    item,
    playing,
    currentTime,
    duration,
    volume,
    shuffle,
    repeat,
    favorite,
    sourceName,
    quality,
    switchingSource = false,
  } = track;
  const {
    loading: lyricLoading,
    error: lyricError,
    lines: lyricLines,
    trans: lyricTrans,
    offset: lyricOffset = 0,
    onAdjustOffset: onAdjustLyricOffset,
    onResetOffset: onResetLyricOffset,
    size: lyricSize = 28,
    color: lyricColor = null,
    onAppearance,
    showTrans = true,
    onToggleTrans,
    credits = [],
    sourceName: lyricSourceName = "",
    overrideActive: lyricOverrideActive = false,
    options: lyricOptions = [],
    onSwitch: onSwitchLyric,
    switching: lyricSwitching = false,
  } = lyric;
  const {
    photos = [],
    sourceName: photoSourceName = "",
    overrideActive: photoOverrideActive = false,
    loading: photoLoading = false,
    error: photoError = null,
    options: photoOptions = [],
    capable: photoCapable = false,
    switching: photoSwitching = false,
    onSwitch: onSwitchPhoto,
  } = photo;
  const {
    queueOpen,
    desktopLyricsOpen,
    commentsOpen,
    canComment,
    hasWallpaper = false,
    sleepRemainingSec = 0,
    sleepAfterCurrent = false,
  } = ui;
  const { upcoming = [], playlists = [] } = stage;
  const {
    onPickQuality,
    onSetSleep,
    onOpenMv,
    onClose,
    onToggle,
    onPrev,
    onNext,
    onSeek,
    onVolume,
    onToggleShuffle,
    onCycleRepeat,
    onToggleFavorite,
    onToggleQueue,
    onToggleComments,
    onToggleDesktopLyrics,
    onSwitchSource,
    onAddToPlaylist,
    onJumpTo,
  } = actions;

  const [immersive, setImmersive] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [headIdle, setHeadIdle] = useState(false);
  const stageRef = useRef<HTMLElement | null>(null);
  const headRef = useRef<HTMLElement | null>(null);
  useFocusTrap(stageRef, true, "root");
  const playlistRef = useRef<HTMLDivElement | null>(null);
  const sleepRef = useRef<HTMLDivElement | null>(null);
  const playlistOpenRef = useRef(playlistOpen);
  playlistOpenRef.current = playlistOpen;
  const sleepOpenRef = useRef(sleepOpen);
  sleepOpenRef.current = sleepOpen;
  useEffect(() => {
    if (!playlistOpen && !sleepOpen) return;
    const onDown = (e: globalThis.MouseEvent) => {
      const target = e.target as Node;
      if (playlistOpen && !playlistRef.current?.contains(target)) setPlaylistOpen(false);
      if (sleepOpen && !sleepRef.current?.contains(target)) setSleepOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [playlistOpen, sleepOpen]);
  useEffect(() => {
    setPlaylistOpen(false);
    setSleepOpen(false);
  }, [item?.id, immersive]);

  // 顶部工具条：无操作 3 秒后自动隐藏，鼠标 / 键盘 / 触摸操作即唤醒；悬停、键盘聚焦或弹层打开时保持显示
  useEffect(() => {
    let timer = 0;
    let keyboard = false;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const head = headRef.current;
        const stage = stageRef.current;
        const blocked = Boolean(
          head &&
            (head.matches(":hover") ||
              (keyboard && head.contains(document.activeElement)) ||
              stage?.querySelector(".stage-song-panel, .stage-quality-menu, .stage-playlist-menu, .stage-sleep-menu"))
        );
        if (blocked) schedule();
        else setHeadIdle(true);
      }, 3000);
    };
    const wake = () => {
      setHeadIdle(false);
      schedule();
    };
    const onKey = () => {
      keyboard = true;
      wake();
    };
    const onPointer = () => {
      keyboard = false;
      wake();
    };
    const pointerEvents: (keyof WindowEventMap)[] = ["pointermove", "pointerdown", "wheel", "touchstart"];
    window.addEventListener("keydown", onKey, { passive: true });
    pointerEvents.forEach((ev) => window.addEventListener(ev, onPointer, { passive: true }));
    schedule();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      pointerEvents.forEach((ev) => window.removeEventListener(ev, onPointer));
    };
  }, []);
  const transAligned = useMemo(() => alignTranslations(lyricLines, lyricTrans), [lyricLines, lyricTrans]);
  const immersiveRef = useRef(immersive);
  immersiveRef.current = immersive;
  const queueOpenRef = useRef(queueOpen);
  queueOpenRef.current = queueOpen;
  const commentsOpenRef = useRef(commentsOpen);
  commentsOpenRef.current = commentsOpen;

  const total = duration > 0 ? duration : (item?.duration ?? 0);
  const effectiveTime = currentTime - lyricOffset;

  const activeIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lyricLines.length; i += 1) {
      if (lyricLines[i].time <= effectiveTime + 0.2) idx = i;
      else break;
    }
    return idx;
  }, [lyricLines, effectiveTime]);

  const activeProgress = useMemo(() => {
    if (activeIndex < 0) return 0;
    const line = lyricLines[activeIndex];
    const next = lyricLines[activeIndex + 1]?.time ?? (total > 0 ? total : line.time + 6);
    const span = next - line.time;
    if (span <= 0) return 1;
    return Math.min(1, Math.max(0, (effectiveTime - line.time) / span));
  }, [activeIndex, lyricLines, effectiveTime, total]);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const lyricsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    scrollTargetIntoView(lyricsRef.current, activeLineRef.current, { block: "center", smooth: true });
  }, [activeIndex, immersive, lyricLines]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (playlistOpenRef.current) {
        setPlaylistOpen(false);
        return;
      }
      if (sleepOpenRef.current) {
        setSleepOpen(false);
        return;
      }
      if (immersiveRef.current) setImmersive(false);
      else if (!queueOpenRef.current && !commentsOpenRef.current) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const coverRef = useRef<HTMLDivElement | null>(null);
  const onCoverMove = (e: MouseEvent<HTMLDivElement>) => {
    const el = coverRef.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-y * 6).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(x * 6).toFixed(2)}deg`);
  };
  const onCoverLeave = () => {
    const el = coverRef.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };

  const repeatLabel = repeat === "off" ? "循环：关" : repeat === "all" ? "循环：列表" : "循环：单曲";
  const qualityLabel = item && item.platform !== "local" ? QUALITY_LABEL[quality ?? "high"] : undefined;
  const metaLine = item ? [item.album, sourceName, qualityLabel].filter(Boolean).join(" · ") : "";
  const footerSource = item && item.platform !== "local"
    ? [sourceName, QUALITY_LABEL[quality ?? "high"]].filter(Boolean).join(" · ")
    : sourceName;
  const songSettingsProps = {
    resetKey: item?.id,
    lyricOffset,
    hasLyrics: lyricLines.length > 0,
    onAdjustLyricOffset,
    onResetLyricOffset,
    lyricSize,
    lyricColor,
    onAppearance,
    showTrans,
    hasTrans: lyricTrans.length > 0,
    onToggleTrans,
    showSource: Boolean(item && item.platform !== "local"),
    sourceName,
    switchingSource,
    onSwitchSource,
    quality,
    onPickQuality,
    lyricSourceName,
    lyricOverrideActive,
    lyricOptions,
    onSwitchLyric,
    lyricSwitching,
    photoSourceName,
    photoOverrideActive,
    photoOptions,
    photoCapable,
    photoSwitching,
    onSwitchPhoto,
  };
  const creditLine = credits
    .filter((c) => c.role === "作词" || c.role === "作曲" || c.role === "编曲" || c.role === "词曲")
    .slice(0, 4)
    .map((c) => `${c.role} ${c.name}`)
    .join(" · ");

  let lyricBody;
  if (lyricLoading) {
    lyricBody = (
      <div className="stage-skeleton-list" role="status" aria-label="正在加载歌词">
        {[72, 54, 80, 62, 48].map((w, i) => (
          <span key={i} className="stage-line-skeleton" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  } else if (lyricError) {
    lyricBody = (
      <div className="stage-lyric-empty">
        <p className="stage-lyric-state">获取失败：{lyricError}</p>
        <div className="state-actions">
          {item && onSwitchLyric && <SourceSwitch options={lyricOptions} onPick={onSwitchLyric} busy={lyricSwitching} align="left" />}
          {item && onSwitchSource && (
            <button type="button" className="btn-quiet" onClick={onSwitchSource} disabled={switchingSource}>
              {switchingSource ? "正在找其他音源…" : "换个音源试试"}
            </button>
          )}
        </div>
      </div>
    );
  } else if (!lyricLines.length) {
    lyricBody = (
      <div className="stage-lyric-empty">
        <p className="stage-lyric-state">
          {item
            ? item.platform === "local"
              ? "本地文件没有可解析的歌词，先听一会儿。"
              : "这首歌没有歌词，先听一会儿。"
            : "还没有在播放的歌。"}
        </p>
        {item && item.platform !== "local" && (
          <div className="state-actions">
            {onSwitchLyric && <SourceSwitch options={lyricOptions} onPick={onSwitchLyric} busy={lyricSwitching} align="left" />}
            {onSwitchSource && (
              <button type="button" className="btn-quiet" onClick={onSwitchSource} disabled={switchingSource}>
                {switchingSource ? "正在找其他音源…" : "换个音源试试"}
              </button>
            )}
          </div>
        )}
      </div>
    );
  } else {
    lyricBody = (
      <div className="stage-lyrics" ref={lyricsRef}>
        {lyricLines.map((line, i) => {
          const current = i === activeIndex;
          const trans = transAligned[i];
          return (
            <button
              key={`${line.time}-${i}`}
              type="button"
              ref={current ? activeLineRef : undefined}
              className={`stage-line${current ? " is-current" : ""}`}
              style={current ? ({ "--p": activeProgress } as CSSProperties) : undefined}
              onClick={() => onSeek(Math.max(0, line.time + lyricOffset))}
            >
              <span className="stage-line-text">{line.text}</span>
              {showTrans && trans && <span className="stage-line-trans">{trans.text}</span>}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <section
      ref={stageRef}
      tabIndex={-1}
      className={`stage${immersive ? " is-immersive" : ""}${hasWallpaper ? " has-wallpaper" : ""}${headIdle ? " is-head-idle" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="播放舞台"
    >
      {!hasWallpaper && item?.artwork && (
        <div className="stage-wash" aria-hidden style={{ backgroundImage: `url("${coverSrc(item.artwork)}")` }} />
      )}
      <header className="stage-head" ref={headRef}>
        <span className="stage-kicker">正在播放</span>
        <div className="stage-head-actions">
          {!immersive && (
            <>
              {item && canComment && (
                <button
                  type="button"
                  className={`btn-quiet stage-imm-btn${commentsOpen ? " is-on" : ""}`}
                  onClick={onToggleComments}
                  aria-label="评论"
                  aria-pressed={commentsOpen}
                >
                  <MessageCircle size={14} strokeWidth={1.5} aria-hidden />
                  评论
                </button>
              )}
              {item && onOpenMv && (
                <button type="button" className="btn-quiet stage-imm-btn" onClick={onOpenMv} aria-label="播放 MV">
                  <Clapperboard size={14} strokeWidth={1.5} aria-hidden />
                  MV
                </button>
              )}
              <button
                type="button"
                className={`btn-quiet stage-imm-btn${desktopLyricsOpen ? " is-on" : ""}`}
                onClick={onToggleDesktopLyrics}
                aria-label="桌面歌词"
                aria-pressed={desktopLyricsOpen}
              >
                <PictureInPicture2 size={14} strokeWidth={1.5} aria-hidden />
                桌面歌词
              </button>
            </>
          )}
          {immersive && <SongSettings variant="stage" placement="down" {...songSettingsProps} />}
          {immersive ? (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setImmersive(false)}
              aria-label="退出沉浸歌词"
            >
              <Minimize2 size={16} strokeWidth={1.5} />
            </button>
          ) : (
            <button
              type="button"
              className="btn-quiet stage-imm-btn"
              onClick={() => setImmersive(true)}
              aria-label="沉浸歌词"
            >
              <Maximize2 size={14} strokeWidth={1.5} aria-hidden />
              沉浸歌词
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="收起播放舞台">
            <ChevronDown size={18} strokeWidth={1.5} />
          </button>
        </div>
      </header>

      <div className="stage-body">
        {item && (
          <section className="stage-left" aria-label="歌曲信息">
            <div
              className={`stage-cover${playing ? " is-playing" : ""}`}
              ref={coverRef}
              onMouseMove={onCoverMove}
              onMouseLeave={onCoverLeave}
            >
              {item.artwork ? (
                <img src={coverSrc(item.artwork)} alt={`${item.title} 封面`} draggable={false} />
              ) : (
                <Music2 size={56} strokeWidth={1.2} />
              )}
            </div>
            <h1 className="stage-title">{item.title}</h1>
            <p className="stage-artist">{item.artist}</p>
            {metaLine && <p className="stage-metaline">{metaLine}</p>}
            <div className="stage-actions">
              <button
                type="button"
                className={`btn-quiet stage-act${favorite ? " is-on" : ""}`}
                onClick={onToggleFavorite}
                aria-label={favorite ? "取消收藏" : "收藏"}
                aria-pressed={favorite}
              >
                <Heart size={16} strokeWidth={1.5} fill={favorite ? "currentColor" : "none"} aria-hidden />
                {favorite ? "已收藏" : "收藏"}
              </button>
              {item.platform !== "local" && onAddToPlaylist && (
                <div className="stage-playlist" ref={playlistRef}>
                  <button
                    type="button"
                    className={`btn-quiet stage-act${playlistOpen ? " is-on" : ""}`}
                    onClick={() => setPlaylistOpen((v) => !v)}
                    aria-haspopup="menu"
                    aria-expanded={playlistOpen}
                    aria-label="加入歌单"
                  >
                    <ListPlus size={16} strokeWidth={1.5} aria-hidden />
                    加入歌单
                  </button>
                  {playlistOpen && (
                    <div className="stage-quality-menu stage-playlist-menu" role="menu" aria-label="选择歌单">
                      {playlists.length > 0 ? (
                        playlists.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            role="menuitem"
                            className="stage-quality-opt"
                            onClick={() => {
                              setPlaylistOpen(false);
                              onAddToPlaylist(p.id);
                            }}
                          >
                            {p.name}
                          </button>
                        ))
                      ) : (
                        <p className="stage-menu-empty">还没有歌单</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        <section className="stage-right" aria-label="歌词">
          {creditLine && (
            <div className="stage-lyric-head">
              <p className="stage-credit-line">{creditLine}</p>
            </div>
          )}
          {lyricBody}
        </section>

        {item && (
          <StageRail
            item={item}
            sourceName={sourceName}
            qualityLabel={qualityLabel}
            credits={credits}
            upcoming={upcoming}
            shuffle={shuffle}
            onJump={onJumpTo}
            photos={photos}
            photoSourceName={photoSourceName}
            photoOverrideActive={photoOverrideActive}
            photoLoading={photoLoading}
            photoError={photoError}
            photoOptions={photoOptions}
            photoCapable={photoCapable}
          />
        )}
      </div>

      <footer className="stage-controls">
        <div className="stage-progress-row">
          <span className="stage-time num">{fmtTime(currentTime)}</span>
          <SeekBar currentTime={currentTime} duration={total} onSeek={onSeek} label="舞台播放进度" disabled={!item} />
          <span className="stage-time num">{fmtTime(total)}</span>
        </div>
        <div className="stage-ctrl-row">
          <div className="stage-ctrl-left">
            <label className="stage-volume">
              <Volume2 size={16} strokeWidth={1.5} aria-hidden />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => onVolume(Number(e.target.value))}
                aria-label="音量"
              />
            </label>
          </div>

          <div className="stage-ctrl-group">
            <button type="button" className="icon-btn" onClick={onPrev} disabled={!item} aria-label="上一首">
              <SkipBack size={18} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              className="play-btn play-btn-lg"
              onClick={onToggle}
              disabled={!item}
              aria-label={playing ? "暂停" : "播放"}
            >
              {playing ? (
                <Pause size={20} strokeWidth={1.5} fill="currentColor" />
              ) : (
                <Play size={20} strokeWidth={1.5} fill="currentColor" />
              )}
            </button>
            <button type="button" className="icon-btn" onClick={onNext} disabled={!item} aria-label="下一首">
              <SkipForward size={18} strokeWidth={1.5} />
            </button>
          </div>

          <div className="stage-ctrl-side">
            <button
              type="button"
              className={`icon-btn${shuffle ? " is-on" : ""}`}
              onClick={onToggleShuffle}
              aria-label="随机播放"
              aria-pressed={shuffle}
            >
              <Shuffle size={18} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              className={`icon-btn${repeat !== "off" ? " is-on" : ""}`}
              onClick={onCycleRepeat}
              aria-label={repeatLabel}
              aria-pressed={repeat !== "off"}
            >
              {repeat === "one" ? <Repeat1 size={18} strokeWidth={1.5} /> : <Repeat size={18} strokeWidth={1.5} />}
            </button>
            {footerSource && <span className="stage-source">{footerSource}</span>}
            {onSetSleep && (
              <div className="stage-quality stage-sleep" ref={sleepRef}>
                <button
                  type="button"
                  className={`icon-btn${sleepRemainingSec > 0 || sleepAfterCurrent ? " is-on" : ""}`}
                  onClick={() => setSleepOpen((v) => !v)}
                  aria-label={sleepAfterCurrent ? "睡眠定时：播完当前暂停" : sleepRemainingSec > 0 ? `睡眠定时：剩余 ${Math.ceil(sleepRemainingSec / 60)} 分钟` : "睡眠定时"}
                  aria-haspopup="menu"
                  aria-expanded={sleepOpen}
                  title="睡眠定时"
                >
                  <Moon size={18} strokeWidth={1.5} />
                </button>
                {sleepOpen && (
                  <div className="stage-quality-menu stage-sleep-menu" role="menu" aria-label="睡眠定时">
                    {(sleepRemainingSec > 0 || sleepAfterCurrent) && (
                      <p className="stage-sleep-state">
                        {sleepAfterCurrent
                          ? "播完当前这首后暂停"
                          : `还剩 ${Math.ceil(sleepRemainingSec / 60)} 分钟`}
                      </p>
                    )}
                    {[15, 30, 60].map((min) => (
                      <button
                        key={min}
                        type="button"
                        role="menuitem"
                        className="stage-quality-opt"
                        onClick={() => {
                          setSleepOpen(false);
                          onSetSleep(min);
                        }}
                      >
                        {min} 分钟后暂停
                      </button>
                    ))}
                    <button
                      type="button"
                      role="menuitem"
                      className="stage-quality-opt"
                      onClick={() => {
                        setSleepOpen(false);
                        onSetSleep("after");
                      }}
                    >
                      播完当前这首后暂停
                    </button>
                    {(sleepRemainingSec > 0 || sleepAfterCurrent) && (
                      <button
                        type="button"
                        role="menuitem"
                        className="stage-quality-opt"
                        onClick={() => {
                          setSleepOpen(false);
                          onSetSleep(null);
                        }}
                      >
                        关闭定时
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {!immersive && <SongSettings variant="stage" {...songSettingsProps} />}
            <button
              type="button"
              className={`icon-btn${queueOpen ? " is-on" : ""}`}
              onClick={onToggleQueue}
              aria-label="播放队列"
              aria-pressed={queueOpen}
            >
              <ListMusic size={18} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </footer>
    </section>
  );
}

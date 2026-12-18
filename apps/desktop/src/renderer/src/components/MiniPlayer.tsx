import {
  AlignLeft,
  Heart,
  ListMusic,
  Maximize2,
  MessageCircle,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import { fmtTime } from "../format";
import { coverSrc } from "../media";
import type { SourceOption } from "../capSource";
import { SeekBar } from "./SeekBar";
import { SongSettings, type QualityTier } from "./SongSettings";

interface Props {
  item: MusicItem | null;
  playing: boolean;
  currentTime: number;
  duration: number;
  favorite: boolean;
  lyricOpen: boolean;
  queueOpen: boolean;
  commentsOpen: boolean;
  canComment: boolean;
  lyricOffset?: number;
  hasLyrics?: boolean;
  onAdjustLyricOffset?: (delta: number) => void;
  onResetLyricOffset?: () => void;
  lyricSize?: number;
  lyricColor?: string | null;
  onAppearance?: (patch: { lyricSize?: number; lyricColor?: string | null }) => void;
  sourceName?: string;
  switchingSource?: boolean;
  onSwitchSource?: () => void;
  quality?: QualityTier;
  onPickQuality?: (q: QualityTier) => void;
  lyricSourceName?: string;
  lyricOverrideActive?: boolean;
  lyricOptions?: SourceOption[];
  onSwitchLyric?: (platform: string) => void;
  lyricSwitching?: boolean;
  photoSourceName?: string;
  photoOverrideActive?: boolean;
  photoOptions?: SourceOption[];
  photoCapable?: boolean;
  photoSwitching?: boolean;
  onSwitchPhoto?: (platform: string) => void;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleFavorite: () => void;
  onToggleLyric: () => void;
  onToggleComments: () => void;
  onToggleQueue: () => void;
  onOpenStage: () => void;
}

export function MiniPlayer(props: Props) {
  const {
    item,
    playing,
    currentTime,
    duration,
    favorite,
    lyricOpen,
    queueOpen,
    commentsOpen,
    canComment,
    lyricOffset = 0,
    hasLyrics = false,
    onAdjustLyricOffset,
    onResetLyricOffset,
    lyricSize = 28,
    lyricColor = null,
    onAppearance,
    sourceName = "",
    switchingSource = false,
    onSwitchSource,
    quality,
    onPickQuality,
    lyricSourceName = "",
    lyricOverrideActive = false,
    lyricOptions = [],
    onSwitchLyric,
    lyricSwitching = false,
    photoSourceName = "",
    photoOverrideActive = false,
    photoOptions = [],
    photoCapable = false,
    photoSwitching = false,
    onSwitchPhoto,
    onToggle,
    onPrev,
    onNext,
    onSeek,
    onToggleFavorite,
    onToggleLyric,
    onToggleComments,
    onToggleQueue,
    onOpenStage,
  } = props;
  const total = duration > 0 ? duration : (item?.duration ?? 0);

  return (
    <footer className="player" aria-label="播放控制">
      <SeekBar className="player-progress" currentTime={currentTime} duration={total} onSeek={onSeek} disabled={!item} />

      <div
        className="player-now"
        role="button"
        tabIndex={item ? 0 : -1}
        aria-label={item ? `打开播放舞台：${item.title}` : undefined}
        onClick={() => item && onOpenStage()}
        onKeyDown={(e) => {
          if (item && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onOpenStage();
          }
        }}
      >
        <span className="player-cover" aria-hidden>
          {item?.artwork ? <img src={coverSrc(item.artwork)} alt="" /> : <Music2 size={18} strokeWidth={1.5} />}
        </span>
        <span className="player-meta">
          <span className="player-title">{item ? item.title : "还没有在播放的歌"}</span>
          <span className="player-artist">{item ? item.artist : "搜索一首歌，点开就能听"}</span>
        </span>
      </div>

      <div className="player-controls">
        <button type="button" className="icon-btn" onClick={onPrev} disabled={!item} aria-label="上一首">
          <SkipBack size={18} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          className="play-btn"
          onClick={onToggle}
          disabled={!item}
          aria-label={playing ? "暂停" : "播放"}
        >
          {playing ? (
            <Pause size={18} strokeWidth={1.5} fill="currentColor" />
          ) : (
            <Play size={18} strokeWidth={1.5} fill="currentColor" />
          )}
        </button>
        <button type="button" className="icon-btn" onClick={onNext} disabled={!item} aria-label="下一首">
          <SkipForward size={18} strokeWidth={1.5} />
        </button>
      </div>

      <div className="player-side">
        <span className="player-time num">
          {fmtTime(currentTime)} / {fmtTime(total)}
        </span>
        <button
          type="button"
          className={`icon-btn icon-fav${favorite ? " is-on" : ""}`}
          onClick={onToggleFavorite}
          disabled={!item}
          aria-label={favorite ? "取消收藏" : "收藏"}
          aria-pressed={favorite}
        >
          <Heart size={18} strokeWidth={1.5} fill={favorite ? "currentColor" : "none"} />
        </button>
        {item && canComment && (
          <button
            type="button"
            className={`icon-btn${commentsOpen ? " is-on" : ""}`}
            onClick={onToggleComments}
            aria-label="评论"
            aria-pressed={commentsOpen}
          >
            <MessageCircle size={18} strokeWidth={1.5} />
          </button>
        )}
        <button
          type="button"
          className={`icon-btn${lyricOpen ? " is-on" : ""}`}
          onClick={onToggleLyric}
          disabled={!item}
          aria-label="歌词"
          aria-pressed={lyricOpen}
        >
          <AlignLeft size={18} strokeWidth={1.5} />
        </button>
        <SongSettings
          variant="mini"
          resetKey={item?.id}
          lyricOffset={lyricOffset}
          hasLyrics={hasLyrics}
          onAdjustLyricOffset={onAdjustLyricOffset}
          onResetLyricOffset={onResetLyricOffset}
          lyricSize={lyricSize}
          lyricColor={lyricColor}
          onAppearance={onAppearance}
          showSource={Boolean(item && item.platform !== "local")}
          sourceName={sourceName}
          switchingSource={switchingSource}
          onSwitchSource={onSwitchSource}
          quality={quality}
          onPickQuality={onPickQuality}
          lyricSourceName={lyricSourceName}
          lyricOverrideActive={lyricOverrideActive}
          lyricOptions={lyricOptions}
          onSwitchLyric={onSwitchLyric}
          lyricSwitching={lyricSwitching}
          photoSourceName={photoSourceName}
          photoOverrideActive={photoOverrideActive}
          photoOptions={photoOptions}
          photoCapable={photoCapable}
          photoSwitching={photoSwitching}
          onSwitchPhoto={onSwitchPhoto}
        />
        <button
          type="button"
          className={`icon-btn${queueOpen ? " is-on" : ""}`}
          onClick={onToggleQueue}
          disabled={!item}
          aria-label="播放队列"
          aria-pressed={queueOpen}
        >
          <ListMusic size={18} strokeWidth={1.5} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenStage} disabled={!item} aria-label="播放舞台">
          <Maximize2 size={16} strokeWidth={1.5} />
        </button>
      </div>
    </footer>
  );
}

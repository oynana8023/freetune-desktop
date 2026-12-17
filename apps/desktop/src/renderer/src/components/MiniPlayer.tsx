import { AlignLeft, Music2, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import { fmtTime } from "../format";

interface Props {
  item: MusicItem | null;
  playing: boolean;
  currentTime: number;
  duration: number;
  lyricOpen: boolean;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleLyric: () => void;
}

export function MiniPlayer(props: Props) {
  const { item, playing, currentTime, duration, lyricOpen, onToggle, onPrev, onNext, onSeek, onToggleLyric } = props;
  const total = duration > 0 ? duration : (item?.duration ?? 0);
  const ratio = total > 0 ? Math.min(1, Math.max(0, currentTime / total)) : 0;

  return (
    <footer className="player" aria-label="播放控制">
      <div
        className="player-progress"
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(currentTime)}
        tabIndex={item ? 0 : -1}
        onClick={(e) => {
          if (!item || total <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          onSeek(((e.clientX - rect.left) / rect.width) * total);
        }}
        onKeyDown={(e) => {
          if (!item || total <= 0) return;
          if (e.key === "ArrowRight") onSeek(Math.min(total, currentTime + 5));
          if (e.key === "ArrowLeft") onSeek(Math.max(0, currentTime - 5));
        }}
      >
        <div className="player-progress-fill" style={{ transform: `scaleX(${ratio})` }} />
      </div>

      <div className="player-now">
        <span className="player-cover" aria-hidden>
          {item?.artwork ? <img src={item.artwork} alt="" /> : <Music2 size={18} strokeWidth={1.5} />}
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
          className={`icon-btn${lyricOpen ? " is-on" : ""}`}
          onClick={onToggleLyric}
          disabled={!item}
          aria-label="歌词"
          aria-pressed={lyricOpen}
        >
          <AlignLeft size={18} strokeWidth={1.5} />
        </button>
      </div>
    </footer>
  );
}

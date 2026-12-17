import { Heart, Music2, Play } from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import { fmtTime } from "../format";

interface Props {
  item: MusicItem;
  index?: number;
  active?: boolean;
  favorite?: boolean;
  /** 歌词搜索结果里的命中行 */
  matchText?: string;
  /** 提供时行尾显示 MV 徽标 */
  onOpenMv?: () => void;
  onPlay: () => void;
  onToggleFavorite?: () => void;
}

export function SongRow({
  item,
  index,
  active = false,
  favorite = false,
  matchText,
  onOpenMv,
  onPlay,
  onToggleFavorite,
}: Props) {
  return (
    <div
      className={`song-row${active ? " is-active" : ""}`}
      role="button"
      tabIndex={0}
      aria-current={active ? "true" : undefined}
      aria-label={`播放 ${item.title} - ${item.artist}`}
      onClick={onPlay}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPlay();
        }
      }}
    >
      {typeof index === "number" && (
        <span className="song-index num" aria-hidden>
          <span className="song-index-num">{active ? <Play size={12} strokeWidth={1.5} fill="currentColor" /> : index + 1}</span>
          <Play className="song-hover-play" size={12} strokeWidth={1.5} fill="currentColor" />
        </span>
      )}
      <span className="song-cover" aria-hidden>
        {item.artwork ? <img src={item.artwork} alt="" loading="lazy" /> : <Music2 size={16} strokeWidth={1.5} />}
      </span>
      <span className="song-main">
        <span className="song-title">{item.title}</span>
        <span className="song-artist">{item.artist}</span>
      </span>
      {matchText ? (
        <span className="song-match" title={matchText}>
          {matchText}
        </span>
      ) : (
        <span className="song-album">{item.album ?? ""}</span>
      )}
      <span className="song-fav">
        {onToggleFavorite && (
          <button
            type="button"
            className={`icon-btn icon-fav song-fav-btn${favorite ? " is-on" : ""}`}
            aria-label={favorite ? `取消收藏 ${item.title}` : `收藏 ${item.title}`}
            aria-pressed={favorite}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite();
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Heart size={15} strokeWidth={1.5} fill={favorite ? "currentColor" : "none"} />
          </button>
        )}
      </span>
      <span className="song-mv">
        {onOpenMv && (
          <button
            type="button"
            className="song-mv-btn"
            aria-label={`播放 ${item.title} 的 MV`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenMv();
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            MV
          </button>
        )}
      </span>
      <span className="song-dur num">{fmtTime(item.duration)}</span>
    </div>
  );
}

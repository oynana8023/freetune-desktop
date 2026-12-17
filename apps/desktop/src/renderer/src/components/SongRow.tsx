import { Music2, Play } from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import { fmtTime } from "../format";

interface Props {
  item: MusicItem;
  index?: number;
  active?: boolean;
  onPlay: () => void;
}

export function SongRow({ item, index, active = false, onPlay }: Props) {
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
      <span className="song-album">{item.album ?? ""}</span>
      <span className="song-dur num">{fmtTime(item.duration)}</span>
    </div>
  );
}

import { Heart, MoreHorizontal, Music2, Play } from "lucide-react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { MusicItem } from "../../../shared/types";
import { fmtTime } from "../format";
import { coverSrc } from "../media";
import { useSongMenu, type SongMenuExtra } from "./SongMenu";

interface Props {
  item: MusicItem;
  index?: number;
  active?: boolean;
  favorite?: boolean;
  /** 歌词搜索结果里的命中行 */
  matchText?: string;
  /** 聚合搜索结果里的来源短标签（如 网易云 / QQ） */
  sourceTag?: string;
  /** 提供时行尾显示 MV 徽标 */
  onOpenMv?: () => void;
  onPlay: () => void;
  onToggleFavorite?: () => void;
  /** 右键 /「…」菜单里追加的操作（如 从歌单移除） */
  menuExtras?: SongMenuExtra[];
}

export function SongRow({
  item,
  index,
  active = false,
  favorite = false,
  matchText,
  sourceTag,
  onOpenMv,
  onPlay,
  onToggleFavorite,
  menuExtras,
}: Props) {
  const menu = useSongMenu();

  const onContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!menu) return;
    e.preventDefault();
    menu.open(item, e.clientX, e.clientY, menuExtras);
  };

  return (
    <div
      className={`song-row${active ? " is-active" : ""}`}
      role="button"
      tabIndex={0}
      aria-current={active ? "true" : undefined}
      aria-label={`播放 ${item.title} - ${item.artist}`}
      onClick={onPlay}
      onContextMenu={onContextMenu}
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
        {item.artwork ? <img src={coverSrc(item.artwork)} alt="" loading="lazy" /> : <Music2 size={16} strokeWidth={1.5} />}
      </span>
      <span className="song-main">
        <span className="song-title-line">
          <span className="song-title">{item.title}</span>
          {item.payType === 1 && (
            <span className="song-tag is-paid" title="会员或付费曲目，当前音源可能无法免费播放">
              VIP
            </span>
          )}
          {sourceTag && <span className="song-tag">{sourceTag}</span>}
        </span>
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
      <span className="song-more">
        {menu && (
          <button
            type="button"
            className="icon-btn song-more-btn"
            aria-label={`更多操作 ${item.title}`}
            aria-haspopup="menu"
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              menu.open(item, Math.max(8, r.right - 184), r.bottom + 4, menuExtras);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <MoreHorizontal size={16} strokeWidth={1.5} />
          </button>
        )}
      </span>
      <span className="song-dur num">{fmtTime(item.duration)}</span>
    </div>
  );
}

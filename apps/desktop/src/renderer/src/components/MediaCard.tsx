import { Disc3, ListMusic, Play, Trophy, User } from "lucide-react";
import { artworkOf, authorOf, titleOf, worksText } from "../normalize";
import { coverSrc } from "../media";

export type CardKind = "album" | "sheet" | "rank" | "artist" | "mv";

interface Props {
  kind: CardKind;
  item: Record<string, unknown>;
  onOpen: () => void;
}

/** 专辑 / 歌单 / 榜单 / 歌手 / MV 的封面卡片（按钮语义，整卡可点） */
export function MediaCard({ kind, item, onOpen }: Props) {
  const cover = artworkOf(item);
  const title = titleOf(item);
  const author = authorOf(item);
  const works = worksText(item);
  const meta =
    kind === "rank"
      ? author || works
      : kind === "mv"
        ? [author, typeof item.duration === "number" && item.duration > 0 ? formatDur(item.duration) : ""]
            .filter(Boolean)
            .join(" · ")
        : kind === "artist"
          ? works || (author && author !== title ? author : "")
          : [author, works].filter(Boolean).join(" · ");
  const Fallback = kind === "album" ? Disc3 : kind === "sheet" ? ListMusic : kind === "rank" ? Trophy : kind === "mv" ? Play : User;

  return (
    <button
      type="button"
      className={`media-card is-${kind}`}
      onClick={onOpen}
      aria-label={`${cardKindLabel(kind)} ${title}`}
    >
      <span className="media-card-cover">
        {cover ? <img src={coverSrc(cover)} alt="" loading="lazy" /> : <Fallback size={22} strokeWidth={1.5} aria-hidden />}
        {kind === "mv" && (
          <span className="media-card-play" aria-hidden>
            <Play size={16} strokeWidth={1.5} fill="currentColor" />
          </span>
        )}
        {kind === "mv" && typeof item.duration === "number" && item.duration > 0 && (
          <span className="media-card-dur num">{formatDur(item.duration)}</span>
        )}
      </span>
      <span className="media-card-title">{title}</span>
      {meta && <span className="media-card-meta">{meta}</span>}
    </button>
  );
}

function cardKindLabel(kind: CardKind): string {
  switch (kind) {
    case "album":
      return "专辑";
    case "sheet":
      return "歌单";
    case "rank":
      return "榜单";
    case "artist":
      return "歌手";
    default:
      return "MV";
  }
}

function formatDur(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

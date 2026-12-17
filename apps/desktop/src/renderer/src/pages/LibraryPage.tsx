import { useState } from "react";
import type { MusicItem } from "../../../shared/types";
import { SongRow } from "../components/SongRow";
import { ReportPanel } from "../components/ReportPanel";

interface Props {
  favorites: MusicItem[];
  history: MusicItem[];
  activeItemId?: string;
  favoriteKeys: Set<string>;
  onPlay: (item: MusicItem, list: MusicItem[]) => void;
  onToggleFavorite: (item: MusicItem) => void;
  onOpenMv?: (item: MusicItem) => void;
  onClearHistory: () => void;
}

type Tab = "fav" | "history" | "report";

export function LibraryPage({
  favorites,
  history,
  activeItemId,
  favoriteKeys,
  onPlay,
  onToggleFavorite,
  onOpenMv,
  onClearHistory,
}: Props) {
  const [tab, setTab] = useState<Tab>("fav");
  const list = tab === "fav" ? favorites : history;

  return (
    <div className="page library-page">
      <header className="lib-head">
        <h1 className="lib-title">音乐库</h1>
        <div className="lib-tabs" role="tablist" aria-label="音乐库分类">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "fav"}
            className={`lib-tab${tab === "fav" ? " is-active" : ""}`}
            onClick={() => setTab("fav")}
          >
            收藏 <span className="num">{favorites.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            className={`lib-tab${tab === "history" ? " is-active" : ""}`}
            onClick={() => setTab("history")}
          >
            最近播放 <span className="num">{history.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "report"}
            className={`lib-tab${tab === "report" ? " is-active" : ""}`}
            onClick={() => setTab("report")}
          >
            听歌报告
          </button>
        </div>
        {tab === "history" && history.length > 0 && (
          <button type="button" className="btn-quiet lib-clear" onClick={onClearHistory}>
            清空记录
          </button>
        )}
      </header>

      {tab === "report" ? (
        <ReportPanel />
      ) : list.length === 0 ? (
        <div className="search-state">
          <p>
            {tab === "fav"
              ? "还没有收藏的歌。播放条、舞台或歌曲行上的小心心，点一下就会出现在这里。"
              : "最近还没有听歌记录。去搜一首，点开就能听。"}
          </p>
        </div>
      ) : (
        <div className="song-list">
          {list.map((item, i) => (
            <SongRow
              key={`${item.platform}-${item.id}-${i}`}
              item={item}
              index={i}
              active={item.id === activeItemId}
              favorite={favoriteKeys.has(`${item.platform}:${item.id}`)}
              onPlay={() => onPlay(item, list)}
              onToggleFavorite={() => onToggleFavorite(item)}
              onOpenMv={onOpenMv ? () => onOpenMv(item) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

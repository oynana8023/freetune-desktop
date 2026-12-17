import { Music2 } from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import type { LyricCredit } from "../lrc";
import { coverSrc } from "../media";

interface Props {
  item: MusicItem;
  sourceName: string;
  qualityLabel?: string;
  credits: LyricCredit[];
  upcoming: MusicItem[];
  shuffle: boolean;
  onJump?: (item: MusicItem) => void;
}

/** 舞台右栏「唱片内页」：歌手/专辑、演职员、来源·音质、接下来播放；各块有数据才显示 */
export function StageRail({ item, sourceName, qualityLabel, credits, upcoming, shuffle, onJump }: Props) {
  const sub = [sourceName, qualityLabel].filter(Boolean).join(" · ");

  return (
    <aside className="stage-rail" aria-label="唱片内页">
      <section className="rail-block rail-card" aria-label="歌手与专辑">
        <span className="rail-cover" aria-hidden>
          {item.artwork ? <img src={coverSrc(item.artwork)} alt="" draggable={false} /> : <Music2 size={22} strokeWidth={1.5} />}
        </span>
        <div className="rail-card-meta">
          <p className="rail-artist">{item.artist || "未知歌手"}</p>
          {item.album && <p className="rail-album">{item.album}</p>}
          {sub && <p className="rail-sub">{sub}</p>}
        </div>
      </section>

      {credits.length > 0 && (
        <section className="rail-block" aria-label="演职员">
          <h2 className="rail-heading">演职员</h2>
          <dl className="rail-credits">
            {credits.map((c) => (
              <div className="rail-credit" key={c.role}>
                <dt>{c.role}</dt>
                <dd>{c.name}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="rail-block rail-upnext" aria-label="接下来播放">
        <h2 className="rail-heading">接下来播放</h2>
        {shuffle ? (
          <p className="rail-note">随机播放中</p>
        ) : upcoming.length > 0 ? (
          <ul className="rail-next-list">
            {upcoming.map((it) => (
              <li key={it.id}>
                <button type="button" className="rail-next" onClick={() => onJump?.(it)} title={`播放 ${it.title}`}>
                  <span className="rail-next-cover" aria-hidden>
                    {it.artwork ? <img src={coverSrc(it.artwork)} alt="" draggable={false} /> : <Music2 size={14} strokeWidth={1.5} />}
                  </span>
                  <span className="rail-next-meta">
                    <span className="rail-next-title">{it.title}</span>
                    <span className="rail-next-artist">{it.artist}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rail-note">队列里没有更多了</p>
        )}
      </section>
    </aside>
  );
}

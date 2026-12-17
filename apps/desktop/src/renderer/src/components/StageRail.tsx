import { Camera, Music2 } from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import type { LyricCredit } from "../lrc";
import { coverSrc } from "../media";
import type { SourceOption } from "../capSource";
import { SourceSwitch } from "./SourceSwitch";

interface Props {
  item: MusicItem;
  sourceName: string;
  qualityLabel?: string;
  credits: LyricCredit[];
  upcoming: MusicItem[];
  shuffle: boolean;
  onJump?: (item: MusicItem) => void;
  photos?: { url: string; label: string }[];
  photoSourceName?: string;
  photoOverrideActive?: boolean;
  photoLoading?: boolean;
  photoError?: string | null;
  photoOptions?: SourceOption[];
  photoCapable?: boolean;
  photoSwitching?: boolean;
  onSwitchPhoto?: (platform: string) => void;
}

/** 舞台右栏「唱片内页」：歌手/专辑、歌手写真、演职员、来源·音质、接下来播放；各块有数据才显示 */
export function StageRail({
  item,
  sourceName,
  qualityLabel,
  credits,
  upcoming,
  shuffle,
  onJump,
  photos = [],
  photoSourceName = "",
  photoOverrideActive = false,
  photoLoading = false,
  photoError = null,
  photoOptions = [],
  photoCapable = false,
  photoSwitching = false,
  onSwitchPhoto,
}: Props) {
  const sub = [sourceName, qualityLabel].filter(Boolean).join(" · ");
  const showPhotoBlock = Boolean(item.platform !== "local" && (photoCapable || (photoOptions?.length ?? 0) > 0));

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

      {showPhotoBlock && (
        <section className="rail-block rail-photos" aria-label="歌手写真">
          <div className="rail-head-row">
            <h2 className="rail-heading">歌手写真</h2>
            {photoOverrideActive && photoSourceName && <span className="cap-source-tag">来自 {photoSourceName} 源</span>}
            {onSwitchPhoto && (
              <SourceSwitch options={photoOptions} onPick={onSwitchPhoto} busy={photoSwitching} label="换源" />
            )}
          </div>
          {photoLoading ? (
            <p className="rail-note" role="status">
              正在取写真…
            </p>
          ) : photoError ? (
            <div className="rail-photo-state" role="alert">
              <p>获取失败：{photoError}</p>
            </div>
          ) : photos.length > 0 ? (
            <ul className="rail-photo-grid">
              {photos.slice(0, 4).map((ph, i) => (
                <li key={`${ph.url}-${i}`} className="rail-photo">
                  <img src={ph.url} alt={ph.label} loading="lazy" draggable={false} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="rail-note">
              <Camera size={13} strokeWidth={1.5} aria-hidden /> 暂无写真
            </p>
          )}
        </section>
      )}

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

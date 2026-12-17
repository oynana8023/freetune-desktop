import { useEffect, useRef } from "react";
import { Music2, Play, X } from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import { fmtTime } from "../format";
import { coverSrc } from "../media";

interface Props {
  open: boolean;
  elevated?: boolean;
  items: MusicItem[];
  currentIndex: number;
  onClose: () => void;
  onJump: (index: number) => void;
}

/** L3 侧抽屉：播放队列 */
export function QueueDrawer({ open, elevated = false, items, currentIndex, onClose, onJump }: Props) {
  const currentRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) currentRef.current?.scrollIntoView({ block: "center" });
  }, [open, currentIndex]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <aside
      className={`drawer drawer-queue${elevated ? " is-elevated" : ""}${open ? " is-open" : ""}`}
      aria-label="播放队列"
    >
      <header className="drawer-head">
        <span className="drawer-title">
          播放队列{items.length > 0 ? ` · ${items.length} 首` : ""}
        </span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭播放队列">
          <X size={16} strokeWidth={1.5} />
        </button>
      </header>
      <div className="drawer-body">
        {items.length === 0 ? (
          <p className="drawer-state">队列是空的。搜到喜欢的歌点开，这里就会出现接下来要听的。</p>
        ) : (
          <div className="queue-list">
            {items.map((item, i) => {
              const current = i === currentIndex;
              return (
                <button
                  key={`${item.platform}-${item.id}-${i}`}
                  type="button"
                  ref={current ? currentRef : undefined}
                  className={`queue-item${current ? " is-current" : ""}`}
                  aria-current={current ? "true" : undefined}
                  aria-label={`播放第 ${i + 1} 首 ${item.title} - ${item.artist}`}
                  onClick={() => onJump(i)}
                >
                  <span className="queue-index num" aria-hidden>
                    {current ? <Play size={12} strokeWidth={1.5} fill="currentColor" /> : i + 1}
                  </span>
                  <span className="queue-cover" aria-hidden>
                    {item.artwork ? <img src={coverSrc(item.artwork)} alt="" loading="lazy" /> : <Music2 size={14} strokeWidth={1.5} />}
                  </span>
                  <span className="queue-main">
                    <span className="queue-title">{item.title}</span>
                    <span className="queue-artist">{item.artist}</span>
                  </span>
                  <span className="queue-dur num">{fmtTime(item.duration)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}

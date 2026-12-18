import { useEffect, useRef, useState, type DragEvent } from "react";
import { GripVertical, ListPlus, Music2, Play, Trash2, X } from "lucide-react";
import type { MusicItem } from "../../../shared/types";
import { fmtTime } from "../format";
import { coverSrc } from "../media";
import { scrollTargetIntoView } from "../scroll";
import { useFocusTrap } from "../useFocusTrap";

interface Props {
  open: boolean;
  elevated?: boolean;
  items: MusicItem[];
  currentIndex: number;
  onClose: () => void;
  onJump: (index: number) => void;
  onRemove?: (index: number) => void;
  onMove?: (from: number, to: number) => void;
  onPlayNext?: (index: number) => void;
}

/** L3 侧抽屉：播放队列（支持拖拽排序、下一首播放、移出队列） */
export function QueueDrawer({ open, elevated = false, items, currentIndex, onClose, onJump, onRemove, onMove, onPlayNext }: Props) {
  const currentRef = useRef<HTMLButtonElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  useFocusTrap(rootRef, open, "root");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  useEffect(() => {
    if (open) scrollTargetIntoView(bodyRef.current, currentRef.current, { block: "center" });
  }, [open, currentIndex]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setDragIndex(null);
      setOverIndex(null);
    }
  }, [open]);

  const handleDragStart = (e: DragEvent<HTMLDivElement>, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/plain", String(index));
    } catch {
      // 某些环境不支持 setData，使用本地 dragIndex
    }
  };
  const handleDragOver = (e: DragEvent<HTMLDivElement>, index: number) => {
    if (!onMove) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragIndex !== null && dragIndex !== index) setOverIndex(index);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>, index: number) => {
    if (!onMove) return;
    e.preventDefault();
    let from = dragIndex;
    if (from === null) {
      const raw = Number(e.dataTransfer.getData("text/plain"));
      if (Number.isInteger(raw)) from = raw;
    }
    if (from !== null && from !== index) onMove(from, index);
    setDragIndex(null);
    setOverIndex(null);
  };
  const handleDragEnd = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  return (
    <aside
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      className={`drawer drawer-queue${elevated ? " is-elevated" : ""}${open ? " is-open" : ""}`}
      aria-label="播放队列"
      aria-hidden={!open}
    >
      <header className="drawer-head">
        <span className="drawer-title">
          播放队列{items.length > 0 ? ` · ${items.length} 首` : ""}
        </span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭播放队列">
          <X size={16} strokeWidth={1.5} />
        </button>
      </header>
      <div className="drawer-body" ref={bodyRef}>
        {items.length === 0 ? (
          <p className="drawer-state">队列是空的。搜到喜欢的歌点开，这里就会出现接下来要听的。</p>
        ) : (
          <div className="queue-list">
            {items.map((item, i) => {
              const current = i === currentIndex;
              const dragging = dragIndex === i;
              const dragOver = overIndex === i && dragIndex !== i;
              return (
                <div
                  key={`${item.platform}-${item.id}-${i}`}
                  className={`queue-row${dragging ? " is-dragging" : ""}${dragOver ? " is-drag-over" : ""}${current ? " is-current" : ""}`}
                  draggable={Boolean(onMove)}
                  onDragStart={(e) => handleDragStart(e, i)}
                  onDragOver={(e) => handleDragOver(e, i)}
                  onDrop={(e) => handleDrop(e, i)}
                  onDragEnd={handleDragEnd}
                >
                  {onMove && (
                    <span className="queue-drag" aria-hidden title="拖拽调整顺序">
                      <GripVertical size={13} strokeWidth={1.5} />
                    </span>
                  )}
                  <button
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
                  {(onPlayNext || onRemove) && (
                    <span className="queue-actions">
                      {onPlayNext && (
                        <button
                          type="button"
                          className="icon-btn queue-act"
                          onClick={() => onPlayNext(i)}
                          disabled={current || currentIndex < 0}
                          aria-label={`将 ${item.title} 设为下一首播放`}
                          title="下一首播放"
                        >
                          <ListPlus size={14} strokeWidth={1.5} />
                        </button>
                      )}
                      {onRemove && (
                        <button
                          type="button"
                          className="icon-btn queue-act is-danger"
                          onClick={() => onRemove(i)}
                          aria-label={`移除 ${item.title}`}
                          title="移出队列"
                        >
                          <Trash2 size={14} strokeWidth={1.5} />
                        </button>
                      )}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { LyricLine } from "../lrc";

interface Props {
  open: boolean;
  title: string;
  loading: boolean;
  error: string | null;
  lines: LyricLine[];
  trans?: (LyricLine | null)[];
  offset?: number;
  onAdjustOffset?: (delta: number) => void;
  onResetOffset?: () => void;
  currentTime: number;
  switchingSource?: boolean;
  onSwitchSource?: () => void;
  onClose: () => void;
  onSeek: (sec: number) => void;
}

/** L3 侧抽屉：同步歌词（译文 + 偏移调节） */
export function LyricDrawer({
  open,
  title,
  loading,
  error,
  lines,
  trans,
  offset = 0,
  onAdjustOffset,
  onResetOffset,
  currentTime,
  switchingSource,
  onSwitchSource,
  onClose,
  onSeek,
}: Props) {
  const effectiveTime = currentTime - offset;
  const activeIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].time <= effectiveTime + 0.2) idx = i;
      else break;
    }
    return idx;
  }, [lines, effectiveTime]);

  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (open) activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeIndex, open, lines]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  let body: ReactNode;
  if (loading) {
    body = <p className="drawer-state">正在加载歌词…</p>;
  } else if (error) {
    body = (
      <div className="drawer-state">
        <p className="stage-lyric-state">{error}</p>
        {onSwitchSource && (
          <button type="button" className="btn-quiet" onClick={onSwitchSource} disabled={switchingSource}>
            {switchingSource ? "正在找其他音源…" : "换个源试试"}
          </button>
        )}
      </div>
    );
  } else if (!lines.length) {
    body = (
      <div className="drawer-state">
        <p className="stage-lyric-state">这首歌没有歌词</p>
        {onSwitchSource && (
          <button type="button" className="btn-quiet" onClick={onSwitchSource} disabled={switchingSource}>
            {switchingSource ? "正在找其他音源…" : "换个源试试"}
          </button>
        )}
      </div>
    );
  } else {
    body = (
      <div className="lyric-list">
        {lines.map((line, i) => {
          const tr = trans?.[i]?.text;
          return (
            <button
              key={`${line.time}-${i}`}
              type="button"
              ref={i === activeIndex ? activeRef : undefined}
              className={`lyric-line${i === activeIndex ? " is-current" : ""}${tr ? " has-trans" : ""}`}
              onClick={() => onSeek(Math.max(0, line.time + offset))}
            >
              <span className="lyric-line-text">{line.text}</span>
              {tr && <span className="lyric-line-trans">{tr}</span>}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <aside className={`drawer${open ? " is-open" : ""}`} aria-label="歌词">
      <header className="drawer-head">
        <span className="drawer-title">{title || "歌词"}</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭歌词">
          <X size={16} strokeWidth={1.5} />
        </button>
      </header>
      {!loading && !error && lines.length > 0 && onAdjustOffset && (
        <div className="drawer-offset" role="group" aria-label="歌词偏移">
          <button
            type="button"
            className="btn-quiet drawer-offset-btn"
            onClick={() => onAdjustOffset(-0.5)}
            aria-label="歌词提前 0.5 秒"
            title="歌词提前 0.5 秒"
          >
            -0.5s
          </button>
          <button
            type="button"
            className={`btn-quiet drawer-offset-val num${offset !== 0 ? " is-on" : ""}`}
            onClick={() => onResetOffset?.()}
            aria-label={`歌词偏移 ${offset.toFixed(1)} 秒，点击归零`}
            title="点击归零"
          >
            歌词偏移 {offset > 0 ? `+${offset.toFixed(1)}` : offset.toFixed(1)}s
          </button>
          <button
            type="button"
            className="btn-quiet drawer-offset-btn"
            onClick={() => onAdjustOffset(0.5)}
            aria-label="歌词延后 0.5 秒"
            title="歌词延后 0.5 秒"
          >
            +0.5s
          </button>
        </div>
      )}
      <div className="drawer-body">{body}</div>
    </aside>
  );
}

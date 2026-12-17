import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { fmtTime } from "../format";

interface Props {
  currentTime: number;
  duration: number;
  onSeek: (sec: number) => void;
  className?: string;
  label?: string;
  disabled?: boolean;
}

export function SeekBar({ currentTime, duration, onSeek, className = "", label = "播放进度", disabled = false }: Props) {
  const total = duration;
  const ratio = total > 0 ? Math.min(1, Math.max(0, currentTime / total)) : 0;
  const ref = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [hover, setHover] = useState<{ ratio: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const ratioAt = (clientX: number): number => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };
  const seekTo = (r: number) => {
    if (disabled || total <= 0) return;
    onSeek(r * total);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || total <= 0 || e.button !== 0) return;
    draggingRef.current = true;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 个别环境不支持指针捕获
    }
    const r = ratioAt(e.clientX);
    setHover({ ratio: r });
    seekTo(r);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || total <= 0) return;
    const r = ratioAt(e.clientX);
    setHover({ ratio: r });
    if (draggingRef.current) seekTo(r);
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
  };

  return (
    <div
      ref={ref}
      className={`seek ${className}${dragging ? " is-drag" : ""}`.trim()}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(currentTime)}
      tabIndex={disabled ? -1 : 0}
      onClick={(e) => seekTo(ratioAt(e.clientX))}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={() => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        setDragging(false);
      }}
      onPointerLeave={() => {
        if (!draggingRef.current) setHover(null);
      }}
      onKeyDown={(e) => {
        if (disabled || total <= 0) return;
        if (e.key === "ArrowRight") onSeek(Math.min(total, currentTime + 5));
        if (e.key === "ArrowLeft") onSeek(Math.max(0, currentTime - 5));
      }}
    >
      <div className="seek-track">
        <div className="seek-fill" style={{ transform: `scaleX(${ratio})` }} />
      </div>
      <span className="seek-thumb" style={{ left: `${ratio * 100}%` }} aria-hidden />
      {hover && total > 0 && !disabled && (
        <span className="seek-bubble num" style={{ left: `${hover.ratio * 100}%` }} aria-hidden>
          {fmtTime(hover.ratio * total)}
        </span>
      )}
    </div>
  );
}

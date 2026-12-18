import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { LyricColorPicker, LYRIC_COLOR_PRESETS } from "./LyricColorPicker";

interface Props {
  variant?: "stage" | "mini";
  resetKey?: string;
  lyricOffset: number;
  hasLyrics?: boolean;
  onAdjustLyricOffset?: (delta: number) => void;
  onResetLyricOffset?: () => void;
  lyricSize?: number;
  lyricColor?: string | null;
  onAppearance?: (patch: { lyricSize?: number; lyricColor?: string | null }) => void;
  showTrans?: boolean;
  hasTrans?: boolean;
  onToggleTrans?: () => void;
}

const MIN_SIZE = 24;
const MAX_SIZE = 44;

function offsetText(offset: number): string {
  return `${offset > 0 ? "+" : ""}${offset.toFixed(1)}s`;
}

export function SongSettings({
  variant = "stage",
  resetKey,
  lyricOffset,
  hasLyrics = false,
  onAdjustLyricOffset,
  onResetLyricOffset,
  lyricSize = 28,
  lyricColor = null,
  onAppearance,
  showTrans = true,
  hasTrans = false,
  onToggleTrans,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    setOpen(false);
  }, [resetKey]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: globalThis.MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !openRef.current) return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const canAdjust = Boolean(onAdjustLyricOffset) && hasLyrics;
  const colorLabel = LYRIC_COLOR_PRESETS.find((p) => p.value === lyricColor)?.label ?? "自定";

  return (
    <div className={`stage-song${variant === "mini" ? " is-mini" : ""}`} ref={rootRef}>
      <button
        type="button"
        className={
          variant === "stage"
            ? `btn-quiet stage-quality-btn stage-song-btn${open ? " is-open" : ""}`
            : `icon-btn${open ? " is-on" : ""}`
        }
        onClick={() => setOpen((v) => !v)}
        aria-label="歌曲设置"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={variant === "mini" ? open : undefined}
        title="歌曲设置"
      >
        <SlidersHorizontal size={variant === "stage" ? 14 : 18} strokeWidth={1.5} aria-hidden />
        {variant === "stage" && "歌曲设置"}
      </button>
      {open && (
        <div className="stage-song-panel" role="dialog" aria-label="歌曲设置">
          <div className="stage-song-block">
            <div className="stage-song-row">
              <span className="stage-song-label">歌词偏移</span>
              <span className={`stage-song-val num${lyricOffset !== 0 ? " is-on" : ""}`}>{offsetText(lyricOffset)}</span>
            </div>
            <div className="stage-song-offset" role="group" aria-label="歌词偏移">
              <button
                type="button"
                className="btn-quiet stage-song-step"
                onClick={() => onAdjustLyricOffset?.(-0.5)}
                disabled={!canAdjust}
                aria-label="歌词提前 0.5 秒"
                title="歌词提前 0.5 秒"
              >
                -0.5s
              </button>
              <button
                type="button"
                className="btn-quiet stage-song-step stage-song-step-val num"
                onClick={() => onResetLyricOffset?.()}
                disabled={!canAdjust || lyricOffset === 0}
                aria-label={`歌词偏移 ${lyricOffset.toFixed(1)} 秒，点击归零`}
                title="点击归零"
              >
                {offsetText(lyricOffset)}
              </button>
              <button
                type="button"
                className="btn-quiet stage-song-step"
                onClick={() => onAdjustLyricOffset?.(0.5)}
                disabled={!canAdjust}
                aria-label="歌词延后 0.5 秒"
                title="歌词延后 0.5 秒"
              >
                +0.5s
              </button>
            </div>
          </div>

          {onAppearance && (
            <>
              <div className="stage-song-block">
                <div className="stage-song-row">
                  <span className="stage-song-label">歌词字号</span>
                  <span className="stage-song-val num">{lyricSize}px</span>
                </div>
                <input
                  type="range"
                  className="stage-song-range"
                  min={MIN_SIZE}
                  max={MAX_SIZE}
                  step={1}
                  value={lyricSize}
                  onChange={(e) => onAppearance({ lyricSize: Number(e.target.value) })}
                  aria-label="歌词字号"
                />
              </div>
              <div className="stage-song-block">
                <div className="stage-song-row">
                  <span className="stage-song-label">歌词颜色</span>
                  <span className="stage-song-val">{colorLabel}</span>
                </div>
                <LyricColorPicker value={lyricColor} onChange={(v) => onAppearance({ lyricColor: v })} />
              </div>
            </>
          )}

          {hasTrans && onToggleTrans && (
            <div className="stage-song-row stage-song-toggle">
              <span className="stage-song-label">显示译文</span>
              <button
                type="button"
                role="switch"
                aria-checked={showTrans}
                aria-label="显示译文"
                className={`switch${showTrans ? " is-on" : ""}`}
                onClick={onToggleTrans}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import type { SourceOption } from "../capSource";
import { LyricColorPicker, LYRIC_COLOR_PRESETS } from "./LyricColorPicker";
import { useFocusTrap } from "../useFocusTrap";

export type QualityTier = "standard" | "high" | "super";

export const QUALITY_LABEL: Record<QualityTier, string> = {
  standard: "标准",
  high: "较高",
  super: "无损",
};
export const QUALITY_OPTIONS: QualityTier[] = ["standard", "high", "super"];

interface Props {
  variant?: "stage" | "mini";
  placement?: "up" | "down";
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
  showSource?: boolean;
  sourceName?: string;
  switchingSource?: boolean;
  onSwitchSource?: () => void;
  quality?: QualityTier;
  onPickQuality?: (q: QualityTier) => void;
  lyricSourceName?: string;
  lyricOverrideActive?: boolean;
  lyricOptions?: SourceOption[];
  onSwitchLyric?: (platform: string) => void;
  lyricSwitching?: boolean;
  photoSourceName?: string;
  photoOverrideActive?: boolean;
  photoOptions?: SourceOption[];
  photoCapable?: boolean;
  photoSwitching?: boolean;
  onSwitchPhoto?: (platform: string) => void;
}

const MIN_SIZE = 24;
const MAX_SIZE = 44;

function offsetText(offset: number): string {
  return `${offset > 0 ? "+" : ""}${offset.toFixed(1)}s`;
}

export function SongSettings({
  variant = "stage",
  placement = "up",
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
  showSource = false,
  sourceName = "",
  switchingSource = false,
  onSwitchSource,
  quality,
  onPickQuality,
  lyricSourceName = "",
  lyricOverrideActive = false,
  lyricOptions = [],
  onSwitchLyric,
  lyricSwitching = false,
  photoSourceName = "",
  photoOverrideActive = false,
  photoOptions = [],
  photoCapable = false,
  photoSwitching = false,
  onSwitchPhoto,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(panelRef, open);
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
  const activeQuality = quality ?? "high";
  const showSongSource = showSource && Boolean(sourceName || onSwitchSource || onPickQuality);
  const showLyricSource = showSource && Boolean(lyricOverrideActive || lyricOptions.length > 0);
  const showPhotoSource = showSource && Boolean(photoOverrideActive || photoCapable || photoOptions.length > 0);

  return (
    <div
      className={`stage-song${variant === "mini" ? " is-mini" : ""}${placement === "down" ? " is-down" : ""}`}
      ref={rootRef}
    >
      <button
        type="button"
        className={
          variant === "stage"
            ? `btn-quiet stage-song-btn${open ? " is-open" : ""}`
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
        <div className="stage-song-panel" role="dialog" aria-label="歌曲设置" ref={panelRef} tabIndex={-1}>
          {showSongSource && (
            <div className="stage-song-block stage-song-source">
              <div className="stage-song-row">
                <span className="stage-song-label">歌曲源</span>
                <span className="stage-song-inline">
                  {sourceName && <span className="stage-song-val">{sourceName}</span>}
                  {onSwitchSource && (
                    <button
                      type="button"
                      className="btn-quiet stage-song-switch-btn"
                      onClick={onSwitchSource}
                      disabled={switchingSource}
                    >
                      {switchingSource ? "换源中…" : "换源"}
                    </button>
                  )}
                </span>
              </div>
              {onPickQuality && (
                <div className="stage-song-quality">
                  <div className="stage-song-row">
                    <span className="stage-song-label">音质</span>
                    <span className="stage-song-val">{QUALITY_LABEL[activeQuality]}</span>
                  </div>
                  <div className="stage-song-seg" role="radiogroup" aria-label="音质">
                    {QUALITY_OPTIONS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        role="radio"
                        aria-checked={activeQuality === q}
                        aria-label={`音质：${QUALITY_LABEL[q]}`}
                        className={`stage-song-seg-btn${activeQuality === q ? " is-active" : ""}`}
                        onClick={() => onPickQuality(q)}
                      >
                        {QUALITY_LABEL[q]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {showLyricSource && (
            <div className="stage-song-block stage-song-source">
              <div className="stage-song-row">
                <span className="stage-song-label">歌词源</span>
                <span className="stage-song-val">
                  {lyricOverrideActive && lyricSourceName ? `来自 ${lyricSourceName} 源` : lyricSourceName || "跟随歌曲源"}
                </span>
              </div>
              {lyricOptions.length > 0 && (
                <div className="stage-song-chips" role="group" aria-label="换歌词源">
                  {lyricOptions.map((o) => (
                    <button
                      key={o.platform}
                      type="button"
                      className="stage-song-chip"
                      disabled={lyricSwitching}
                      onClick={() => onSwitchLyric?.(o.platform)}
                    >
                      {o.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {showPhotoSource && (
            <div className="stage-song-block stage-song-source">
              <div className="stage-song-row">
                <span className="stage-song-label">歌手写真源</span>
                <span className="stage-song-val">
                  {photoOverrideActive && photoSourceName ? `来自 ${photoSourceName} 源` : photoSourceName || "跟随歌曲源"}
                </span>
              </div>
              {photoOptions.length > 0 && (
                <div className="stage-song-chips" role="group" aria-label="换歌手写真源">
                  {photoOptions.map((o) => (
                    <button
                      key={o.platform}
                      type="button"
                      className="stage-song-chip"
                      disabled={photoSwitching}
                      onClick={() => onSwitchPhoto?.(o.platform)}
                    >
                      {o.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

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

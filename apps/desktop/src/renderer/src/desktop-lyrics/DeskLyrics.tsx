import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { Droplet, Lock, LockOpen, Minus, Plus, X } from "lucide-react";
import type { DesktopLyricsPrefs, DesktopLyricsState } from "../../../shared/types";

const DEFAULT_PREFS: DesktopLyricsPrefs = {
  open: true,
  locked: false,
  fontSize: 28,
  opacity: 0.85,
  bounds: null,
  align: "center",
  showTranslation: true,
  fontWeight: "bold",
};
const FONT_MIN = 16;
const FONT_MAX = 48;
const FONT_STEP = 4;
const OPACITY_MIN = 0.25;
const OPACITY_MAX = 1;

/** 桌面歌词悬窗：两行（当前 + 下一句）卡拉OK；锁定穿透 / A± / 透明 / 关闭；右键同款菜单 */
export function DeskLyrics() {
  const [state, setState] = useState<DesktopLyricsState | null>(null);
  const [prefs, setPrefs] = useState<DesktopLyricsPrefs>(DEFAULT_PREFS);
  const [revealUnlock, setRevealUnlock] = useState(false);
  const clickThroughRef = useRef(false);

  useEffect(() => {
    let alive = true;
    const offState = window.freetune.lyricWin.onState((s) => {
      if (alive) setState(s);
    });
    const offPrefs = window.freetune.lyricWin.onPrefs((p) => {
      if (alive) setPrefs(p);
    });
    void window.freetune.lyricWin.getState().then((r) => {
      if (alive && r.ok && r.data.title) setState(r.data);
    });
    void window.freetune.lyricWin.getPrefs().then((r) => {
      if (alive && r.ok) setPrefs(r.data);
    });
    return () => {
      alive = false;
      offState();
      offPrefs();
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const theme = state?.theme ?? {};
    for (const [k, v] of Object.entries(theme)) {
      if (/^--[a-z0-9-]+$/.test(k)) root.style.setProperty(k, v);
    }
    root.dataset.scheme = theme["--scheme"] === "dark" ? "dark" : "light";
  }, [state?.theme]);

  const lines = useMemo<DesktopLyricsState["lines"]>(() => state?.lines ?? [], [state?.lines]);
  const currentTime = state?.currentTime ?? 0;
  const locked = prefs.locked;

  const activeIndex = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].time <= currentTime + 0.2) idx = i;
      else break;
    }
    return idx;
  }, [lines, currentTime]);

  const displayIndex = activeIndex >= 0 ? activeIndex : lines.length ? 0 : -1;
  const currentLine = displayIndex >= 0 ? lines[displayIndex] : null;
  const nextLine = displayIndex >= 0 && displayIndex + 1 < lines.length ? lines[displayIndex + 1] : null;

  const progress = useMemo(() => {
    if (activeIndex < 0) return 0;
    const line = lines[activeIndex];
    const nextTime = lines[activeIndex + 1]?.time ?? line.time + 6;
    const span = nextTime - line.time;
    if (span <= 0) return 1;
    return Math.min(1, Math.max(0, (currentTime - line.time) / span));
  }, [lines, activeIndex, currentTime]);

  const setPrefsPatch = useCallback((patch: Partial<DesktopLyricsPrefs>) => {
    setPrefs((p) => ({ ...p, ...patch }));
    void window.freetune.lyricWin.setPrefs(patch).then((r) => {
      if (r.ok) setPrefs(r.data);
    });
  }, []);

  const sendClickThrough = useCallback((on: boolean) => {
    if (clickThroughRef.current === on) return;
    clickThroughRef.current = on;
    window.freetune.lyricWin.setClickThrough(on);
  }, []);

  // 锁定时整窗穿透、隐藏外框；鼠标移到歌词上时放开点击，点击歌词后才显示「解锁」
  useEffect(() => {
    setRevealUnlock(false);
    sendClickThrough(locked);
  }, [locked, sendClickThrough]);

  const onLyricTarget = (target: EventTarget | null) =>
    target instanceof Element && Boolean(target.closest(".dlw-cur-wrap, .dlw-next, .dlw-empty"));

  const onMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!locked || revealUnlock) return;
    sendClickThrough(!onLyricTarget(e.target));
  };

  const onMouseLeave = () => {
    if (!locked) return;
    setRevealUnlock(false);
    sendClickThrough(true);
  };

  const onBoxClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!locked || !onLyricTarget(e.target)) return;
    sendClickThrough(false);
    setRevealUnlock(true);
  };

  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    void window.freetune.lyricWin.menu();
  };

  const opacityPct = Math.round(prefs.opacity * 100);
  const hasSong = Boolean(state?.title);
  let body;
  if (!hasSong) {
    body = <p className="dlw-empty">还没有在播放的歌</p>;
  } else if (lines.length) {
    body = (
      <>
        <div className="dlw-cur-wrap">
          <span className="dlw-cur" style={{ "--p": progress } as CSSProperties}>
            {currentLine?.text ?? ""}
          </span>
          {prefs.showTranslation && currentLine?.trans && <span className="dlw-trans">{currentLine.trans}</span>}
        </div>
        <p className="dlw-next">{nextLine?.text ?? "\u00a0"}</p>
      </>
    );
  } else {
    body = (
      <>
        <div className="dlw-cur-wrap">
          <span className="dlw-cur is-plain">{state?.title}</span>
        </div>
        <p className="dlw-next">{state?.artist || "这首歌没有歌词"}</p>
      </>
    );
  }

  return (
    <div
      className={`dlw${locked ? " is-locked" : ""}${revealUnlock ? " is-revealed" : ""}`}
      data-align={prefs.align}
      data-weight={prefs.fontWeight}
      role="region"
      aria-label="桌面歌词"
      style={
        {
          "--dlw-font": `${prefs.fontSize}px`,
          "--dlw-alpha": prefs.opacity,
          "--dlw-fill": `${opacityPct}%`,
        } as CSSProperties
      }
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onContextMenu={onContextMenu}
    >
      <div className="dlw-box" onClick={onBoxClick}>
        {body}
        {locked ? (
          <button
            type="button"
            className="dlw-lock-hint"
            onClick={() => setPrefsPatch({ locked: false })}
            aria-hidden={!revealUnlock}
            tabIndex={revealUnlock ? 0 : -1}
            aria-label="解锁桌面歌词"
            title="解锁后拖动或调节"
          >
            <LockOpen size={13} strokeWidth={1.6} aria-hidden />
            <span>解锁</span>
          </button>
        ) : (
          <div className="dlw-ctrl" role="toolbar" aria-label="桌面歌词设置">
            <button
              type="button"
              className="dlw-btn"
              onClick={() => setPrefsPatch({ locked: true })}
              aria-label="锁定（鼠标穿透）"
              title="锁定后鼠标穿透"
            >
              <Lock size={14} strokeWidth={1.6} aria-hidden />
            </button>
            <span className="dlw-sep" aria-hidden />
            <button
              type="button"
              className="dlw-btn"
              disabled={prefs.fontSize <= FONT_MIN}
              onClick={() => setPrefsPatch({ fontSize: Math.max(FONT_MIN, prefs.fontSize - FONT_STEP) })}
              aria-label="缩小歌词字号"
              title="缩小字号"
            >
              <Minus size={14} strokeWidth={1.6} aria-hidden />
            </button>
            <span className="dlw-val num" aria-label={`当前字号 ${prefs.fontSize} 像素`}>
              {prefs.fontSize}
              <span className="dlw-unit">px</span>
            </span>
            <button
              type="button"
              className="dlw-btn"
              disabled={prefs.fontSize >= FONT_MAX}
              onClick={() => setPrefsPatch({ fontSize: Math.min(FONT_MAX, prefs.fontSize + FONT_STEP) })}
              aria-label="放大歌词字号"
              title="放大字号"
            >
              <Plus size={14} strokeWidth={1.6} aria-hidden />
            </button>
            <span className="dlw-sep" aria-hidden />
            <span className="dlw-op">
              <Droplet size={13} strokeWidth={1.6} aria-hidden />
              <input
                type="range"
                className="dlw-range"
                min={OPACITY_MIN}
                max={OPACITY_MAX}
                step={0.05}
                value={prefs.opacity}
                onChange={(e) => setPrefsPatch({ opacity: Number(e.target.value) })}
                aria-label="歌词背景透明度"
                title="背景透明度"
              />
              <span className="dlw-val dlw-pct num" aria-label={`背景透明度 ${opacityPct}%`}>
                {opacityPct}%
              </span>
            </span>
            <span className="dlw-sep" aria-hidden />
            <button
              type="button"
              className="dlw-btn is-close"
              onClick={() => void window.freetune.lyricWin.close()}
              aria-label="关闭桌面歌词"
              title="关闭桌面歌词"
            >
              <X size={14} strokeWidth={1.6} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import type { MvItem } from "../../../shared/types";
import { ApiError, unwrap } from "../api";
import { friendlyError } from "../format";
import { fmtTime } from "../format";
import { cacheAudioUrl } from "../media";
import type { MvRequest } from "../normalize";
import type { SourceOption } from "../capSource";
import { SourceSwitch } from "./SourceSwitch";
import { useFocusTrap } from "../useFocusTrap";

interface Props {
  request: MvRequest;
  sourceName: string;
  sourceOptions?: SourceOption[];
  switching?: boolean;
  onSwitchSource?: (platform: string) => void;
  volume: number;
  authVersion: number;
  onClose: () => void;
  onNeedLogin: (platform: string) => void;
}

type Step = "resolving" | "ready" | "error";

const AUTH_CODES = new Set(["AUTH_REQUIRED", "AUTH_EXPIRED"]);

/** L2.5 MV 剧场：中性深色遮罩 + 16:9 舞台；进入前由 App 暂停当前歌曲并记位，关闭后续播 */
export function MvTheater({
  request,
  sourceName,
  sourceOptions = [],
  switching = false,
  onSwitchSource,
  volume,
  authVersion,
  onClose,
  onNeedLogin,
}: Props) {
  const dialogRef = useRef<HTMLElement | null>(null);
  useFocusTrap(dialogRef, true);

  const [mv, setMv] = useState<MvItem | null>(null);
  const [src, setSrc] = useState("");
  const [step, setStep] = useState<Step>("resolving");
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [quality, setQuality] = useState<"high" | "low">("high");
  const [retryKey, setRetryKey] = useState(0);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [vol, setVol] = useState(() => Math.min(1, Math.max(0, volume)));
  const [muted, setMuted] = useState(false);
  const [controlsOn, setControlsOn] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const idleTimer = useRef<number | null>(null);

  /* 解析 MV 与播放地址 */
  useEffect(() => {
    let cancelled = false;
    setStep("resolving");
    setError(null);
    setSrc("");
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    void (async () => {
      try {
        let target = request.mv ? (request.mv as unknown as MvItem) : null;
        if (!target && request.item) {
          const res = unwrap(await window.freetune.plugins.mvs(request.platform, request.item, 1));
          const list = Array.isArray(res?.data) ? res.data : [];
          target = (list[0] as unknown as MvItem) ?? null;
        }
        if (cancelled) return;
        if (!target) {
          setError({ code: "NOT_FOUND", message: "这首歌暂时没有 MV，先听歌吧" });
          setStep("error");
          return;
        }
        setMv(target);
        const v = unwrap(await window.freetune.plugins.videoUrl(request.platform, target, quality === "low" ? "low" : "high"));
        if (cancelled) return;
        if (!v?.url) throw new ApiError("NOT_FOUND", "没有拿到 MV 的播放地址");
        setSrc(cacheAudioUrl(v.url));
        setStep("ready");
      } catch (e) {
        if (cancelled) return;
        setError({
          code: e instanceof ApiError ? e.code : "PLUGIN_ERROR",
          message: friendlyError(e, "MV 加载失败，请稍后重试"),
        });
        setStep("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [request, quality, retryKey]);

  /* 登录成功后自动重试需要登录的 MV */
  const authRef = useRef(authVersion);
  useEffect(() => {
    if (authRef.current === authVersion) return;
    authRef.current = authVersion;
    if (error && AUTH_CODES.has(error.code)) setRetryKey((k) => k + 1);
  }, [authVersion, error]);

  /* 控制条自动隐藏 */
  const wake = useCallback(() => {
    setControlsOn(true);
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setControlsOn(false), 2500);
  }, []);

  useEffect(() => {
    wake();
    return () => {
      if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    };
  }, [wake, step]);

  /* 音量同步到 video */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = vol;
    v.muted = muted;
  }, [vol, muted, step, src]);

  /* 全屏状态 & Esc */
  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      } else {
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    wake();
    if (v.paused) void v.play().catch(() => setPlaying(false));
    else v.pause();
  };

  const seekTo = (sec: number) => {
    const v = videoRef.current;
    if (!v) return;
    const next = Math.min(Math.max(0, sec), duration > 0 ? duration : sec);
    v.currentTime = next;
    setCurrentTime(next);
  };

  const toggleFullscreen = () => {
    wake();
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void stageRef.current?.requestFullscreen?.().catch(() => undefined);
    }
  };

  const displayMv: Partial<MvItem> | null = mv ?? request.mv ?? request.item ?? null;
  const title = displayMv?.title ?? "MV";
  const artist = displayMv?.artist ?? "";
  const total = duration > 0 ? duration : (typeof displayMv?.duration === "number" ? displayMv.duration : 0);
  const isAuth = Boolean(error && AUTH_CODES.has(error.code));
  const showControls = controlsOn || !playing || step !== "ready";
  const hideCursor = step === "ready" && !showControls;

  return (
    <section
      className={`mv-theater${hideCursor ? " is-idle" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="MV 剧场"
      ref={dialogRef}
      tabIndex={-1}
      onMouseMove={wake}
    >
      <header className="mv-head">
        <div className="mv-head-meta">
          <p className="mv-kicker">MV 剧场 · {sourceName || request.platform}</p>
          <h1 className="mv-title">
            {title}
            {artist ? <span className="mv-artist"> — {artist}</span> : null}
          </h1>
        </div>
        <button type="button" className="mv-close" onClick={onClose} aria-label="关闭 MV 剧场">
          <X size={18} strokeWidth={1.5} />
        </button>
      </header>

      <div className="mv-stage-wrap">
        <div className="mv-stage" ref={stageRef}>
          {step === "resolving" && (
            <div className="mv-state" role="status">
              <p className="mv-state-title">正在准备 MV…</p>
              <p className="mv-state-desc">正在加载 MV…</p>
            </div>
          )}

          {step === "error" && error && (
            <div className="mv-state" role="alert">
              <p className="mv-state-title">
                {isAuth ? "这支 MV 需要登录后才能观看" : error.code === "NOT_FOUND" ? "这首歌暂时没有 MV" : "MV 加载失败"}
              </p>
              <p className="mv-state-desc">{error.message}</p>
              <div className="mv-state-actions">
                {isAuth && (
                  <button type="button" className="mv-btn is-primary" onClick={() => onNeedLogin(request.platform)}>
                    去登录
                  </button>
                )}
                {!isAuth && error.code !== "NOT_FOUND" && (
                  <button type="button" className="mv-btn is-primary" onClick={() => setRetryKey((k) => k + 1)}>
                    重试
                  </button>
                )}
                {request.item && onSwitchSource && (
                  <SourceSwitch options={sourceOptions} onPick={onSwitchSource} busy={switching} align="left" />
                )}
                <button
                  type="button"
                  className={`mv-btn${error.code === "NOT_FOUND" ? " is-primary" : ""}`}
                  onClick={onClose}
                >
                  只听歌
                </button>
              </div>
            </div>
          )}

          {step === "ready" && src && (
            <>
              <video
                key={src}
                ref={videoRef}
                className="mv-video"
                src={src}
                autoPlay
                playsInline
                onClick={togglePlay}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setDuration(d);
                  setPlaying(!e.currentTarget.paused);
                }}
                onDurationChange={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setDuration(d);
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onError={() => {
                  setError({ code: "PLUGIN_ERROR", message: "MV 播放地址失效或格式不支持，重试一次试试" });
                  setStep("error");
                }}
              />
              {!playing && (
                <button type="button" className="mv-big-play" onClick={togglePlay} aria-label="播放 MV">
                  <Play size={26} strokeWidth={1.5} fill="currentColor" />
                </button>
              )}
              <div className={`mv-controls${showControls ? " is-visible" : ""}`}>
                <button
                  type="button"
                  className="mv-ctrl-btn"
                  onClick={togglePlay}
                  aria-label={playing ? "暂停 MV" : "播放 MV"}
                >
                  {playing ? (
                    <Pause size={18} strokeWidth={1.5} fill="currentColor" />
                  ) : (
                    <Play size={18} strokeWidth={1.5} fill="currentColor" />
                  )}
                </button>
                <span className="mv-time num">{fmtTime(currentTime)}</span>
                <input
                  type="range"
                  className="mv-seek"
                  min={0}
                  max={Math.max(total, 0.1)}
                  step={0.1}
                  value={Math.min(currentTime, Math.max(total, 0.1))}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  aria-label="MV 播放进度"
                />
                <span className="mv-time num">{fmtTime(total)}</span>
                <button
                  type="button"
                  className="mv-ctrl-btn"
                  onClick={() => {
                    setMuted((m) => !m);
                    wake();
                  }}
                  aria-label={muted || vol === 0 ? "取消静音" : "静音"}
                  aria-pressed={muted || vol === 0}
                >
                  {muted || vol === 0 ? <VolumeX size={17} strokeWidth={1.5} /> : <Volume2 size={17} strokeWidth={1.5} />}
                </button>
                <input
                  type="range"
                  className="mv-volume"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : vol}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setVol(next);
                    setMuted(next === 0);
                    wake();
                  }}
                  aria-label="MV 音量"
                />
                <button
                  type="button"
                  className="mv-ctrl-btn mv-quality"
                  onClick={() => {
                    setQuality((q) => (q === "high" ? "low" : "high"));
                    wake();
                  }}
                  aria-label={`切换清晰度，当前${quality === "high" ? "高清" : "标清"}`}
                >
                  {quality === "high" ? "高清" : "标清"}
                </button>
                <button
                  type="button"
                  className="mv-ctrl-btn"
                  onClick={toggleFullscreen}
                  aria-label={fullscreen ? "退出全屏" : "全屏"}
                  aria-pressed={fullscreen}
                >
                  <Maximize size={17} strokeWidth={1.5} />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <p className="mv-foot">关闭后回到刚才的歌曲，从停下的位置接着放。</p>
    </section>
  );
}

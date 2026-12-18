import { useEffect, useRef } from "react";
import type { MusicItem } from "../../../shared/types";

export interface MediaActions {
  play: () => void;
  pause: () => void;
  prev: () => void;
  next: () => void;
  seekTo: (sec: number) => void;
  seekBy: (delta: number) => void;
}

/** 只取真实 https 封面；空值/本地协议返回空串，由调用方省略 artwork */
function mediaArtworkSrc(artwork: unknown): string {
  if (typeof artwork !== "string") return "";
  const u = artwork.trim();
  if (/^https:\/\//i.test(u)) return u;
  if (u.startsWith("//")) return `https:${u}`;
  return "";
}

/** 系统媒体控制中心（Windows SMTC / 媒体键）与锁屏信息同步 */
export function useMediaSession(
  item: MusicItem | null,
  playing: boolean,
  currentTime: number,
  duration: number,
  actionsRef: { current: MediaActions }
): void {
  const metaKeyRef = useRef("");

  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const safe = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // 个别动作在当前环境不可用
      }
    };
    safe("play", () => actionsRef.current.play());
    safe("pause", () => actionsRef.current.pause());
    safe("stop", () => actionsRef.current.pause());
    safe("nexttrack", () => actionsRef.current.next());
    safe("previoustrack", () => actionsRef.current.prev());
    safe("seekto", (d) => {
      if (typeof d.seekTime === "number") actionsRef.current.seekTo(d.seekTime);
    });
    safe("seekbackward", (d) => actionsRef.current.seekBy(-(d.seekOffset ?? 10)));
    safe("seekforward", (d) => actionsRef.current.seekBy(d.seekOffset ?? 10));
    return () => {
      for (const a of [
        "play",
        "pause",
        "stop",
        "nexttrack",
        "previoustrack",
        "seekto",
        "seekbackward",
        "seekforward",
      ] as MediaSessionAction[]) {
        safe(a, null);
      }
    };
  }, [actionsRef]);

  // 元数据只在曲目信息变化时写入；播放/暂停只更新 playbackState，避免每次 timeupdate 抖动
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    try {
      if (!item) {
        if (metaKeyRef.current !== "") {
          metaKeyRef.current = "";
          ms.metadata = null;
        }
        ms.playbackState = "none";
        return;
      }
      const artwork = mediaArtworkSrc(item.artwork);
      const key = `${item.platform}:${item.id}|${item.title || ""}|${item.artist || ""}|${item.album || ""}|${artwork}`;
      if (metaKeyRef.current !== key) {
        metaKeyRef.current = key;
        ms.metadata = new MediaMetadata({
          title: item.title || "未知歌曲",
          artist: item.artist || "未知歌手",
          album: item.album || "",
          artwork: artwork ? [{ src: artwork, sizes: "512x512" }] : [],
        });
      }
      ms.playbackState = playing ? "playing" : "paused";
    } catch {
      // MediaSession 元数据设置失败不影响播放
    }
  }, [item, playing]);

  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || !item) return;
    try {
      const dur = Number.isFinite(duration) && duration > 0 ? duration : item.duration || 0;
      if (dur > 0 && Number.isFinite(currentTime) && currentTime >= 0 && currentTime <= dur) {
        ms.setPositionState({
          duration: dur,
          playbackRate: 1,
          position: Math.min(currentTime, dur),
        });
      }
    } catch {
      // 位置状态更新失败不影响播放
    }
  }, [item, currentTime, duration]);
}

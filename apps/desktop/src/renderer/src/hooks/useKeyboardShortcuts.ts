import { useEffect } from "react";

export interface ShortcutOptions {
  focusSearch: () => void;
  togglePlay: () => void;
  step: (delta: number) => void;
  seekBy: (delta: number) => void;
  changeVolumeBy: (delta: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleLyric: () => void;
  toggleQueue: () => void;
  volumeRef: { current: number };
  toast: (text: string) => void;
}

/** 本地快捷键：播放/切歌/进度/音量/歌词/队列/随机/循环/搜索 */
export function useKeyboardShortcuts(opts: ShortcutOptions): void {
  const {
    focusSearch,
    togglePlay,
    step,
    seekBy,
    changeVolumeBy,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    toggleLyric,
    toggleQueue,
    volumeRef,
    toast,
  } = opts;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      const typing = Boolean(target && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable));
      if (document.querySelector('[aria-modal="true"], .modal-backdrop')) return;
      const findCombo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f";
      if (findCombo) {
        e.preventDefault();
        focusSearch();
        return;
      }
      if (typing || e.isComposing) return;
      if (e.key === "Escape") return;
      if (document.querySelector('[role="menu"], [role="listbox"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod) {
        if (!e.altKey && !e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          step(e.key === "ArrowLeft" ? -1 : 1);
        }
        return;
      }
      if (e.altKey) return;
      const interactive = Boolean(target?.closest?.('button, a, [role="button"], [role="tab"], [role="menuitem"], summary'));
      const key = e.key;
      if (key === " " || key === "Spacebar") {
        if (interactive) return;
        e.preventDefault();
        togglePlay();
        return;
      }
      if (e.shiftKey) return;
      if (key === "ArrowLeft" || key === "ArrowRight") {
        e.preventDefault();
        seekBy(key === "ArrowLeft" ? -5 : 5);
        return;
      }
      if (key === "ArrowUp" || key === "ArrowDown") {
        e.preventDefault();
        changeVolumeBy(key === "ArrowUp" ? 0.05 : -0.05);
        return;
      }
      const lower = key.toLowerCase();
      if (lower === "m") {
        e.preventDefault();
        toast(volumeRef.current > 0 ? "已静音" : "已取消静音");
        toggleMute();
      } else if (lower === "l") {
        e.preventDefault();
        toggleLyric();
      } else if (lower === "q") {
        e.preventDefault();
        toggleQueue();
      } else if (lower === "s") {
        e.preventDefault();
        toggleShuffle();
      } else if (lower === "r") {
        e.preventDefault();
        cycleRepeat();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    focusSearch,
    togglePlay,
    step,
    seekBy,
    changeVolumeBy,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    toggleLyric,
    toggleQueue,
    volumeRef,
    toast,
  ]);
}

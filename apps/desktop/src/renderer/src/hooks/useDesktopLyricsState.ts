import { useEffect } from "react";
import type { DesktopLyricsState, MusicItem, ResolvedSkin } from "../../../shared/types";
import type { LyricLine } from "../lrc";
import { lyricTheme } from "../skin";

interface Args {
  currentItem: MusicItem | null;
  lyricLines: LyricLine[];
  transAligned: (LyricLine | null)[];
  currentTime: number;
  lyricOffset: number;
  playing: boolean;
  skin: ResolvedSkin | null;
  lyricColorPref: string | null;
}

/** 桌面歌词悬窗状态同步（歌词、译文、进度、主题；正值偏移 = 歌词延后显示） */
export function useDesktopLyricsState(args: Args): void {
  const { currentItem, lyricLines, transAligned, currentTime, lyricOffset, playing, skin, lyricColorPref } = args;
  useEffect(() => {
    const state: DesktopLyricsState = {
      title: currentItem?.title ?? "",
      artist: currentItem?.artist ?? "",
      lines: lyricLines.map((line, i) => {
        const tr = transAligned[i];
        return tr && tr.text ? { time: line.time, text: line.text, trans: tr.text } : { time: line.time, text: line.text };
      }),
      currentTime: Math.max(0, currentTime - lyricOffset),
      playing,
      theme: skin
        ? { ...lyricTheme(skin), ...(lyricColorPref ? { "--lyric-color": lyricColorPref } : {}) }
        : {},
    };
    window.freetune.lyricWin.pushState(state);
  }, [currentItem, lyricLines, transAligned, currentTime, lyricOffset, playing, skin, lyricColorPref]);
}

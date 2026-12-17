import { useCallback, useMemo, useRef, useState } from "react";
import type { MusicItem, PluginMeta, WeatherNow } from "../../../shared/types";
import { weatherGroupOf, rainyFirst } from "../../../shared/greeting";
import { errMessage, unwrap } from "../api";

const PREFERRED = ["kg-lite", "ne-source", "kg-source", "qq-source", "demo-full"];

interface Mood {
  id: string;
  label: string;
  queries: string[];
}

const MOODS: Mood[] = [
  { id: "happy", label: "开心", queries: ["开心 流行", "快乐 歌曲", "好心情"] },
  { id: "relax", label: "放松", queries: ["放松 轻音乐", "chill", "轻松"] },
  { id: "focus", label: "专注", queries: ["专注 纯音乐", "学习 钢琴", "工作 轻音乐"] },
  { id: "sport", label: "运动", queries: ["运动 燃", "跑步 节奏", "健身"] },
  { id: "latenight", label: "深夜", queries: ["深夜", "失眠 治愈", "晚安"] },
  { id: "nostalgia", label: "怀旧", queries: ["怀旧 经典老歌", "经典 粤语", "回忆"] },
  { id: "heal", label: "治愈", queries: ["治愈 民谣", "温暖 歌曲", "治愈系"] },
  { id: "rainy", label: "雨天", queries: ["雨天", "下雨天 安静", "雨 轻音乐"] },
];

interface Props {
  plugins: PluginMeta[];
  weather: WeatherNow | null;
  onPlayList: (list: MusicItem[]) => void;
}

/** 情绪电台：点一个心情，直接搜一批免费歌放进队列开播；雨天把「雨天」置前 */
export function MoodRadio({ plugins, weather, onPlayList }: Props) {
  const platform = useMemo(() => {
    const capable = plugins.filter((p) => !p.failed && p.capabilities.includes("search"));
    const hit = PREFERRED.map((p) => capable.find((x) => x.platform === p)).find(Boolean);
    return (hit ?? capable[0])?.platform ?? "";
  }, [plugins]);

  const moods = useMemo(
    () => rainyFirst(MOODS, weather ? weatherGroupOf(weather.code, weather.high) : null),
    [weather]
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "loading" | "ok" | "error"; text: string } | null>(null);
  const seqRef = useRef(0);
  const cursorRef = useRef<Record<string, number>>({});

  const runMood = useCallback(
    async (mood: Mood) => {
      if (!platform) {
        setStatus({ kind: "error", text: "音源还没准备好，稍等一下再试。" });
        return;
      }
      const token = ++seqRef.current;
      const startIdx = cursorRef.current[mood.id] ?? 0;
      setActiveId(mood.id);
      setStatus({ kind: "loading", text: `正在为你找${mood.label}的歌…` });
      let lastError = "";
      for (let attempt = 0; attempt < mood.queries.length; attempt += 1) {
        const qi = (startIdx + attempt) % mood.queries.length;
        const query = mood.queries[qi];
        try {
          const res = unwrap(await window.freetune.plugins.search(platform, query, 1, "music"));
          if (token !== seqRef.current) return;
          const rows = Array.isArray(res?.data) ? res.data : [];
          const list = rows.filter((x) => x.payType !== 1);
          if (list.length > 0) {
            const picks = list.slice(0, 30);
            cursorRef.current[mood.id] = (qi + 1) % mood.queries.length;
            onPlayList(picks);
            setStatus({ kind: "ok", text: `已为你放上 ${picks.length} 首 · ${mood.label}` });
            return;
          }
        } catch (e) {
          if (token !== seqRef.current) return;
          lastError = errMessage(e);
        }
      }
      if (token !== seqRef.current) return;
      setStatus({
        kind: "error",
        text: lastError
          ? `没找到${mood.label}的歌：${lastError}`
          : `没找到合适的${mood.label}歌单，换一个心情试试。`,
      });
    },
    [platform, onPlayList]
  );

  if (!platform) return null;
  const loading = status?.kind === "loading";

  return (
    <section className="discover-sec mood-sec" aria-label="心情电台">
      <div className="discover-sec-head">
        <h2 className="section-title">心情电台</h2>
        <span className="discover-sec-tag">选个心情，直接放给你听</span>
      </div>
      <div className="tag-row mood-row" role="group" aria-label="心情">
        {moods.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`tag-chip mood-chip${activeId === m.id ? " is-active" : ""}`}
            aria-pressed={activeId === m.id}
            disabled={loading && activeId === m.id}
            onClick={() => void runMood(m)}
          >
            {m.label}
          </button>
        ))}
      </div>
      {status && (
        <p
          className={`mood-status${status.kind === "error" ? " is-error" : ""}`}
          role={status.kind === "error" ? "alert" : "status"}
        >
          {status.text}
        </p>
      )}
    </section>
  );
}

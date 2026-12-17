import { useCallback, useMemo, useRef, useState, type ComponentType } from "react";
import { CloudRain, Coffee, Disc3, Flame, Heart, Moon, RefreshCw, Smile, Target } from "lucide-react";
import type { MusicItem, PluginMeta, WeatherNow } from "../../../shared/types";
import { weatherGroupOf, rainyFirst } from "../../../shared/greeting";
import { errMessage, unwrap } from "../api";

const PREFERRED = ["kg-lite", "ne-source", "kg-source", "qq-source"];
const MAX_TRACKS = 30;

type MoodIcon = ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;

interface Mood {
  id: string;
  label: string;
  basis: string;
  Icon: MoodIcon;
  queries: string[];
}

const MOODS: Mood[] = [
  {
    id: "happy",
    label: "开心",
    basis: "轻快 · 阳光",
    Icon: Smile,
    queries: ["开心 流行", "快乐 歌曲", "好心情 流行", "阳光 轻快"],
  },
  {
    id: "relax",
    label: "放松",
    basis: "舒缓 · 放空",
    Icon: Coffee,
    queries: ["放松 轻音乐", "chill 放松", "轻松 舒缓", "午后 咖啡"],
  },
  {
    id: "focus",
    label: "专注",
    basis: "纯音乐 · 钢琴",
    Icon: Target,
    queries: ["专注 纯音乐", "学习 钢琴", "工作 轻音乐", "专注 轻音乐"],
  },
  {
    id: "sport",
    label: "运动",
    basis: "节奏 · 燃",
    Icon: Flame,
    queries: ["运动 燃", "跑步 节奏", "健身 电音", "加油 励志"],
  },
  {
    id: "latenight",
    label: "深夜",
    basis: "安静 · 助眠",
    Icon: Moon,
    queries: ["深夜 安静", "失眠 治愈", "晚安 钢琴", "夜晚 民谣"],
  },
  {
    id: "nostalgia",
    label: "怀旧",
    basis: "经典 · 老歌",
    Icon: Disc3,
    queries: ["怀旧 经典老歌", "经典 粤语", "回忆 老歌", "80年代 金曲"],
  },
  {
    id: "heal",
    label: "治愈",
    basis: "民谣 · 温暖",
    Icon: Heart,
    queries: ["治愈 民谣", "温暖 歌曲", "治愈系 女声", "温柔 民谣"],
  },
  {
    id: "rainy",
    label: "雨天",
    basis: "安静 · 轻音乐",
    Icon: CloudRain,
    queries: ["雨天", "下雨天 安静", "雨 轻音乐", "雨天 钢琴"],
  },
];

function norm(s: unknown): string {
  return String(s ?? "")
    .toLowerCase()
    .replace(/[\s\-_·.,，。!！?？'"“”‘’()（）[\]【】]/g, "");
}

function trackKey(x: MusicItem): string {
  return `${norm(x.title)}|${norm(x.artist)}`;
}

interface Props {
  plugins: PluginMeta[];
  weather: WeatherNow | null;
  onPlayList: (list: MusicItem[]) => void;
}

/** 心情电台：点一个心情，多查询多音源聚合一批免费歌开播；雨天把「雨天」置前 */
export function MoodRadio({ plugins, weather, onPlayList }: Props) {
  const platforms = useMemo(() => {
    const capable = plugins.filter((p) => !p.failed && p.capabilities.includes("search"));
    const ordered = PREFERRED.map((p) => capable.find((x) => x.platform === p)).filter(Boolean) as PluginMeta[];
    const rest = capable.filter((x) => !PREFERRED.includes(x.platform));
    return [...ordered, ...rest].slice(0, 2).map((p) => p.platform);
  }, [plugins]);

  const moods = useMemo(
    () => rainyFirst(MOODS, weather ? weatherGroupOf(weather.code, weather.high) : null),
    [weather]
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "loading" | "ok" | "error"; text: string } | null>(null);
  const seqRef = useRef(0);
  const runsRef = useRef<Record<string, number>>({});

  const runMood = useCallback(
    async (mood: Mood) => {
      if (!platforms.length) {
        setStatus({ kind: "error", text: "音源还没准备好，稍等一下再试。" });
        return;
      }
      const token = ++seqRef.current;
      const runIdx = runsRef.current[mood.id] ?? 0;
      const startIdx = (runIdx * 2) % mood.queries.length;
      const rowStart = (runIdx % 4) * 4;
      setActiveId(mood.id);
      setStatus({ kind: "loading", text: `正在为你找${mood.label}的歌…` });

      const seeds = Array.from({ length: Math.min(4, mood.queries.length) }, (_, i) => (startIdx + i) % mood.queries.length);
      const jobs: { pi: number; qi: number; platform: string; query: string }[] = [];
      for (const qi of seeds) {
        for (let pi = 0; pi < platforms.length; pi += 1) {
          jobs.push({ pi, qi, platform: platforms[pi], query: mood.queries[qi] });
        }
      }
      const settled = await Promise.allSettled(
        jobs.map((j) => window.freetune.plugins.search(j.platform, j.query, 1, "music").then(unwrap))
      );
      if (token !== seqRef.current) return;

      const bySeed = new Map<number, MusicItem[][]>();
      let anyOk = false;
      let firstErr = "";
      settled.forEach((r, i) => {
        const { pi, qi } = jobs[i];
        if (r.status === "rejected") {
          if (!firstErr) firstErr = errMessage(r.reason);
          return;
        }
        anyOk = true;
        const rows = Array.isArray(r.value?.data) ? r.value.data : [];
        if (!bySeed.has(qi)) bySeed.set(qi, platforms.map(() => []));
        bySeed.get(qi)![pi] = rows;
      });

      const seen = new Set<string>();
      const picks: MusicItem[] = [];
      const push = (x: MusicItem | undefined) => {
        if (!x || x.payType === 1) return;
        const key = trackKey(x);
        if (!key || key === "|" || seen.has(key)) return;
        seen.add(key);
        picks.push(x);
      };
      const maxRows = Math.max(
        0,
        ...Array.from(bySeed.values()).map((arrs) => Math.max(0, ...arrs.map((a) => a.length)))
      );
      for (let r = rowStart; r < maxRows && picks.length < MAX_TRACKS; r += 1) {
        for (const qi of seeds) {
          const arrs = bySeed.get(qi);
          if (!arrs) continue;
          for (let pi = 0; pi < arrs.length; pi += 1) push(arrs[pi][r]);
          if (picks.length >= MAX_TRACKS) break;
        }
      }

      if (picks.length > 0) {
        runsRef.current[mood.id] = runIdx + 1;
        onPlayList(picks);
        setStatus({ kind: "ok", text: `已为你放上 ${picks.length} 首 · ${mood.label}` });
        return;
      }
      setStatus({
        kind: "error",
        text:
          !anyOk && firstErr
            ? `没找到${mood.label}的歌：${firstErr}`
            : `没找到合适的${mood.label}歌，换一个心情试试。`,
      });
    },
    [platforms, onPlayList]
  );

  if (!platforms.length) return null;
  const loading = status?.kind === "loading";
  const activeMood = moods.find((m) => m.id === activeId) ?? null;

  return (
    <section className="discover-sec mood-sec" aria-label="心情电台">
      <div className="discover-sec-head">
        <h2 className="section-title">心情电台</h2>
        <button
          type="button"
          className="btn-quiet sec-link mood-refresh"
          onClick={() => activeMood && void runMood(activeMood)}
          disabled={!activeMood || loading}
        >
          <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
          换一批
        </button>
      </div>
      <div className="mood-grid" role="group" aria-label="心情">
        {moods.map((m) => {
          const active = activeId === m.id;
          const Icon = m.Icon;
          return (
            <button
              key={m.id}
              type="button"
              className={`mood-card${active ? " is-active" : ""}`}
              aria-pressed={active}
              aria-label={`${m.label} ${m.basis}`}
              disabled={loading && active}
              onClick={() => void runMood(m)}
            >
              <Icon size={20} strokeWidth={1.5} aria-hidden />
              <span className="mood-card-text">
                <span className="mood-card-label">{m.label}</span>
                <span className="mood-card-basis">{m.basis}</span>
              </span>
              {active && status && (
                <span className="mood-card-state">{status.kind === "loading" ? "选歌中…" : status.kind === "ok" ? "正在播放" : ""}</span>
              )}
            </button>
          );
        })}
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

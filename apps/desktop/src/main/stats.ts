import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import type {
  MusicItem,
  PlayRecord,
  StatsDayBucket,
  StatsRange,
  StatsRecordResult,
  StatsSlotBucket,
  StatsSummary,
  StatsTopArtist,
  StatsTopSong,
} from "../shared/types";
import { dayKey, TIME_SLOT_LABELS, timeSlotOf, type TimeSlot } from "../shared/greeting";

/* 听歌统计：只记本机 userData/stats.json，不联网、不上报；最多保留 5000 条播放事件 */

const MAX_EVENTS = 5000;
const SLOT_ORDER: TimeSlot[] = ["dawn", "morning", "noon", "afternoon", "evening", "lateNight"];
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

let cached: PlayRecord[] | null = null;

function statsFile(): string {
  return path.join(app.getPath("userData"), "stats.json");
}

function clampDuration(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(7200, v)) : 0;
}

function load(): PlayRecord[] {
  if (cached) return cached;
  try {
    const raw = JSON.parse(fs.readFileSync(statsFile(), "utf8")) as unknown;
    const list =
      raw && typeof raw === "object" && Array.isArray((raw as { plays?: unknown }).plays)
        ? ((raw as { plays: unknown[] }).plays)
        : [];
    const out: PlayRecord[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      if (typeof r.key !== "string" || typeof r.at !== "number" || !Number.isFinite(r.at)) continue;
      out.push({
        key: r.key,
        platform: typeof r.platform === "string" ? r.platform : "",
        id: typeof r.id === "string" ? r.id : "",
        title: typeof r.title === "string" ? r.title : "",
        artist: typeof r.artist === "string" ? r.artist : "",
        album: typeof r.album === "string" && r.album ? r.album : undefined,
        artwork: typeof r.artwork === "string" && r.artwork ? r.artwork : undefined,
        duration: clampDuration(r.duration),
        at: r.at,
      });
    }
    cached = out;
  } catch {
    cached = [];
  }
  return cached;
}

function save(next: PlayRecord[]): PlayRecord[] {
  cached = next;
  const file = statsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ plays: next }), "utf8");
  fs.renameSync(tmp, file);
  return next;
}

function totals(list: PlayRecord[]): StatsRecordResult {
  let seconds = 0;
  for (const r of list) seconds += r.duration;
  return { totalPlays: list.length, totalSeconds: Math.round(seconds) };
}

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function recordPlay(item: MusicItem): StatsRecordResult {
  const list = load();
  const platform = text(item.platform);
  const id = String(item.id ?? "");
  const rec: PlayRecord = {
    key: `${platform}:${id}`,
    platform,
    id,
    title: text(item.title) || "未知歌曲",
    artist: text(item.artist) || "未知歌手",
    album: text(item.album) || undefined,
    artwork: text(item.artwork) || undefined,
    duration: clampDuration(item.duration),
    at: Date.now(),
  };
  const next = [...list, rec];
  if (next.length > MAX_EVENTS) next.splice(0, next.length - MAX_EVENTS);
  save(next);
  return totals(next);
}

export function getStatsTotals(): StatsRecordResult {
  return totals(load());
}

export function resetStats(): StatsRecordResult {
  save([]);
  return { totalPlays: 0, totalSeconds: 0 };
}

function rangeStart(range: StatsRange, now: Date): number {
  if (range === "all") return 0;
  const offset = range === "week" ? 6 : 29;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset).getTime();
}

function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} 秒`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} 小时 ${rem} 分钟` : `${h} 小时`;
}

function buildHint(
  range: StatsRange,
  plays: number,
  seconds: number,
  topSlot: string,
  topArtist: string
): string {
  if (plays === 0) return "这段时间还没有听歌记录，随便放一首就开始了。";
  const when = range === "week" ? "近 7 天" : range === "month" ? "近 30 天" : "到现在";
  const parts: string[] = [`${when}听了 ${plays} 首`];
  if (seconds > 0) parts[0] += `，一共 ${fmtDuration(seconds)}`;
  if (topSlot) parts.push(`${topSlot}最常打开音乐`);
  if (topArtist) parts.push(`听得最多的是 ${topArtist}`);
  return `${parts.join("，")}。`;
}

export function summarize(range: StatsRange, now: Date = new Date()): StatsSummary {
  const all = load();
  const from = rangeStart(range, now);
  const until = now.getTime();
  const inRange = all.filter((r) => r.at >= from && r.at <= until);

  const chartDays = range === "week" ? 7 : 30;
  const dayCounts = new Map<string, number>();
  const days: StatsDayBucket[] = [];
  for (let i = chartDays - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dayKey(d);
    dayCounts.set(key, 0);
    days.push({ date: key, label: chartDays <= 7 ? WEEKDAYS[d.getDay()] : String(d.getDate()), count: 0 });
  }

  const activeDays = new Set<string>();
  const songMap = new Map<string, StatsTopSong>();
  const artistMap = new Map<string, number>();
  const slotCount = new Map<TimeSlot, number>(SLOT_ORDER.map((s) => [s, 0]));
  let seconds = 0;

  for (const r of inRange) {
    const d = new Date(r.at);
    const key = dayKey(d);
    activeDays.add(key);
    if (dayCounts.has(key)) dayCounts.set(key, (dayCounts.get(key) ?? 0) + 1);
    seconds += r.duration;
    const cur = songMap.get(r.key);
    if (cur) {
      cur.count += 1;
      cur.seconds += r.duration;
    } else {
      songMap.set(r.key, {
        key: r.key,
        platform: r.platform,
        id: r.id,
        title: r.title,
        artist: r.artist,
        artwork: r.artwork,
        count: 1,
        seconds: r.duration,
      });
    }
    artistMap.set(r.artist, (artistMap.get(r.artist) ?? 0) + 1);
    const slot = timeSlotOf(d);
    slotCount.set(slot, (slotCount.get(slot) ?? 0) + 1);
  }
  for (const d of days) d.count = dayCounts.get(d.date) ?? 0;

  const topSongs = [...songMap.values()]
    .sort((a, b) => b.count - a.count || b.seconds - a.seconds || a.title.localeCompare(b.title, "zh"))
    .slice(0, 5);

  const topArtists: StatsTopArtist[] = [...artistMap.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"))
    .slice(0, 5);

  const slots: StatsSlotBucket[] = SLOT_ORDER.map((slot) => ({
    slot,
    label: TIME_SLOT_LABELS[slot],
    count: slotCount.get(slot) ?? 0,
  }));

  let topSlot = "";
  if (inRange.length > 0) {
    let best = slots[0];
    for (const s of slots) if (s.count > best.count) best = s;
    topSlot = best.label;
  }

  const total = totals(all);
  return {
    range,
    plays: inRange.length,
    seconds: Math.round(seconds),
    activeDays: activeDays.size,
    days,
    topSongs,
    topArtists,
    slots,
    topSlot,
    hint: buildHint(range, inRange.length, Math.round(seconds), topSlot, topArtists[0]?.name ?? ""),
    totalPlays: total.totalPlays,
    totalSeconds: total.totalSeconds,
  };
}

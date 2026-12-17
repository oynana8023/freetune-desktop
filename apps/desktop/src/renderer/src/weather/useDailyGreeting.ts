import { useEffect, useMemo, useState } from "react";
import type { WeatherNow } from "../../../shared/types";
import {
  dayKey,
  defaultGreeting,
  loadGreetingHistory,
  pickGreeting,
  recordGreeting,
  saveGreetingHistory,
  timeSlotOf,
  weatherGroupOf,
  type TimeSlot,
  type WeatherGroup,
} from "../../../shared/greeting";

export interface DailyGreeting {
  greeting: string;
  line: string;
  slot: TimeSlot;
  group: WeatherGroup | null;
}

/**
 * 每日问候：每 30 秒对一次表，跨过时段/零点会自动换句；
 * 60 天内的展示记录存在本机 localStorage，只用于跨天不重复。
 */
export function useDailyGreeting(weather: WeatherNow | null): DailyGreeting {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const group: WeatherGroup | null = weather ? weatherGroupOf(weather.code, weather.high) : null;
  const cityName = weather?.city.name ?? "";
  const day = dayKey(now);
  const slot = timeSlotOf(now);

  const picked = useMemo(() => {
    if (!group) return null;
    const storage = typeof window !== "undefined" ? window.localStorage : null;
    const history = loadGreetingHistory(storage);
    const pick = pickGreeting(now, cityName, group, history);
    const exists = history.some(
      (r) =>
        r.day === pick.day &&
        r.city === pick.record.city &&
        r.slot === pick.record.slot &&
        r.group === pick.record.group &&
        r.gi === pick.gi &&
        r.li === pick.li
    );
    if (!exists) saveGreetingHistory(recordGreeting(history, pick.record, now), storage);
    return pick;
    // 只在 日期/时段/城市/天气组 变化时重新选句；now 仅用于清理过期记录
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, cityName, day, slot]);

  if (!group || !picked) {
    return { greeting: defaultGreeting(now), line: "", slot, group: null };
  }
  return { greeting: picked.greeting, line: picked.line, slot, group };
}

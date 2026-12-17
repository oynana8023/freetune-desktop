export type WeatherGroup =
  | "clear"
  | "cloudy"
  | "overcast"
  | "drizzle"
  | "rain"
  | "storm"
  | "snow"
  | "fog"
  | "hot"
  | "cold";

export type TimeSlot = "dawn" | "morning" | "noon" | "afternoon" | "evening" | "lateNight";

export function timeSlotOf(date: Date): TimeSlot {
  const h = date.getHours();
  if (h >= 5 && h < 8) return "dawn";
  if (h >= 8 && h < 11) return "morning";
  if (h >= 11 && h < 14) return "noon";
  if (h >= 14 && h < 18) return "afternoon";
  if (h >= 18 && h < 21) return "evening";
  return "lateNight";
}

/** WMO 天气码 → 9 组天气 + 高温/低温覆盖 */
export function weatherGroupOf(code: number, high: number): WeatherGroup {
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if (code >= 51 && code <= 57) return "drizzle";
  if (code === 45 || code === 48) return "fog";
  if (high >= 33) return "hot";
  if (high <= 5) return "cold";
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "cloudy";
  return "overcast";
}

/** Open-Meteo weather_code → 中文标签 */
export function weatherLabel(code: number): string {
  if (code === 0) return "晴";
  if (code === 1) return "晴间多云";
  if (code === 2) return "多云";
  if (code === 3) return "阴";
  if (code === 45 || code === 48) return "雾";
  if (code >= 51 && code <= 57) return "毛毛雨";
  if (code >= 61 && code <= 65) return "雨";
  if (code === 66 || code === 67) return "冻雨";
  if (code >= 71 && code <= 77) return "雪";
  if (code >= 80 && code <= 82) return "阵雨";
  if (code === 85 || code === 86) return "阵雪";
  if (code >= 95) return "雷雨";
  return "";
}

const GREETINGS: Record<TimeSlot, string[]> = {
  dawn: ["清晨好。", "起得挺早。"],
  morning: ["早上好。", "上午好。"],
  noon: ["中午好。", "到饭点了。"],
  afternoon: ["下午好。", "午后了。"],
  evening: ["晚上好。", "入夜了。"],
  lateNight: ["夜深了。", "还没睡呀。"],
};

/** 每句 ≤22 字、人话、无感叹号、给具体动作 */
const POOLS: Record<WeatherGroup, string[]> = {
  clear: ["天不错，适合把窗帘拉开。", "晴，心情也跟着亮了一格。", "阳光刚好，出门走两步。"],
  cloudy: ["多云，不晒也不闷。", "云有点多，风还不错。", "天阴晴不定，带件薄外套。"],
  overcast: ["阴天，适合窝着听歌。", "天灰灰的，开盏灯吧。", "阴着也不耽误听歌。"],
  drizzle: ["飘小雨了，伞放门口。", "毛毛雨，路上慢一点。", "细雨刚好，配一首慢歌。"],
  rain: ["下雨了，出门记得带伞。", "雨声刚好，配一首慢歌。", "路上滑，慢点走。"],
  storm: ["打雷了，待在屋里最稳。", "雷雨交加，记得拔掉阳台插头。", "雨大，别急着出门。"],
  snow: ["下雪了，手别冻着。", "雪天路滑，脚下留神。", "看雪的时候，放首暖的歌。"],
  fog: ["起雾了，今晚别开窗。", "雾蒙蒙的，出门看路。", "能见度不高，开车慢点。"],
  hot: ["今天很热，少在外面晒。", "热，空调调高一度也很好。", "高温天，多补点水。"],
  cold: ["降温了，多穿一件。", "冷，杯子换成热水吧。", "天冷，听点热的。"],
};

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 每日问候：同一天同城市稳定，跨天换一句 */
export function pickGreeting(
  now: Date,
  cityName: string,
  group: WeatherGroup
): { greeting: string; line: string } {
  const slot = timeSlotOf(now);
  const seed = hash(`${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}|${cityName}`);
  const g = GREETINGS[slot];
  const p = POOLS[group];
  return {
    greeting: g[seed % g.length],
    line: p[Math.floor(seed / 7) % p.length] ?? p[0],
  };
}

export function defaultGreeting(now: Date): string {
  const g = GREETINGS[timeSlotOf(now)];
  return g[0];
}

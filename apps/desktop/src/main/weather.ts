import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { City, WeatherDay, WeatherNow } from "../shared/types";
import { DEFAULT_CITY } from "../shared/defaults";
import { cityFromIpWho, cityLabel, isChineseCity, normalizeCity } from "../shared/city";

/* 天气缓存：30 分钟内直接用缓存；网络失败时回退到上次缓存并标记 stale */

const CACHE_TTL_MS = 30 * 60 * 1000;

function cacheFile(): string {
  return path.join(app.getPath("userData"), "weather-cache.json");
}

function cityKey(city: City): string {
  return `${city.latitude.toFixed(2)},${city.longitude.toFixed(2)}`;
}

function readCache(): Record<string, WeatherNow> {
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile(), "utf8")) as Record<string, WeatherNow>;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function writeCache(all: Record<string, WeatherNow>): void {
  try {
    const file = cacheFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all), "utf8");
    fs.renameSync(tmp, file);
  } catch {
    // 缓存写失败不影响本次返回
  }
}

/** 30 分钟缓存 + 离线回退：有新鲜缓存直接返回；否则请求 Open-Meteo，失败时返回旧缓存并置 stale */
export async function fetchWeather(input: City): Promise<WeatherNow> {
  const city = normalizeCity(input);
  const key = cityKey(city);
  const cached = readCache()[key];
  const sameCity = Boolean(cached && cityLabel(cached.city) === cityLabel(city));
  const fresh = cached && sameCity && !cached.stale && Date.now() - cached.updatedAt < CACHE_TTL_MS;
  if (fresh) return cached;
  try {
    const data = await fetchWeatherRemote(city);
    const all = readCache();
    all[key] = data;
    writeCache(all);
    return data;
  } catch (e) {
    // 离线回退时用当前请求的中文城市覆盖旧缓存里可能残留的英文地名
    if (cached) return { ...cached, city, stale: true };
    throw e;
  }
}

const CHONGQING: City = DEFAULT_CITY;

interface IpWhoResponse {
  success?: boolean;
  city?: string;
  region?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  timezone?: { id?: string };
}

export async function resolveLocationByIp(): Promise<{ city: City; source: "ip" | "fallback" }> {
  try {
    // ipwho.is 需显式指定中文；未带语言时返回 Yuzhong / Chongqing Shi 等英文拼音
    const res = await fetch("https://ipwho.is/?lang=zh-CN", { signal: AbortSignal.timeout(6000) });
    const data = (await res.json()) as IpWhoResponse;
    const city = cityFromIpWho(data);
    if (city) return { city, source: "ip" };
  } catch {
    // 落到默认城市
  }
  return { city: CHONGQING, source: "fallback" };
}

interface GeoResult {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  timezone?: string;
}

export async function geocodeCity(query: string): Promise<City[]> {
  const q = String(query || "").trim();
  if (!q) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=zh&format=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`城市搜索失败（${res.status}）`);
  const data = (await res.json()) as { results?: GeoResult[] };
  return (data.results ?? [])
    .map((r) =>
      normalizeCity({
        name: r.name,
        latitude: r.latitude,
        longitude: r.longitude,
        admin1: r.admin1,
        timezone: r.timezone,
      })
    )
    .filter((c) => isChineseCity(c));
}

interface ForecastResponse {
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    weather_code?: number;
    is_day?: number;
    wind_speed_10m?: number;
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    sunrise?: string[];
    sunset?: string[];
    precipitation_probability_max?: (number | null)[];
  };
}

async function fetchWeatherRemote(city: City): Promise<WeatherNow> {
  const params = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    current: "temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "3",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`天气服务返回 ${res.status}`);
  const data = (await res.json()) as ForecastResponse;
  const cur = data.current ?? {};
  const daily = data.daily ?? {};
  const days: WeatherDay[] = (daily.time ?? []).map((date, i) => ({
    date,
    code: Number(daily.weather_code?.[i] ?? 0),
    high: Math.round(Number(daily.temperature_2m_max?.[i] ?? 0)),
    low: Math.round(Number(daily.temperature_2m_min?.[i] ?? 0)),
    precipProb: Math.round(Number(daily.precipitation_probability_max?.[i] ?? 0)),
  }));
  return {
    city,
    temperature: Math.round(Number(cur.temperature_2m ?? 0)),
    apparent: Math.round(Number(cur.apparent_temperature ?? 0)),
    code: Number(cur.weather_code ?? 0),
    isDay: Number(cur.is_day ?? 1) === 1,
    windSpeed: Number(cur.wind_speed_10m ?? 0),
    high: days[0]?.high ?? 0,
    low: days[0]?.low ?? 0,
    precipProb: days[0]?.precipProb ?? 0,
    sunrise: daily.sunrise?.[0] ?? "",
    sunset: daily.sunset?.[0] ?? "",
    days,
    updatedAt: Date.now(),
  };
}

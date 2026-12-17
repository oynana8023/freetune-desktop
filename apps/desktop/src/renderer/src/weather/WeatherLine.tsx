import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  MapPin,
  Search,
  Sun,
  X,
} from "lucide-react";
import type { City, WeatherNow } from "../../../shared/types";
import { errMessage, unwrap } from "../api";
import { pickGreeting, weatherGroupOf, weatherLabel } from "../../../shared/greeting";

export function WeatherIcon({ code, size = 16 }: { code: number; size?: number }) {
  const props = { size, strokeWidth: 1.5, "aria-hidden": true } as const;
  if (code === 0) return <Sun {...props} />;
  if (code === 1 || code === 2) return <CloudSun {...props} />;
  if (code === 3) return <Cloud {...props} />;
  if (code === 45 || code === 48) return <CloudFog {...props} />;
  if (code >= 51 && code <= 57) return <CloudDrizzle {...props} />;
  if (code >= 95) return <CloudLightning {...props} />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return <CloudSnow {...props} />;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return <CloudRain {...props} />;
  return <Cloud {...props} />;
}

function fmtHm(iso: string): string {
  const m = /T(\d{2}:\d{2})/.exec(iso || "");
  return m ? m[1] : "--:--";
}

function dayLabel(i: number, date: string): string {
  if (i === 0) return "今天";
  if (i === 1) return "明天";
  const d = new Date(`${date}T00:00:00`);
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()] ?? "";
}

interface Props {
  weather: WeatherNow | null;
  /** 由上层 useDailyGreeting 给出的当天句子；不传则按当前时间即时取一句 */
  line?: string;
  onPickCity: (city: City) => void;
}

/** 发现页天气行：`重庆 · 小雨 18° —— 一句问候`，点开看详情/改城市；无数据时整行不显示 */
export function WeatherLine({ weather, line, onPickCity }: Props) {
  const [open, setOpen] = useState(false);
  const [updatedLabel, setUpdatedLabel] = useState("");

  useEffect(() => {
    if (!weather) return;
    const d = new Date(weather.updatedAt);
    setUpdatedLabel(`更新于 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
  }, [weather]);

  if (!weather) return null;
  const group = weatherGroupOf(weather.code, weather.high);
  const lineText = line ?? pickGreeting(new Date(), weather.city.name, group).line;

  return (
    <div className="weather-wrap">
      <button
        type="button"
        className="weather-line"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <MapPin size={14} strokeWidth={1.5} aria-hidden />
        <span>
          {weather.city.name} · {weatherLabel(weather.code)} {weather.temperature}°
        </span>
        <span className="weather-line-sep" aria-hidden>
          ——
        </span>
        <span className="weather-line-text">{lineText}</span>
      </button>
      {open && (
        <WeatherPopover
          weather={weather}
          updatedLabel={updatedLabel}
          onPickCity={(c) => {
            onPickCity(c);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function WeatherPopover({
  weather,
  updatedLabel,
  onPickCity,
  onClose,
}: {
  weather: WeatherNow;
  updatedLabel: string;
  onPickCity: (city: City) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [cities, setCities] = useState<City[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const runSearch = async (e: FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    setSearching(true);
    setError(null);
    try {
      setCities(unwrap(await window.freetune.weather.geocode(query)));
    } catch (err) {
      setError(errMessage(err));
      setCities(null);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="popover weather-pop" ref={ref} role="dialog" aria-label="天气详情">
      <div className="weather-pop-head">
        <div>
          <div className="weather-pop-city">
            {weather.city.name}
            {weather.city.admin1 && weather.city.admin1 !== weather.city.name
              ? ` · ${weather.city.admin1}`
              : ""}
          </div>
          <div className="weather-pop-now">
            <WeatherIcon code={weather.code} size={20} />
            <span className="num">{weather.temperature}°</span>
            <span>{weatherLabel(weather.code)}</span>
          </div>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭天气详情">
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>

      <dl className="weather-stats">
        <div>
          <dt>体感</dt>
          <dd className="num">{weather.apparent}°</dd>
        </div>
        <div>
          <dt>最高 / 最低</dt>
          <dd className="num">
            {weather.high}° / {weather.low}°
          </dd>
        </div>
        <div>
          <dt>降水概率</dt>
          <dd className="num">{weather.precipProb}%</dd>
        </div>
        <div>
          <dt>风速</dt>
          <dd className="num">{Math.round(weather.windSpeed)} km/h</dd>
        </div>
        <div>
          <dt>日出</dt>
          <dd className="num">{fmtHm(weather.sunrise)}</dd>
        </div>
        <div>
          <dt>日落</dt>
          <dd className="num">{fmtHm(weather.sunset)}</dd>
        </div>
      </dl>

      <ul className="weather-days">
        {weather.days.map((d, i) => (
          <li key={d.date}>
            <span>{dayLabel(i, d.date)}</span>
            <span className="weather-day-cond">
              <WeatherIcon code={d.code} size={14} />
              {weatherLabel(d.code)}
            </span>
            <span className="num">
              {d.low}° / {d.high}°
            </span>
          </li>
        ))}
      </ul>

      <form className="weather-city-form" onSubmit={runSearch}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="换个城市，比如 杭州"
          aria-label="搜索城市"
        />
        <button type="submit" className="btn-quiet" disabled={searching || !q.trim()}>
          <Search size={14} strokeWidth={1.5} aria-hidden />
          {searching ? "搜索中" : "搜索"}
        </button>
      </form>
      {error && <p className="form-error">{error}</p>}
      {cities &&
        (cities.length ? (
          <ul className="city-list">
            {cities.map((c) => (
              <li key={`${c.latitude},${c.longitude}`}>
                <button type="button" className="city-item" onClick={() => onPickCity(c)}>
                  <span>{c.name}</span>
                  <span className="city-sub">{c.admin1 ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="form-hint">没找到这个地方，换个说法试试</p>
        ))}

      <div className="weather-updated">
        {updatedLabel}
        {weather.stale ? " · 离线缓存" : ""} · 数据来自 Open-Meteo
      </div>
    </div>
  );
}

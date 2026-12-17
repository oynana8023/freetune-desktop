import { useState, type FormEvent } from "react";
import { ArrowRight, Search } from "lucide-react";
import type { City, WeatherNow } from "../../../shared/types";
import { defaultGreeting, pickGreeting, weatherGroupOf } from "../weather/greeting";
import { WeatherLine } from "../weather/WeatherLine";

interface Props {
  weather: WeatherNow | null;
  pluginCount: number;
  pluginsError: boolean;
  onPickCity: (city: City) => void;
  onStartSearch: (query: string) => void;
}

export function DiscoverPage({ weather, pluginCount, pluginsError, onPickCity, onStartSearch }: Props) {
  const [q, setQ] = useState("");
  const now = new Date();
  const greeting = weather
    ? pickGreeting(now, weather.city.name, weatherGroupOf(weather.code, weather.high)).greeting
    : defaultGreeting(now);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (query) onStartSearch(query);
  };

  return (
    <div className="page discover">
      <header className="discover-head">
        <h1 className="discover-greeting">{greeting}</h1>
        <WeatherLine weather={weather} onPickCity={onPickCity} />
      </header>

      <form className="discover-search" onSubmit={submit} role="search">
        <Search size={18} strokeWidth={1.5} aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索歌曲、歌手"
          aria-label="搜索歌曲"
        />
        <button type="submit" className="btn-primary" disabled={!q.trim()}>
          搜索
          <ArrowRight size={15} strokeWidth={1.5} aria-hidden />
        </button>
      </form>

      <section className="discover-note" aria-label="使用提示">
        <h2 className="section-title">从一首歌开始</h2>
        <p>输入歌名或歌手，回车就播放。播放栏右侧的歌词按钮可以看同步歌词。</p>
        <p className="discover-sources">
          {pluginsError
            ? "音源加载失败，搜索暂时不可用。检查网络后重启试试。"
            : pluginCount > 0
              ? `已接入 ${pluginCount} 个音源，搜索时可以在右上角切换。`
              : "正在连接音源…"}
        </p>
      </section>
    </div>
  );
}

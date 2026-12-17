import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import type { MusicItem, PluginMeta } from "../../../shared/types";
import { errMessage, unwrap } from "../api";
import { SongRow } from "../components/SongRow";

const PREFERRED_PLATFORMS = ["kg-lite", "ne-source", "qq-source", "kg-source", "demo-full"];

interface Props {
  plugins: PluginMeta[];
  initialQuery: string;
  activeItemId?: string;
  favoriteKeys: Set<string>;
  onPlay: (item: MusicItem, list: MusicItem[]) => void;
  onToggleFavorite: (item: MusicItem) => void;
}

export function SearchPage({ plugins, initialQuery, activeItemId, favoriteKeys, onPlay, onToggleFavorite }: Props) {
  const searchPlugins = useMemo(() => plugins.filter((p) => p.capabilities.includes("search")), [plugins]);
  const [platform, setPlatform] = useState("");
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<MusicItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const lastRunRef = useRef("");

  const defaultPlatform = useMemo(() => {
    const hit = PREFERRED_PLATFORMS.map((p) => searchPlugins.find((x) => x.platform === p)).find(Boolean);
    return hit?.platform ?? searchPlugins[0]?.platform ?? "";
  }, [searchPlugins]);

  useEffect(() => {
    if (!platform && defaultPlatform) setPlatform(defaultPlatform);
  }, [platform, defaultPlatform]);

  const runSearch = useCallback(async (query: string, plt: string) => {
    const text = query.trim();
    if (!text || !plt) return;
    const token = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = unwrap(await window.freetune.plugins.search(plt, text, 1, "music"));
      if (token !== seqRef.current) return;
      setResults(Array.isArray(res?.data) ? res.data : []);
    } catch (e) {
      if (token !== seqRef.current) return;
      setResults(null);
      setError(errMessage(e));
    } finally {
      if (token === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const text = initialQuery.trim();
    if (!text || !platform) return;
    const key = `${platform}|${text}`;
    if (lastRunRef.current === key) return;
    lastRunRef.current = key;
    setQ(text);
    void runSearch(text, platform);
  }, [initialQuery, platform, runSearch]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = q.trim();
    if (text && platform) void runSearch(text, platform);
  };

  const keyword = q.trim();

  return (
    <div className="page search-page">
      <form className="search-bar" onSubmit={submit} role="search">
        <Search size={18} strokeWidth={1.5} aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索歌曲、歌手"
          aria-label="搜索歌曲"
          autoFocus
        />
        {searchPlugins.length > 0 && (
          <select
            className="search-source"
            value={platform}
            aria-label="选择音源"
            onChange={(e) => {
              const next = e.target.value;
              setPlatform(next);
              const text = q.trim();
              if (text) void runSearch(text, next);
            }}
          >
            {searchPlugins.map((p) => (
              <option key={p.platform} value={p.platform}>
                {p.name} {p.version}
              </option>
            ))}
          </select>
        )}
        <button type="submit" className="btn-primary" disabled={loading || !keyword || !platform}>
          {loading ? "搜索中" : "搜索"}
        </button>
      </form>

      {loading && (
        <div className="search-state" role="status">
          <p>正在搜索「{keyword}」…</p>
        </div>
      )}

      {!loading && error && (
        <div className="search-state is-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn-quiet" onClick={() => void runSearch(q, platform)}>
            重试
          </button>
        </div>
      )}

      {!loading && !error && results === null && (
        <div className="search-state">
          <p>输入歌名或歌手，按回车就开始找。</p>
        </div>
      )}

      {!loading && !error && results !== null && results.length === 0 && (
        <div className="search-state">
          <p>没有找到「{keyword}」相关的歌，换个关键词试试。</p>
        </div>
      )}

      {!loading && !error && results && results.length > 0 && (
        <section aria-label="搜索结果">
          <p className="search-count num">找到 {results.length} 首</p>
          <div className="song-list">
            {results.map((item, i) => (
              <SongRow
                key={`${item.id}-${i}`}
                item={item}
                index={i}
                active={item.id === activeItemId}
                favorite={favoriteKeys.has(`${item.platform}:${item.id}`)}
                onPlay={() => onPlay(item, results)}
                onToggleFavorite={() => onToggleFavorite(item)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

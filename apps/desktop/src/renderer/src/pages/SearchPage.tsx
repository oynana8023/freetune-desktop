import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import type { MusicItem, PluginMeta } from "../../../shared/types";
import { ApiError, errMessage, unwrap } from "../api";
import { SongRow } from "../components/SongRow";
import { MediaCard } from "../components/MediaCard";
import { platformOf, SEARCH_TYPE_LABELS, type DetailTarget, type MvRequest } from "../normalize";

const PREFERRED_PLATFORMS = ["kg-lite", "ne-source", "qq-source", "kg-source", "demo-full"];

interface Props {
  plugins: PluginMeta[];
  initialQuery: string;
  activeItemId?: string;
  favoriteKeys: Set<string>;
  onPlay: (item: MusicItem, list: MusicItem[]) => void;
  onToggleFavorite: (item: MusicItem) => void;
  onOpenDetail: (d: DetailTarget) => void;
  onOpenMv: (req: MvRequest) => void;
  onNeedLogin: (platform: string) => void;
}

export function SearchPage({
  plugins,
  initialQuery,
  activeItemId,
  favoriteKeys,
  onPlay,
  onToggleFavorite,
  onOpenDetail,
  onOpenMv,
  onNeedLogin,
}: Props) {
  const searchPlugins = useMemo(() => plugins.filter((p) => p.capabilities.includes("search")), [plugins]);
  const [platform, setPlatform] = useState("");
  const [type, setType] = useState("music");
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<MusicItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const seqRef = useRef(0);
  const lastRunRef = useRef("");

  const defaultPlatform = useMemo(() => {
    const hit = PREFERRED_PLATFORMS.map((p) => searchPlugins.find((x) => x.platform === p)).find(Boolean);
    return hit?.platform ?? searchPlugins[0]?.platform ?? "";
  }, [searchPlugins]);

  useEffect(() => {
    if (!platform && defaultPlatform) setPlatform(defaultPlatform);
  }, [platform, defaultPlatform]);

  const currentPlugin = useMemo(() => plugins.find((p) => p.platform === platform), [plugins, platform]);
  const types = useMemo(() => {
    const raw = currentPlugin?.searchTypes?.length ? currentPlugin.searchTypes : ["music"];
    const known = raw.filter((t) => SEARCH_TYPE_LABELS[t]);
    return known.length ? known : ["music"];
  }, [currentPlugin]);

  // 切换音源后当前类型不受支持 → 回到单曲
  useEffect(() => {
    if (!types.includes(type)) setType("music");
  }, [types, type]);

  const runSearch = useCallback(async (query: string, plt: string, kind: string) => {
    const text = query.trim();
    if (!text || !plt) return;
    const token = ++seqRef.current;
    setLoading(true);
    setError(null);
    setErrorCode(null);
    try {
      const res = unwrap(await window.freetune.plugins.search(plt, text, 1, kind));
      if (token !== seqRef.current) return;
      const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      setResults(list);
    } catch (e) {
      if (token !== seqRef.current) return;
      setResults(null);
      setError(errMessage(e));
      setErrorCode(e instanceof ApiError ? e.code : null);
    } finally {
      if (token === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const text = initialQuery.trim();
    if (!text || !platform) return;
    const key = `${platform}|${text}|${type}`;
    if (lastRunRef.current === key) return;
    lastRunRef.current = key;
    setQ(text);
    void runSearch(text, platform, type);
  }, [initialQuery, platform, type, runSearch]);

  // 类型/音源切换后，已有查询词时自动重搜
  useEffect(() => {
    const text = q.trim();
    if (!text || !platform || !results && !error) return;
    const key = `${platform}|${text}|${type}`;
    if (lastRunRef.current === key) return;
    lastRunRef.current = key;
    void runSearch(text, platform, type);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, platform]);

  const rerun = () => {
    lastRunRef.current = `${platform}|${q.trim()}|${type}`;
    void runSearch(q, platform, type);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    rerun();
  };

  const keyword = q.trim();
  const needsLogin = Boolean(errorCode && errorCode.startsWith("AUTH_"));
  const unit = SEARCH_TYPE_LABELS[type] ?? "单曲";
  const emptyText =
    type === "mv"
      ? `没有找到「${keyword}」相关的 MV，换个关键词试试。`
      : `没有找到「${keyword}」相关的${type === "music" || type === "lyric" ? "歌" : unit}，换个关键词试试。`;

  return (
    <div className="page search-page">
      <form className="search-bar" onSubmit={submit} role="search">
        <Search size={18} strokeWidth={1.5} aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={type === "mv" ? "搜索 MV" : type === "lyric" ? "输入一句歌词" : "搜索歌曲、歌手"}
          aria-label="搜索"
          autoFocus
        />
        {searchPlugins.length > 0 && (
          <select
            className="search-source"
            value={platform}
            aria-label="选择音源"
            onChange={(e) => setPlatform(e.target.value)}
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

      <div className="lib-tabs search-tabs" role="tablist" aria-label="搜索类型">
        {types.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={type === t}
            className={`lib-tab${type === t ? " is-active" : ""}`}
            onClick={() => setType(t)}
          >
            {SEARCH_TYPE_LABELS[t]}
          </button>
        ))}
      </div>

      {loading && (
        <div className="search-state" role="status">
          <p>正在搜索「{keyword}」…</p>
        </div>
      )}

      {!loading && error && (
        <div className="search-state is-error" role="alert">
          <p>{error}</p>
          <div className="state-actions">
            {needsLogin && (
              <button type="button" className="btn-quiet" onClick={() => onNeedLogin(platform)}>
                去登录
              </button>
            )}
            <button type="button" className="btn-quiet" onClick={rerun}>
              重试
            </button>
          </div>
        </div>
      )}

      {!loading && !error && results === null && (
        <div className="search-state">
          <p>输入歌名或歌手，按回车就开始找。</p>
        </div>
      )}

      {!loading && !error && results !== null && results.length === 0 && (
        <div className="search-state">
          <p>{emptyText}</p>
        </div>
      )}

      {!loading && !error && results && results.length > 0 && (
        <section aria-label="搜索结果">
          <p className="search-count num">
            找到 {results.length} {type === "music" || type === "lyric" ? "首" : type === "mv" ? "个 MV" : `个${unit}`}
          </p>
          {type === "music" || type === "lyric" ? (
            <div className="song-list">
              {results.map((item, i) => (
                <SongRow
                  key={`${item.id}-${i}`}
                  item={item}
                  index={i}
                  active={item.id === activeItemId}
                  favorite={favoriteKeys.has(`${item.platform}:${item.id}`)}
                  matchText={type === "lyric" ? String(item.lyricMatch ?? "") : undefined}
                  onOpenMv={
                    type === "music" && currentPlugin?.capabilities.includes("mv")
                      ? () => onOpenMv({ platform: platformOf(item, platform), item })
                      : undefined
                  }
                  onPlay={() => onPlay(item, results)}
                  onToggleFavorite={() => onToggleFavorite(item)}
                />
              ))}
            </div>
          ) : (
            <div className="media-grid">
              {results.map((row, i) => {
                const plt = platformOf(row, platform);
                if (type === "mv") {
                  return (
                    <MediaCard
                      key={`${row.id}-${i}`}
                      kind="mv"
                      item={row}
                      onOpen={() => onOpenMv({ platform: plt, mv: row })}
                    />
                  );
                }
                const kind = type === "album" ? "album" : type === "sheet" ? "sheet" : "artist";
                return (
                  <MediaCard
                    key={`${row.id}-${i}`}
                    kind={kind}
                    item={row}
                    onOpen={() =>
                      onOpenDetail({
                        kind: kind === "sheet" ? "playlist" : kind,
                        platform: plt,
                        item: row,
                      })
                    }
                  />
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

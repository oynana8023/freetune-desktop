import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import type { MusicItem, PluginMeta } from "../../../shared/types";
import { ApiError, errMessage, unwrap } from "../api";
import { SongRow } from "../components/SongRow";
import { MediaCard } from "../components/MediaCard";
import { pickPreferred, platformOf, SEARCH_TYPE_LABELS, type DetailTarget, type MvRequest } from "../normalize";

const HISTORY_KEY = "ft.searchHistory";
const MAX_HISTORY = 8;

function readHistory(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, MAX_HISTORY) : [];
  } catch {
    return [];
  }
}

function rememberSearch(text: string): string[] {
  const next = [text, ...readHistory().filter((x) => x !== text)].slice(0, MAX_HISTORY);
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // 存储不可用时仅本次会话有效
  }
  return next;
}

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
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [isEnd, setIsEnd] = useState(true);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => readHistory());
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const seqRef = useRef(0);
  const lastRunRef = useRef("");
  const searchedRef = useRef({ query: "", plt: "", kind: "music" });

  const defaultPlatform = useMemo(() => pickPreferred(searchPlugins)?.platform ?? "", [searchPlugins]);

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

  const runSearch = useCallback(async (query: string, plt: string, kind: string, pageNo = 1, append = false) => {
    const text = query.trim();
    if (!text || !plt) return;
    const token = ++seqRef.current;
    searchedRef.current = { query: text, plt, kind };
    setSearchHistory(rememberSearch(text));
    if (append) {
      setLoadingMore(true);
      setMoreError(null);
    } else {
      setLoading(true);
      setError(null);
      setErrorCode(null);
    }
    try {
      const res = unwrap(await window.freetune.plugins.search(plt, text, pageNo, kind));
      if (token !== seqRef.current) return;
      const raw = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      const end = Array.isArray(res) ? true : res?.isEnd !== false;
      if (append) {
        setResults((prev) => {
          const list = prev ?? [];
          const seen = new Set(list.map((x) => `${x.platform}:${x.id}`));
          return [...list, ...raw.filter((x) => !seen.has(`${x.platform}:${x.id}`))];
        });
        setPage(pageNo);
        setIsEnd(end || raw.length === 0);
      } else {
        setResults(raw);
        setPage(1);
        setIsEnd(end);
        setMoreError(null);
      }
    } catch (e) {
      if (token !== seqRef.current) return;
      if (append) {
        setMoreError(errMessage(e));
      } else {
        setResults(null);
        setError(errMessage(e));
        setErrorCode(e instanceof ApiError ? e.code : null);
      }
    } finally {
      if (token === seqRef.current) {
        if (append) setLoadingMore(false);
        else setLoading(false);
      }
    }
  }, []);

  const loadMore = useCallback(() => {
    const last = searchedRef.current;
    if (loading || loadingMore || isEnd || !last.query) return;
    void runSearch(last.query, last.plt, last.kind, page + 1, true);
  }, [isEnd, loading, loadingMore, page, runSearch]);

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

  // 输入防抖：停止输入约 450ms 后自动搜索；回车/切换类型/点历史会立即执行并置 lastRunRef，定时器自然跳过
  useEffect(() => {
    const text = q.trim();
    if (!text || !platform) return;
    const key = `${platform}|${text}|${type}`;
    if (lastRunRef.current === key) return;
    const timer = window.setTimeout(() => {
      if (lastRunRef.current === key) return;
      lastRunRef.current = key;
      void runSearch(text, platform, type);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [q, platform, type, runSearch]);

  const rerun = () => {
    lastRunRef.current = `${platform}|${q.trim()}|${type}`;
    void runSearch(q, platform, type);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    rerun();
  };

  const clearSearchHistory = () => {
    try {
      window.localStorage.removeItem(HISTORY_KEY);
    } catch {
      // 忽略
    }
    setSearchHistory([]);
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
          {searchHistory.length > 0 && (
            <div className="search-history" aria-label="最近搜索">
              <div className="search-history-head">
                <span>最近搜索</span>
                <button type="button" className="btn-quiet" onClick={clearSearchHistory}>
                  清空
                </button>
              </div>
              <div className="search-history-chips">
                {searchHistory.map((text) => (
                  <button
                    key={text}
                    type="button"
                    className="search-history-chip"
                    onClick={() => {
                      setQ(text);
                      lastRunRef.current = `${platform}|${text}|${type}`;
                      void runSearch(text, platform, type);
                    }}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          )}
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

      {!loading && !error && results !== null && results.length > 0 && !isEnd && (
        <div className="search-more">
          {moreError ? (
            <div className="search-state is-error" role="alert">
              <p>加载更多失败：{moreError}</p>
              <button type="button" className="btn-quiet" onClick={loadMore}>
                重试
              </button>
            </div>
          ) : (
            <button type="button" className="btn-quiet search-more-btn" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "加载中…" : "加载更多"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import type { MusicItem, PluginMeta } from "../../../shared/types";
import { ApiError, unwrap } from "../api";
import { friendlyError } from "../format";
import { SongRow } from "../components/SongRow";
import { MediaCard } from "../components/MediaCard";
import {
  isFreeListItem,
  normText,
  pickPreferred,
  platformOf,
  SEARCH_TYPE_LABELS,
  sortByPreferred,
  sourceTagLabel,
  type DetailTarget,
  type MvRequest,
} from "../normalize";

const HISTORY_KEY = "ft.searchHistory";
const MAX_HISTORY = 8;
const ALL_SOURCES = "__all__";
const HOT_KEYWORDS = ["晴天", "周杰伦", "林俊杰", "陈奕迅", "稻香", "夜曲", "起风了", "孤勇者"];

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

function resultListOf(res: unknown): MusicItem[] {
  if (Array.isArray(res)) return res as MusicItem[];
  const data = (res as { data?: MusicItem[] } | null | undefined)?.data;
  return Array.isArray(data) ? data : [];
}

function errorInfo(e: unknown): { message: string; code: string | null } {
  return { message: friendlyError(e, "搜索失败，请稍后重试"), code: e instanceof ApiError ? e.code : null };
}

interface PartialError {
  platform: string;
  name: string;
}

interface Props {
  plugins: PluginMeta[];
  pluginsLoaded?: boolean;
  initialQuery: string;
  /** 每次自增时聚焦并选中搜索框（Ctrl+F / 快捷键） */
  focusTick?: number;
  activeItemId?: string;
  favoriteKeys: Set<string>;
  onPlay: (item: MusicItem, list: MusicItem[]) => void;
  onToggleFavorite: (item: MusicItem) => void;
  onOpenDetail: (d: DetailTarget) => void;
  onOpenMv: (req: MvRequest) => void;
  onNeedLogin: (platform: string) => void;
  /** 空壳状态跳转插件中心 */
  onGoPlugins?: () => void;
  /** 该曲是否有可用 MV，用于决定是否显示行尾 MV 徽标 */
  canMv?: (item: MusicItem) => boolean;
}

export function SearchPage({
  plugins,
  pluginsLoaded = true,
  initialQuery,
  focusTick = 0,
  activeItemId,
  favoriteKeys,
  onPlay,
  onToggleFavorite,
  onOpenDetail,
  onOpenMv,
  onNeedLogin,
  onGoPlugins,
  canMv,
}: Props) {
  const searchPlugins = useMemo(() => plugins.filter((p) => p.capabilities.includes("search")), [plugins]);
  const [platform, setPlatformState] = useState<string>(ALL_SOURCES);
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
  const [errorPlatform, setErrorPlatform] = useState("");
  const [partialErrors, setPartialErrors] = useState<PartialError[]>([]);
  const [freeOnly, setFreeOnly] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const seqRef = useRef(0);
  const lastRunRef = useRef("");
  const searchedRef = useRef({ query: "", plt: "", kind: "music" });

  const defaultPlatform = useMemo(() => {
    const preferred = searchPlugins.find((p) => p.platform === "ne-source");
    return (preferred ?? pickPreferred(searchPlugins))?.platform ?? "";
  }, [searchPlugins]);

  const changePlatform = useCallback((next: string) => {
    setPlatformState(next);
  }, []);

  // 新会话默认「全部音源」；插件不足两个或当前单源缺失时回落到默认源
  useEffect(() => {
    if (!defaultPlatform) return;
    if (platform === ALL_SOURCES) {
      if (searchPlugins.length > 1) return;
      changePlatform(defaultPlatform);
      return;
    }
    if (!platform) {
      changePlatform(searchPlugins.length > 1 ? ALL_SOURCES : defaultPlatform);
      return;
    }
    if (!searchPlugins.some((p) => p.platform === platform)) changePlatform(defaultPlatform);
  }, [platform, defaultPlatform, searchPlugins, changePlatform]);

  useEffect(() => {
    if (!focusTick) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [focusTick]);

  const aggregate = platform === ALL_SOURCES;
  const currentPlugin = useMemo(
    () => (aggregate ? undefined : plugins.find((p) => p.platform === platform)),
    [plugins, platform, aggregate]
  );
  const types = useMemo(() => {
    if (aggregate) return ["music"];
    const raw = currentPlugin?.searchTypes?.length ? currentPlugin.searchTypes : ["music"];
    const known = raw.filter((t) => SEARCH_TYPE_LABELS[t]);
    return known.length ? known : ["music"];
  }, [currentPlugin, aggregate]);

  // 切换音源后当前类型不受支持 → 回到单曲
  useEffect(() => {
    if (!types.includes(type)) setType("music");
  }, [types, type]);

  // 聚合模式只合并单曲结果
  const runKind = aggregate ? "music" : type;

  const runSearch = useCallback(
    async (query: string, plt: string, kind: string, pageNo = 1, append = false) => {
      const text = query.trim();
      if (!text || !plt || searchPlugins.length === 0) return;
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
        setErrorPlatform("");
      }
      try {
        if (plt === ALL_SOURCES) {
          const targets = sortByPreferred(searchPlugins.filter((p) => p.capabilities.includes("search")));
          const settled = await Promise.allSettled(
            targets.map(async (p) => ({
              platform: p.platform,
              name: p.name,
              list: resultListOf(unwrap(await window.freetune.plugins.search(p.platform, text, 1, "music"))),
            }))
          );
          if (token !== seqRef.current) return;
          const merged: MusicItem[] = [];
          const seen = new Set<string>();
          const failures: (PartialError & { message: string; code: string | null })[] = [];
          settled.forEach((res, i) => {
            const p = targets[i];
            if (res.status === "rejected") {
              const info = errorInfo(res.reason);
              failures.push({ platform: p.platform, name: p.name, message: info.message, code: info.code });
              return;
            }
            for (const item of res.value.list) {
              const it = { ...item, platform: platformOf(item, p.platform) };
              const key = `${normText(it.title)}|${normText(it.artist)}`;
              if (seen.has(key)) continue;
              seen.add(key);
              merged.push(it);
            }
          });
          if (targets.length > 0 && failures.length === targets.length) {
            setResults(null);
            setPartialErrors([]);
            setError(failures[0]?.message || "搜索失败");
            setErrorCode(failures[0]?.code ?? null);
            setErrorPlatform(failures[0]?.platform ?? "");
            return;
          }
          setResults(merged);
          setPage(1);
          setIsEnd(true);
          setMoreError(null);
          setPartialErrors(failures.map((f) => ({ platform: f.platform, name: f.name })));
          return;
        }
        const res = unwrap(await window.freetune.plugins.search(plt, text, pageNo, kind));
        if (token !== seqRef.current) return;
        const raw = resultListOf(res);
        const end = Array.isArray(res) ? true : res?.isEnd !== false;
        setPartialErrors([]);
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
          setMoreError(friendlyError(e, "加载更多失败，请稍后重试"));
        } else {
          setResults(null);
          setPartialErrors([]);
          setError(friendlyError(e, "搜索失败，请稍后重试"));
          setErrorCode(e instanceof ApiError ? e.code : null);
          setErrorPlatform(plt === ALL_SOURCES ? "" : plt);
        }
      } finally {
        if (token === seqRef.current) {
          if (append) setLoadingMore(false);
          else setLoading(false);
        }
      }
    },
    [searchPlugins]
  );

  const loadMore = useCallback(() => {
    const last = searchedRef.current;
    if (loading || loadingMore || isEnd || !last.query || last.plt === ALL_SOURCES) return;
    void runSearch(last.query, last.plt, last.kind, page + 1, true);
  }, [isEnd, loading, loadingMore, page, runSearch]);

  useEffect(() => {
    const text = initialQuery.trim();
    if (!text || !platform || searchPlugins.length === 0) return;
    const key = `${platform}|${text}|${runKind}`;
    if (lastRunRef.current === key) return;
    lastRunRef.current = key;
    setQ(text);
    void runSearch(text, platform, runKind);
  }, [initialQuery, platform, runKind, runSearch, searchPlugins.length]);

  // 类型/音源切换后，已有查询词时自动重搜
  useEffect(() => {
    const text = q.trim();
    if (!text || !platform || searchPlugins.length === 0 || (!results && !error)) return;
    const key = `${platform}|${text}|${runKind}`;
    if (lastRunRef.current === key) return;
    lastRunRef.current = key;
    void runSearch(text, platform, runKind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKind, platform]);

  // 输入防抖：停止输入约 450ms 后自动搜索；回车/切换类型/点历史会立即执行并置 lastRunRef，定时器自然跳过
  useEffect(() => {
    const text = q.trim();
    if (!text || !platform || searchPlugins.length === 0) return;
    const key = `${platform}|${text}|${runKind}`;
    if (lastRunRef.current === key) return;
    const timer = window.setTimeout(() => {
      if (lastRunRef.current === key) return;
      lastRunRef.current = key;
      void runSearch(text, platform, runKind);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [q, platform, runKind, runSearch, searchPlugins.length]);

  const runQuery = (text: string) => {
    const value = text.trim();
    if (!value || !platform || searchPlugins.length === 0) return;
    setQ(value);
    lastRunRef.current = `${platform}|${value}|${runKind}`;
    void runSearch(value, platform, runKind);
  };

  const rerun = () => runQuery(q);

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
  const noPlugins = searchPlugins.length === 0;
  const showShell = noPlugins && pluginsLoaded;
  const needsLogin = Boolean(errorCode && errorCode.startsWith("AUTH_"));
  const unit = SEARCH_TYPE_LABELS[runKind] ?? "单曲";
  const filteredResults = useMemo(() => {
    if (!results) return null;
    if (runKind === "music" && freeOnly) return results.filter((item) => isFreeListItem(item));
    return results;
  }, [results, runKind, freeOnly]);
  const hiddenCount = results && filteredResults ? Math.max(0, results.length - filteredResults.length) : 0;
  const emptyText =
    runKind === "mv"
      ? `没有找到「${keyword}」相关的 MV，换个关键词试试。`
      : `没有找到「${keyword}」相关的${runKind === "music" || runKind === "lyric" ? "歌" : unit}，换个关键词试试。`;

  return (
    <div className="page search-page">
      <form className="search-bar" onSubmit={submit} role="search">
        <Search size={18} strokeWidth={1.5} aria-hidden />
        <input
          ref={inputRef}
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
            onChange={(e) => changePlatform(e.target.value)}
          >
            {searchPlugins.length > 1 && <option value={ALL_SOURCES}>全部音源</option>}
            {searchPlugins.map((p) => (
              <option key={p.platform} value={p.platform}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <button type="submit" className="btn-primary" disabled={loading || !keyword || noPlugins}>
          {loading ? "搜索中" : "搜索"}
        </button>
      </form>

      {!noPlugins && (
        <div className="lib-tabs search-tabs" role="tablist" aria-label="搜索类型">
          {types.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={runKind === t}
              className={`lib-tab${runKind === t ? " is-active" : ""}`}
              onClick={() => setType(t)}
            >
              {SEARCH_TYPE_LABELS[t]}
            </button>
          ))}
        </div>
      )}

      {!noPlugins && runKind === "music" && (
        <div className="search-options">
          <label className="search-free-toggle">
            <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} />
            <span>仅看免费可播</span>
          </label>
          <span className="search-hidden-hint num" role="status">
            {hiddenCount > 0 ? `已隐藏 ${hiddenCount} 首付费/会员曲` : ""}
          </span>
        </div>
      )}

      {noPlugins && !pluginsLoaded && !loading && (
        <div className="search-state" role="status">
          <p>正在连接音源…</p>
        </div>
      )}

      {showShell && !loading && (
        <div className="search-state">
          <p>当前还没有可用音源，需要订阅或安装音源插件后才能搜索和播放。</p>
          {onGoPlugins && (
            <div className="state-actions">
              <button type="button" className="btn-primary" onClick={onGoPlugins}>
                去插件中心
              </button>
            </div>
          )}
        </div>
      )}

      {loading && (
        <div className="search-state" role="status">
          <p>{aggregate && keyword ? `正在同时搜索全部音源「${keyword}」…` : keyword ? `正在搜索「${keyword}」…` : "正在搜索…"}</p>
        </div>
      )}

      {!loading && error && (
        <div className="search-state is-error" role="alert">
          <p>{error}</p>
          <div className="state-actions">
            {needsLogin && platform !== ALL_SOURCES && (
              <button type="button" className="btn-quiet" onClick={() => onNeedLogin(errorPlatform || platform)}>
                去登录
              </button>
            )}
            <button type="button" className="btn-quiet" onClick={rerun}>
              重试
            </button>
          </div>
        </div>
      )}

      {!loading && !error && partialErrors.length > 0 && (
        <div className="search-notice" role="status">
          <span>部分音源未返回结果：{partialErrors.map((p) => p.name).join("、")}</span>
          <button type="button" className="btn-quiet" onClick={rerun}>
            重试
          </button>
        </div>
      )}

      {!loading && !error && results === null && !noPlugins && (
        <div className="search-state">
          <p>输入歌名或歌手，按回车就开始找。</p>
          {searchHistory.length > 0 ? (
            <div className="search-history" aria-label="最近搜索">
              <div className="search-history-head">
                <span>最近搜索</span>
                <button type="button" className="btn-quiet" onClick={clearSearchHistory}>
                  清空
                </button>
              </div>
              <div className="search-history-chips">
                {searchHistory.map((text) => (
                  <button key={text} type="button" className="search-history-chip" onClick={() => runQuery(text)}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="search-history" aria-label="热门搜索">
              <div className="search-history-head">
                <span>热门搜索</span>
              </div>
              <div className="search-history-chips">
                {HOT_KEYWORDS.map((text) => (
                  <button key={text} type="button" className="search-history-chip" onClick={() => runQuery(text)}>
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

      {!loading && !error && results !== null && results.length > 0 && filteredResults && filteredResults.length === 0 && (
        <div className="search-state" role="status">
          <p>当前 {results.length} 首结果都带会员或付费标记，已按「仅看免费可播」隐藏。</p>
          <div className="state-actions">
            <button type="button" className="btn-quiet" onClick={() => setFreeOnly(false)}>
              显示全部结果
            </button>
          </div>
        </div>
      )}

      {!loading && !error && filteredResults && filteredResults.length > 0 && (
        <section aria-label="搜索结果">
          <p className="search-count num">
            找到 {filteredResults.length} {runKind === "music" || runKind === "lyric" ? "首" : runKind === "mv" ? "个 MV" : `个${unit}`}
          </p>
          {runKind === "music" || runKind === "lyric" ? (
            <div className="song-list">
              {filteredResults.map((item, i) => {
                const itemPlatform = platformOf(item, aggregate ? item.platform : platform);
                const showMv = runKind === "music" && (canMv ? canMv({ ...item, platform: itemPlatform }) : Boolean(currentPlugin?.capabilities.includes("mv")));
                return (
                  <SongRow
                    key={`${item.id}-${i}`}
                    item={item}
                    index={i}
                    active={item.id === activeItemId}
                    favorite={favoriteKeys.has(`${item.platform}:${item.id}`)}
                    matchText={runKind === "lyric" ? String(item.lyricMatch ?? "") : undefined}
                    sourceTag={aggregate && runKind === "music" ? sourceTagLabel(itemPlatform, plugins) : undefined}
                    onOpenMv={showMv ? () => onOpenMv({ platform: itemPlatform, item }) : undefined}
                    onPlay={() => onPlay(item, filteredResults)}
                    onToggleFavorite={() => onToggleFavorite(item)}
                  />
                );
              })}
            </div>
          ) : (
            <div className="media-grid">
              {filteredResults.map((row, i) => {
                const plt = platformOf(row, platform);
                if (runKind === "mv") {
                  return (
                    <MediaCard
                      key={`${row.id}-${i}`}
                      kind="mv"
                      item={row}
                      onOpen={() => onOpenMv({ platform: plt, mv: row })}
                    />
                  );
                }
                const kind = runKind === "album" ? "album" : runKind === "sheet" ? "sheet" : "artist";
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

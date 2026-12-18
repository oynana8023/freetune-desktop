import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { RefreshCw, Search, X } from "lucide-react";
import type { MusicItem, PluginMeta } from "../../../shared/types";
import { unwrap } from "../api";
import { friendlyError } from "../format";
import { normText, platformOf, type DetailTarget } from "../normalize";
import { ChipBar } from "../components/ChipBar";
import { MediaCard } from "../components/MediaCard";
import { SongRow } from "../components/SongRow";

interface Props {
  plugins: PluginMeta[];
  pluginsLoaded?: boolean;
  activeItemId?: string;
  favoriteKeys: Set<string>;
  onPlay: (item: MusicItem, list: MusicItem[]) => void;
  onToggleFavorite: (item: MusicItem) => void;
  onOpenDetail: (target: DetailTarget) => void;
  /** 空壳状态跳转插件中心 */
  onGoPlugins?: () => void;
}

interface Category {
  id: string;
  label: string;
  queries: string[];
  tagKeys: string[];
}

const CATEGORIES: Category[] = [
  { id: "all", label: "全部", queries: ["热门歌曲", "抖音热歌", "经典老歌"], tagKeys: [] },
  { id: "pop", label: "流行", queries: ["流行歌曲", "热门流行"], tagKeys: ["流行"] },
  { id: "folk", label: "民谣", queries: ["民谣歌曲", "民谣 热门"], tagKeys: ["民谣"] },
  { id: "rock", label: "摇滚", queries: ["摇滚歌曲", "摇滚 热门"], tagKeys: ["摇滚"] },
  { id: "electronic", label: "电子", queries: ["电子音乐", "电音 热门"], tagKeys: ["电子", "电音"] },
  { id: "rap", label: "说唱", queries: ["说唱歌曲", "中文说唱"], tagKeys: ["说唱", "嘻哈"] },
  { id: "light", label: "轻音乐", queries: ["轻音乐", "纯音乐"], tagKeys: ["轻音乐", "纯音乐"] },
];

const TOP_N = 20;

const keyNorm = normText;

function isFree(item: MusicItem): boolean {
  return Boolean(item && item.payType !== 1);
}

/** 免费听只信任 payType 能可靠反映匿名可播的源（酷狗概念版列表行会把需登录曲标成 0，不纳入） */
const FREE_PLATFORMS = ["ne-source", "qq-source", "kg-source"];

function orderedPlatforms(plugins: PluginMeta[]): PluginMeta[] {
  return plugins
    .filter((p) => !p.failed && FREE_PLATFORMS.includes(p.platform) && p.capabilities.includes("search"))
    .sort((a, b) => FREE_PLATFORMS.indexOf(a.platform) - FREE_PLATFORMS.indexOf(b.platform));
}

function trackKey(it: MusicItem): string {
  return `${keyNorm(it.title)}|${keyNorm(it.artist)}`;
}

/** 在某源搜关键词，只保留免费曲 */
async function searchFreeOne(platform: string, query: string): Promise<MusicItem[]> {
  const res = unwrap(await window.freetune.plugins.search(platform, query, 1, "music"));
  const list: MusicItem[] = Array.isArray(res) ? (res as MusicItem[]) : Array.isArray(res?.data) ? (res.data as MusicItem[]) : [];
  return list
    .filter((x) => x && isFree(x))
    .map((x) => ({ ...x, platform: platformOf(x, platform) }))
    .filter(isFree);
}

/** 多源多关键词聚合：轮询交错 + 去重 + 只留免费，最多 limit 首 */
async function collectFree(platforms: PluginMeta[], queries: string[], limit: number): Promise<{ items: MusicItem[]; failedAll: boolean }> {
  const jobs: Promise<MusicItem[]>[] = [];
  for (const q of queries) {
    for (const p of platforms.slice(0, 2)) jobs.push(searchFreeOne(p.platform, q));
  }
  if (!jobs.length) return { items: [], failedAll: true };
  const settled = await Promise.allSettled(jobs);
  const lists: MusicItem[][] = [];
  let okCount = 0;
  for (const s of settled) {
    if (s.status === "fulfilled") {
      okCount += 1;
      lists.push(s.value);
    }
  }
  if (okCount === 0) return { items: [], failedAll: true };
  const out: MusicItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; out.length < limit && i < 60; i += 1) {
    for (const l of lists) {
      const it = l[i];
      if (!it) continue;
      const k = trackKey(it);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(it);
      if (out.length >= limit) break;
    }
  }
  return { items: out, failedAll: false };
}

function pickRecPlatform(plugins: PluginMeta[]): string {
  const capable = plugins
    .filter((p) => !p.failed && FREE_PLATFORMS.includes(p.platform) && p.capabilities.includes("sheet"))
    .sort((a, b) => FREE_PLATFORMS.indexOf(a.platform) - FREE_PLATFORMS.indexOf(b.platform));
  return capable[0]?.platform ?? "";
}

/** 免费听独立页：仅免费可播；分类 chip + 专区内搜索 + 免费精选歌单 + 免费单曲 Top20 */
export function FreeListenPage({
  plugins,
  pluginsLoaded = true,
  activeItemId,
  favoriteKeys,
  onPlay,
  onToggleFavorite,
  onOpenDetail,
  onGoPlugins,
}: Props) {
  const platforms = useMemo(() => orderedPlatforms(plugins), [plugins]);
  const recPlatform = useMemo(() => pickRecPlatform(plugins), [plugins]);
  const noSource = platforms.length === 0 && recPlatform === "";

  const [cat, setCat] = useState("all");
  const [songs, setSongs] = useState<MusicItem[]>([]);
  const [songsLoading, setSongsLoading] = useState(false);
  const [songsError, setSongsError] = useState<string | null>(null);
  const [songsReload, setSongsReload] = useState(0);

  const [playlists, setPlaylists] = useState<{ platform: string; item: Record<string, unknown> }[]>([]);
  const [plLoading, setPlLoading] = useState(false);
  const [plError, setPlError] = useState<string | null>(null);
  const [plReload, setPlReload] = useState(0);

  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [results, setResults] = useState<MusicItem[]>([]);
  const [resultNote, setResultNote] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchReload, setSearchReload] = useState(0);
  const searchSeq = useRef(0);

  const activeCat = CATEGORIES.find((c) => c.id === cat) ?? CATEGORIES[0];

  // 分类 Top20：多关键词聚合 + 免费过滤
  useEffect(() => {
    if (submitted) return;
    if (!platforms.length) {
      setSongs([]);
      setSongsError(null);
      return;
    }
    let cancelled = false;
    setSongsLoading(true);
    setSongsError(null);
    void (async () => {
      try {
        let { items, failedAll } = await collectFree(platforms, activeCat.queries, TOP_N);
        // 分类映射不到内容 → 退回混排热门
        if (!failedAll && items.length === 0) {
          ({ items, failedAll } = await collectFree(platforms, CATEGORIES[0].queries, TOP_N));
        }
        if (cancelled) return;
        if (failedAll) {
          setSongs([]);
          setSongsError("免费歌曲加载失败，检查网络后重试");
        } else {
          setSongs(items);
        }
      } catch (e) {
        if (!cancelled) {
          setSongs([]);
          setSongsError(friendlyError(e, "免费歌曲加载失败，检查网络后重试"));
        }
      } finally {
        if (!cancelled) setSongsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platforms, activeCat, submitted, songsReload]);

  // 免费精选歌单：按分类映射音源 tag，映射不到用首个推荐
  useEffect(() => {
    if (submitted) return;
    if (!recPlatform) {
      setPlaylists([]);
      setPlError(null);
      return;
    }
    let cancelled = false;
    setPlLoading(true);
    setPlError(null);
    void (async () => {
      try {
        const tags = unwrap(await window.freetune.plugins.recommendTags(recPlatform));
        const pinned = tags?.pinned ? [tags.pinned] : [];
        const all = [...pinned, ...((tags?.data ?? []).flatMap((g) => g.data ?? []))];
        let tag: unknown = activeCat.tagKeys.map((k) => all.find((t) => String(t.title ?? "").includes(k))).find(Boolean);
        if (!tag) tag = tags?.pinned ?? tags?.data?.[0]?.data?.[0];
        if (!tag) {
          if (!cancelled) setPlaylists([]);
          return;
        }
        const res = unwrap(await window.freetune.plugins.recommendPlaylists(recPlatform, tag, 1));
        const list = Array.isArray(res?.data) ? (res.data as Record<string, unknown>[]) : [];
        if (!cancelled) setPlaylists(list.slice(0, 6).map((item) => ({ platform: recPlatform, item })));
      } catch (e) {
        if (!cancelled) {
          setPlaylists([]);
          setPlError(friendlyError(e, "免费歌单加载失败，检查网络后重试"));
        }
      } finally {
        if (!cancelled) setPlLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [recPlatform, activeCat, submitted, plReload]);

  // 专区内搜索：只留免费可播；无原版则给相关/其他版本
  useEffect(() => {
    if (!submitted) return;
    const q = submitted;
    if (!platforms.length) {
      setResults([]);
      setSearchError("没有可用的音源");
      return;
    }
    const token = ++searchSeq.current;
    setSearchLoading(true);
    setSearchError(null);
    setResults([]);
    setResultNote("");
    void (async () => {
      try {
        const first = await collectFree(platforms, [q], TOP_N);
        if (token !== searchSeq.current) return;
        if (first.failedAll) {
          setSearchError("搜索失败，检查网络后重试");
          return;
        }
        const qn = keyNorm(q);
        const exact = first.items.filter((x) => {
          const t = keyNorm(x.title);
          const a = keyNorm(x.artist);
          return (t && (t.includes(qn) || qn.includes(t))) || (a && a === qn);
        });
        if (exact.length > 0) {
          setResults(exact);
          setResultNote("");
          return;
        }
        // 无原版：再拉相关/其他版本
        const related = await collectFree(platforms, [`${q} 翻唱`, `${q} 女声版`], TOP_N);
        if (token !== searchSeq.current) return;
        const merged: MusicItem[] = [];
        const seen = new Set<string>();
        for (const it of [...first.items, ...related.items]) {
          const k = trackKey(it);
          if (seen.has(k)) continue;
          seen.add(k);
          merged.push(it);
          if (merged.length >= TOP_N) break;
        }
        if (merged.length > 0) {
          setResults(merged);
          setResultNote("没有找到免费原版，为你找到相关或其他版本");
        } else {
          setResults([]);
          setResultNote("");
          if (related.failedAll && first.items.length === 0) setSearchError("搜索失败，检查网络后重试");
        }
      } catch (e) {
        if (token !== searchSeq.current) return;
        setSearchError(friendlyError(e, "搜索失败，检查网络后重试"));
      } finally {
        if (token === searchSeq.current) setSearchLoading(false);
      }
    })();
  }, [submitted, platforms, searchReload]);

  const submitSearch = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      const q = input.trim();
      if (!q) return;
      setSubmitted(q);
      setSearchReload((n) => n + 1);
    },
    [input]
  );

  const exitSearch = () => {
    setSubmitted("");
    setInput("");
    setResults([]);
    setSearchError(null);
    setResultNote("");
  };

  const retry = () => {
    if (submitted) setSearchReload((n) => n + 1);
    else {
      setSongsReload((n) => n + 1);
      setPlReload((n) => n + 1);
    }
  };

  const chips = useMemo(() => CATEGORIES.map((c) => ({ id: c.id, title: c.label })), []);

  return (
    <div className="page discover free-listen">
      <header className="discover-head free-head">
        <div className="discover-hello">
          <h1 className="discover-greeting">免费听</h1>
        </div>
        <form className="free-search" role="search" onSubmit={submitSearch}>
          <Search size={16} strokeWidth={1.5} aria-hidden className="free-search-icon" />
          <input
            type="search"
            className="free-search-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="搜索歌曲、歌手"
            aria-label="搜索免费歌曲"
          />
          {input && (
            <button
              type="button"
              className="icon-btn free-search-clear"
              aria-label="清空搜索"
              onClick={() => {
                setInput("");
                if (submitted) exitSearch();
              }}
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          )}
          <button type="submit" className="btn-primary free-search-btn" disabled={!input.trim() || noSource}>
            搜索
          </button>
        </form>
      </header>

      {!submitted && !noSource && <ChipBar items={chips} value={cat} onChange={setCat} ariaLabel="免费听分类" />}

      {noSource ? (
        pluginsLoaded ? (
          <div className="free-state">
            <p>当前还没有可用音源，需要订阅或安装音源插件后才能浏览和播放免费歌曲。</p>
            {onGoPlugins && (
              <button type="button" className="btn-primary" onClick={onGoPlugins}>
                去插件中心
              </button>
            )}
          </div>
        ) : (
          <div className="free-state" role="status">
            <p>正在连接音源…</p>
          </div>
        )
      ) : submitted ? (
        <section className="discover-sec free-results" aria-label="免费听搜索结果">
          <div className="discover-sec-head lib-head-row">
            <h2 className="section-title">“{submitted}” 的免费结果</h2>
            <button type="button" className="btn-quiet sec-link" onClick={exitSearch}>
              <X size={14} strokeWidth={1.5} aria-hidden />
              返回免费听
            </button>
          </div>
          {resultNote && (
            <p className="free-note" role="status">
              {resultNote}
            </p>
          )}
          {searchLoading ? (
            <div className="song-list" aria-hidden>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div className="song-row is-skeleton" key={i}>
                  <span className="sk-block" style={{ width: 28, height: 12 }} />
                  <span className="sk-block" style={{ width: 36, height: 36, borderRadius: 8 }} />
                  <span className="sk-line sk-block" style={{ flex: 1 }} />
                </div>
              ))}
            </div>
          ) : searchError ? (
            <div className="free-state is-error" role="alert">
              <p>{searchError}</p>
              <button type="button" className="btn-quiet" onClick={retry}>
                <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                重试
              </button>
            </div>
          ) : results.length > 0 ? (
            <div className="song-list">
              {results.map((item, i) => (
                <SongRow
                  key={`${item.platform}-${item.id}-${i}`}
                  item={item}
                  index={i}
                  active={item.id === activeItemId}
                  favorite={favoriteKeys.has(`${item.platform}:${item.id}`)}
                  onPlay={() => onPlay(item, results)}
                  onToggleFavorite={() => onToggleFavorite(item)}
                />
              ))}
            </div>
          ) : (
            <div className="free-state" role="status">
              <p>没有找到可免费播放的歌曲</p>
              <button type="button" className="btn-quiet" onClick={() => setSearchReload((n) => n + 1)}>
                <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                重试
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="discover-sec" aria-label="免费精选">
            <div className="discover-sec-head lib-head-row">
              <h2 className="section-title">免费精选</h2>
            </div>
            {plLoading ? (
              <div className="media-grid" aria-hidden>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div className="media-card is-skeleton" key={i}>
                    <span className="media-card-cover sk-block" />
                    <span className="sk-line sk-block" />
                    <span className="sk-line sk-block" style={{ width: "60%" }} />
                  </div>
                ))}
              </div>
            ) : playlists.length > 0 ? (
              <div className="media-grid discover-recs-grid">
                {playlists.map((pl, i) => (
                  <MediaCard
                    key={`${String(pl.item.id ?? i)}-${i}`}
                    kind="sheet"
                    item={pl.item}
                    onOpen={() => onOpenDetail({ kind: "playlist", platform: pl.platform, item: pl.item, freeOnly: true })}
                  />
                ))}
              </div>
            ) : plError ? (
              <div className="free-state is-error" role="alert">
                <p>{plError}</p>
                <button type="button" className="btn-quiet" onClick={() => setPlReload((n) => n + 1)}>
                  <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                  重试
                </button>
              </div>
            ) : (
              <p className="free-state-inline">暂时没有可选歌单</p>
            )}
          </section>

          <section className="discover-sec" aria-label="免费热门">
            <div className="discover-sec-head lib-head-row">
              <h2 className="section-title">免费热门</h2>
              {songs.length > 0 && <span className="free-count num">{songs.length} 首</span>}
            </div>
            {songsLoading ? (
              <div className="song-list" aria-hidden>
                {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                  <div className="song-row is-skeleton" key={i}>
                    <span className="sk-block" style={{ width: 28, height: 12 }} />
                    <span className="sk-block" style={{ width: 36, height: 36, borderRadius: 8 }} />
                    <span className="sk-line sk-block" style={{ flex: 1 }} />
                  </div>
                ))}
              </div>
            ) : songsError ? (
              <div className="free-state is-error" role="alert">
                <p>{songsError}</p>
                <button type="button" className="btn-quiet" onClick={retry}>
                  <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                  重试
                </button>
              </div>
            ) : songs.length > 0 ? (
              <div className="song-list">
                {songs.map((item, i) => (
                  <SongRow
                    key={`${item.platform}-${item.id}-${i}`}
                    item={item}
                    index={i}
                    active={item.id === activeItemId}
                    favorite={favoriteKeys.has(`${item.platform}:${item.id}`)}
                    onPlay={() => onPlay(item, songs)}
                    onToggleFavorite={() => onToggleFavorite(item)}
                  />
                ))}
              </div>
            ) : (
              <div className="free-state" role="status">
                <p>这个分类暂时没有可免费播放的歌曲</p>
                <button type="button" className="btn-quiet" onClick={() => setSongsReload((n) => n + 1)}>
                  <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                  重试
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

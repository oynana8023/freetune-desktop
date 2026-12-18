import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Disc3, Link2, ListMusic, Music2, Play } from "lucide-react";
import type {
  City,
  ListPage,
  MusicItem,
  PluginMeta,
  RecommendTag,
  RecommendTags,
  RpcResult,
  TopListGroup,
  WeatherNow,
} from "../../../shared/types";
import { unwrap } from "../api";
import { friendlyError } from "../format";
import { coverSrc } from "../media";
import { useDailyGreeting } from "../weather/useDailyGreeting";
import { WeatherLine } from "../weather/WeatherLine";
import { MediaCard } from "../components/MediaCard";
import { MoodRadio } from "../components/MoodRadio";
import { ChipBar, type ChipGroup, type ChipItem } from "../components/ChipBar";
import {
  artworkOf,
  authorOf,
  platformOf,
  songsOf,
  titleOf,
  worksText,
  pickPreferred,
  type DetailTarget,
} from "../normalize";

interface Props {
  weather: WeatherNow | null;
  plugins: PluginMeta[];
  pluginsLoaded?: boolean;
  pluginsError: boolean;
  history: MusicItem[];
  onPickCity: (city: City) => void;
  onOpenImport: () => void;
  onPlayList: (list: MusicItem[]) => void;
  onPlayItem: (item: MusicItem, list: MusicItem[]) => void;
  onOpenDetail: (d: DetailTarget) => void;
  /** 空壳状态跳转插件中心 */
  onGoPlugins?: () => void;
}

type SubPage = { kind: "playlists"; tagId: string } | { kind: "ranks" } | null;

function pickPlatform(plugins: PluginMeta[], cap: "sheet" | "rank"): string {
  const capable = plugins.filter((p) => !p.failed && p.capabilities.includes(cap));
  return pickPreferred(capable)?.platform ?? "";
}

function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

function rankDesc(o: MusicItem): string {
  const r = o as unknown as Record<string, unknown>;
  return str(r.description) || str(r.updateFrequency) || authorOf(o) || worksText(o);
}

export function DiscoverPage({
  weather,
  plugins,
  pluginsLoaded = true,
  pluginsError,
  history,
  onPickCity,
  onOpenImport,
  onPlayList,
  onPlayItem,
  onOpenDetail,
  onGoPlugins,
}: Props) {
  const { greeting, line } = useDailyGreeting(weather);
  const [sub, setSub] = useState<SubPage>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const readyCount = useMemo(() => plugins.filter((p) => !p.failed).length, [plugins]);
  const emptyShell = pluginsLoaded && readyCount === 0;

  useEffect(() => {
    rootRef.current?.closest(".content")?.scrollTo({ top: 0 });
  }, [sub]);

  if (sub?.kind === "playlists") {
    return (
      <AllPlaylistsPage
        rootRef={rootRef}
        plugins={plugins}
        initialTagId={sub.tagId}
        onOpenDetail={onOpenDetail}
        onBack={() => setSub(null)}
      />
    );
  }
  if (sub?.kind === "ranks") {
    return <AllRanksPage rootRef={rootRef} plugins={plugins} onOpenDetail={onOpenDetail} onBack={() => setSub(null)} />;
  }

  return (
    <div className="page discover" ref={rootRef}>
      <header className="discover-head">
        <div className="discover-hello">
          <h1 className="discover-greeting">{greeting}</h1>
          <WeatherLine weather={weather} line={line} onPickCity={onPickCity} />
        </div>
        <button type="button" className="btn-quiet discover-import" onClick={onOpenImport}>
          <Link2 size={15} strokeWidth={1.5} aria-hidden />
          从链接导入
        </button>
      </header>

      {pluginsError && (
        <p className="discover-sec-state" role="alert">
          音源加载失败，检查网络后重启试试。
        </p>
      )}

      {emptyShell ? (
        <>
          <div className="discover-sec-state" role="status">
            <span>当前还没有可用音源，需要订阅或安装音源插件后才能推荐、搜索和播放歌曲。</span>
            {onGoPlugins && (
              <button type="button" className="btn-primary" onClick={onGoPlugins}>
                去插件中心
              </button>
            )}
          </div>
          <RecentShelf history={history} onPlayItem={onPlayItem} />
        </>
      ) : (
        <>
          <HeroSection plugins={plugins} history={history} onPlayList={onPlayList} onOpenDetail={onOpenDetail} />
          <MoodRadio plugins={plugins} weather={weather} onPlayList={onPlayList} />
          <RecommendSection
            plugins={plugins}
            onOpenDetail={onOpenDetail}
            onOpenAll={(tagId) => setSub({ kind: "playlists", tagId })}
          />
          <RankSection plugins={plugins} onOpenDetail={onOpenDetail} onPlayList={onPlayList} onOpenAll={() => setSub({ kind: "ranks" })} />
          <RecentShelf history={history} onPlayItem={onPlayItem} />
        </>
      )}
    </div>
  );
}

/* ---------- 骨架卡 ---------- */

function SkeletonCards({ count }: { count: number }) {
  return (
    <div className="media-grid" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div className="media-card is-skeleton" key={i}>
          <span className="media-card-cover sk-block" />
          <span className="sk-line sk-block" style={{ width: "82%" }} />
          <span className="sk-line sk-block" style={{ width: "56%" }} />
        </div>
      ))}
    </div>
  );
}

/* ---------- 今日精选 + 新碟速报 ---------- */

interface FreshState {
  status: "loading" | "ok" | "error";
  items: MusicItem[];
}

function findNewTag(tags: RecommendTags | null | undefined): RecommendTag | null {
  const all: RecommendTag[] = [];
  if (tags?.pinned) all.push(tags.pinned);
  for (const g of tags?.data ?? []) {
    for (const t of g?.data ?? []) {
      if (t && typeof t.id === "string") all.push(t);
    }
  }
  return all.find((t) => t.id === "__new" || /新碟|新专辑/.test(str(t.title))) ?? null;
}

async function settle<T>(p: Promise<RpcResult<T>>): Promise<{ ok: true; data: T } | { ok: false }> {
  try {
    return { ok: true, data: unwrap(await p) };
  } catch {
    return { ok: false };
  }
}

function FreshAlbumsCard({
  state,
  platform,
  onOpenDetail,
  onRetry,
}: {
  state: FreshState;
  platform: string;
  onOpenDetail: (d: DetailTarget) => void;
  onRetry: () => void;
}) {
  return (
    <aside className="fresh-card" aria-label="新碟速报" aria-busy={state.status === "loading"}>
      <header className="fresh-head">
        <h2 className="fresh-title">新碟速报</h2>
      </header>
      {state.status === "loading" ? (
        <div className="fresh-rows" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div className="fresh-row is-skeleton" key={i}>
              <span className="fresh-cover sk-block" />
              <span className="fresh-text">
                <span className="sk-line sk-block" style={{ width: "72%", marginTop: 0 }} />
                <span className="sk-line sk-block" style={{ width: "46%" }} />
              </span>
            </div>
          ))}
        </div>
      ) : state.status === "error" ? (
        <div className="fresh-state" role="alert">
          <span>新碟暂时没取到</span>
          <button type="button" className="btn-quiet" onClick={onRetry}>
            重试
          </button>
        </div>
      ) : state.items.length === 0 ? (
        <p className="fresh-state">这个音源暂时没有新碟。</p>
      ) : (
        <ul className="fresh-rows">
          {state.items.slice(0, 3).map((album, i) => {
            const plt = platformOf(album, platform);
            const cover = artworkOf(album);
            return (
              <li key={`${album.id ?? i}-${plt}`}>
                <button
                  type="button"
                  className="fresh-row"
                  onClick={() => onOpenDetail({ kind: "album", platform: plt, item: album })}
                  aria-label={`专辑 ${titleOf(album)}`}
                >
                  <span className="fresh-cover" aria-hidden>
                    {cover ? <img src={coverSrc(cover)} alt="" loading="lazy" /> : <Disc3 size={18} strokeWidth={1.5} />}
                  </span>
                  <span className="fresh-text">
                    <span className="fresh-name">{titleOf(album)}</span>
                    <span className="fresh-artist">{authorOf(album) || "未知歌手"}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

function HeroSection({
  plugins,
  history,
  onPlayList,
  onOpenDetail,
}: {
  plugins: PluginMeta[];
  history: MusicItem[];
  onPlayList: (list: MusicItem[]) => void;
  onOpenDetail: (d: DetailTarget) => void;
}) {
  const platform = useMemo(() => pickPlatform(plugins, "sheet"), [plugins]);
  const sourceName = plugins.find((p) => p.platform === platform)?.name ?? "";
  const [remote, setRemote] = useState<{ item: MusicItem } | null | undefined>(undefined);
  const [fresh, setFresh] = useState<FreshState>({ status: "loading", items: [] });
  const [freshKey, setFreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!platform) {
      setRemote(null);
      setFresh({ status: "ok", items: [] });
      return;
    }
    let cancelled = false;
    setRemote(undefined);
    setFresh({ status: "loading", items: [] });
    void (async () => {
      let tags: RecommendTags | null | undefined = null;
      try {
        tags = unwrap(await window.freetune.plugins.recommendTags(platform));
      } catch {
        if (!cancelled) {
          setRemote(null);
          setFresh({ status: "error", items: [] });
        }
        return;
      }
      if (cancelled) return;
      const heroTag = tags?.pinned ?? tags?.data?.[0]?.data?.[0] ?? null;
      const newTag = findNewTag(tags);
      const [heroRes, freshRes] = await Promise.all([
        heroTag ? settle<ListPage>(window.freetune.plugins.recommendPlaylists(platform, heroTag, 1)) : Promise.resolve(null),
        newTag ? settle<ListPage>(window.freetune.plugins.recommendPlaylists(platform, newTag, 1)) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      const first = heroRes?.ok && Array.isArray(heroRes.data?.data) ? (heroRes.data.data[0] ?? null) : null;
      setRemote(first ? { item: first } : null);
      if (!freshRes) setFresh({ status: "ok", items: [] });
      else if (freshRes.ok) {
        setFresh({ status: "ok", items: Array.isArray(freshRes.data?.data) ? freshRes.data.data.slice(0, 3) : [] });
      } else {
        setFresh({ status: "error", items: [] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, freshKey]);

  const recent = useMemo(
    () => history.filter((h) => h && h.title && h.id !== undefined).slice(0, 20),
    [history]
  );

  const hero = remote?.item ?? null;
  const fallback = recent.length > 0 ? recent[0] : null;

  const openHero = () => {
    if (!hero || !platform) return;
    const isAlbum = String(hero.id ?? "").includes("-al:");
    onOpenDetail({ kind: isAlbum ? "album" : "playlist", platform: platformOf(hero, platform), item: hero });
  };

  const playHero = async () => {
    if (!hero) {
      if (recent.length) onPlayList(recent);
      return;
    }
    if (!platform || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const isAlbum = String(hero.id ?? "").includes("-al:");
      const res = unwrap(
        isAlbum
          ? await window.freetune.plugins.albumInfo(platform, hero, 1)
          : await window.freetune.plugins.playlistInfo(platform, hero, 1)
      );
      const { list } = songsOf(res);
      if (!list.length) throw new Error("这里暂时没有可播放的歌");
      onPlayList(list);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  if (remote === undefined) {
    return (
      <div className="hero-row">
        <section className="hero-card is-loading" aria-label="今日精选" aria-busy="true">
          <div className="hero-text">
            <span className="sk-line sk-block" style={{ width: "64px" }} />
            <span className="sk-line sk-block" style={{ width: "56%", height: "26px", marginTop: "14px" }} />
            <span className="sk-line sk-block" style={{ width: "38%" }} />
          </div>
          <span className="hero-cover sk-block" />
        </section>
        {platform && (
          <FreshAlbumsCard state={fresh} platform={platform} onOpenDetail={onOpenDetail} onRetry={() => setFreshKey((k) => k + 1)} />
        )}
      </div>
    );
  }
  if (!hero && !fallback) return null;

  const title = hero ? titleOf(hero) : fallback ? titleOf(fallback) : "";
  const sub = hero
    ? [sourceName, worksText(hero)].filter(Boolean).join(" · ")
    : fallback
      ? [authorOf(fallback), "最近在听"].filter(Boolean).join(" · ")
      : "";
  const cover = hero ? artworkOf(hero) : fallback ? artworkOf(fallback) : "";

  return (
    <div className="hero-row">
      <section className="hero-card" aria-label="今日精选">
        <div className="hero-text">
          <p className="hero-kicker">{hero ? "今日精选" : "继续听"}</p>
          <h2 className="hero-title">{title}</h2>
          {sub && <p className="hero-sub">{sub}</p>}
          <div className="hero-actions">
            <button type="button" className="btn-primary hero-play" onClick={() => void playHero()} disabled={busy}>
              <Play size={16} strokeWidth={1.5} fill="currentColor" aria-hidden />
              {busy ? "正在准备…" : "立即播放"}
            </button>
            {hero && (
              <button type="button" className="btn-quiet hero-view" onClick={openHero}>
                查看
              </button>
            )}
          </div>
          {err && (
            <p className="hero-err" role="alert">
              {err}
            </p>
          )}
        </div>
        <div className="hero-cover">
          {cover ? <img src={coverSrc(cover)} alt="" /> : <ListMusic size={40} strokeWidth={1.5} aria-hidden />}
        </div>
      </section>
      {platform && (
        <FreshAlbumsCard state={fresh} platform={platform} onOpenDetail={onOpenDetail} onRetry={() => setFreshKey((k) => k + 1)} />
      )}
    </div>
  );
}

/* ---------- 推荐歌单 ---------- */

interface TagData {
  chips: ChipItem[];
  groups: ChipGroup[];
  raws: Record<string, RecommendTag>;
}

async function loadTagData(platform: string): Promise<TagData> {
  const res: RecommendTags | null | undefined = unwrap(await window.freetune.plugins.recommendTags(platform));
  const raws: Record<string, RecommendTag> = {};
  const chips: ChipItem[] = [];
  const seen = new Set<string>();
  const add = (t: RecommendTag | undefined, displayTitle?: string) => {
    if (!t || typeof t.id !== "string" || seen.has(t.id)) return;
    seen.add(t.id);
    raws[t.id] = t;
    chips.push({ id: t.id, title: displayTitle ?? (str(t.title) || t.id) });
  };
  if (res?.pinned) add(res.pinned, "全部");
  const groups: ChipGroup[] = [];
  for (const g of res?.data ?? []) {
    const items: ChipItem[] = [];
    for (const t of g?.data ?? []) {
      if (!t || typeof t.id !== "string") continue;
      add(t);
      if (!items.some((x) => x.id === t.id)) items.push({ id: t.id, title: str(t.title) || t.id });
    }
    if (items.length) groups.push({ title: str(g.title), items });
  }
  return { chips, groups, raws };
}

function RecommendSection({
  plugins,
  onOpenDetail,
  onOpenAll,
}: {
  plugins: PluginMeta[];
  onOpenDetail: (d: DetailTarget) => void;
  onOpenAll: (tagId: string) => void;
}) {
  const platform = useMemo(() => pickPlatform(plugins, "sheet"), [plugins]);
  const [tagData, setTagData] = useState<TagData | null>(null);
  const [tagsError, setTagsError] = useState<string | null>(null);
  const [tagId, setTagId] = useState("");
  const [items, setItems] = useState<MusicItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!platform) return;
    let cancelled = false;
    setTagsError(null);
    setTagData(null);
    void (async () => {
      try {
        const data = await loadTagData(platform);
        if (cancelled) return;
        setTagData(data);
        setTagId((prev) => (prev && data.raws[prev] ? prev : (data.chips[0]?.id ?? "")));
      } catch (e) {
        if (!cancelled) setTagsError(friendlyError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, reloadKey]);

  useEffect(() => {
    if (!platform || !tagData || !tagId) return;
    const tag = tagData.raws[tagId];
    if (!tag) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setItems([]);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.recommendPlaylists(platform, tag, 1));
        if (cancelled) return;
        setItems(Array.isArray(res?.data) ? res.data : []);
      } catch (e) {
        if (!cancelled) setError(friendlyError(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, tagData, tagId, reloadKey]);

  if (!platform) return null;
  const isAlbumTag = tagId === "__new";

  return (
    <section className="discover-sec discover-recs" aria-label="推荐歌单">
      <div className="discover-sec-head">
        <h2 className="section-title">推荐歌单</h2>
        {tagData && tagData.chips.length > 0 && (
          <button type="button" className="btn-quiet sec-link" onClick={() => onOpenAll(tagId)}>
            全部歌单
            <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>

      {tagsError ? (
        <div className="discover-sec-state" role="alert">
          <span>推荐歌单暂时没取到：{tagsError}</span>
          <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
            重试
          </button>
        </div>
      ) : !tagData ? (
        <SkeletonCards count={6} />
      ) : (
        <>
          <ChipBar
            items={tagData.chips}
            groups={tagData.groups}
            value={tagId}
            onChange={setTagId}
            ariaLabel="歌单分类"
          />
          {error && items.length === 0 ? (
            <div className="discover-sec-state" role="alert">
              <span>没取到歌单：{error}</span>
              <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
                重试
              </button>
            </div>
          ) : loading && items.length === 0 ? (
            <SkeletonCards count={6} />
          ) : items.length === 0 ? (
            <p className="discover-sec-state">这个分类暂时没有可展示的歌单。</p>
          ) : (
            <div className="media-grid">
              {items.slice(0, 6).map((row) => {
                const isAlbum = isAlbumTag || String(row.id ?? "").includes("-al:");
                const plt = platformOf(row, platform);
                return (
                  <MediaCard
                    key={`${row.id}-${plt}`}
                    kind={isAlbum ? "album" : "sheet"}
                    item={row}
                    onOpen={() =>
                      onOpenDetail({ kind: isAlbum ? "album" : "playlist", platform: plt, item: row })
                    }
                  />
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ---------- 全部歌单（二级页） ---------- */

function AllPlaylistsPage({
  rootRef,
  plugins,
  initialTagId,
  onOpenDetail,
  onBack,
}: {
  rootRef: RefObject<HTMLDivElement | null>;
  plugins: PluginMeta[];
  initialTagId: string;
  onOpenDetail: (d: DetailTarget) => void;
  onBack: () => void;
}) {
  const platform = useMemo(() => pickPlatform(plugins, "sheet"), [plugins]);
  const [tagData, setTagData] = useState<TagData | null>(null);
  const [tagsError, setTagsError] = useState<string | null>(null);
  const [tagId, setTagId] = useState(initialTagId);
  const [items, setItems] = useState<MusicItem[]>([]);
  const [page, setPage] = useState(1);
  const [isEnd, setIsEnd] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!platform) return;
    let cancelled = false;
    setTagsError(null);
    setTagData(null);
    void (async () => {
      try {
        const data = await loadTagData(platform);
        if (cancelled) return;
        setTagData(data);
        setTagId((prev) => (prev && data.raws[prev] ? prev : (data.chips[0]?.id ?? "")));
      } catch (e) {
        if (!cancelled) setTagsError(friendlyError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, reloadKey]);

  useEffect(() => {
    if (!platform || !tagData || !tagId) return;
    const tag = tagData.raws[tagId];
    if (!tag) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setItems([]);
    setPage(1);
    setIsEnd(false);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.recommendPlaylists(platform, tag, 1));
        if (cancelled) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setItems(list);
        setIsEnd(res?.isEnd !== false || list.length === 0);
      } catch (e) {
        if (!cancelled) {
          setError(friendlyError(e));
          setIsEnd(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, tagData, tagId, reloadKey]);

  const loadMore = useCallback(async () => {
    if (!platform || !tagData || !tagId || loading || isEnd) return;
    const tag = tagData.raws[tagId];
    if (!tag) return;
    setLoading(true);
    try {
      const next = page + 1;
      const res = unwrap(await window.freetune.plugins.recommendPlaylists(platform, tag, next));
      const more = Array.isArray(res?.data) ? res.data : [];
      const known = new Set(items.map((x) => x.id));
      const fresh = more.filter((x) => !known.has(x.id));
      if (fresh.length) {
        setItems((prev) => {
          const seenIds = new Set(prev.map((x) => x.id));
          return [...prev, ...fresh.filter((x) => !seenIds.has(x.id))];
        });
      }
      setPage(next);
      setIsEnd(res?.isEnd !== false || fresh.length === 0);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [platform, tagData, tagId, loading, isEnd, page, items]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || isEnd || loading || error || !tagData) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { rootMargin: "320px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [isEnd, loading, error, tagData, loadMore]);

  const isAlbumTag = tagId === "__new";

  return (
    <div className="page discover subpage" ref={rootRef}>
      <header className="subpage-head">
        <button type="button" className="btn-quiet detail-back" onClick={onBack} aria-label="返回发现">
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden />
          返回
        </button>
        <h1 className="page-title">全部歌单</h1>
      </header>

      {tagsError ? (
        <div className="discover-sec-state" role="alert">
          <span>推荐歌单暂时没取到：{tagsError}</span>
          <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
            重试
          </button>
        </div>
      ) : !tagData ? (
        <SkeletonCards count={10} />
      ) : (
        <>
          <ChipBar
            items={tagData.chips}
            groups={tagData.groups}
            value={tagId}
            onChange={setTagId}
            ariaLabel="歌单分类"
          />
          {error && items.length === 0 ? (
            <div className="discover-sec-state" role="alert">
              <span>没取到歌单：{error}</span>
              <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
                重试
              </button>
            </div>
          ) : loading && items.length === 0 ? (
            <SkeletonCards count={10} />
          ) : items.length === 0 ? (
            <p className="discover-sec-state">这个分类暂时没有可展示的歌单。</p>
          ) : (
            <div className="media-grid is-dense">
              {items.map((row) => {
                const isAlbum = isAlbumTag || String(row.id ?? "").includes("-al:");
                const plt = platformOf(row, platform);
                return (
                  <MediaCard
                    key={`${row.id}-${plt}`}
                    kind={isAlbum ? "album" : "sheet"}
                    item={row}
                    onOpen={() =>
                      onOpenDetail({ kind: isAlbum ? "album" : "playlist", platform: plt, item: row })
                    }
                  />
                );
              })}
            </div>
          )}
          <div className="sec-sentinel" ref={sentinelRef} aria-hidden />
          {loading && items.length > 0 && (
            <p className="discover-sec-note" role="status">
              正在加载更多…
            </p>
          )}
          {error && items.length > 0 && (
            <div className="discover-sec-state" role="alert">
              <span>加载更多失败：{error}</span>
              <button type="button" className="btn-quiet" onClick={() => setError(null)}>
                重试
              </button>
            </div>
          )}
          {isEnd && items.length > 0 && (
            <p className="discover-sec-note" role="status">
              已经到底了
            </p>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- 排行榜 ---------- */

function RankCard({
  platform,
  item,
  onOpen,
  onPlayList,
}: {
  platform: string;
  item: MusicItem;
  onOpen: () => void;
  onPlayList: (list: MusicItem[]) => void;
}) {
  const [songs, setSongs] = useState<MusicItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.topListDetail(platform, item, 1));
        if (cancelled) return;
        setSongs(songsOf(res).list);
      } catch (e) {
        if (cancelled) return;
        setSongs(null);
        setError(friendlyError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, item, reloadKey]);

  const title = titleOf(item);
  const desc = rankDesc(item);
  const list = songs ?? [];

  return (
    <article className="rank-card">
      <header className="rank-card-head">
        <button type="button" className="rank-card-title" onClick={onOpen}>
          {title}
        </button>
        {desc && <p className="rank-card-sub">{desc}</p>}
      </header>

      {error && !songs ? (
        <div className="rank-card-state" role="alert">
          <span>前 3 首没取到</span>
          <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
            重试
          </button>
        </div>
      ) : songs === null ? (
        <div className="rank-card-rows" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div className="rank-card-row is-skeleton" key={i}>
              <span className="rank-cover sk-block" />
              <span className="sk-line sk-block" style={{ width: "68%" }} />
            </div>
          ))}
        </div>
      ) : list.length === 0 ? (
        <p className="rank-card-state">这个榜单暂时没有可展示的歌曲。</p>
      ) : (
        <ol className="rank-card-rows">
          {list.slice(0, 3).map((s, i) => (
            <li className="rank-card-row" key={`${s.id}-${i}`}>
              <span className="rank-no num">{i + 1}</span>
              <span className="rank-cover" aria-hidden>
                {artworkOf(s) ? (
                  <img src={coverSrc(artworkOf(s))} alt="" loading="lazy" />
                ) : (
                  <Music2 size={14} strokeWidth={1.5} />
                )}
              </span>
              <span className="rank-row-text">
                <span className="rank-song">{titleOf(s)}</span>
                <span className="rank-artist">{authorOf(s) || "未知歌手"}</span>
              </span>
            </li>
          ))}
        </ol>
      )}

      <div className="rank-card-foot">
        <button
          type="button"
          className="btn-quiet rank-play"
          onClick={() => onPlayList(list)}
          disabled={!songs || list.length === 0}
        >
          <Play size={14} strokeWidth={1.5} aria-hidden />
          播放
        </button>
      </div>
    </article>
  );
}

function RankSection({
  plugins,
  onOpenDetail,
  onPlayList,
  onOpenAll,
}: {
  plugins: PluginMeta[];
  onOpenDetail: (d: DetailTarget) => void;
  onPlayList: (list: MusicItem[]) => void;
  onOpenAll: () => void;
}) {
  const platform = useMemo(() => pickPlatform(plugins, "rank"), [plugins]);
  const [groups, setGroups] = useState<TopListGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!platform) return;
    let cancelled = false;
    setError(null);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.topLists(platform));
        if (cancelled) return;
        setGroups(Array.isArray(res) ? res : []);
      } catch (e) {
        if (!cancelled) {
          setGroups(null);
          setError(friendlyError(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, reloadKey]);

  const featured = useMemo(() => {
    const out: MusicItem[] = [];
    const seen = new Set<string>();
    for (const g of groups ?? []) {
      for (const row of g.data ?? []) {
        const key = String(row.id ?? "");
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(row);
        if (out.length >= 3) return out;
      }
    }
    return out;
  }, [groups]);

  if (!platform) return null;

  return (
    <section className="discover-sec" aria-label="排行榜">
      <div className="discover-sec-head">
        <h2 className="section-title">排行榜</h2>
        {groups && featured.length > 0 && (
          <button type="button" className="btn-quiet sec-link" onClick={onOpenAll}>
            全部榜单
            <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>
      {error ? (
        <div className="discover-sec-state" role="alert">
          <span>榜单暂时没取到：{error}</span>
          <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
            重试
          </button>
        </div>
      ) : groups === null ? (
        <SkeletonCards count={3} />
      ) : featured.length === 0 ? (
        <p className="discover-sec-state">这个音源暂时没有公开榜单。</p>
      ) : (
        <div className="rank-cards">
          {featured.map((row) => (
            <RankCard
              key={`${row.id}-${platformOf(row, platform)}`}
              platform={platformOf(row, platform)}
              item={row}
              onOpen={() => onOpenDetail({ kind: "rank", platform: platformOf(row, platform), item: row })}
              onPlayList={onPlayList}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/* ---------- 全部榜单（二级页） ---------- */

function AllRanksPage({
  rootRef,
  plugins,
  onOpenDetail,
  onBack,
}: {
  rootRef: RefObject<HTMLDivElement | null>;
  plugins: PluginMeta[];
  onOpenDetail: (d: DetailTarget) => void;
  onBack: () => void;
}) {
  const platform = useMemo(() => pickPlatform(plugins, "rank"), [plugins]);
  const [groups, setGroups] = useState<TopListGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!platform) return;
    let cancelled = false;
    setError(null);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.topLists(platform));
        if (cancelled) return;
        setGroups(Array.isArray(res) ? res : []);
      } catch (e) {
        if (!cancelled) {
          setGroups(null);
          setError(friendlyError(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, reloadKey]);

  return (
    <div className="page discover subpage" ref={rootRef}>
      <header className="subpage-head">
        <button type="button" className="btn-quiet detail-back" onClick={onBack} aria-label="返回发现">
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden />
          返回
        </button>
        <h1 className="page-title">全部榜单</h1>
      </header>
      {error ? (
        <div className="discover-sec-state" role="alert">
          <span>榜单暂时没取到：{error}</span>
          <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
            重试
          </button>
        </div>
      ) : groups === null ? (
        <SkeletonCards count={8} />
      ) : groups.every((g) => !g.data?.length) ? (
        <p className="discover-sec-state">这个音源暂时没有公开榜单。</p>
      ) : (
        groups.map((g) =>
          g.data?.length ? (
            <div className="rank-group" key={g.title}>
              <h2 className="discover-sub">{g.title}</h2>
              <div className="media-grid">
                {(g.data ?? []).map((row) => (
                  <MediaCard
                    key={`${row.id}-${platformOf(row, platform)}`}
                    kind="rank"
                    item={row}
                    onOpen={() => onOpenDetail({ kind: "rank", platform: platformOf(row, platform), item: row })}
                  />
                ))}
              </div>
            </div>
          ) : null
        )
      )}
    </div>
  );
}

/* ---------- 最近常听 ---------- */

function RecentShelf({
  history,
  onPlayItem,
}: {
  history: MusicItem[];
  onPlayItem: (item: MusicItem, list: MusicItem[]) => void;
}) {
  const items = useMemo(() => {
    const seen = new Set<string>();
    const out: MusicItem[] = [];
    for (const h of history) {
      if (!h || !h.title) continue;
      const key = `${h.platform}:${h.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(h);
      if (out.length >= 8) break;
    }
    return out;
  }, [history]);

  if (!items.length) return null;

  return (
    <section className="discover-sec" aria-label="最近常听">
      <div className="discover-sec-head">
        <h2 className="section-title">最近常听</h2>
      </div>
      <div className="shelf">
        {items.map((it) => (
          <button
            key={`${it.platform}:${it.id}`}
            type="button"
            className="shelf-card"
            onClick={() => onPlayItem(it, items)}
            aria-label={`播放 ${titleOf(it)}`}
          >
            <span className="shelf-cover" aria-hidden>
              {artworkOf(it) ? (
                <img src={coverSrc(artworkOf(it))} alt="" loading="lazy" />
              ) : (
                <Music2 size={22} strokeWidth={1.5} />
              )}
            </span>
            <span className="shelf-title">{titleOf(it)}</span>
            <span className="shelf-artist">{authorOf(it) || "未知歌手"}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

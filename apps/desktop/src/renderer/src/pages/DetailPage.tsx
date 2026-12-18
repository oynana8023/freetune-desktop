import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Disc3, ListMusic, Play, Trophy, User } from "lucide-react";
import type { MusicItem, PluginMeta } from "../../../shared/types";
import { ApiError, unwrap } from "../api";
import { friendlyError } from "../format";
import { coverSrc } from "../media";
import { SongRow } from "../components/SongRow";
import { MediaCard } from "../components/MediaCard";
import {
  artworkOf,
  authorOf,
  findPlugin,
  platformOf,
  titleOf,
  worksText,
  type DetailTarget,
  type MvRequest,
} from "../normalize";

interface Props {
  target: DetailTarget;
  plugins: PluginMeta[];
  activeItemId?: string;
  favoriteKeys: Set<string>;
  authVersion: number;
  onBack: () => void;
  onPlay: (item: MusicItem, list: MusicItem[]) => void;
  onToggleFavorite: (item: MusicItem) => void;
  onOpenDetail: (d: DetailTarget) => void;
  onOpenMv: (req: MvRequest) => void;
  onNeedLogin: (platform: string) => void;
  /** 空壳状态跳转插件中心 */
  onGoPlugins?: () => void;
}

type ArtistTab = "music" | "album" | "photos";

const KIND_LABEL: Record<DetailTarget["kind"], string> = {
  playlist: "歌单",
  album: "专辑",
  rank: "榜单",
  artist: "歌手",
};

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

const isFreeTrack = (x: MusicItem): boolean => Boolean(x && x.payType !== 1);
const FREE_PAGE_GOAL = 20;
const FREE_MAX_PAGES = 4;

/** L2 详情页：歌单 / 专辑 / 榜单 / 歌手（歌曲·专辑·写真），占满内容区，返回回到来处 */
export function DetailPage({
  target,
  plugins,
  activeItemId,
  favoriteKeys,
  authVersion,
  onBack,
  onPlay,
  onToggleFavorite,
  onOpenDetail,
  onOpenMv,
  onNeedLogin,
  onGoPlugins,
}: Props) {
  const { kind, platform, item } = target;
  const freeOnly = Boolean(target.freeOnly);
  const plugin = findPlugin(plugins, platform);
  const missingPlugin = !plugin || Boolean(plugin.failed);
  const [songs, setSongs] = useState<MusicItem[]>([]);
  const [isEnd, setIsEnd] = useState(true);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [moreNeedLogin, setMoreNeedLogin] = useState(false);
  const [meta, setMeta] = useState<Record<string, unknown>>({});
  const [artistTab, setArtistTab] = useState<ArtistTab>("music");
  const [albums, setAlbums] = useState<MusicItem[]>([]);
  const [photos, setPhotos] = useState<Record<string, unknown>[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const seqRef = useRef(0);

  const canMv = Boolean(plugin?.capabilities.includes("mv"));
  const canPhotos = Boolean(kind === "artist" && plugin?.supportsImages);

  useEffect(() => {
    setArtistTab("music");
  }, [target.kind, target.platform, item]);

  // Esc / Alt+← 返回（有更高层浮层时不抢按键）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector(".modal-backdrop, .mv-theater, .stage, .drawer.is-open")) return;
      if (e.key === "Escape" || (e.altKey && e.key === "ArrowLeft")) {
        e.preventDefault();
        onBack();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onBack]);

  const fetchPage = useCallback(
    async (p: number) => {
      if (kind === "artist") {
        if (artistTab === "photos") {
          const res = unwrap(await window.freetune.plugins.artistImages(platform, item, p));
          return { songs: [] as MusicItem[], data: Array.isArray(res?.data) ? res.data : [], meta: {}, isEnd: res?.isEnd !== false };
        }
        const res = unwrap(
          await window.freetune.plugins.artistWorks(platform, item, p, artistTab === "album" ? "album" : "music")
        );
        const data = Array.isArray(res?.data) ? res.data : [];
        return { songs: [], data, meta: {}, isEnd: res?.isEnd !== false || data.length === 0 };
      }
      if (kind === "playlist") {
        const res = unwrap(await window.freetune.plugins.playlistInfo(platform, item, p));
        const list: MusicItem[] = Array.isArray(res?.musicList) ? res.musicList : [];
        return {
          songs: freeOnly ? list.filter(isFreeTrack) : list,
          data: [] as unknown[],
          meta: res?.playlistItem ?? {},
          isEnd: res?.isEnd !== false,
        };
      }
      if (kind === "album") {
        const res = unwrap(await window.freetune.plugins.albumInfo(platform, item, p));
        return {
          songs: Array.isArray(res?.musicList) ? res.musicList : [],
          data: [] as unknown[],
          meta: res?.albumItem ?? {},
          isEnd: res?.isEnd !== false,
        };
      }
      const res = unwrap(await window.freetune.plugins.topListDetail(platform, item, p));
      return {
        songs: Array.isArray(res?.musicList) ? res.musicList : [],
        data: [] as unknown[],
        meta: {},
        isEnd: res?.isEnd !== false,
      };
    },
    [kind, platform, item, artistTab, freeOnly]
  );

  useEffect(() => {
    const token = ++seqRef.current;
    setLoading(true);
    setError(null);
    setErrorCode(null);
    setMoreError(null);
    setMoreNeedLogin(false);
    setSongs([]);
    setAlbums([]);
    setPhotos([]);
    setIsEnd(true);
    setPage(1);
    setMeta({});
    if (missingPlugin) {
      setLoading(false);
      return;
    }
    void (async () => {
      try {
        const res = await fetchPage(1);
        if (token !== seqRef.current) return;
        if (kind === "artist") {
          if (artistTab === "photos") setPhotos(res.data as Record<string, unknown>[]);
          else if (artistTab === "album") setAlbums(res.data as MusicItem[]);
          else setSongs(res.songs.length ? res.songs : (res.data as MusicItem[]));
          setIsEnd(res.isEnd);
        } else {
          let list = res.songs;
          let lastPage = 1;
          let end = res.isEnd;
          while (freeOnly && list.length < FREE_PAGE_GOAL && !end && lastPage < FREE_MAX_PAGES) {
            lastPage += 1;
            const next = await fetchPage(lastPage);
            if (token !== seqRef.current) return;
            list = [...list, ...next.songs];
            end = next.isEnd;
          }
          setSongs(list);
          setMeta(res.meta);
          setPage(lastPage);
          setIsEnd(end);
        }
      } catch (e) {
        if (token !== seqRef.current) return;
        setError(friendlyError(e, "加载失败，请稍后重试"));
        setErrorCode(e instanceof ApiError ? e.code : null);
      } finally {
        if (token === seqRef.current) setLoading(false);
      }
    })();
  }, [fetchPage, kind, artistTab, reloadKey, authVersion, freeOnly, missingPlugin]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || isEnd) return;
    const token = seqRef.current;
    setLoadingMore(true);
    setMoreError(null);
    setMoreNeedLogin(false);
    try {
      const scope = freeOnly && kind !== "artist";
      let nextPage = page + 1;
      let added: MusicItem[] = [];
      let data: unknown[] = [];
      let end = false;
      let fetched = 0;
      do {
        const res = await fetchPage(nextPage);
        if (token !== seqRef.current) return;
        added = [...added, ...res.songs];
        data = res.data;
        end = res.isEnd;
        nextPage += 1;
        fetched += 1;
      } while (scope && added.length === 0 && !end && fetched < FREE_MAX_PAGES);
      if (kind === "artist" && artistTab === "album") {
        setAlbums((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...(data as MusicItem[]).filter((x) => !seen.has(x.id))];
        });
      } else if (kind === "artist" && artistTab === "photos") {
        setPhotos((prev) => [...prev, ...(data as Record<string, unknown>[])]);
      } else {
        setSongs((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...added.filter((x) => !seen.has(x.id))];
        });
      }
      setPage(nextPage - 1);
      setIsEnd(end);
    } catch (e) {
      if (token !== seqRef.current) return;
      setMoreError(friendlyError(e, "加载更多失败，请重试"));
      setMoreNeedLogin(e instanceof ApiError && Boolean(e.code && e.code.startsWith("AUTH_")));
    } finally {
      setLoadingMore(false);
    }
  }, [loading, loadingMore, isEnd, page, fetchPage, kind, artistTab, freeOnly]);

  const cover = artworkOf(item) || artworkOf(meta);
  const title = titleOf(item) || titleOf(meta);
  const author = authorOf(item) || authorOf(meta) || text(meta.author);
  const desc = text(item.description) || text(meta.description);
  const works = worksText(item) || worksText(meta);
  const sub = author === works ? author : [author, works].filter(Boolean).join(" · ");
  const needsLogin = Boolean(errorCode && errorCode.startsWith("AUTH_"));
  const Fallback = kind === "album" ? Disc3 : kind === "playlist" ? ListMusic : kind === "rank" ? Trophy : User;

  const playAll = () => {
    if (songs.length) onPlay(songs[0], songs);
  };

  const artistTabs = useMemo(() => {
    const tabs: { id: ArtistTab; label: string }[] = [
      { id: "music", label: "歌曲" },
      { id: "album", label: "专辑" },
    ];
    if (canPhotos) tabs.push({ id: "photos", label: "写真" });
    return tabs;
  }, [canPhotos]);

  const showEmpty =
    !loading &&
    !error &&
    !missingPlugin &&
    ((kind === "artist" && artistTab === "album")
      ? albums.length === 0
      : kind === "artist" && artistTab === "photos"
        ? photos.length === 0
        : songs.length === 0);

  return (
    <div className="page detail-page">
      <button type="button" className="btn-quiet detail-back" onClick={onBack} aria-label="返回上一页">
        <ArrowLeft size={16} strokeWidth={1.5} aria-hidden />
        返回
      </button>

      <header className="detail-hero">
        <span className={`detail-cover${kind === "artist" ? " is-artist" : ""}`} aria-hidden>
          {cover ? <img src={coverSrc(cover)} alt="" /> : <Fallback size={28} strokeWidth={1.5} />}
        </span>
        <div className="detail-info">
          <p className="detail-kicker">
            {KIND_LABEL[kind]} · {plugin?.name ?? platform}
          </p>
          <h1 className="detail-title">{title || "未命名"}</h1>
          {sub && <p className="detail-sub">{sub}</p>}
          {desc && <p className="detail-desc">{desc}</p>}
          {kind !== "artist" && songs.length > 0 && (
            <div className="detail-actions">
              <button type="button" className="btn-primary" onClick={playAll}>
                <Play size={15} strokeWidth={1.5} fill="currentColor" aria-hidden />
                播放全部
              </button>
              <span className="detail-count num">
                已加载 {songs.length} 首{freeOnly ? "免费曲" : ""}{isEnd ? "" : "，还有更多"}
              </span>
            </div>
          )}
        </div>
      </header>

      {kind === "artist" && (
        <div className="lib-tabs detail-tabs" role="tablist" aria-label="歌手内容">
          {artistTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={artistTab === t.id}
              className={`lib-tab${artistTab === t.id ? " is-active" : ""}`}
              onClick={() => {
                setError(null);
                setErrorCode(null);
                setArtistTab(t.id);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="search-state" role="status">
          <p>正在加载…</p>
        </div>
      )}

      {!loading && error && songs.length === 0 && albums.length === 0 && photos.length === 0 && (
        <div className="search-state is-error" role="alert">
          <p>{error}</p>
          <div className="state-actions">
            {needsLogin && (
              <button type="button" className="btn-quiet" onClick={() => onNeedLogin(platform)}>
                去登录
              </button>
            )}
            <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
              重试
            </button>
          </div>
        </div>
      )}

      {!loading && missingPlugin && (
        <div className="search-state">
          <p>当前还没有可用音源，需要订阅或安装对应音源插件后才能查看详情和播放。</p>
          {onGoPlugins && (
            <div className="state-actions">
              <button type="button" className="btn-primary" onClick={onGoPlugins}>
                去插件中心
              </button>
            </div>
          )}
        </div>
      )}

      {showEmpty && (
        <div className="search-state">
          <p>
            {kind === "artist" && artistTab === "album"
              ? "这个歌手暂时没有可展示的专辑。"
              : kind === "artist" && artistTab === "photos"
                ? "这个歌手暂时没有写真。"
                : freeOnly
                ? "这个歌单里暂时没有可免费播放的歌曲。"
                : "这里暂时是空的。"}
          </p>
        </div>
      )}

      {songs.length > 0 && (
        <section aria-label="歌曲列表">
          <div className="song-list">
            {songs.map((s, i) => (
              <SongRow
                key={`${s.id}-${i}`}
                item={s}
                index={i}
                active={s.id === activeItemId}
                favorite={favoriteKeys.has(`${s.platform}:${s.id}`)}
                onOpenMv={canMv ? () => onOpenMv({ platform: platformOf(s, platform), item: s }) : undefined}
                onPlay={() => onPlay(s, songs)}
                onToggleFavorite={() => onToggleFavorite(s)}
              />
            ))}
          </div>
        </section>
      )}

      {kind === "artist" && artistTab === "album" && albums.length > 0 && (
        <div className="media-grid">
          {albums.map((al, i) => (
            <MediaCard
              key={`${al.id}-${i}`}
              kind="album"
              item={al}
              onOpen={() => onOpenDetail({ kind: "album", platform: platformOf(al, platform), item: al })}
            />
          ))}
        </div>
      )}

      {kind === "artist" && artistTab === "photos" && photos.length > 0 && (
        <div className="photo-grid">
          {photos.map((ph, i) => {
            const url = text(ph.url) || text(ph.thumbUrl) || text(ph.artwork);
            const label = text(ph.title) || `写真 ${i + 1}`;
            return (
              <figure className="photo-card" key={`${text(ph.id) || i}`}>
                {url && <img src={url} alt={label} loading="lazy" />}
                <figcaption>{label}</figcaption>
              </figure>
            );
          })}
        </div>
      )}

      {!loading && !isEnd && (
        <div className="sec-more">
          {moreError ? (
            <div className="sec-more-error" role="alert">
              <span>{moreError}</span>
              <div className="state-actions">
                {moreNeedLogin && (
                  <button type="button" className="btn-quiet" onClick={() => onNeedLogin(platform)}>
                    去登录
                  </button>
                )}
                <button type="button" className="btn-quiet" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore ? "加载中…" : "重试"}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn-quiet" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? "加载中…" : "加载更多"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

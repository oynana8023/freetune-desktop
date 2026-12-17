import { useCallback, useEffect, useMemo, useState } from "react";
import { Link2 } from "lucide-react";
import type { City, MusicItem, PluginMeta, RecommendTag, TopListGroup, WeatherNow } from "../../../shared/types";
import { errMessage, unwrap } from "../api";
import { useDailyGreeting } from "../weather/useDailyGreeting";
import { WeatherLine } from "../weather/WeatherLine";
import { MediaCard } from "../components/MediaCard";
import { MoodRadio } from "../components/MoodRadio";
import { platformOf, type DetailTarget } from "../normalize";

const PREFERRED = ["kg-lite", "ne-source", "kg-source", "qq-source"];

interface Props {
  weather: WeatherNow | null;
  plugins: PluginMeta[];
  pluginsError: boolean;
  onPickCity: (city: City) => void;
  onOpenImport: () => void;
  onPlayList: (list: MusicItem[]) => void;
  onOpenDetail: (d: DetailTarget) => void;
}

function pickPlatform(plugins: PluginMeta[], cap: "sheet" | "rank"): string {
  const capable = plugins.filter((p) => !p.failed && p.capabilities.includes(cap));
  const hit = PREFERRED.map((p) => capable.find((x) => x.platform === p)).find(Boolean);
  return (hit ?? capable[0])?.platform ?? "";
}

export function DiscoverPage({
  weather,
  plugins,
  pluginsError,
  onPickCity,
  onOpenImport,
  onPlayList,
  onOpenDetail,
}: Props) {
  const { greeting, line } = useDailyGreeting(weather);

  return (
    <div className="page discover">
      <header className="discover-head">
        <h1 className="discover-greeting">{greeting}</h1>
        <WeatherLine weather={weather} line={line} onPickCity={onPickCity} />
      </header>

      <div className="discover-quick">
        <button type="button" className="btn-quiet discover-import" onClick={onOpenImport}>
          <Link2 size={15} strokeWidth={1.5} aria-hidden />
          从链接导入
        </button>
      </div>

      {pluginsError && (
        <p className="discover-sec-state" role="alert">
          音源加载失败，检查网络后重启试试。
        </p>
      )}

      <MoodRadio plugins={plugins} weather={weather} onPlayList={onPlayList} />
      <RecommendSection plugins={plugins} onOpenDetail={onOpenDetail} />
      <RankSection plugins={plugins} onOpenDetail={onOpenDetail} />
    </div>
  );
}

/* ---------- 推荐歌单 ---------- */

function RecommendSection({
  plugins,
  onOpenDetail,
}: {
  plugins: PluginMeta[];
  onOpenDetail: (d: DetailTarget) => void;
}) {
  const platform = useMemo(() => pickPlatform(plugins, "sheet"), [plugins]);
  const [tags, setTags] = useState<RecommendTag[]>([]);
  const [tagsError, setTagsError] = useState<string | null>(null);
  const [tag, setTag] = useState<RecommendTag | null>(null);
  const [items, setItems] = useState<MusicItem[]>([]);
  const [page, setPage] = useState(1);
  const [isEnd, setIsEnd] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // 拉标签
  useEffect(() => {
    if (!platform) return;
    let cancelled = false;
    setTagsError(null);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.recommendTags(platform));
        if (cancelled) return;
        const out: RecommendTag[] = [];
        const seen = new Set<string>();
        const push = (t: RecommendTag | undefined) => {
          if (!t || typeof t.id !== "string" || seen.has(t.id)) return;
          seen.add(t.id);
          out.push(t);
        };
        push(res?.pinned);
        for (const g of res?.data ?? []) for (const t of g?.data ?? []) push(t);
        setTags(out);
        setTag((prev) => (prev && out.some((t) => t.id === prev.id) ? prev : (out[0] ?? null)));
      } catch (e) {
        if (!cancelled) {
          setTags([]);
          setTagsError(errMessage(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, reloadKey]);

  // 拉当前标签下的卡片
  useEffect(() => {
    if (!platform || !tag) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setItems([]);
    setPage(1);
    setSelectedId(tag.id);
    void (async () => {
      try {
        const res = unwrap(await window.freetune.plugins.recommendPlaylists(platform, tag, 1));
        if (cancelled) return;
        setItems(Array.isArray(res?.data) ? res.data : []);
        setIsEnd(res?.isEnd !== false);
      } catch (e) {
        if (!cancelled) {
          setError(errMessage(e));
          setIsEnd(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, tag, reloadKey]);

  const loadMore = useCallback(async () => {
    if (!platform || !tag || loading || isEnd) return;
    setLoading(true);
    try {
      const next = page + 1;
      const res = unwrap(await window.freetune.plugins.recommendPlaylists(platform, tag, next));
      const more = Array.isArray(res?.data) ? res.data : [];
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...more.filter((x) => !seen.has(x.id))];
      });
      setPage(next);
      setIsEnd(res?.isEnd !== false || more.length === 0);
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setLoading(false);
    }
  }, [platform, tag, loading, isEnd, page]);

  if (!platform) return null;

  return (
    <section className="discover-sec" aria-label="推荐歌单">
      <div className="discover-sec-head">
        <h2 className="section-title">推荐歌单</h2>
        <span className="discover-sec-tag">{tag?.title ?? ""}</span>
      </div>

      {tagsError ? (
        <div className="discover-sec-state" role="alert">
          <span>推荐歌单暂时没取到：{tagsError}</span>
          <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
            重试
          </button>
        </div>
      ) : tags.length === 0 ? (
        <p className="discover-sec-state" role="status">
          正在取推荐歌单…
        </p>
      ) : (
        <>
          <div className="tag-row" role="tablist" aria-label="歌单分类">
            {tags.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={selectedId === t.id}
                className={`tag-chip${selectedId === t.id ? " is-active" : ""}`}
                onClick={() => setTag(t)}
              >
                {t.title}
              </button>
            ))}
          </div>

          {error && items.length === 0 ? (
            <div className="discover-sec-state" role="alert">
              <span>没取到歌单：{error}</span>
              <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
                重试
              </button>
            </div>
          ) : items.length === 0 && !loading ? (
            <p className="discover-sec-state">这个分类暂时没有可展示的歌单。</p>
          ) : (
            <div className="media-grid">
              {items.map((row) => {
                const isAlbum = String(row.id ?? "").includes("-al:") || tag?.id === "__new";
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
          {!isEnd && (
            <div className="sec-more">
              <button type="button" className="btn-quiet" onClick={() => void loadMore()} disabled={loading}>
                {loading ? "加载中…" : "加载更多"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ---------- 排行榜 ---------- */

function RankSection({
  plugins,
  onOpenDetail,
}: {
  plugins: PluginMeta[];
  onOpenDetail: (d: DetailTarget) => void;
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
          setError(errMessage(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, reloadKey]);

  if (!platform) return null;

  return (
    <section className="discover-sec" aria-label="排行榜">
      <div className="discover-sec-head">
        <h2 className="section-title">排行榜</h2>
      </div>
      {error ? (
        <div className="discover-sec-state" role="alert">
          <span>榜单暂时没取到：{error}</span>
          <button type="button" className="btn-quiet" onClick={() => setReloadKey((k) => k + 1)}>
            重试
          </button>
        </div>
      ) : groups === null ? (
        <p className="discover-sec-state" role="status">
          正在取榜单…
        </p>
      ) : groups.every((g) => !g.data?.length) ? (
        <p className="discover-sec-state">这个音源暂时没有公开榜单。</p>
      ) : (
        groups.map((g) => (
          <div className="rank-group" key={g.title}>
            <h3 className="discover-sub">{g.title}</h3>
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
        ))
      )}
    </section>
  );
}

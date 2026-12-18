import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Download, FileJson, FolderPlus, FolderSearch, Play, Search, Trash2, Upload } from "lucide-react";
import type { MusicItem, Playlist } from "../../../shared/types";
import { normText } from "../normalize";
import { SongRow } from "../components/SongRow";
import { ReportPanel } from "../components/ReportPanel";

interface Props {
  favorites: MusicItem[];
  history: MusicItem[];
  playlists: Playlist[];
  localTracks: MusicItem[];
  activeItemId?: string;
  favoriteKeys: Set<string>;
  onPlay: (item: MusicItem, list: MusicItem[]) => void;
  onPlayList: (list: MusicItem[]) => void;
  onToggleFavorite: (item: MusicItem) => void;
  onOpenMv?: (item: MusicItem) => void;
  /** 该曲是否有可用 MV（本地曲目或无 MV 能力的音源不显示入口） */
  canMv?: (item: MusicItem) => boolean;
  onClearHistory: () => void;
  onCreatePlaylist: (name: string) => Promise<boolean>;
  onRenamePlaylist: (id: string, name: string) => Promise<boolean>;
  onDeletePlaylist: (id: string) => void;
  onRemoveFromPlaylist: (id: string, item: MusicItem) => void;
  onPickLocal: () => void;
  onScanLocalFolder: () => void;
  onRemoveLocal: (item: MusicItem) => void;
  onExportPlaylist: (id: string, format: "m3u" | "json") => void;
  onImportPlaylist: () => void;
}

type Tab = "fav" | "history" | "local" | "playlists" | "report";
type SortKey = "default" | "title" | "artist" | "duration";

const TAB_KEY = "ft.libraryTab";
const SEL_KEY = "ft.libraryPlaylist";
const SORT_KEY = "ft.librarySort";
const TABS: Tab[] = ["fav", "history", "local", "playlists", "report"];
const SORTS: SortKey[] = ["default", "title", "artist", "duration"];

function readSort(): SortKey {
  try {
    const raw = localStorage.getItem(SORT_KEY);
    return raw && (SORTS as string[]).includes(raw) ? (raw as SortKey) : "default";
  } catch {
    return "default";
  }
}

function filterAndSortSongs(items: MusicItem[], query: string, sort: SortKey): MusicItem[] {
  const q = normText(query.trim());
  const filtered = q
    ? items.filter((it) => normText(`${it.title} ${it.artist} ${it.album ?? ""}`).includes(q))
    : items;
  if (sort === "default") return filtered;
  const collator = (a: string, b: string) => a.localeCompare(b, "zh-Hans-CN");
  const copy = [...filtered];
  if (sort === "title") copy.sort((a, b) => collator(a.title ?? "", b.title ?? ""));
  else if (sort === "artist") copy.sort((a, b) => collator(a.artist ?? "", b.artist ?? "") || collator(a.title ?? "", b.title ?? ""));
  else copy.sort((a, b) => (Number(a.duration) || 0) - (Number(b.duration) || 0));
  return copy;
}

export function LibraryPage({
  favorites,
  history,
  playlists,
  localTracks,
  activeItemId,
  favoriteKeys,
  onPlay,
  onPlayList,
  onToggleFavorite,
  onOpenMv,
  canMv,
  onClearHistory,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onRemoveFromPlaylist,
  onPickLocal,
  onScanLocalFolder,
  onRemoveLocal,
  onExportPlaylist,
  onImportPlaylist,
}: Props) {
  const [tab, setTabState] = useState<Tab>(() => {
    try {
      const raw = localStorage.getItem(TAB_KEY);
      return raw && (TABS as string[]).includes(raw) ? (raw as Tab) : "fav";
    } catch {
      return "fav";
    }
  });
  const [selectedId, setSelectedIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(TAB_KEY) === "playlists" ? localStorage.getItem(SEL_KEY) : null;
    } catch {
      return null;
    }
  });
  const setTab = (next: Tab) => {
    setTabState(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // 存储不可用时仅保留本次会话状态
    }
  };
  const setSelectedId = (id: string | null) => {
    setSelectedIdState(id);
    try {
      if (id) localStorage.setItem(SEL_KEY, id);
      else localStorage.removeItem(SEL_KEY);
    } catch {
      // 同上
    }
  };
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const clearHistoryTimer = useRef<number | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSortState] = useState<SortKey>(readSort);
  const setSort = (next: SortKey) => {
    setSortState(next);
    try {
      localStorage.setItem(SORT_KEY, next);
    } catch {
      // 存储不可用时仅本次会话生效
    }
  };

  useEffect(() => {
    return () => {
      if (clearHistoryTimer.current) window.clearTimeout(clearHistoryTimer.current);
    };
  }, []);

  const handleClearHistory = () => {
    if (!confirmClearHistory) {
      setConfirmClearHistory(true);
      if (clearHistoryTimer.current) window.clearTimeout(clearHistoryTimer.current);
      clearHistoryTimer.current = window.setTimeout(() => setConfirmClearHistory(false), 3000);
      return;
    }
    if (clearHistoryTimer.current) window.clearTimeout(clearHistoryTimer.current);
    setConfirmClearHistory(false);
    onClearHistory();
  };

  const selected = selectedId ? playlists.find((p) => p.id === selectedId) ?? null : null;
  const list = tab === "fav" ? favorites : tab === "history" ? history : localTracks;
  const visibleList = filterAndSortSongs(list, query, sort);
  const visiblePlaylistItems = selected ? filterAndSortSongs(selected.items, query, sort) : [];
  const keyword = query.trim();
  const showTools = tab === "fav" || tab === "history" || tab === "local" || (tab === "playlists" && Boolean(selected));

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    setCreateErr(null);
    const ok = await onCreatePlaylist(name);
    setCreating(false);
    if (ok) setNewName("");
  };

  const submitRename = async (e: FormEvent, id: string) => {
    e.preventDefault();
    const name = editName.trim();
    if (!name) return;
    const ok = await onRenamePlaylist(id, name);
    if (ok) {
      setEditingId(null);
      setEditName("");
    }
  };

  const renderSongList = (items: MusicItem[], extrasFor?: (item: MusicItem) => { label: string; danger?: boolean; onClick: () => void }[]) => (
    <div className="song-list">
      {items.map((item, i) => {
        const mvAvailable = Boolean(onOpenMv && item.platform !== "local" && (!canMv || canMv(item)));
        return (
          <SongRow
            key={`${item.platform}-${item.id}-${i}`}
            item={item}
            index={i}
            active={item.id === activeItemId}
            favorite={favoriteKeys.has(`${item.platform}:${item.id}`)}
            onPlay={() => onPlay(item, items)}
            onToggleFavorite={() => onToggleFavorite(item)}
            onOpenMv={mvAvailable ? () => onOpenMv?.(item) : undefined}
            menuExtras={extrasFor ? extrasFor(item) : undefined}
          />
        );
      })}
    </div>
  );

  return (
    <div className="page library-page">
      <header className="lib-head">
        <h1 className="lib-title">音乐库</h1>
        <div className="lib-tabs" role="tablist" aria-label="音乐库分类">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "fav"}
            className={`lib-tab${tab === "fav" ? " is-active" : ""}`}
            onClick={() => setTab("fav")}
          >
            收藏 <span className="num">{favorites.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            className={`lib-tab${tab === "history" ? " is-active" : ""}`}
            onClick={() => setTab("history")}
          >
            最近播放 <span className="num">{history.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "local"}
            className={`lib-tab${tab === "local" ? " is-active" : ""}`}
            onClick={() => setTab("local")}
          >
            本地音乐 <span className="num">{localTracks.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "playlists"}
            className={`lib-tab${tab === "playlists" ? " is-active" : ""}`}
            onClick={() => {
              setTab("playlists");
              setSelectedId(null);
            }}
          >
            我的歌单 <span className="num">{playlists.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "report"}
            className={`lib-tab${tab === "report" ? " is-active" : ""}`}
            onClick={() => setTab("report")}
          >
            听歌报告
          </button>
        </div>
        {tab === "history" && history.length > 0 && (
          <button
            type="button"
            className={`btn-quiet lib-clear settings-danger${confirmClearHistory ? " is-confirming" : ""}`}
            onClick={handleClearHistory}
          >
            {confirmClearHistory ? "再点一次确认" : "清空记录"}
          </button>
        )}
        {tab === "local" && (
          <div className="lib-actions">
            <button type="button" className="btn-quiet lib-clear" onClick={onScanLocalFolder}>
              <FolderSearch size={14} strokeWidth={1.5} aria-hidden />
              扫描文件夹
            </button>
            <button type="button" className="btn-quiet lib-clear" onClick={onPickLocal}>
              <FolderPlus size={14} strokeWidth={1.5} aria-hidden />
              添加本地音乐
            </button>
          </div>
        )}
      </header>

      {showTools && (
        <div className="lib-tools">
          <div className="lib-search">
            <Search size={15} strokeWidth={1.5} aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="在当前列表搜索歌名、歌手"
              aria-label="搜索音乐库"
            />
            {query && (
              <button type="button" className="btn-quiet lib-search-clear" onClick={() => setQuery("")}>
                清空
              </button>
            )}
          </div>
          <select className="lib-sort" value={sort} aria-label="排序方式" onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="default">默认顺序</option>
            <option value="title">按歌名</option>
            <option value="artist">按歌手</option>
            <option value="duration">按时长</option>
          </select>
        </div>
      )}

      {tab === "report" ? (
        <ReportPanel />
      ) : tab === "playlists" ? (
        selected ? (
          <div className="playlist-detail">
            <div className="playlist-detail-head">
              <button type="button" className="btn-quiet" onClick={() => setSelectedId(null)}>
                <ArrowLeft size={14} strokeWidth={1.5} aria-hidden />
                返回歌单
              </button>
              <div className="playlist-detail-title">
                <h2 className="playlist-name">{selected.name}</h2>
                <span className="playlist-count num">{selected.items.length} 首</span>
              </div>
              <span className="playlist-export">
                <button
                  type="button"
                  className="btn-quiet"
                  disabled={!selected.items.length}
                  onClick={() => onExportPlaylist(selected.id, "m3u")}
                  aria-label={`导出歌单 ${selected.name} 为 M3U`}
                >
                  <Download size={14} strokeWidth={1.5} aria-hidden />
                  导出 M3U
                </button>
                <button
                  type="button"
                  className="btn-quiet"
                  disabled={!selected.items.length}
                  onClick={() => onExportPlaylist(selected.id, "json")}
                  aria-label={`导出歌单 ${selected.name} 为 JSON`}
                >
                  <FileJson size={14} strokeWidth={1.5} aria-hidden />
                  导出 JSON
                </button>
              </span>
              <button
                type="button"
                className="btn-quiet"
                disabled={!selected.items.length}
                onClick={() => onPlayList(selected.items)}
              >
                <Play size={14} strokeWidth={1.5} fill="currentColor" aria-hidden />
                播放全部
              </button>
            </div>
            {selected.items.length === 0 ? (
              <div className="search-state">
                <p>歌单还是空的。在任意歌曲上点右键或「…」，选「添加到歌单」就能放进来。</p>
              </div>
            ) : visiblePlaylistItems.length === 0 ? (
              <div className="search-state" role="status">
                <p>没有匹配「{keyword}」的曲目，换个关键词试试。</p>
              </div>
            ) : (
              renderSongList(visiblePlaylistItems, (item) => [
                { label: "从歌单移除", danger: true, onClick: () => onRemoveFromPlaylist(selected.id, item) },
              ])
            )}
          </div>
        ) : (
          <div className="playlists-view">
            <form className="playlist-create" onSubmit={submitCreate}>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="新歌单名字"
                aria-label="新歌单名字"
                maxLength={40}
              />
              <button type="submit" className="btn-quiet" disabled={creating || !newName.trim()}>
                <FolderPlus size={14} strokeWidth={1.5} aria-hidden />
                {creating ? "创建中" : "新建歌单"}
              </button>
              <button type="button" className="btn-quiet" onClick={onImportPlaylist}>
                <Upload size={14} strokeWidth={1.5} aria-hidden />
                导入歌单
              </button>
            </form>
            {createErr && <p className="form-error">{createErr}</p>}
            {playlists.length === 0 ? (
              <div className="search-state">
                <p>还没有歌单</p>
              </div>
            ) : (
              <ul className="playlist-list">
                {playlists.map((p) => {
                  const editing = editingId === p.id;
                  const confirming = confirmDeleteId === p.id;
                  return (
                    <li key={p.id} className="playlist-item">
                      <div className="playlist-item-main">
                        {editing ? (
                          <form className="playlist-rename" onSubmit={(e) => submitRename(e, p.id)}>
                            <input
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              aria-label={`重命名歌单 ${p.name}`}
                              maxLength={40}
                              autoFocus
                            />
                            <button type="submit" className="btn-quiet" disabled={!editName.trim()}>
                              保存
                            </button>
                            <button
                              type="button"
                              className="btn-quiet"
                              onClick={() => {
                                setEditingId(null);
                                setEditName("");
                              }}
                            >
                              取消
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="playlist-open"
                              onClick={() => setSelectedId(p.id)}
                              aria-label={`打开歌单 ${p.name}`}
                            >
                              <span className="playlist-name">{p.name}</span>
                              <span className="playlist-count num">{p.items.length} 首</span>
                            </button>
                          </>
                        )}
                      </div>
                      <div className="playlist-item-acts">
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={!p.items.length}
                          onClick={() => onPlayList(p.items)}
                          aria-label={`播放歌单 ${p.name}`}
                        >
                          <Play size={15} strokeWidth={1.5} fill="currentColor" />
                        </button>
                        <button
                          type="button"
                          className="btn-quiet"
                          onClick={() => {
                            setEditingId(p.id);
                            setEditName(p.name);
                            setConfirmDeleteId(null);
                          }}
                        >
                          重命名
                        </button>
                        <button
                          type="button"
                          className={`btn-quiet settings-danger${confirming ? " is-confirming" : ""}`}
                          onClick={() => {
                            if (confirming) {
                              onDeletePlaylist(p.id);
                              setConfirmDeleteId(null);
                            } else {
                              setConfirmDeleteId(p.id);
                            }
                          }}
                        >
                          <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                          {confirming ? "再点一次确认" : "删除"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )
      ) : list.length === 0 ? (
        <div className="search-state">
          <p>
            {tab === "fav"
              ? "还没有收藏的歌"
              : tab === "local"
                ? "还没有本地音乐"
                : "最近还没有听歌记录"}
          </p>
        </div>
      ) : visibleList.length === 0 ? (
        <div className="search-state" role="status">
          <p>没有匹配「{keyword}」的曲目，换个关键词试试。</p>
        </div>
      ) : tab === "local" ? (
        renderSongList(visibleList, (item) => [
          { label: "从本地音乐移除", danger: true, onClick: () => onRemoveLocal(item) },
        ])
      ) : (
        renderSongList(visibleList)
      )}
    </div>
  );
}

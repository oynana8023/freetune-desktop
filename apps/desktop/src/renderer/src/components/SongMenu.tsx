import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { MusicItem } from "../../../shared/types";

export interface SongMenuExtra {
  label: string;
  danger?: boolean;
  onClick: () => void;
}

interface SongMenuApi {
  favoriteKeys: Set<string>;
  playlists: { id: string; name: string }[];
  canMv: (item: MusicItem) => boolean;
  onPlayItem: (item: MusicItem) => void;
  onToggleFavorite: (item: MusicItem) => void;
  onOpenMv: (item: MusicItem) => void;
  onAddToPlaylist: (playlistId: string, item: MusicItem) => void;
}

interface MenuState {
  x: number;
  y: number;
  item: MusicItem;
  extras: SongMenuExtra[];
}

interface CtxValue {
  api: SongMenuApi;
  open: (item: MusicItem, x: number, y: number, extras?: SongMenuExtra[]) => void;
}

const Ctx = createContext<CtxValue | null>(null);

export function useSongMenu(): CtxValue | null {
  return useContext(Ctx);
}

/** L5 歌曲右键 /「…」菜单：锚定点击点缩放出现；点外、Esc、滚动关闭 */
export function SongMenuProvider({ api, children }: { api: SongMenuApi; children: ReactNode }) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const open = useCallback((item: MusicItem, x: number, y: number, extras: SongMenuExtra[] = []) => {
    setMenu({ item, x, y, extras });
  }, []);
  const close = useCallback(() => setMenu(null), []);
  return (
    <Ctx.Provider value={{ api, open }}>
      {children}
      {menu && <SongMenu menu={menu} api={api} close={close} />}
    </Ctx.Provider>
  );
}

const MENU_W = 184;
const SUB_W = 180;

function SongMenu({ menu, api, close }: { menu: MenuState; api: SongMenuApi; close: () => void }) {
  const { item, extras } = menu;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y, flip: false });
  const [subOpen, setSubOpen] = useState(false);
  const fav = api.favoriteKeys.has(`${item.platform}:${item.id}`);

  useLayoutEffect(() => {
    const el = ref.current;
    const h = el?.offsetHeight ?? 220;
    const left = Math.max(8, Math.min(menu.x, window.innerWidth - MENU_W - 8));
    const top = Math.max(8, Math.min(menu.y, window.innerHeight - h - 8));
    const flip = left + MENU_W + SUB_W + 8 > window.innerWidth;
    setPos({ left, top, flip });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    const onScroll = () => close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [close]);

  const run = (fn: () => void) => {
    close();
    fn();
  };

  return createPortal(
    <div
      ref={ref}
      className="ctx-menu"
      role="menu"
      aria-label={`${item.title} 的操作`}
      style={{ left: pos.left, top: pos.top, transformOrigin: `${Math.max(0, menu.x - pos.left)}px ${Math.max(0, menu.y - pos.top)}px` }}
    >
      <button type="button" role="menuitem" className="ctx-item" onClick={() => run(() => api.onPlayItem(item))}>
        播放
      </button>
      <button
        type="button"
        role="menuitem"
        className="ctx-item"
        onClick={() => run(() => api.onToggleFavorite(item))}
      >
        {fav ? "取消收藏" : "收藏"}
      </button>
      {api.canMv(item) && (
        <button type="button" role="menuitem" className="ctx-item" onClick={() => run(() => api.onOpenMv(item))}>
          播放 MV
        </button>
      )}
      <div className="ctx-sep" role="separator" />
      <div className="ctx-subwrap">
        <button
          type="button"
          role="menuitem"
          className="ctx-item ctx-item-sub"
          aria-haspopup="menu"
          aria-expanded={subOpen}
          onClick={() => setSubOpen(true)}
          onMouseEnter={() => setSubOpen(true)}
        >
          添加到歌单
          <span className="ctx-arrow" aria-hidden>
            ›
          </span>
        </button>
        {subOpen && (
          <div className={`ctx-menu ctx-sub${pos.flip ? " is-left" : ""}`} role="menu" aria-label="选择歌单">
            {api.playlists.length === 0 ? (
              <span className="ctx-empty">还没有歌单，先去音乐库新建一个</span>
            ) : (
              api.playlists.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="menuitem"
                  className="ctx-item"
                  onClick={() => run(() => api.onAddToPlaylist(p.id, item))}
                >
                  {p.name}
                </button>
              ))
            )}
          </div>
        )}
      </div>
      {extras.length > 0 && <div className="ctx-sep" role="separator" />}
      {extras.map((x) => (
        <button
          key={x.label}
          type="button"
          role="menuitem"
          className={`ctx-item${x.danger ? " is-danger" : ""}`}
          onClick={() => run(x.onClick)}
        >
          {x.label}
        </button>
      ))}
    </div>,
    document.body
  );
}

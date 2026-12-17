import { Compass, Search } from "lucide-react";

export type View = "discover" | "search";

interface Props {
  view: View;
  pluginCount: number;
  onNavigate: (v: View) => void;
}

export function Sidebar({ view, pluginCount, onNavigate }: Props) {
  return (
    <aside className="sidebar" aria-label="主导航">
      <div className="brand" aria-label="FreeTune">
        FreeTune
      </div>
      <nav className="side-nav" aria-label="浏览">
        <button
          type="button"
          className={`side-item${view === "discover" ? " active" : ""}`}
          aria-current={view === "discover" ? "page" : undefined}
          onClick={() => onNavigate("discover")}
        >
          <Compass size={18} strokeWidth={1.5} aria-hidden />
          <span className="side-text">发现</span>
        </button>
        <button
          type="button"
          className={`side-item${view === "search" ? " active" : ""}`}
          aria-current={view === "search" ? "page" : undefined}
          onClick={() => onNavigate("search")}
        >
          <Search size={18} strokeWidth={1.5} aria-hidden />
          <span className="side-text">搜索</span>
        </button>
      </nav>
      <div className="side-spacer" />
      <p className="side-foot num">{pluginCount > 0 ? `${pluginCount} 个音源已就绪` : "正在连接音源…"}</p>
    </aside>
  );
}

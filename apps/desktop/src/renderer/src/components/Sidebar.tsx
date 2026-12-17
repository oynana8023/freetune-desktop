import { Compass, Library, Search } from "lucide-react";

export type View = "discover" | "search" | "library";

interface Props {
  view: View;
  pluginCount: number;
  onNavigate: (v: View) => void;
}

const NAV: { id: View; label: string; Icon: typeof Compass }[] = [
  { id: "discover", label: "发现", Icon: Compass },
  { id: "search", label: "搜索", Icon: Search },
  { id: "library", label: "音乐库", Icon: Library },
];

export function Sidebar({ view, pluginCount, onNavigate }: Props) {
  return (
    <aside className="sidebar" aria-label="主导航">
      <div className="brand" aria-label="FreeTune">
        FreeTune
      </div>
      <nav className="side-nav" aria-label="浏览">
        {NAV.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`side-item${view === id ? " active" : ""}`}
            aria-current={view === id ? "page" : undefined}
            onClick={() => onNavigate(id)}
          >
            <Icon size={18} strokeWidth={1.5} aria-hidden />
            <span className="side-text">{label}</span>
          </button>
        ))}
      </nav>
      <div className="side-spacer" />
      <p className="side-foot num">{pluginCount > 0 ? `${pluginCount} 个音源已就绪` : "正在连接音源…"}</p>
    </aside>
  );
}

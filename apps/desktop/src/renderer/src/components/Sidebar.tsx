import { Compass, Library, Palette, Plug, Search, Settings as SettingsIcon } from "lucide-react";

export type View = "discover" | "search" | "library" | "plugins" | "appearance" | "settings";

interface Props {
  view: View;
  pluginCount: number;
  onNavigate: (v: View) => void;
}

const NAV: { id: View; label: string; Icon: typeof Compass }[] = [
  { id: "discover", label: "发现", Icon: Compass },
  { id: "search", label: "搜索", Icon: Search },
  { id: "library", label: "音乐库", Icon: Library },
  { id: "plugins", label: "插件中心", Icon: Plug },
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
      <div className="side-bottom">
        <button
          type="button"
          className={`side-item${view === "appearance" ? " active" : ""}`}
          aria-current={view === "appearance" ? "page" : undefined}
          onClick={() => onNavigate("appearance")}
        >
          <Palette size={18} strokeWidth={1.5} aria-hidden />
          <span className="side-text">外观</span>
        </button>
        <button
          type="button"
          className={`side-item${view === "settings" ? " active" : ""}`}
          aria-current={view === "settings" ? "page" : undefined}
          onClick={() => onNavigate("settings")}
        >
          <SettingsIcon size={18} strokeWidth={1.5} aria-hidden />
          <span className="side-text">设置</span>
        </button>
      </div>
      <p className="side-foot num">{pluginCount > 0 ? `${pluginCount} 个音源已就绪` : "正在连接音源…"}</p>
    </aside>
  );
}

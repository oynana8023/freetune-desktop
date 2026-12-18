import { Compass, Gift, Library, Palette, Plug, Search, Settings as SettingsIcon } from "lucide-react";

export type View = "discover" | "free" | "search" | "library" | "plugins" | "appearance" | "settings";

interface Props {
  view: View;
  pluginCount: number;
  pluginsLoaded: boolean;
  onNavigate: (v: View) => void;
}

type NavItem = { id: View; label: string; Icon: typeof Compass };

const NAV_BROWSE: NavItem[] = [
  { id: "discover", label: "发现", Icon: Compass },
  { id: "free", label: "免费听", Icon: Gift },
  { id: "search", label: "搜索", Icon: Search },
];

const NAV_MINE: NavItem[] = [{ id: "library", label: "音乐库", Icon: Library }];

export function Sidebar({ view, pluginCount, pluginsLoaded, onNavigate }: Props) {
  const item = ({ id, label, Icon }: NavItem) => (
    <button
      key={id}
      type="button"
      className={`side-item${view === id ? " active" : ""}`}
      aria-label={label}
      title={label}
      aria-current={view === id ? "page" : undefined}
      onClick={() => onNavigate(id)}
    >
      <Icon size={18} strokeWidth={1.5} aria-hidden />
      <span className="side-text">{label}</span>
    </button>
  );

  return (
    <aside className="sidebar" aria-label="主导航">
      <nav className="side-nav" aria-label="浏览">
        <p className="side-group-label">浏览</p>
        {NAV_BROWSE.map(item)}
      </nav>
      <nav className="side-nav side-group-gap" aria-label="我的">
        <p className="side-group-label">我的</p>
        {NAV_MINE.map(item)}
      </nav>
      <div className="side-spacer" />
      <nav className="side-bottom" aria-label="系统">
        <p className="side-group-label">系统</p>
        <button
          type="button"
          className={`side-item${view === "plugins" ? " active" : ""}`}
          aria-label="插件中心"
          title="插件中心"
          aria-current={view === "plugins" ? "page" : undefined}
          onClick={() => onNavigate("plugins")}
        >
          <Plug size={18} strokeWidth={1.5} aria-hidden />
          <span className="side-text">插件中心</span>
          {pluginCount > 0 && (
            <span className="side-badge num" aria-hidden="true">
              {pluginCount}
            </span>
          )}
        </button>
        <button
          type="button"
          className={`side-item${view === "appearance" ? " active" : ""}`}
          aria-label="外观"
          title="外观"
          aria-current={view === "appearance" ? "page" : undefined}
          onClick={() => onNavigate("appearance")}
        >
          <Palette size={18} strokeWidth={1.5} aria-hidden />
          <span className="side-text">外观</span>
        </button>
        <button
          type="button"
          className={`side-item${view === "settings" ? " active" : ""}`}
          aria-label="设置"
          title="设置"
          aria-current={view === "settings" ? "page" : undefined}
          onClick={() => onNavigate("settings")}
        >
          <SettingsIcon size={18} strokeWidth={1.5} aria-hidden />
          <span className="side-text">设置</span>
        </button>
      </nav>
      <p className="side-foot num">{pluginCount > 0 ? `${pluginCount} 个音源已就绪` : pluginsLoaded ? "未安装音源" : "正在连接音源…"}</p>
    </aside>
  );
}

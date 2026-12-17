import { useState, type DragEvent } from "react";
import { Check, Upload } from "lucide-react";
import type { ResolvedSkin, SkinSummary } from "../../../shared/types";

interface Props {
  skins: SkinSummary[];
  activeId: string;
  activeSkin: ResolvedSkin | null;
  autoTheme: boolean;
  daySkinId: string;
  nightSkinId: string;
  onApply: (id: string) => void;
  onImport: () => void;
  onImportPath: (path: string) => void;
  onExport: (id: string) => void;
  onRemove: (id: string) => void;
  onAutoTheme: (patch: { autoTheme?: boolean; daySkinId?: string; nightSkinId?: string }) => void;
}

/** L1 外观页：皮肤列表、当前皮肤预览、导入/导出（skin.json 纯数据）、时段主题 */
export function AppearancePage(props: Props) {
  const {
    skins,
    activeId,
    activeSkin,
    autoTheme,
    daySkinId,
    nightSkinId,
    onApply,
    onImport,
    onImportPath,
    onExport,
    onRemove,
    onAutoTheme,
  } = props;
  const [dragging, setDragging] = useState(false);
  const hour = new Date().getHours();
  const isDay = hour >= 6 && hour < 18;
  const hasDay = skins.some((s) => s.id === daySkinId);
  const hasNight = skins.some((s) => s.id === nightSkinId);

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const p = window.freetune.files.pathForFile(file);
    if (p) onImportPath(p);
  };

  const schemeLabel = (s: string) => (s === "dark" ? "深色" : "浅色");

  return (
    <div className="page appearance-page">
      <header className="lib-head">
        <h1 className="lib-title">外观</h1>
      </header>
      <p className="appearance-lead">皮肤是纯数据包（skin.json），不执行任何代码；选定或导入后立即生效。</p>

      {activeSkin && (
        <section className="skin-current" aria-label="当前皮肤">
          <div
            className="skin-preview"
            style={{ background: activeSkin.tokens.background }}
            aria-hidden
          >
            <span
              className="skin-preview-card"
              style={{
                background: activeSkin.tokens.surface,
                borderColor: activeSkin.tokens.border,
              }}
            >
              <span className="skin-preview-dot" style={{ background: activeSkin.tokens.accent }} />
              <span className="skin-preview-line" style={{ background: activeSkin.tokens.text }} />
              <span className="skin-preview-line is-short" style={{ background: activeSkin.tokens.textMuted }} />
            </span>
          </div>
          <div className="skin-current-meta">
            <p className="skin-current-label">当前生效</p>
            <h2 className="skin-current-name">{activeSkin.name}</h2>
            <p className="skin-current-sub">
              {activeSkin.author} · {schemeLabel(activeSkin.scheme)} · {activeSkin.builtin ? "内置" : "已安装"}
            </p>
            <div className="skin-swatches" aria-hidden>
              {(
                [
                  ["强调", activeSkin.tokens.accent],
                  ["强调底", activeSkin.tokens.accentTint],
                  ["背景", activeSkin.tokens.background],
                  ["面板", activeSkin.tokens.surface],
                  ["文字", activeSkin.tokens.text],
                ] as const
              ).map(([label, color]) => (
                <span key={label} className="skin-swatch" title={`${label} ${color}`}>
                  <span className="skin-swatch-chip" style={{ background: color }} />
                  <span className="skin-swatch-label">{label}</span>
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="auto-theme" aria-label="时段主题">
        <div className="auto-theme-head">
          <div className="auto-theme-copy">
            <h2 className="skin-section-title">时段主题</h2>
            <p className="auto-theme-hint">
              按本机时间自动换肤：白天 6:00–18:00 用浅色，入夜换成深色。开启后手动应用皮肤，会记到当前时段。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoTheme}
            aria-label="时段主题"
            className={`switch${autoTheme ? " is-on" : ""}`}
            onClick={() => onAutoTheme({ autoTheme: !autoTheme })}
          >
            <span className="switch-thumb" aria-hidden />
            <span className="switch-text">{autoTheme ? "已开启" : "已关闭"}</span>
          </button>
        </div>
        <div className={`auto-theme-picks${autoTheme ? "" : " is-off"}`}>
          <label className="auto-theme-pick">
            <span className="auto-theme-pick-label">白天</span>
            <select
              value={daySkinId}
              disabled={!autoTheme}
              onChange={(e) => onAutoTheme({ daySkinId: e.target.value })}
              aria-label="白天使用的皮肤"
            >
              {!hasDay && <option value={daySkinId}>已删除的皮肤</option>}
              {skins.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}（{schemeLabel(s.scheme)}）
                </option>
              ))}
            </select>
          </label>
          <label className="auto-theme-pick">
            <span className="auto-theme-pick-label">夜间</span>
            <select
              value={nightSkinId}
              disabled={!autoTheme}
              onChange={(e) => onAutoTheme({ nightSkinId: e.target.value })}
              aria-label="夜间使用的皮肤"
            >
              {!hasNight && <option value={nightSkinId}>已删除的皮肤</option>}
              {skins.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}（{schemeLabel(s.scheme)}）
                </option>
              ))}
            </select>
          </label>
          <span className="auto-theme-now num">现在：{isDay ? "白天时段" : "夜间时段"}</span>
        </div>
      </section>

      <section aria-label="皮肤列表" className="skin-section">
        <h2 className="skin-section-title">皮肤</h2>
        <ul className="skin-grid">
          {skins.map((s) => {
            const active = s.id === activeId;
            return (
              <li key={s.id} className={`skin-card${active ? " is-active" : ""}`}>
                <div className="skin-card-top">
                  <span className="skin-card-cover" aria-hidden>
                    {s.cover ? <img src={s.cover} alt="" /> : s.name.slice(0, 1)}
                  </span>
                  <div className="skin-card-info">
                    <span className="skin-card-name">{s.name}</span>
                    <span className="skin-card-meta">
                      {s.author} · {schemeLabel(s.scheme)}
                      {s.builtin ? " · 内置" : ""}
                    </span>
                  </div>
                  {active && (
                    <span className="skin-badge">
                      <Check size={12} strokeWidth={2} aria-hidden />
                      使用中
                    </span>
                  )}
                </div>
                <div className="skin-card-actions">
                  <button
                    type="button"
                    className="btn-quiet skin-act"
                    disabled={active}
                    onClick={() => onApply(s.id)}
                    aria-label={`应用皮肤 ${s.name}`}
                  >
                    {active ? "已应用" : "应用"}
                  </button>
                  <button
                    type="button"
                    className="btn-quiet skin-act"
                    onClick={() => onExport(s.id)}
                    aria-label={`导出皮肤 ${s.name}`}
                  >
                    导出
                  </button>
                  {!s.builtin && (
                    <button
                      type="button"
                      className="btn-quiet skin-act is-danger"
                      onClick={() => onRemove(s.id)}
                      aria-label={`删除皮肤 ${s.name}`}
                    >
                      删除
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        className={`skin-import${dragging ? " is-dragging" : ""}`}
        aria-label="导入皮肤包"
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
      >
        <div className="skin-import-text">
          <h2 className="skin-section-title">导入皮肤包</h2>
          <p className="skin-import-hint">
            把 .fskin 或 .zip 拖到这里，或点右侧按钮选择文件；也可以直接双击 .fskin 文件。
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={onImport}>
          <Upload size={16} strokeWidth={1.5} aria-hidden />
          选择皮肤包
        </button>
      </section>
    </div>
  );
}

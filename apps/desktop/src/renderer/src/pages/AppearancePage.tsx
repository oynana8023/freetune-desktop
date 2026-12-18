import { useEffect, useRef, useState, type DragEvent as ReactDragEvent } from "react";
import { Check, Image as ImageIcon, Pencil, Plus, RefreshCw, Trash2, Upload, X } from "lucide-react";
import type { AppearancePrefs, FontInfo, ResolvedSkin, SkinEditPatch, SkinSummary } from "../../../shared/types";
import { LyricColorPicker } from "../components/LyricColorPicker";

interface Props {
  skins: SkinSummary[];
  activeId: string;
  activeSkin: ResolvedSkin | null;
  autoTheme: boolean;
  daySkinId: string;
  nightSkinId: string;
  appearance: AppearancePrefs;
  fonts: FontInfo[];
  fontHint: string | null;
  onApply: (id: string) => void;
  onImport: () => void;
  onImportPath: (path: string) => void;
  onExport: (id: string) => void;
  onRemove: (id: string) => void;
  onAutoTheme: (patch: { autoTheme?: boolean; daySkinId?: string; nightSkinId?: string }) => void;
  onUpdateSkin: (id: string, patch: SkinEditPatch) => Promise<boolean>;
  onSetBackground: () => void;
  onSetBackgroundPath: (path: string) => void;
  onResetSkin: (id: string) => void;
  onAppearance: (patch: Partial<AppearancePrefs>) => void;
  onImportFont: (path?: string) => void;
  onRemoveFont: (file: string) => void;
}

const SWATCH_FIELDS: { key: keyof ResolvedSkin["tokens"]; label: string }[] = [
  { key: "accent", label: "强调" },
  { key: "accentTint", label: "强调底" },
  { key: "background", label: "背景" },
  { key: "surface", label: "面板" },
  { key: "text", label: "文字" },
];

function hexOf(color: string): string {
  const s = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s;
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(s);
  if (m) {
    const h = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, "0");
    return `#${h(m[1])}${h(m[2])}${h(m[3])}`;
  }
  return "#000000";
}

function isCenterAlign(appearance: AppearancePrefs, skin: ResolvedSkin | null): boolean {
  if (appearance.lyricAlign === "center") return true;
  if (appearance.lyricAlign === "left") return false;
  return (skin?.lyrics.align ?? "center") === "center";
}

/** 外观：左侧皮肤列表 + 右侧实时预览；可改色（内置自动克隆为自定义）、换全局背景、选字体与字号 */
export function AppearancePage({
  skins,
  activeId,
  activeSkin,
  autoTheme,
  daySkinId,
  nightSkinId,
  appearance,
  fonts,
  fontHint,
  onApply,
  onImport,
  onImportPath,
  onExport,
  onRemove,
  onAutoTheme,
  onUpdateSkin,
  onSetBackground,
  onSetBackgroundPath,
  onResetSkin,
  onAppearance,
  onImportFont,
  onRemoveFont,
}: Props) {
  const [dragging, setDragging] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [confirmAct, setConfirmAct] = useState<string | null>(null);
  const confirmTimer = useRef<number | null>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    return () => {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    };
  }, []);

  useEffect(() => {
    setConfirmAct(null);
  }, [activeId]);

  const askConfirm = (key: string, run: () => void) => {
    if (confirmAct === key) {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
      setConfirmAct(null);
      run();
      return;
    }
    setConfirmAct(key);
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    confirmTimer.current = window.setTimeout(() => setConfirmAct(null), 3000);
  };

  const activeSummary = skins.find((s) => s.id === activeId) ?? null;
  const builtin = activeSkin?.builtin ?? activeSummary?.builtin ?? true;
  const bg = activeSkin?.background;
  const hasBgImage = Boolean(bg?.image);

  useEffect(() => {
    setRenaming(false);
  }, [activeId]);

  const submitRename = async () => {
    const next = nameDraft.trim();
    setRenaming(false);
    if (!next || next === activeSkin?.name) return;
    await onUpdateSkin(activeId, { name: next });
  };

  const handleDrop = (e: ReactDragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const p = window.freetune.files.pathForFile(file);
    if (!p) return;
    if (/\.(png|jpe?g|webp|gif|avif)$/i.test(file.name)) onSetBackgroundPath(p);
    else if (/\.(fskin|zip|json)$/i.test(file.name)) onImportPath(p);
    else if (/\.(ttf|otf|woff2?)$/i.test(file.name)) onImportFont(p);
  };

  const effectiveCenter = isCenterAlign(appearance, activeSkin);

  return (
    <div className="page appearance-page">
      <header className="lib-head">
        <h1 className="lib-title">外观</h1>
      </header>

      <div className="appearance-diy">
        <aside className="skin-side" aria-label="皮肤列表">
          <ul className="skin-side-list">
            {skins.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={`skin-side-item${s.id === activeId ? " is-active" : ""}`}
                  onClick={() => onApply(s.id)}
                  aria-current={s.id === activeId}
                >
                  <span className="skin-side-swatch" aria-hidden>
                    {s.cover ? <img src={s.cover} alt="" /> : <span className={`skin-dot is-${s.scheme}`} />}
                  </span>
                  <span className="skin-side-name">{s.name}</span>
                  {s.builtin ? <span className="skin-side-tag">内置</span> : null}
                  {s.id === activeId ? <Check size={15} strokeWidth={1.5} aria-hidden /> : null}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn-quiet skin-side-import" onClick={onImport}>
            <Plus size={15} strokeWidth={1.5} aria-hidden />
            导入皮肤包
          </button>
          <p className="skin-side-hint">支持 .fskin / .zip，也可把皮肤包或图片拖到这里</p>
        </aside>

        <div className="skin-main">
          {activeSkin && (
            <>
              <section className="skin-current" aria-label="预览">
                <div className={`skin-preview is-${activeSkin.scheme}`}>
                  {hasBgImage && bg?.image ? (
                    <span
                      className="skin-preview-bg"
                      style={{
                        backgroundImage: `url("${bg.image}")`,
                        opacity: bg.visibility,
                        filter: bg.blur ? `blur(${bg.blur}px)` : undefined,
                      }}
                      aria-hidden
                    />
                  ) : null}
                  <span className="skin-preview-card">
                    <span className="skin-preview-dot" />
                    <span className="skin-preview-lines" aria-hidden>
                      <i />
                      <i />
                    </span>
                  </span>
                </div>
                <div className="skin-current-meta">
                  <span className="skin-current-label">{builtin ? "内置皮肤 · 只读，修改会自动另存为自定义" : "自定义皮肤"}</span>
                  {renaming ? (
                    <span className="skin-rename">
                      <input
                        className="skin-rename-input"
                        value={nameDraft}
                        maxLength={40}
                        autoFocus
                        aria-label="皮肤名称"
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void submitRename();
                          if (e.key === "Escape") setRenaming(false);
                        }}
                      />
                      <button type="button" className="btn-quiet" onClick={() => void submitRename()}>
                        保存
                      </button>
                      <button type="button" className="btn-quiet" aria-label="取消重命名" onClick={() => setRenaming(false)}>
                        <X size={14} strokeWidth={1.5} />
                      </button>
                    </span>
                  ) : (
                    <span className="skin-current-name-row">
                      <span className="skin-current-name">{activeSkin.name}</span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="重命名皮肤"
                        onClick={() => {
                          setNameDraft(activeSkin.name);
                          setRenaming(true);
                        }}
                      >
                        <Pencil size={13} strokeWidth={1.5} />
                      </button>
                    </span>
                  )}
                  <span className="skin-current-sub">
                    {activeSkin.author} · {activeSkin.scheme === "dark" ? "深色" : "浅色"}
                    {builtin ? " · 内置" : ""}
                  </span>
                  <div className="skin-current-actions">
                    {!builtin && (
                      <button
                        type="button"
                        className={`btn-quiet settings-danger${confirmAct === "reset" ? " is-confirming" : ""}`}
                        onClick={() => askConfirm("reset", () => onResetSkin(activeId))}
                      >
                        <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                        {confirmAct === "reset" ? "再点一次确认" : "重置"}
                      </button>
                    )}
                    <button type="button" className="btn-quiet" onClick={() => onExport(activeId)}>
                      <Upload size={14} strokeWidth={1.5} aria-hidden />
                      导出 .fskin
                    </button>
                    {!builtin && (
                      <button
                        type="button"
                        className={`btn-quiet settings-danger${confirmAct === "delete" ? " is-confirming" : ""}`}
                        onClick={() => askConfirm("delete", () => onRemove(activeId))}
                      >
                        <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                        {confirmAct === "delete" ? "再点一次确认" : "删除"}
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <section className="skin-section" aria-label="颜色">
                <h2 className="section-title">颜色</h2>
                <div className="skin-colors">
                  {SWATCH_FIELDS.map((f) => {
                    const val = activeSkin.tokens[f.key];
                    const hex = hexOf(val);
                    return (
                      <label key={f.key} className="skin-color-field" title={`${f.label} ${val}`}>
                        <span className="skin-color-swatch" style={{ background: val }} aria-hidden />
                        <span className="skin-color-label">{f.label}</span>
                        <span className="skin-color-hex num">{hex.toUpperCase()}</span>
                        <input
                          type="color"
                          className="skin-color-input"
                          value={hex}
                          aria-label={`${f.label}颜色`}
                          onChange={(e) => void onUpdateSkin(activeId, { tokens: { [f.key]: e.target.value } })}
                        />
                      </label>
                    );
                  })}
                </div>
              </section>

              <section
                className={`skin-section skin-bg-sec${dragging ? " is-dragging" : ""}`}
                aria-label="背景"
                onDragEnter={(e) => {
                  e.preventDefault();
                  dragDepth.current += 1;
                  setDragging(true);
                }}
                onDragOver={(e) => e.preventDefault()}
                onDragLeave={() => {
                  dragDepth.current = Math.max(0, dragDepth.current - 1);
                  if (dragDepth.current === 0) setDragging(false);
                }}
                onDrop={handleDrop}
              >
                <div className="skin-bg-head">
                  <h2 className="section-title">背景</h2>
                  <div className="skin-bg-actions">
                    <button type="button" className="btn-quiet" onClick={onSetBackground}>
                      <ImageIcon size={14} strokeWidth={1.5} aria-hidden />
                      {hasBgImage ? "更换图片" : "选择图片"}
                    </button>
                    {hasBgImage && (
                      <button
                        type="button"
                        className="btn-quiet"
                        onClick={() => void onUpdateSkin(activeId, { background: { type: "solid" } })}
                      >
                        恢复纯色
                      </button>
                    )}
                  </div>
                </div>
                <p className="skin-bg-note">背景全局生效，所有页面共用同一张图片；也可直接拖入图片。</p>
                {hasBgImage && bg?.image && activeSkin.backgroundAnalysis && (
                  <p className="skin-bg-adapt" role="status">
                    已按图片区域自动配色：
                    {activeSkin.backgroundAnalysis.scheme === "dark" ? "深色液态玻璃" : "浅色液态玻璃"}
                    ，文字自动适配对比度
                  </p>
                )}
                <div className="skin-bg-sliders">
                  <label className="skin-slider-row">
                    <span className="skin-slider-label">透明度</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round((bg?.visibility ?? 1) * 100)}
                      disabled={!hasBgImage}
                      onChange={(e) =>
                        void onUpdateSkin(activeId, { background: { visibility: Number(e.target.value) / 100 } })
                      }
                      aria-label="背景透明度"
                    />
                    <span className="skin-slider-val num">{Math.round((bg?.visibility ?? 1) * 100)}%</span>
                  </label>
                  <label className="skin-slider-row">
                    <span className="skin-slider-label">朦胧度</span>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      step={1}
                      value={bg?.blur ?? 0}
                      disabled={!hasBgImage}
                      onChange={(e) => void onUpdateSkin(activeId, { background: { blur: Number(e.target.value) } })}
                      aria-label="背景朦胧度"
                    />
                    <span className="skin-slider-val num">{bg?.blur ?? 0}px</span>
                  </label>
                </div>
              </section>
            </>
          )}

          <section className="skin-section skin-type-sec" aria-label="字体与阅读">
            <h2 className="section-title">字体与阅读</h2>
            <div className="skin-field-grid">
              <label className="skin-field">
                <span className="skin-field-label">界面字体</span>
                <select
                  className="skin-select"
                  value={appearance.uiFont ?? ""}
                  onChange={(e) => onAppearance({ uiFont: e.target.value || null })}
                >
                  <option value="">跟随默认</option>
                  {fonts.map((f) => (
                    <option key={f.file} value={f.file}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="skin-field">
                <span className="skin-field-label">歌词字体</span>
                <select
                  className="skin-select"
                  value={appearance.lyricFont ?? ""}
                  onChange={(e) => onAppearance({ lyricFont: e.target.value || null })}
                >
                  <option value="">跟随默认</option>
                  {fonts.map((f) => (
                    <option key={f.file} value={f.file}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="skin-font-tools">
              <button type="button" className="btn-quiet" onClick={() => onImportFont()}>
                <Upload size={14} strokeWidth={1.5} aria-hidden />
                导入字体
              </button>
              <span className="skin-font-hint">支持 ttf / otf / woff2</span>
              {fonts.length > 0 && (
                <div className="skin-font-list" aria-label="已导入字体">
                  {fonts.map((f) => (
                    <span className={`skin-font-chip${confirmAct === `font:${f.file}` ? " is-confirming" : ""}`} key={f.file}>
                      {confirmAct === `font:${f.file}` ? "再点一次移除" : f.label}
                      <button
                        type="button"
                        className={`skin-font-del${confirmAct === `font:${f.file}` ? " is-confirming" : ""}`}
                        aria-label={
                          confirmAct === `font:${f.file}` ? `再点一次确认移除字体 ${f.label}` : `移除字体 ${f.label}`
                        }
                        title={confirmAct === `font:${f.file}` ? "再点一次确认" : "移除字体"}
                        onClick={() => askConfirm(`font:${f.file}`, () => onRemoveFont(f.file))}
                      >
                        <X size={12} strokeWidth={1.5} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            {fontHint && (
              <p className="skin-font-warn" role="status">
                {fontHint}
              </p>
            )}

            <div className="skin-slider-row">
              <span className="skin-slider-label">界面字号</span>
              <input
                type="range"
                min={90}
                max={125}
                step={5}
                value={Math.round(appearance.uiScale * 100)}
                onChange={(e) => onAppearance({ uiScale: Number(e.target.value) / 100 })}
                aria-label="界面字号缩放"
              />
              <span className="skin-slider-val num">{Math.round(appearance.uiScale * 100)}%</span>
            </div>
            <div className="skin-slider-row">
              <span className="skin-slider-label">歌词字号</span>
              <input
                type="range"
                min={24}
                max={44}
                step={1}
                value={appearance.lyricSize}
                onChange={(e) => onAppearance({ lyricSize: Number(e.target.value) })}
                aria-label="歌词字号"
              />
              <span className="skin-slider-val num">{appearance.lyricSize}px</span>
            </div>
            <div className="skin-toggle-row">
              <span className="skin-field-label">歌词颜色</span>
              <LyricColorPicker
                value={appearance.lyricColor}
                onChange={(v) => onAppearance({ lyricColor: v })}
              />
            </div>
            <div className="skin-toggle-row">
              <span className="skin-field-label">动效减弱</span>
              <div className="skin-seg" role="group" aria-label="动效减弱">
                {(
                  [
                    ["system", "跟随系统"],
                    ["reduce", "开"],
                    ["off", "关"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`skin-seg-btn${appearance.motion === val ? " is-active" : ""}`}
                    aria-pressed={appearance.motion === val}
                    onClick={() => onAppearance({ motion: val })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="skin-toggle-row">
              <span className="skin-field-label">歌词居中</span>
              <button
                type="button"
                role="switch"
                aria-checked={effectiveCenter}
                aria-label="歌词居中"
                className={`switch${effectiveCenter ? " is-on" : ""}`}
                onClick={() => onAppearance({ lyricAlign: effectiveCenter ? "left" : "center" })}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          </section>
        </div>
      </div>

      <section className="auto-theme skin-section" aria-label="时段主题">
        <div className="auto-theme-row">
          <button
            type="button"
            role="switch"
            aria-checked={autoTheme}
            aria-label="按时段自动切换皮肤"
            className={`switch${autoTheme ? " is-on" : ""}`}
            onClick={() => onAutoTheme({ autoTheme: !autoTheme })}
          >
            <span className="switch-thumb" />
          </button>
          <span className="switch-text">{autoTheme ? "已开启" : "已关闭"}</span>
        </div>
        <div className={`auto-theme-picks${autoTheme ? "" : " is-off"}`}>
          <label className="auto-theme-pick">
            <span>白天 6:00–18:00</span>
            <select value={daySkinId} onChange={(e) => onAutoTheme({ daySkinId: e.target.value })}>
              {skins.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="auto-theme-pick">
            <span>夜间 18:00–6:00</span>
            <select value={nightSkinId} onChange={(e) => onAutoTheme({ nightSkinId: e.target.value })}>
              {skins.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
    </div>
  );
}

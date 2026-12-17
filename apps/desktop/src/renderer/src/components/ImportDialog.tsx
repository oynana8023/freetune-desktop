import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type { MusicItem, PluginMeta } from "../../../shared/types";
import { errMessage, unwrap } from "../api";
import { fmtTime } from "../format";

const PREFERRED = ["kg-lite", "ne-source", "qq-source", "kg-source", "demo-full"];

interface Props {
  plugins: PluginMeta[];
  onClose: () => void;
  onPlayList: (list: MusicItem[]) => void;
  onEnqueue: (list: MusicItem[]) => void;
}

interface ImportResult {
  pluginName: string;
  kind: "song" | "list";
  items: MusicItem[];
}

/** L4 链接导入：先按单曲找，再按歌单找；识别后预览，可整单播放或加入队列 */
export function ImportDialog({ plugins, onClose, onPlayList, onEnqueue }: Props) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const importers = (() => {
    const ready = plugins.filter((p) => !p.failed && p.capabilities.includes("import"));
    const ordered = PREFERRED.map((id) => ready.find((p) => p.platform === id)).filter(Boolean) as PluginMeta[];
    return [...ordered, ...ready.filter((p) => !ordered.includes(p))];
  })();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = url.trim();
    if (!text || busy || importers.length === 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    let lastErr = "";
    try {
      for (const p of importers) {
        try {
          const item = unwrap(await window.freetune.plugins.importItem(p.platform, text));
          if (item && typeof item === "object" && typeof item.id === "string" && item.title) {
            setResult({ pluginName: p.name, kind: "song", items: [item] });
            return;
          }
        } catch (err) {
          lastErr = errMessage(err);
        }
      }
      for (const p of importers) {
        try {
          const list = unwrap(await window.freetune.plugins.importPlaylist(p.platform, text));
          if (Array.isArray(list) && list.length > 0) {
            setResult({ pluginName: p.name, kind: "list", items: list });
            return;
          }
        } catch (err) {
          lastErr = errMessage(err);
        }
      }
      setError(lastErr || "没认出这个链接，换一条歌曲或歌单的分享链接试试。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal modal-wide" role="dialog" aria-modal="true" aria-label="从链接导入">
        <header className="modal-head">
          <h2>从链接导入</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭导入">
            <X size={16} strokeWidth={1.5} />
          </button>
        </header>
        <p className="modal-desc">
          粘贴歌曲或歌单的分享链接（整段分享文案也认），会自动识别它来自哪个音源。
        </p>

        <form className="import-form" onSubmit={(e) => void submit(e)}>
          <input
            className="import-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://… 或直接粘贴分享文案"
            aria-label="歌曲或歌单链接"
            autoFocus
            spellCheck={false}
          />
          <button type="submit" className="btn-primary" disabled={busy || !url.trim() || importers.length === 0}>
            {busy ? "识别中" : "识别"}
          </button>
        </form>

        {importers.length === 0 && <p className="import-error">当前没有支持链接导入的音源。</p>}
        {error && (
          <p className="import-error" role="alert">
            {error}
          </p>
        )}

        {result && (
          <div className="import-result">
            <p className="import-summary">
              {result.kind === "song"
                ? `识别到 1 首歌 · 来自${result.pluginName}`
                : `识别到 ${result.items.length} 首 · 来自${result.pluginName}`}
            </p>
            <ol className="import-list">
              {result.items.slice(0, 60).map((it, i) => (
                <li key={`${it.id}-${i}`} className="import-row">
                  <span className="import-idx num">{i + 1}</span>
                  <span className="import-main">
                    <span className="import-title">{it.title}</span>
                    <span className="import-artist">{it.artist}</span>
                  </span>
                  <span className="import-dur num">{fmtTime(it.duration)}</span>
                </li>
              ))}
            </ol>
            {result.items.length > 60 && (
              <p className="import-more">列表里只预览前 60 首，播放和入队会带上全部 {result.items.length} 首。</p>
            )}
            <div className="modal-actions">
              <button type="button" className="btn-quiet" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="btn-quiet"
                onClick={() => {
                  onEnqueue(result.items);
                  onClose();
                }}
              >
                加入队列
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onPlayList(result.items);
                  onClose();
                }}
              >
                {result.kind === "song" ? "播放" : "播放全部"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

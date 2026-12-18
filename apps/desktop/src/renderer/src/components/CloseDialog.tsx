import { useEffect, useRef, useState } from "react";
import { Minimize2, Power } from "lucide-react";

interface Props {
  onCancel: () => void;
  onConfirm: (action: "tray" | "quit", remember: boolean) => void;
}

/** 点窗口关闭按钮时的选择弹框：最小化到托盘（默认）或彻底退出 */
export function CloseDialog({ onCancel, onConfirm }: Props) {
  const [remember, setRemember] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      prev?.focus?.({ preventScroll: true });
    };
  }, [onCancel]);

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-title"
        ref={rootRef}
        tabIndex={-1}
      >
        <div className="modal-icon" aria-hidden>
          <Power size={20} strokeWidth={1.5} />
        </div>
        <h2 id="close-title">关闭 FreeTune</h2>
        <p className="modal-desc">选择关闭窗口时要做的事</p>
        <div className="close-choice-list">
          <button
            type="button"
            className="close-choice-opt is-default"
            onClick={() => onConfirm("tray", remember)}
          >
            <Minimize2 size={18} strokeWidth={1.5} aria-hidden />
            <span>
              <strong>最小化到托盘</strong>
              <small>继续在后台播放，随时从托盘图标唤回</small>
            </span>
          </button>
          <button type="button" className="close-choice-opt" onClick={() => onConfirm("quit", remember)}>
            <Power size={18} strokeWidth={1.5} aria-hidden />
            <span>
              <strong>彻底退出</strong>
              <small>停止播放并结束程序</small>
            </span>
          </button>
        </div>
        <label className="close-choice-remember">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          记住我的选择，下次不再询问
        </label>
        <div className="modal-actions">
          <button type="button" className="btn-quiet" onClick={onCancel}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

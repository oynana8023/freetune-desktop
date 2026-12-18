import { useRef } from "react";
import { MapPin } from "lucide-react";
import { useFocusTrap } from "../useFocusTrap";

/** L4 模态：首次启动的定位授权，只弹一次 */
export function LocationDialog({ onAllow, onDeny }: { onAllow: () => void; onDeny: () => void }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(rootRef, true);
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="loc-title" ref={rootRef} tabIndex={-1}>
        <div className="modal-icon" aria-hidden>
          <MapPin size={20} strokeWidth={1.5} />
        </div>
        <h2 id="loc-title">获取大致位置来做天气问候？</h2>
        <p className="modal-desc">只识别到城市，仅用于本地天气，不上传。</p>
        <div className="modal-actions">
          <button type="button" className="btn-quiet" onClick={onDeny}>
            暂不
          </button>
          <button type="button" className="btn-primary" onClick={onAllow}>
            允许定位
          </button>
        </div>
      </div>
    </div>
  );
}

import { MapPin } from "lucide-react";

/** L4 模态：首次启动的定位授权，只弹一次 */
export function LocationDialog({ onAllow, onDeny }: { onAllow: () => void; onDeny: () => void }) {
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="loc-title">
        <div className="modal-icon" aria-hidden>
          <MapPin size={20} strokeWidth={1.5} />
        </div>
        <h2 id="loc-title">获取大致位置来做天气问候？</h2>
        <p className="modal-desc">
          只识别到城市，用来显示天气和每日问候。位置信息只在本机使用，不上传；之后随时可以在天气卡片里改城市。
        </p>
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

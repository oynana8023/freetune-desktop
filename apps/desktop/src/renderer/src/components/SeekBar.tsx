interface Props {
  currentTime: number;
  duration: number;
  onSeek: (sec: number) => void;
  className?: string;
  label?: string;
  disabled?: boolean;
}

export function SeekBar({ currentTime, duration, onSeek, className = "", label = "播放进度", disabled = false }: Props) {
  const total = duration;
  const ratio = total > 0 ? Math.min(1, Math.max(0, currentTime / total)) : 0;
  return (
    <div
      className={`seek ${className}`.trim()}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(currentTime)}
      tabIndex={disabled ? -1 : 0}
      onClick={(e) => {
        if (disabled || total <= 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onSeek(((e.clientX - rect.left) / rect.width) * total);
      }}
      onKeyDown={(e) => {
        if (disabled || total <= 0) return;
        if (e.key === "ArrowRight") onSeek(Math.min(total, currentTime + 5));
        if (e.key === "ArrowLeft") onSeek(Math.max(0, currentTime - 5));
      }}
    >
      <div className="seek-fill" style={{ transform: `scaleX(${ratio})` }} />
    </div>
  );
}

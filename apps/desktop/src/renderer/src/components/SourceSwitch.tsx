import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { SourceOption } from "../capSource";

interface Props {
  options: SourceOption[];
  onPick: (platform: string) => void;
  busy?: boolean;
  label?: string;
  disabled?: boolean;
  align?: "left" | "right";
}

/** 「换源」quiet 按钮 + 源列表弹层（用于逐能力换源） */
export function SourceSwitch({ options, onPick, busy = false, label = "换源", disabled = false, align = "right" }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  if (!options.length) return null;

  return (
    <div className="source-switch" ref={ref}>
      <button
        type="button"
        className="btn-quiet source-switch-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy || disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {busy ? "换源中…" : label}
        <ChevronDown size={13} strokeWidth={1.5} aria-hidden />
      </button>
      {open && (
        <div className={`source-switch-menu${align === "left" ? " is-left" : ""}`} role="menu" aria-label="选择音源">
          {options.map((o) => (
            <button
              key={o.platform}
              type="button"
              role="menuitem"
              className="source-switch-opt"
              onClick={() => {
                setOpen(false);
                onPick(o.platform);
              }}
            >
              {o.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

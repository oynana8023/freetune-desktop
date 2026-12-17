import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export interface ChipItem {
  id: string;
  title: string;
}

export interface ChipGroup {
  title: string;
  items: ChipItem[];
}

interface Props {
  items: ChipItem[];
  groups?: ChipGroup[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
}

/** 单行分类条：一行排开可横滚，右侧渐隐 + 「更多分类」分组弹层 */
export function ChipBar({ items, groups = [], value, onChange, ariaLabel }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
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

  useEffect(() => {
    const row = rowRef.current;
    const el = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !el) return;
    const rowRect = row.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const rightLimit = rowRect.right - 108;
    if (elRect.left < rowRect.left) row.scrollLeft -= rowRect.left - elRect.left + 8;
    else if (elRect.right > rightLimit) row.scrollLeft += elRect.right - rightLimit + 8;
  }, [value, items.length]);

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };
  const popGroups = groups.length ? groups : [{ title: "", items }];

  return (
    <div className="chip-bar" ref={rootRef}>
      <div className="chip-row" role="tablist" aria-label={ariaLabel} ref={rowRef}>
        {items.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={value === t.id}
            className={`tag-chip${value === t.id ? " is-active" : ""}`}
            onClick={() => onChange(t.id)}
          >
            {t.title}
          </button>
        ))}
      </div>
      <div className="chip-more">
        <button
          type="button"
          className="btn-quiet chip-more-btn"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          更多分类
          <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
        </button>
        {open && (
          <div className="chip-pop" role="dialog" aria-label="更多分类">
            {popGroups.map((g) => (
              <div className="chip-pop-group" key={g.title || "all"}>
                {g.title && <p className="chip-pop-title">{g.title}</p>}
                <div className="chip-pop-grid">
                  {g.items.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`chip-pop-item${value === t.id ? " is-active" : ""}`}
                      onClick={() => pick(t.id)}
                    >
                      {t.title}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

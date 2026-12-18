import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const trapStack: symbol[] = [];

/** 模态/弹层焦点圈定：打开时聚焦内部首元素或容器，Tab 循环不逃逸，关闭后焦点还给触发元素；嵌套时仅最上层拦截 Tab */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  active = true,
  initial: "first" | "root" = "first"
): void {
  useEffect(() => {
    if (!active) return;
    const root = ref.current;
    if (!root) return;
    const id = Symbol("focus-trap");
    trapStack.push(id);
    const prev = document.activeElement as HTMLElement | null;
    if (!root.contains(document.activeElement)) {
      if (initial === "root") {
        root.focus({ preventScroll: true });
      } else {
        const first = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).find(
          (el) => el.offsetParent !== null || el === document.activeElement
        );
        (first ?? root).focus({ preventScroll: true });
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      if (trapStack[trapStack.length - 1] !== id) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (!items.length) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const idx = items.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey) {
        if (idx <= 0) {
          e.preventDefault();
          items[items.length - 1].focus();
        }
      } else if (idx === items.length - 1 || idx === -1) {
        e.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = trapStack.indexOf(id);
      if (at >= 0) trapStack.splice(at, 1);
      if (prev && document.contains(prev)) prev.focus({ preventScroll: true });
    };
  }, [ref, active, initial]);
}

interface ScrollTargetOptions {
  block?: "center" | "start";
  smooth?: boolean;
  /** block="start" 时在容器顶部预留的间距（对应 scroll-margin-top） */
  marginTop?: number;
}

/**
 * 只在指定滚动容器内滚动目标，避免 Element.scrollIntoView 连带改写外层可滚动祖先。
 * 固定定位的舞台/抽屉若带装饰性溢出，会被 scrollIntoView 一起滚走，导致整页内容错位。
 */
export function scrollTargetIntoView(
  container: HTMLElement | null | undefined,
  target: HTMLElement | null | undefined,
  { block = "center", smooth = false, marginTop = 0 }: ScrollTargetOptions = {}
): void {
  if (!container || !target) return;
  const cRect = container.getBoundingClientRect();
  const tRect = target.getBoundingClientRect();
  if (!container.clientHeight || !cRect.height || !tRect.height) return;
  // CSS zoom / 缩放下把视口坐标换算回容器自身的 CSS 像素
  const scale = cRect.height / container.clientHeight || 1;
  const targetTop = (tRect.top - cRect.top) / scale;
  const targetHeight = tRect.height / scale;
  const desired = block === "start" ? marginTop : (container.clientHeight - targetHeight) / 2;
  const max = Math.max(0, container.scrollHeight - container.clientHeight);
  const top = Math.min(max, Math.max(0, container.scrollTop + targetTop - desired));
  if (Math.abs(top - container.scrollTop) < 1) return;
  if (smooth) container.scrollTo({ top, behavior: "smooth" });
  else container.scrollTop = top;
}

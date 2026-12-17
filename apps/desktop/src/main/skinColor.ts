export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_RE = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(\d*\.?\d+))?\s*\)$/i;

export function isColorString(input: string): boolean {
  return HEX_RE.test(input) || RGB_RE.test(input);
}

export function parseColor(input: string): RGBA {
  const s = input.trim();
  const hex = HEX_RE.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }
  const rgb = RGB_RE.exec(s);
  if (rgb) {
    const clamp255 = (n: number) => Math.min(255, Math.max(0, n));
    return {
      r: clamp255(Number(rgb[1])),
      g: clamp255(Number(rgb[2])),
      b: clamp255(Number(rgb[3])),
      a: rgb[4] === undefined ? 1 : Math.min(1, Math.max(0, Number(rgb[4]))),
    };
  }
  throw new Error(`无法识别的颜色值：${s.slice(0, 32)}`);
}

export function toHex(c: RGBA): string {
  const h = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toLowerCase();
}

export function toRgba(c: RGBA, alpha: number): string {
  const r = Math.round(Math.min(255, Math.max(0, c.r)));
  const g = Math.round(Math.min(255, Math.max(0, c.g)));
  const b = Math.round(Math.min(255, Math.max(0, c.b)));
  return `rgba(${r},${g},${b},${Math.round(alpha * 1000) / 1000})`;
}

/** 半透明色叠到底色上（对比度计算前先压平） */
export function flatten(fg: RGBA, bg: RGBA): RGBA {
  if (fg.a >= 1) return { ...fg, a: 1 };
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

function channel(n: number): number {
  const c = n / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(c: RGBA): number {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

export function contrastRatio(a: RGBA, b: RGBA): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export function mix(a: RGBA, b: RGBA, t: number): RGBA {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
    a: a.a + (b.a - a.a) * t,
  };
}

const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };

function adjustForContrast(color: RGBA, backgrounds: RGBA[], scheme: "light" | "dark", min = 4.5): RGBA {
  const target = scheme === "light" ? BLACK : WHITE;
  const passes = (c: RGBA) =>
    backgrounds.every((bg) => contrastRatio(flatten(c, bg), bg) >= min);
  if (passes(color)) return { ...color, a: 1 };
  let last = color;
  for (let i = 1; i <= 40; i += 1) {
    last = mix(color, target, i / 40);
    if (passes(last)) return { ...last, a: 1 };
  }
  return target;
}

export interface DerivedTokens {
  background: string;
  surface: string;
  accentText: string;
  onAccent: string;
  borderStrong: string;
  hover: string;
  activePress: string;
  text: string;
  textSecondary: string;
  textMuted: string;
}

export interface TokenInput {
  accent: string;
  accentTint: string;
  background: string;
  surface: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  danger: string;
}

/**
 * 派生文字安全色：
 * - 文字 ≥ 4.5:1 对 background / surface（autoContrast 开启时强制修正）
 * - accentText 对 surface / accentTint / background 均 ≥ 4.5:1（用于强调文字、卡拉OK当前行）
 */
export function deriveSafeTokens(tokens: TokenInput, scheme: "light" | "dark", autoContrast: boolean): DerivedTokens {
  const bg = parseColor(tokens.background);
  const surface = parseColor(tokens.surface);
  const tint = flatten(parseColor(tokens.accentTint), surface);
  const accent = parseColor(tokens.accent);
  const flatBg = flatten(bg, scheme === "light" ? WHITE : BLACK);
  const flatSurface = flatten(surface, flatBg);

  const accentText = adjustForContrast(accent, [flatSurface, tint, flatBg], scheme);

  // 强调色实心按钮上的文字：优先用方案默认（浅色白字 / 深色深字），对比度不足时换另一侧
  const flatAccent = flatten(accent, flatSurface);
  const onAccentCandidates: RGBA[] =
    scheme === "light"
      ? [WHITE, { r: 14, g: 20, b: 18, a: 1 }]
      : [{ r: 17, g: 24, b: 27, a: 1 }, WHITE];
  const [preferred, alt] = onAccentCandidates;
  const onAccent =
    contrastRatio(preferred, flatAccent) >= 3
      ? preferred
      : contrastRatio(alt, flatAccent) > contrastRatio(preferred, flatAccent)
        ? alt
        : preferred;

  const fix = (raw: string, fallback: string) => {
    if (!autoContrast) return raw;
    try {
      const fixed = adjustForContrast(parseColor(raw), [flatBg, flatSurface], scheme);
      return toHex(fixed) === toHex(parseColor(raw)) ? raw : toHex(fixed);
    } catch {
      return fallback;
    }
  };

  const adjustedText = autoContrast
    ? toHex(adjustForContrast(parseColor(tokens.text), [flatBg, flatSurface], scheme))
    : tokens.text;
  const textBase = parseColor(fix(adjustedText, tokens.text));

  return {
    background: tokens.background,
    surface: tokens.surface,
    accentText: toHex(accentText),
    onAccent: toHex(onAccent),
    borderStrong: toRgba(textBase, 0.14),
    hover: toRgba(textBase, 0.04),
    activePress: toRgba(textBase, 0.07),
    text: adjustedText,
    textSecondary: fix(tokens.textSecondary, tokens.textSecondary),
    textMuted: fix(tokens.textMuted, tokens.textMuted),
  };
}

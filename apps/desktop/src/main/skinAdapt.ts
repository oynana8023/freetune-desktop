import { nativeImage } from "electron";
import fs from "node:fs";
import {
  contrastRatio,
  flatten,
  luminance,
  mix,
  parseColor,
  toHex,
  toRgba,
  type RGBA,
  type TokenInput,
} from "./skinColor";
import type { SkinBackgroundAnalysis } from "../shared/types";

export interface RawRegionSample {
  /** 预乘 alpha 的区域平均色（0–255 量纲） */
  r: number;
  g: number;
  b: number;
  /** 区域平均不透明度 0–1 */
  a: number;
}

export interface RawImageSample {
  regions: RawRegionSample[];
  average: RawRegionSample;
}

export interface AdaptOptions {
  baseBg: string;
  visibility: number;
  blur: number;
}

export interface AdaptedTokens {
  accent: string;
  accentTint: string;
  background: string;
  surface: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  danger: string;
  accentText: string;
  onAccent: string;
  borderStrong: string;
  hover: string;
  activePress: string;
}

export interface AdaptedSkin {
  scheme: "light" | "dark";
  tokens: AdaptedTokens;
  analysis: SkinBackgroundAnalysis;
}

const PROBE_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAGElEQVR4nAXBAQEAAAjDIN7c5hPESaOKBz/iB3vGipQaAAAAAElFTkSuQmCC";

interface BitmapFormat {
  bgra: boolean;
  premultiplied: boolean;
}

let formatCache: BitmapFormat | null = null;

/** 探测当前平台 nativeImage 位图通道顺序与 alpha 是否预乘（只探一次） */
function detectBitmapFormat(): BitmapFormat {
  if (formatCache) return formatCache;
  let bgra = process.platform !== "darwin";
  let premultiplied = false;
  try {
    const probe = nativeImage.createFromDataURL(`data:image/png;base64,${PROBE_PNG}`);
    const bmp = probe.toBitmap();
    if (bmp.length >= 16) {
      // 像素 0: (255,0,0,128)，像素 1: (0,255,0,255)
      bgra = bmp[2] > bmp[0];
      premultiplied = bmp[bgra ? 2 : 0] < 200;
    }
  } catch {
    // 探测失败时按 Windows/Linux 默认 BGRA、非预乘处理
  }
  formatCache = { bgra, premultiplied };
  return formatCache;
}

const GRID = 3;
const SAMPLE_SIZE = 48;
const sampleCache = new Map<string, RawImageSample | null>();

function emptySum(): RawRegionSample {
  return { r: 0, g: 0, b: 0, a: 0 };
}

/** 采样 48×48 缩略图并按 3×3 区域求平均（带缓存） */
export function sampleImageFile(filePath: string): RawImageSample | null {
  let key: string;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0) return null;
    key = `${filePath}:${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
  if (sampleCache.has(key)) return sampleCache.get(key) ?? null;

  let result: RawImageSample | null = null;
  try {
    const img = nativeImage.createFromPath(filePath);
    if (!img.isEmpty()) {
      const small = img.resize({ width: SAMPLE_SIZE, height: SAMPLE_SIZE, quality: "good" });
      const { width, height } = small.getSize();
      const bmp = small.toBitmap();
      const fmt = detectBitmapFormat();
      const pixels = width * height;
      if (width >= GRID && height >= GRID && bmp.length >= pixels * 4) {
        const sums: RawRegionSample[] = Array.from({ length: GRID * GRID }, emptySum);
        const counts = new Array<number>(GRID * GRID).fill(0);
        const total = emptySum();
        const ri = (v: number, span: number) => Math.min(GRID - 1, Math.floor((v * GRID) / span));
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const i = (y * width + x) * 4;
            const r = bmp[i + (fmt.bgra ? 2 : 0)];
            const g = bmp[i + 1];
            const b = bmp[i + (fmt.bgra ? 0 : 2)];
            const a = bmp[i + 3] / 255;
            const f = fmt.premultiplied ? 1 : a;
            const cell = ri(y, height) * GRID + ri(x, width);
            const s = sums[cell];
            s.r += r * f;
            s.g += g * f;
            s.b += b * f;
            s.a += a;
            counts[cell] += 1;
            total.r += r * f;
            total.g += g * f;
            total.b += b * f;
            total.a += a;
          }
        }
        const regions = sums.map((s, idx) => {
          const n = Math.max(1, counts[idx]);
          return { r: s.r / n, g: s.g / n, b: s.b / n, a: s.a / n };
        });
        result = {
          regions,
          average: {
            r: total.r / pixels,
            g: total.g / pixels,
            b: total.b / pixels,
            a: total.a / pixels,
          },
        };
      }
    }
  } catch {
    result = null;
  }
  if (sampleCache.size > 24) sampleCache.clear();
  sampleCache.set(key, result);
  return result;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function compositeOverBase(region: RawRegionSample, base: RGBA): RGBA {
  const a = clamp(region.a, 0, 1);
  return {
    r: region.r + base.r * (1 - a),
    g: region.g + base.g * (1 - a),
    b: region.b + base.b * (1 - a),
    a: 1,
  };
}

function ensureContrast(color: RGBA, backgrounds: RGBA[], scheme: "light" | "dark", min: number): RGBA {
  const target: RGBA = scheme === "light" ? { r: 10, g: 14, b: 13, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
  const base = { ...color, a: 1 };
  const passes = (c: RGBA) => backgrounds.every((bg) => contrastRatio(flatten(c, bg), bg) >= min);
  if (passes(base)) return base;
  for (let i = 1; i <= 48; i += 1) {
    const next = mix(base, target, i / 48);
    if (passes(next)) return { ...next, a: 1 };
  }
  return target;
}

const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };
const SCRIM_LIGHT: RGBA = { r: 250, g: 249, b: 246, a: 1 };
const SCRIM_DARK: RGBA = { r: 10, g: 14, b: 16, a: 1 };
const GLASS_DARK: RGBA = { r: 16, g: 22, b: 26, a: 1 };
const TEXT_LIGHT: RGBA = { r: 22, g: 32, b: 29, a: 1 };
const TEXT_DARK: RGBA = { r: 244, g: 247, b: 245, a: 1 };

/**
 * 根据背景图各区域颜色自动派生：
 * - 明暗方案（深图 → 深色玻璃 + 浅字；亮图 → 浅色玻璃 + 深字）
 * - 壁纸遮罩 scrim（保证任何区域上的裸文字都 ≥ 5:1）
 * - 液态玻璃面板色 rgba(surface) 与描边/高光
 * - 文本 / 次要 / 弱化 / 强调文字色，全部对最差区域仍 ≥ 4.5:1
 */
export function deriveAdaptedSkin(raw: TokenInput, sample: RawImageSample, opts: AdaptOptions): AdaptedSkin {
  const base = parseColor(opts.baseBg);
  const visibility = clamp(opts.visibility, 0, 1);
  const blurT = clamp(opts.blur / 30, 0, 1) * 0.6;

  const blended = sample.regions.map((reg) => compositeOverBase(reg, base));
  const avgBlended = compositeOverBase(sample.average, base);
  const visible = blended.map((c) => mix(base, c, visibility));
  const avgVisible = mix(base, avgBlended, visibility);
  // 朦胧度越高，区域差异越被抹平
  const regions = visible.map((c) => mix(c, avgVisible, blurT));

  const scheme: "light" | "dark" = luminance(avgVisible) < 0.45 ? "dark" : "light";
  const scrimColor = scheme === "light" ? SCRIM_LIGHT : SCRIM_DARK;
  const preferredText = scheme === "light" ? TEXT_LIGHT : TEXT_DARK;

  let scrimAlpha = 0.72;
  for (let a = 0; a <= 0.72; a += 0.02) {
    const comps = regions.map((c) => flatten({ ...scrimColor, a }, c));
    if (comps.every((c) => contrastRatio(preferredText, c) >= 5.2)) {
      scrimAlpha = Math.round(a * 100) / 100;
      break;
    }
  }
  const scrimmed = regions.map((c) => flatten({ ...scrimColor, a: scrimAlpha }, c));
  const scrimmedAvg = flatten({ ...scrimColor, a: scrimAlpha }, avgVisible);

  const glassBase = scheme === "light" ? WHITE : GLASS_DARK;
  // 用户手选的面板色与当前明暗方案一致时保留一部分，再融进图片平均色
  const userSurface = flatten(parseColor(raw.surface), glassBase);
  const surfaceFits = scheme === "light" ? luminance(userSurface) >= 0.5 : luminance(userSurface) <= 0.5;
  const glassTint = mix(
    surfaceFits ? mix(glassBase, userSurface, 0.35) : glassBase,
    avgVisible,
    scheme === "light" ? 0.06 : 0.12
  );

  let glassAlpha = 0.83;
  for (let i = 0; i <= 15; i += 1) {
    const a = Math.round((0.38 + i * 0.03) * 100) / 100;
    const comps = scrimmed.map((c) => flatten({ ...glassTint, a }, c));
    if (comps.every((c) => contrastRatio(preferredText, c) >= 7)) {
      glassAlpha = a;
      break;
    }
  }
  const glassComps = scrimmed.map((c) => flatten({ ...glassTint, a: glassAlpha }, c));
  const allBgs = [...scrimmed, ...glassComps];

  const accent = parseColor(raw.accent);
  const accentTint = { ...accent, a: scheme === "dark" ? 0.26 : 0.16 };
  const accentTintComps = glassComps.map((c) => flatten(accentTint, c));

  const textColor = ensureContrast(parseColor(raw.text), allBgs, scheme, 5);
  const textSecondary = ensureContrast(parseColor(raw.textSecondary), allBgs, scheme, 4.8);
  const textMuted = ensureContrast(parseColor(raw.textMuted), allBgs, scheme, 4.8);
  const danger = ensureContrast(parseColor(raw.danger), allBgs, scheme, 4.8);
  const accentText = ensureContrast(accent, [...glassComps, ...accentTintComps], scheme, 4.8);

  const flatAccent = flatten(accent, glassComps[Math.floor(glassComps.length / 2)]);
  const onWhite = contrastRatio(WHITE, flatAccent);
  const onDark = contrastRatio({ r: 17, g: 24, b: 27, a: 1 }, flatAccent);
  const onAccent = onWhite >= Math.max(3, onDark) ? WHITE : { r: 17, g: 24, b: 27, a: 1 };

  const border =
    scheme === "light" ? toRgba({ r: 24, g: 36, b: 32, a: 1 }, 0.1) : toRgba({ r: 232, g: 241, b: 238, a: 1 }, 0.16);

  const tokens: AdaptedTokens = {
    accent: raw.accent,
    accentTint: toRgba(accent, accentTint.a),
    background: toHex(scrimmedAvg),
    surface: toRgba(glassTint, glassAlpha),
    border,
    text: toHex(textColor),
    textSecondary: toHex(textSecondary),
    textMuted: toHex(textMuted),
    danger: toHex(danger),
    accentText: toHex(accentText),
    onAccent: toHex(onAccent),
    borderStrong: toRgba(textColor, 0.16),
    hover: toRgba(textColor, 0.055),
    activePress: toRgba(textColor, 0.09),
  };

  const analysis: SkinBackgroundAnalysis = {
    scheme,
    regions: regions.map((c, idx) => ({
      color: toHex(c),
      luminance: Math.round(luminance(scrimmed[idx]) * 100) / 100,
    })),
    average: toHex(avgVisible),
    glass: toHex(glassTint),
    glassAlpha,
    scrim: toRgba(scrimColor, scrimAlpha),
  };

  return { scheme, tokens, analysis };
}

import type { AppearancePrefs, FontInfo, ResolvedSkin, SkinTokens } from "../../shared/types";

const TOKEN_VARS: [keyof SkinTokens, string][] = [
  ["accent", "--accent"],
  ["accentTint", "--accent-tint"],
  ["background", "--bg"],
  ["surface", "--surface"],
  ["border", "--border"],
  ["text", "--text"],
  ["textSecondary", "--text-secondary"],
  ["textMuted", "--text-muted"],
  ["danger", "--danger"],
  ["accentText", "--accent-text"],
  ["onAccent", "--on-accent"],
  ["borderStrong", "--border-strong"],
  ["hover", "--hover"],
  ["activePress", "--active-press"],
];

/** 把解析后的皮肤写成根节点 CSS 变量，即时生效 */
export function applySkinVariables(skin: ResolvedSkin): void {
  const root = document.documentElement.style;
  for (const [key, cssVar] of TOKEN_VARS) root.setProperty(cssVar, skin.tokens[key]);
  root.setProperty("--lyrics-scale", String(skin.lyrics.fontScale));
  // 自定义背景图的液态玻璃高光/阴影：浅色玻璃用亮边，深色玻璃用柔亮边
  const dark = skin.scheme === "dark";
  root.setProperty("--glass-highlight", dark ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.62)");
  root.setProperty("--glass-shadow", dark ? "rgba(0,0,0,0.32)" : "rgba(24,40,35,0.10)");
  root.setProperty("--glass-blur", skin.background.image ? "22px" : "0px");
  document.documentElement.dataset.skin = skin.id;
  document.documentElement.dataset.skinScheme = skin.scheme;
}

/** 外观 DIY：界面字号缩放 / 歌词字号 / 动效减弱（system 跟随系统偏好） */
export function applyAppearancePrefs(prefs: AppearancePrefs, systemReduce: boolean): void {
  const root = document.documentElement.style;
  root.setProperty("--ui-scale", String(prefs.uiScale));
  root.setProperty("--lyric-size", `${prefs.lyricSize}px`);
  if (prefs.lyricColor) {
    root.setProperty("--lyric-color", prefs.lyricColor);
    root.setProperty("--lyric-rest", `color-mix(in srgb, ${prefs.lyricColor} 38%, var(--text-muted))`);
  } else {
    root.removeProperty("--lyric-color");
    root.removeProperty("--lyric-rest");
  }
  const reduce = prefs.motion === "reduce" || (prefs.motion === "system" && systemReduce);
  document.documentElement.dataset.reduceMotion = reduce ? "true" : "false";
}

function ensureFontStyle(): HTMLStyleElement {
  let el = document.getElementById("ft-custom-fonts") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "ft-custom-fonts";
    document.head.appendChild(el);
  }
  return el;
}

function safeFamilyLabel(file: string): string {
  return `FT-${file.replace(/\.[a-z0-9]+$/i, "").replace(/[^a-zA-Z0-9]/g, "-")}`;
}

/**
 * 注入自选字体 @font-face 并切换 --font-ui / --font-lyric。
 * 字体文件缺失或无法解析时回退默认字体，不会白屏。
 */
export async function applyCustomFonts(
  prefs: Pick<AppearancePrefs, "uiFont" | "lyricFont">,
  read: (file: string) => Promise<{ file: string; label: string; dataUrl: string } | null>,
  onMissing?: (kind: "ui" | "lyric", file: string) => void
): Promise<void> {
  const root = document.documentElement.style;
  const faces: string[] = [];
  const seen = new Map<string, string>();

  const loadOne = async (file: string | null, kind: "ui" | "lyric"): Promise<string | null> => {
    if (!file) return null;
    if (seen.has(file)) return seen.get(file) ?? null;
    try {
      const res = await read(file);
      if (!res?.dataUrl) {
        seen.set(file, "missing");
        onMissing?.(kind, file);
        return null;
      }
      const family = safeFamilyLabel(res.file);
      const fmt = res.file.toLowerCase().endsWith(".otf")
        ? "opentype"
        : res.file.toLowerCase().endsWith(".woff2")
          ? "woff2"
          : res.file.toLowerCase().endsWith(".woff")
            ? "woff"
            : "truetype";
      faces.push(`@font-face{font-family:"${family}";src:url("${res.dataUrl}") format("${fmt}");font-display:swap;}`);
      seen.set(file, family);
      return family;
    } catch {
      seen.set(file, "missing");
      onMissing?.(kind, file);
      return null;
    }
  };

  const uiFamily = await loadOne(prefs.uiFont, "ui");
  const lyricFamily = await loadOne(prefs.lyricFont, "lyric");
  ensureFontStyle().textContent = faces.join("\n");
  if (uiFamily && uiFamily !== "missing") root.setProperty("--font-ui", `"${uiFamily}", var(--font)`);
  else root.removeProperty("--font-ui");
  if (lyricFamily && lyricFamily !== "missing") root.setProperty("--font-lyric", `"${lyricFamily}", var(--font-ui, var(--font))`);
  else root.removeProperty("--font-lyric");
}

export function fontLabel(fonts: FontInfo[], file: string | null): string {
  if (!file) return "跟随默认";
  return fonts.find((f) => f.file === file)?.label ?? file;
}

/** 传给桌面歌词悬窗的主题变量（纯 CSS 自定义属性） */
export function lyricTheme(skin: ResolvedSkin): Record<string, string> {
  const theme: Record<string, string> = {};
  for (const [key, cssVar] of TOKEN_VARS) theme[cssVar] = skin.tokens[key];
  theme["--scheme"] = skin.scheme;
  return theme;
}

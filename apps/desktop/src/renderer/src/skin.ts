import type { ResolvedSkin, SkinTokens } from "../../shared/types";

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
  document.documentElement.dataset.skin = skin.id;
}

/** 传给桌面歌词悬窗的主题变量（纯 CSS 自定义属性） */
export function lyricTheme(skin: ResolvedSkin): Record<string, string> {
  const theme: Record<string, string> = {};
  for (const [key, cssVar] of TOKEN_VARS) theme[cssVar] = skin.tokens[key];
  theme["--scheme"] = skin.scheme;
  return theme;
}

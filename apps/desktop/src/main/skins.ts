import { app, dialog } from "electron";
import fs from "node:fs";
import path from "node:path";
import { log } from "./logger";
import { getSettings, patchSettings } from "./settings";
import { contrastRatio, deriveSafeTokens, flatten, isColorString, parseColor, type TokenInput } from "./skinColor";
import { deriveAdaptedSkin, sampleImageFile } from "./skinAdapt";
import { readZip, writeZip, type ZipEntry } from "./zip";
import { DEFAULT_DAY_SKIN, DEFAULT_NIGHT_SKIN } from "../shared/defaults";
import type {
  ResolvedSkin,
  SkinAmbient,
  SkinBackground,
  SkinEditPatch,
  SkinList,
  SkinLyrics,
  SkinMutation,
  SkinPlayer,
  SkinSummary,
  SkinTokens,
} from "../shared/types";

export const BUILTIN_ID = DEFAULT_DAY_SKIN;
export const NIGHT_BUILTIN_ID = DEFAULT_NIGHT_SKIN;

const DEFAULT_TOKENS: TokenInput = {
  accent: "#2F8F7F",
  accentTint: "#E6F2EF",
  background: "#F6F8F7",
  surface: "#FFFFFF",
  border: "rgba(24,36,32,0.08)",
  text: "#1E2A27",
  textSecondary: "#5C6B67",
  textMuted: "#8D9A96",
  danger: "#C0504A",
};

/** 内置夜间皮肤「墨夜」：安静深色，暖一点的青作强调色；文字对比度由 deriveSafeTokens 兜底 */
const NIGHT_TOKENS: TokenInput = {
  accent: "#5FA898",
  accentTint: "#1B3733",
  background: "#101416",
  surface: "#171D20",
  border: "rgba(214,228,224,0.10)",
  text: "#E8EEEB",
  textSecondary: "#A3B1AC",
  textMuted: "#7C8A85",
  danger: "#E07A72",
};

const DEFAULT_BACKGROUND = { type: "solid" as const, value: "#F6F8F7", image: null, visibility: 1, blur: 0, autoContrast: true };
const NIGHT_BACKGROUND = { type: "solid" as const, value: "#101416", image: null, visibility: 1, blur: 0, autoContrast: true };
const DEFAULT_PLAYER: SkinPlayer = { coverShape: "card", progressStyle: "line", vinylSpin: false };
const DEFAULT_LYRICS: SkinLyrics = { align: "center", highlight: "karaoke", fontScale: 1 };
const DEFAULT_AMBIENT: SkinAmbient = { motion: "none" };

const BUILTIN_RAW: RawSkin = {
  skinVersion: 1,
  id: BUILTIN_ID,
  name: "晨雾",
  author: "FreeTune",
  scheme: "light",
  tokens: { ...DEFAULT_TOKENS },
  background: { ...DEFAULT_BACKGROUND },
  player: { ...DEFAULT_PLAYER },
  lyrics: { ...DEFAULT_LYRICS },
  ambient: { ...DEFAULT_AMBIENT },
};

const NIGHT_BUILTIN_RAW: RawSkin = {
  skinVersion: 1,
  id: NIGHT_BUILTIN_ID,
  name: "墨夜",
  author: "FreeTune",
  scheme: "dark",
  tokens: { ...NIGHT_TOKENS },
  background: { ...NIGHT_BACKGROUND },
  player: { ...DEFAULT_PLAYER },
  lyrics: { ...DEFAULT_LYRICS },
  ambient: { ...DEFAULT_AMBIENT },
};

const BUILTINS: RawSkin[] = [BUILTIN_RAW, NIGHT_BUILTIN_RAW];

export function isBuiltinSkinId(id: string): boolean {
  return BUILTINS.some((b) => b.id === id);
}

function builtinRaw(id: string): RawSkin | null {
  return BUILTINS.find((b) => b.id === id) ?? null;
}

interface RawSkin {
  skinVersion: number;
  id: string;
  name: string;
  author: string;
  scheme: "light" | "dark";
  tokens?: Partial<TokenInput>;
  background?: Partial<SkinBackground>;
  player?: Partial<SkinPlayer>;
  lyrics?: Partial<SkinLyrics>;
  ambient?: Partial<SkinAmbient>;
}

/* ---------- 校验：严格白名单，拒绝未知/危险字段 ---------- */

const TOP_KEYS = ["skinVersion", "id", "name", "author", "scheme", "tokens", "background", "player", "lyrics", "ambient"];
const TOKEN_KEYS = ["accent", "accentTint", "background", "surface", "border", "text", "textSecondary", "textMuted", "danger"];
const BG_KEYS = ["type", "value", "image", "visibility", "blur", "autoContrast"];
const PLAYER_KEYS = ["coverShape", "progressStyle", "vinylSpin"];
const LYRICS_KEYS = ["align", "highlight", "fontScale"];
const AMBIENT_KEYS = ["motion"];

const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const IMAGE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);
// eslint-disable-next-line no-control-regex -- 拦截含 NUL 控制字符的样式文本是刻意为之
const DANGEROUS_TEXT = /[<>{};\\]|url\s*\(|expression\s*\(|javascript:|@import|\u0000/i;

function fail(msg: string): never {
  throw new Error(`皮肤包无效：${msg}`);
}

function checkKeys(obj: unknown, allowed: string[], where: string): Record<string, unknown> {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) fail(`${where} 必须是对象`);
  const rec = obj as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (key === "__proto__" || key === "prototype" || key === "constructor") fail(`${where} 含危险字段 ${key}`);
    if (!allowed.includes(key)) fail(`${where} 含不支持的字段「${key}」`);
  }
  return rec;
}

function checkText(val: unknown, where: string, max: number): string {
  if (typeof val !== "string") fail(`${where} 必须是文本`);
  const s = val.trim();
  if (!s || s.length > max) fail(`${where} 长度需在 1–${max} 之间`);
  if (DANGEROUS_TEXT.test(s)) fail(`${where} 含不支持的字符`);
  return s;
}

function checkColor(val: unknown, where: string): string {
  if (typeof val !== "string" || !isColorString(val)) fail(`${where} 不是合法颜色（支持 #hex 或 rgb/rgba）`);
  return val.trim();
}

function checkEnum<T extends string>(val: unknown, options: readonly T[], where: string): T {
  if (typeof val !== "string" || !(options as readonly string[]).includes(val)) fail(`${where} 只能是 ${options.join(" / ")}`);
  return val as T;
}

function checkNum(val: unknown, min: number, max: number, where: string): number {
  if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) fail(`${where} 需在 ${min}–${max} 之间`);
  return val;
}

export function parseSkin(input: unknown): RawSkin {
  const rec = checkKeys(input, TOP_KEYS, "skin.json");
  if (rec.skinVersion !== 1) fail("skinVersion 仅支持 1");
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!ID_RE.test(id)) fail("id 只能用小写字母、数字和连字符（2–40 位）");
  const name = checkText(rec.name, "name", 40);
  const author = rec.author === undefined ? "未知作者" : checkText(rec.author, "author", 40);
  const scheme = checkEnum(rec.scheme, ["light", "dark"] as const, "scheme");

  const out: RawSkin = { skinVersion: 1, id, name, author, scheme };

  if (rec.tokens !== undefined) {
    const t = checkKeys(rec.tokens, TOKEN_KEYS, "tokens");
    const tokens: Partial<TokenInput> = {};
    for (const key of TOKEN_KEYS) {
      if (t[key] !== undefined) tokens[key as keyof TokenInput] = checkColor(t[key], `tokens.${key}`);
    }
    out.tokens = tokens;
  }

  if (rec.background !== undefined) {
    const b = checkKeys(rec.background, BG_KEYS, "background");
    const bg: Partial<SkinBackground> = {};
    if (b.type !== undefined) bg.type = checkEnum(b.type, ["solid", "image"] as const, "background.type");
    if (b.value !== undefined) bg.value = checkColor(b.value, "background.value");
    if (b.image !== undefined && b.image !== null) {
      if (typeof b.image !== "string" || !IMAGE_NAME_RE.test(b.image) || !IMAGE_EXT.has(path.extname(b.image).toLowerCase())) {
        fail("background.image 只能是包内图片文件名（png/jpg/webp/gif/avif），不能带路径");
      }
      bg.image = b.image;
    } else if (b.image === null) {
      bg.image = null;
    }
    if (b.visibility !== undefined) bg.visibility = checkNum(b.visibility, 0, 1, "background.visibility");
    if (b.blur !== undefined) bg.blur = checkNum(b.blur, 0, 30, "background.blur");
    if (b.autoContrast !== undefined) {
      if (typeof b.autoContrast !== "boolean") fail("background.autoContrast 必须是布尔值");
      bg.autoContrast = b.autoContrast;
    }
    out.background = bg;
  }

  if (rec.player !== undefined) {
    const p = checkKeys(rec.player, PLAYER_KEYS, "player");
    const player: Partial<SkinPlayer> = {};
    if (p.coverShape !== undefined) player.coverShape = checkEnum(p.coverShape, ["card", "circle"] as const, "player.coverShape");
    if (p.progressStyle !== undefined) player.progressStyle = checkEnum(p.progressStyle, ["line", "bar"] as const, "player.progressStyle");
    if (p.vinylSpin !== undefined) {
      if (typeof p.vinylSpin !== "boolean") fail("player.vinylSpin 必须是布尔值");
      player.vinylSpin = p.vinylSpin;
    }
    out.player = player;
  }

  if (rec.lyrics !== undefined) {
    const l = checkKeys(rec.lyrics, LYRICS_KEYS, "lyrics");
    const lyrics: Partial<SkinLyrics> = {};
    if (l.align !== undefined) lyrics.align = checkEnum(l.align, ["center", "left"] as const, "lyrics.align");
    if (l.highlight !== undefined) lyrics.highlight = checkEnum(l.highlight, ["karaoke", "plain"] as const, "lyrics.highlight");
    if (l.fontScale !== undefined) lyrics.fontScale = checkNum(l.fontScale, 0.75, 1.5, "lyrics.fontScale");
    out.lyrics = lyrics;
  }

  if (rec.ambient !== undefined) {
    const a = checkKeys(rec.ambient, AMBIENT_KEYS, "ambient");
    const ambient: Partial<SkinAmbient> = {};
    if (a.motion !== undefined) ambient.motion = checkEnum(a.motion, ["none", "subtle"] as const, "ambient.motion");
    out.ambient = ambient;
  }

  return out;
}

/* ---------- 解析与落盘 ---------- */

function skinsDir(): string {
  return path.join(app.getPath("userData"), "skins");
}

function backgroundsDir(): string {
  const dir = path.join(app.getPath("userData"), "backgrounds");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readImageDataUrl(file: string): string | null {
  try {
    const ext = path.extname(file).toLowerCase();
    if (!IMAGE_EXT.has(ext)) return null;
    const st = fs.statSync(file);
    if (!st.isFile() || st.size === 0 || st.size > 8 * 1024 * 1024) return null;
    const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : `image/${ext.slice(1)}`;
    return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
  } catch {
    return null;
  }
}

/** 在皮肤目录与全局背景目录中定位图片文件 */
function locateImageFile(dir: string, image: string | null | undefined): string | null {
  const name = image ? path.basename(String(image)) : "";
  if (!name || !IMAGE_NAME_RE.test(name)) return null;
  const local = path.join(dir, name);
  if (fs.existsSync(local)) return local;
  const shared = path.join(backgroundsDir(), name);
  return fs.existsSync(shared) ? shared : null;
}

function locateImageName(dir: string, image: string | null | undefined): string | null {
  const file = locateImageFile(dir, image);
  return file ? path.basename(file) : null;
}

/** 图片不再被任何自定义皮肤引用时，清理皮肤目录与全局背景目录里的旧文件 */
function cleanupUnusedImage(name: string | null | undefined): void {
  if (!name) return;
  const base = path.basename(String(name));
  if (!IMAGE_NAME_RE.test(base)) return;
  try {
    const root = skinsDir();
    if (fs.existsSync(root)) {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue;
        const raw = readCustomSkinDir(path.join(root, entry.name));
        if (raw?.background?.image && path.basename(String(raw.background.image)) === base) return;
      }
    }
    fs.rmSync(path.join(backgroundsDir(), base), { force: true });
    if (fs.existsSync(root)) {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory()) fs.rmSync(path.join(root, entry.name, base), { force: true });
      }
    }
  } catch {
    // 清理失败不影响外观功能
  }
}

function findCover(dir: string): string | null {
  for (const name of ["cover.png", "cover.jpg", "cover.jpeg", "cover.webp"]) {
    const data = readImageDataUrl(path.join(dir, name));
    if (data) return data;
  }
  return null;
}

function resolveSkin(raw: RawSkin, dir: string | null, builtin: boolean): ResolvedSkin {
  const tokensIn: TokenInput = { ...DEFAULT_TOKENS, ...(raw.tokens ?? {}) };
  const bgRaw = { ...DEFAULT_BACKGROUND, ...(raw.background ?? {}) };
  let wallpaper: string | null = null;
  let wallpaperFile: string | null = null;
  if (dir && bgRaw.image) {
    const name = path.basename(String(bgRaw.image));
    for (const candidate of [path.join(dir, name), path.join(backgroundsDir(), name)]) {
      const data = readImageDataUrl(candidate);
      if (data) {
        wallpaper = data;
        wallpaperFile = candidate;
        break;
      }
    }
  }
  const type: SkinBackground["type"] = bgRaw.type === "image" && wallpaper ? "image" : "solid";
  const value = bgRaw.value;
  const bgBase = type === "solid" ? value : tokensIn.background;
  const autoContrast = bgRaw.autoContrast !== false;
  const visibility = Math.min(1, Math.max(0, bgRaw.visibility));
  const blur = Math.min(30, Math.max(0, Number.isFinite(bgRaw.blur) ? bgRaw.blur : 0));

  let scheme: "light" | "dark" = raw.scheme;
  let tokens: SkinTokens;
  let backgroundAnalysis: ResolvedSkin["backgroundAnalysis"] = null;

  // 自定义背景图 + 自动对比：按图片 3×3 区域取色，自动选明暗方案、玻璃面板色与可读文字色
  const sample = type === "image" && wallpaperFile && autoContrast ? sampleImageFile(wallpaperFile) : null;
  if (sample) {
    const adapted = deriveAdaptedSkin(tokensIn, sample, { baseBg: tokensIn.background, visibility, blur });
    scheme = adapted.scheme;
    backgroundAnalysis = adapted.analysis;
    tokens = {
      accent: adapted.tokens.accent,
      accentTint: adapted.tokens.accentTint,
      background: adapted.tokens.background,
      surface: adapted.tokens.surface,
      border: adapted.tokens.border,
      text: adapted.tokens.text,
      textSecondary: adapted.tokens.textSecondary,
      textMuted: adapted.tokens.textMuted,
      danger: adapted.tokens.danger,
      accentText: adapted.tokens.accentText,
      onAccent: adapted.tokens.onAccent,
      borderStrong: adapted.tokens.borderStrong,
      hover: adapted.tokens.hover,
      activePress: adapted.tokens.activePress,
    };
  } else {
    const derived = deriveSafeTokens({ ...tokensIn, background: bgBase }, raw.scheme, autoContrast);
    tokens = {
      accent: tokensIn.accent,
      accentTint: tokensIn.accentTint,
      background: bgBase,
      surface: tokensIn.surface,
      border: tokensIn.border,
      text: derived.text,
      textSecondary: derived.textSecondary,
      textMuted: derived.textMuted,
      danger: tokensIn.danger,
      accentText: derived.accentText,
      onAccent: derived.onAccent,
      borderStrong: derived.borderStrong,
      hover: derived.hover,
      activePress: derived.activePress,
    };
  }

  return {
    id: raw.id,
    name: raw.name,
    author: raw.author,
    scheme,
    builtin,
    tokens,
    background: {
      type,
      value,
      image: type === "image" ? wallpaper : null,
      visibility,
      blur,
      autoContrast,
    },
    backgroundAnalysis,
    cover: dir ? findCover(dir) : null,
    player: { ...DEFAULT_PLAYER, ...(raw.player ?? {}) },
    lyrics: { ...DEFAULT_LYRICS, ...(raw.lyrics ?? {}) },
    ambient: { ...DEFAULT_AMBIENT, ...(raw.ambient ?? {}) },
  };
}

function canonicalDef(raw: RawSkin, imageName: string | null): RawSkin & { tokens: TokenInput } {
  return {
    skinVersion: 1,
    id: raw.id,
    name: raw.name,
    author: raw.author,
    scheme: raw.scheme,
    tokens: { ...DEFAULT_TOKENS, ...(raw.tokens ?? {}) },
    background: { ...DEFAULT_BACKGROUND, ...(raw.background ?? {}), image: imageName },
    player: { ...DEFAULT_PLAYER, ...(raw.player ?? {}) },
    lyrics: { ...DEFAULT_LYRICS, ...(raw.lyrics ?? {}) },
    ambient: { ...DEFAULT_AMBIENT, ...(raw.ambient ?? {}) },
  };
}

function readCustomSkinDir(dir: string): RawSkin | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, "skin.json"), "utf8")) as unknown;
    return parseSkin(parsed);
  } catch (e) {
    log("skin", `跳过损坏的皮肤目录 ${path.basename(dir)}：${e instanceof Error ? e.message : e}`);
    return null;
  }
}

export function listSkins(): SkinList {
  const activeId = getActiveSkin().id;
  const skins: SkinSummary[] = BUILTINS.map((b) => ({
    id: b.id,
    name: b.name,
    author: b.author,
    scheme: b.scheme,
    builtin: true,
    cover: null,
  }));
  const root = skinsDir();
  if (fs.existsSync(root)) {
    const dirs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && ID_RE.test(d.name))
      .map((d) => d.name)
      .sort();
    for (const name of dirs) {
      const dir = path.join(root, name);
      const raw = readCustomSkinDir(dir);
      if (!raw || raw.id !== name) continue;
      skins.push({
        id: raw.id,
        name: raw.name,
        author: raw.author,
        scheme: raw.scheme,
        builtin: false,
        cover: findCover(dir),
      });
    }
  }
  return { activeId, skins };
}

function customSkin(id: string): ResolvedSkin | null {
  if (!ID_RE.test(id)) return null;
  const dir = path.join(skinsDir(), id);
  const raw = readCustomSkinDir(dir);
  if (!raw || raw.id !== id) return null;
  return resolveSkin(raw, dir, false);
}

export function getActiveSkin(): ResolvedSkin {
  const id = getSettings().activeSkin || BUILTIN_ID;
  const builtin = builtinRaw(id);
  if (builtin) return resolveSkin(builtin, null, true);
  const found = customSkin(id);
  if (found) return found;
  return resolveSkin(BUILTIN_RAW, null, true);
}

export function applySkin(id: string): SkinMutation {
  if (!isBuiltinSkinId(id) && !customSkin(id)) throw new Error(`找不到皮肤：${id}`);
  patchSettings({ activeSkin: id });
  return { skin: getActiveSkin(), list: listSkins() };
}

export function removeSkin(id: string): SkinMutation {
  if (isBuiltinSkinId(id)) throw new Error("内置皮肤不能删除");
  if (!ID_RE.test(id)) throw new Error(`找不到皮肤：${id}`);
  const dir = path.join(skinsDir(), id);
  if (!fs.existsSync(dir)) throw new Error(`找不到皮肤：${id}`);
  if (getSettings().activeSkin === id) patchSettings({ activeSkin: BUILTIN_ID });
  const existing = readCustomSkinDir(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  if (existing?.background?.image) cleanupUnusedImage(existing.background.image);
  return { skin: getActiveSkin(), list: listSkins() };
}

function parseSkinJson(text: string): RawSkin {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail("skin.json 不是有效的 JSON");
  }
  return parseSkin(parsed);
}

/** 从文件安装皮肤（.fskin / .zip / skin.json），安装后立即生效 */
export function importSkinFile(filePath: string): SkinMutation {
  if (!filePath || typeof filePath !== "string") throw new Error("没有选择皮肤文件");
  if (!fs.existsSync(filePath)) throw new Error("皮肤文件不存在");
  const ext = path.extname(filePath).toLowerCase();
  let raw: RawSkin;
  let entries: ZipEntry[] = [];

  if (ext === ".json") {
    raw = parseSkinJson(fs.readFileSync(filePath, "utf8"));
  } else if (ext === ".fskin" || ext === ".zip") {
    entries = readZip(fs.readFileSync(filePath));
    const jsonEntry = entries
      .filter((e) => e.name === "skin.json" || e.name.endsWith("/skin.json"))
      .sort((a, b) => a.name.length - b.name.length)[0];
    if (!jsonEntry) throw new Error("皮肤包里没有 skin.json");
    if (jsonEntry.data.length > 64 * 1024) throw new Error("skin.json 过大");
    raw = parseSkinJson(jsonEntry.data.toString("utf8"));
  } else {
    throw new Error("只支持 .fskin、.zip 或 skin.json 文件");
  }

  if (isBuiltinSkinId(raw.id)) {
    throw new Error(`皮肤 id「${raw.id}」是内置皮肤保留 id，请修改 skin.json 的 id 后再导入`);
  }

  let imageName: string | null = raw.background?.image ?? null;
  let wallpaperEntry: ZipEntry | undefined;
  if (imageName) {
    wallpaperEntry = entries.find((e) => e.name === imageName);
    if (!wallpaperEntry) imageName = null;
  }
  const coverEntry = entries.find((e) => /^cover\.(png|jpe?g|webp)$/i.test(e.name));

  const dir = path.join(skinsDir(), raw.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "skin.json"), JSON.stringify(canonicalDef(raw, imageName), null, 2), "utf8");
  if (wallpaperEntry && imageName) fs.writeFileSync(path.join(dir, imageName), wallpaperEntry.data);
  if (coverEntry) fs.writeFileSync(path.join(dir, coverEntry.name.toLowerCase()), coverEntry.data);

  patchSettings({ activeSkin: raw.id });
  log("skin", `已安装皮肤 ${raw.id}（${raw.name}）← ${path.basename(filePath)}`);
  return { skin: getActiveSkin(), list: listSkins() };
}

/** 通过系统文件对话框导入（取消时返回 null） */
export async function importSkinInteractive(): Promise<SkinMutation | null> {
  const res = await dialog.showOpenDialog({
    title: "导入皮肤包",
    properties: ["openFile"],
    filters: [{ name: "FreeTune 皮肤包", extensions: ["fskin", "zip", "json"] }],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  return importSkinFile(res.filePaths[0]);
}

/** 导出具体皮肤为 .fskin（stored zip），取消时返回 false */
export async function exportSkinFile(id: string): Promise<{ saved: boolean; path?: string }> {
  let raw: RawSkin;
  let dir: string | null = null;
  let imageName: string | null = null;
  const builtin = builtinRaw(id);
  if (builtin) {
    raw = builtin;
  } else {
    dir = path.join(skinsDir(), id);
    const parsed = ID_RE.test(id) ? readCustomSkinDir(dir) : null;
    if (!parsed || parsed.id !== id) throw new Error(`找不到皮肤：${id}`);
    raw = parsed;
    imageName = parsed.background?.image ?? null;
  }
  const res = await dialog.showSaveDialog({
    title: "导出皮肤包",
    defaultPath: path.join(app.getPath("downloads"), `${id}.fskin`),
    filters: [{ name: "FreeTune 皮肤包", extensions: ["fskin"] }],
  });
  if (res.canceled || !res.filePath) return { saved: false };

  const files: ZipEntry[] = [
    { name: "skin.json", data: Buffer.from(JSON.stringify(canonicalDef(raw, imageName), null, 2), "utf8") },
  ];
  if (dir) {
    if (imageName) {
      const base = path.basename(imageName);
      const wp = path.join(dir, base);
      const bgp = path.join(backgroundsDir(), base);
      const picked = fs.existsSync(wp) ? wp : fs.existsSync(bgp) ? bgp : null;
      if (picked) files.push({ name: base, data: fs.readFileSync(picked) });
    }
    for (const name of ["cover.png", "cover.jpg", "cover.jpeg", "cover.webp"]) {
      const cp = path.join(dir, name);
      if (fs.existsSync(cp)) {
        files.push({ name, data: fs.readFileSync(cp) });
        break;
      }
    }
  }
  const out = res.filePath.toLowerCase().endsWith(".fskin") ? res.filePath : `${res.filePath}.fskin`;
  fs.writeFileSync(out, writeZip(files));
  log("skin", `已导出皮肤 ${id} → ${out}`);
  return { saved: true, path: out };
}


/* ---------- P5 外观 DIY：改色 / 背景图 / 重置 ---------- */


const CIRCLE_NUMS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];

function nextCustomName(n: number): string {
  return `自定义${CIRCLE_NUMS[n - 1] ?? n}`;
}

function cloneAsCustom(baseRaw: RawSkin, baseDir: string | null): { raw: RawSkin; dir: string; baseImage: string | null } {
  const root = skinsDir();
  let n = 1;
  while (fs.existsSync(path.join(root, `custom-${n}`))) n += 1;
  const id = `custom-${n}`;
  const dir = path.join(root, id);
  const raw: RawSkin = {
    skinVersion: 1,
    id,
    name: nextCustomName(n),
    author: "我",
    scheme: baseRaw.scheme,
    tokens: { ...DEFAULT_TOKENS, ...(baseRaw.tokens ?? {}) },
    background: { ...DEFAULT_BACKGROUND, ...(baseRaw.background ?? {}) },
    player: { ...DEFAULT_PLAYER, ...(baseRaw.player ?? {}) },
    lyrics: { ...DEFAULT_LYRICS, ...(baseRaw.lyrics ?? {}) },
    ambient: { ...DEFAULT_AMBIENT, ...(baseRaw.ambient ?? {}) },
  };
  const baseImage = baseDir ? locateImageName(baseDir, raw.background?.image) : null;
  return { raw, dir, baseImage };
}

function writeCustomSkin(dir: string, raw: RawSkin, imageName: string | null): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "skin.json"), JSON.stringify(canonicalDef(raw, imageName), null, 2), "utf8");
}

function assertEditedContrast(tokens: Partial<TokenInput>, bgValue: string, surface: string): void {
  const bg = parseColor(bgValue);
  const surf = flatten(parseColor(surface), bg);
  const labels: Record<string, string> = { text: "正文颜色", textSecondary: "次要文字颜色", textMuted: "弱化文字颜色" };
  for (const key of ["text", "textSecondary", "textMuted"] as const) {
    const val = tokens[key];
    if (val === undefined) continue;
    const fg = flatten(parseColor(val), bg);
    const min = Math.min(contrastRatio(fg, bg), contrastRatio(fg, surf));
    if (min < 4.5) {
      throw new Error(`对比度只有 ${min.toFixed(1)}:1（需要 ≥ 4.5:1），请换一个${labels[key] ?? "颜色"}`);
    }
  }
}

/** 编辑当前皮肤：内置皮肤只读 → 自动克隆为「自定义」；自定义皮肤原地更新；修改后立即生效 */
export function updateSkin(id: string, patch: SkinEditPatch): SkinMutation {
  const safePatch = patch && typeof patch === "object" ? patch : {};
  const builtin = builtinRaw(id);
  let targetRaw: RawSkin;
  let dir: string;
  let imageName: string | null = null;

  if (builtin) {
    const cloned = cloneAsCustom(builtin, null);
    targetRaw = cloned.raw;
    dir = cloned.dir;
    imageName = cloned.baseImage;
  } else {
    if (!ID_RE.test(id)) throw new Error(`找不到皮肤：${id}`);
    dir = path.join(skinsDir(), id);
    const existing = fs.existsSync(dir) ? readCustomSkinDir(dir) : null;
    if (!existing || existing.id !== id) throw new Error(`找不到皮肤：${id}`);
    targetRaw = {
      ...existing,
      tokens: { ...DEFAULT_TOKENS, ...(existing.tokens ?? {}) },
      background: { ...DEFAULT_BACKGROUND, ...(existing.background ?? {}) },
      player: { ...DEFAULT_PLAYER, ...(existing.player ?? {}) },
      lyrics: { ...DEFAULT_LYRICS, ...(existing.lyrics ?? {}) },
      ambient: { ...DEFAULT_AMBIENT, ...(existing.ambient ?? {}) },
    };
    imageName = locateImageName(dir, targetRaw.background?.image);
  }

  if (safePatch.name !== undefined) targetRaw.name = checkText(safePatch.name, "name", 40);
  if (safePatch.scheme !== undefined) targetRaw.scheme = checkEnum(safePatch.scheme, ["light", "dark"] as const, "scheme");
  if (safePatch.tokens !== undefined) {
    const t = checkKeys(safePatch.tokens, TOKEN_KEYS, "tokens");
    const tokens: Partial<TokenInput> = { ...(targetRaw.tokens ?? {}) };
    for (const key of TOKEN_KEYS) {
      if (t[key] !== undefined) tokens[key as keyof TokenInput] = checkColor(t[key], `tokens.${key}`);
    }
    const bgFlat = targetRaw.background?.type === "solid"
      ? (targetRaw.background.value ?? targetRaw.tokens?.background ?? DEFAULT_TOKENS.background)
      : (tokens.background ?? DEFAULT_TOKENS.background);
    const changed: Partial<TokenInput> = {};
    for (const k of TOKEN_KEYS) {
      if (t[k] !== undefined) changed[k as keyof TokenInput] = tokens[k as keyof TokenInput];
    }
    assertEditedContrast(changed, bgFlat, tokens.surface ?? DEFAULT_TOKENS.surface);
    targetRaw.tokens = tokens as Partial<TokenInput>;
  }
  const prevImageName = imageName;
  if (safePatch.background !== undefined) {
    const b = checkKeys(safePatch.background, ["type", "value", "visibility", "blur", "autoContrast"], "background");
    const bg = { ...DEFAULT_BACKGROUND, ...(targetRaw.background ?? {}) };
    if (b.type !== undefined) bg.type = checkEnum(b.type, ["solid", "image"] as const, "background.type");
    if (b.value !== undefined) bg.value = checkColor(b.value, "background.value");
    if (b.visibility !== undefined) bg.visibility = checkNum(b.visibility, 0, 1, "background.visibility");
    if (b.blur !== undefined) bg.blur = checkNum(b.blur, 0, 30, "background.blur");
    if (b.autoContrast !== undefined) {
      if (typeof b.autoContrast !== "boolean") fail("background.autoContrast 必须是布尔值");
      bg.autoContrast = b.autoContrast;
    }
    if (bg.type === "solid") imageName = null;
    targetRaw.background = bg;
  }
  if (safePatch.lyrics !== undefined) {
    const l = checkKeys(safePatch.lyrics, LYRICS_KEYS, "lyrics");
    const lyrics = { ...DEFAULT_LYRICS, ...(targetRaw.lyrics ?? {}) };
    if (l.align !== undefined) lyrics.align = checkEnum(l.align, ["center", "left"] as const, "lyrics.align");
    if (l.highlight !== undefined) lyrics.highlight = checkEnum(l.highlight, ["karaoke", "plain"] as const, "lyrics.highlight");
    if (l.fontScale !== undefined) lyrics.fontScale = checkNum(l.fontScale, 0.75, 1.5, "lyrics.fontScale");
    targetRaw.lyrics = lyrics;
  }

  parseSkin(JSON.parse(JSON.stringify({ ...targetRaw, background: { ...(targetRaw.background ?? {}), image: imageName } })));
  writeCustomSkin(dir, targetRaw, imageName);
  if (prevImageName && prevImageName !== imageName) cleanupUnusedImage(prevImageName);
  patchSettings({ activeSkin: targetRaw.id });
  log("skin", `外观已更新：${targetRaw.id}（${targetRaw.name}）`);
  return { skin: getActiveSkin(), list: listSkins() };
}

/** 选择/拖入背景图：复制进皮肤目录并全局生效（所有页面共用）；未传路径时弹系统选择框 */
export async function setSkinBackground(filePath?: string): Promise<SkinMutation | null> {
  let src = filePath;
  if (!src) {
    const res = await dialog.showOpenDialog({
      title: "选择背景图片",
      properties: ["openFile"],
      filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif"] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    src = res.filePaths[0];
  }
  if (!fs.existsSync(src)) throw new Error("背景图片不存在");
  const ext = path.extname(src).toLowerCase();
  if (!IMAGE_EXT.has(ext)) throw new Error("只支持 png / jpg / webp / gif / avif 图片");
  const st = fs.statSync(src);
  if (!st.isFile() || st.size === 0) throw new Error("背景图片无效");
  if (st.size > 8 * 1024 * 1024) throw new Error("背景图片不能超过 8MB");

  const activeId = getActiveSkin().id;
  const builtin = builtinRaw(activeId);
  let targetRaw: RawSkin;
  let dir: string;
  if (builtin) {
    const cloned = cloneAsCustom(builtin, null);
    targetRaw = cloned.raw;
    dir = cloned.dir;
  } else {
    dir = path.join(skinsDir(), activeId);
    const existing = readCustomSkinDir(dir);
    if (!existing) throw new Error(`找不到皮肤：${activeId}`);
    targetRaw = {
      ...existing,
      tokens: { ...DEFAULT_TOKENS, ...(existing.tokens ?? {}) },
      background: { ...DEFAULT_BACKGROUND, ...(existing.background ?? {}) },
      player: { ...DEFAULT_PLAYER, ...(existing.player ?? {}) },
      lyrics: { ...DEFAULT_LYRICS, ...(existing.lyrics ?? {}) },
      ambient: { ...DEFAULT_AMBIENT, ...(existing.ambient ?? {}) },
    };
  }
  fs.mkdirSync(dir, { recursive: true });
  const bgDir = backgroundsDir();
  const prevImageName = targetRaw.background?.image ? path.basename(String(targetRaw.background.image)) : null;
  const imageName = `bg-${Date.now().toString(36)}${ext === ".jpeg" ? ".jpg" : ext}`;
  fs.copyFileSync(src, path.join(bgDir, imageName));
  targetRaw.background = {
    ...DEFAULT_BACKGROUND,
    ...(targetRaw.background ?? {}),
    type: "image",
    image: imageName,
    visibility: targetRaw.background?.visibility ?? 0.85,
  };
  writeCustomSkin(dir, targetRaw, imageName);
  if (prevImageName && prevImageName !== imageName) cleanupUnusedImage(prevImageName);
  patchSettings({ activeSkin: targetRaw.id });
  log("skin", `已设置背景图：${targetRaw.id} ← ${path.basename(src)}`);
  return { skin: getActiveSkin(), list: listSkins() };
}

/** 重置自定义皮肤为默认配色/纯色背景/默认歌词与播放器设置 */
export function resetSkin(id: string): SkinMutation {
  if (isBuiltinSkinId(id)) throw new Error("内置皮肤不能重置");
  if (!ID_RE.test(id)) throw new Error(`找不到皮肤：${id}`);
  const dir = path.join(skinsDir(), id);
  const existing = fs.existsSync(dir) ? readCustomSkinDir(dir) : null;
  if (!existing || existing.id !== id) throw new Error(`找不到皮肤：${id}`);
  const prevImage = existing.background?.image;
  const raw: RawSkin = {
    skinVersion: 1,
    id: existing.id,
    name: existing.name,
    author: existing.author,
    scheme: existing.scheme,
    tokens: { ...(existing.scheme === "dark" ? NIGHT_TOKENS : DEFAULT_TOKENS) },
    background: { ...(existing.scheme === "dark" ? NIGHT_BACKGROUND : DEFAULT_BACKGROUND) },
    player: { ...DEFAULT_PLAYER },
    lyrics: { ...DEFAULT_LYRICS },
    ambient: { ...DEFAULT_AMBIENT },
  };
  writeCustomSkin(dir, raw, null);
  if (prevImage) cleanupUnusedImage(prevImage);
  patchSettings({ activeSkin: id });
  return { skin: getActiveSkin(), list: listSkins() };
}

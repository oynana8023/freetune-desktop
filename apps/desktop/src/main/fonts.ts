import { app, dialog } from "electron";
import fs from "node:fs";
import path from "node:path";
import { log } from "./logger";
import type { FontInfo } from "../shared/types";

const FONT_EXT = new Set([".ttf", ".otf", ".woff2", ".woff"]);
const FONT_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const MAX_FONT_BYTES = 30 * 1024 * 1024;

function fontsDir(): string {
  const dir = path.join(app.getPath("userData"), "fonts");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function labelOf(file: string): string {
  return path.basename(file, path.extname(file));
}

export function listFonts(): FontInfo[] {
  const dir = fontsDir();
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && FONT_EXT.has(path.extname(d.name).toLowerCase()) && FONT_FILE_RE.test(d.name))
    .map((d) => ({ file: d.name, label: labelOf(d.name) }))
    .sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
}

function safeBaseName(input: string): string {
  const base = path.basename(input);
  const ext = path.extname(base).toLowerCase();
  const stem = path.basename(base, path.extname(base)).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^[^a-zA-Z0-9]+/, "").slice(0, 48);
  return `${stem || "font"}${ext}`;
}

export function importFontFile(filePath: string): { fonts: FontInfo[]; added: FontInfo } {
  if (!filePath || typeof filePath !== "string") throw new Error("没有选择字体文件");
  if (!fs.existsSync(filePath)) throw new Error("字体文件不存在");
  const ext = path.extname(filePath).toLowerCase();
  if (!FONT_EXT.has(ext)) throw new Error("只支持 ttf / otf / woff2 / woff 字体");
  const st = fs.statSync(filePath);
  if (!st.isFile() || st.size === 0) throw new Error("字体文件无效");
  if (st.size > MAX_FONT_BYTES) throw new Error("字体文件不能超过 30MB");

  const dir = fontsDir();
  let name = safeBaseName(filePath);
  if (fs.existsSync(path.join(dir, name))) {
    const stem = path.basename(name, ext);
    const suffix = Date.now().toString(36);
    name = `${stem}-${suffix}${ext}`;
  }
  fs.copyFileSync(filePath, path.join(dir, name));
  log("fonts", `已导入字体 ${name}`);
  const added: FontInfo = { file: name, label: labelOf(name) };
  return { fonts: listFonts(), added };
}

export async function importFontInteractive(): Promise<{ fonts: FontInfo[]; added: FontInfo } | null> {
  const res = await dialog.showOpenDialog({
    title: "选择字体文件",
    properties: ["openFile"],
    filters: [{ name: "字体", extensions: ["ttf", "otf", "woff2", "woff"] }],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  return importFontFile(res.filePaths[0]);
}

export function removeFont(file: string): FontInfo[] {
  if (typeof file !== "string" || !FONT_FILE_RE.test(file)) throw new Error("字体文件名无效");
  const dir = fontsDir();
  const full = path.join(dir, file);
  if (!full.startsWith(dir) || !fs.existsSync(full)) throw new Error("字体不存在");
  fs.rmSync(full, { force: true });
  log("fonts", `已移除字体 ${file}`);
  return listFonts();
}

/** 读出字体文件为 data URL 供渲染层 @font-face 使用；文件缺失/损坏返回 null（回退默认字体） */
export function readFontData(file: string): { file: string; label: string; dataUrl: string } | null {
  if (typeof file !== "string" || !FONT_FILE_RE.test(file)) return null;
  const dir = fontsDir();
  const full = path.join(dir, file);
  if (!full.startsWith(dir) || !fs.existsSync(full)) return null;
  try {
    const st = fs.statSync(full);
    if (!st.isFile() || st.size === 0 || st.size > MAX_FONT_BYTES) return null;
    const ext = path.extname(file).toLowerCase();
    const mime = ext === ".ttf" ? "font/ttf" : ext === ".otf" ? "font/otf" : ext === ".woff2" ? "font/woff2" : "font/woff";
    return {
      file,
      label: labelOf(file),
      dataUrl: `data:${mime};base64,${fs.readFileSync(full).toString("base64")}`,
    };
  } catch {
    return null;
  }
}

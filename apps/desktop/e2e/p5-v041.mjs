import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { appRoot, fixtures, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v041]", ...a);

const setInput = (locator, value) =>
  locator.evaluate((el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);

const failures = [];
const expect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else {
    log("FAIL", msg);
    failures.push(msg);
  }
};

/* ---------- 测试用 PNG 生成（3×3 区域取色 / 明暗方案） ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function makePng(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let off = 0;
  for (let y = 0; y < height; y += 1) {
    raw[off] = 0;
    off += 1;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      raw[off] = r;
      raw[off + 1] = g;
      raw[off + 2] = b;
      off += 3;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------- 对比度校验工具 ---------- */
function parseColor(str) {
  const s = String(str).trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (!m) throw new Error(`无法解析颜色：${s}`);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}
function flatten(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}
function luminance(c) {
  const ch = (n) => {
    const v = n / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}
function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 校验主进程派生 tokens 在 9 个区域上都满足可读对比度 */
function checkContrast(label, skin) {
  const an = skin.backgroundAnalysis;
  if (!an) return { ok: false, worst: 0 };
  const scrim = parseColor(an.scrim);
  const surface = parseColor(skin.tokens.surface);
  const accentTint = parseColor(skin.tokens.accentTint);
  const accent = parseColor(skin.tokens.accent);
  let worst = Infinity;
  for (const reg of an.regions) {
    const raw = parseColor(reg.color);
    const bare = flatten(scrim, raw);
    const glass = flatten(surface, bare);
    const tinted = flatten(accentTint, glass);
    for (const [name, fg] of [
      ["text", skin.tokens.text],
      ["textSecondary", skin.tokens.textSecondary],
      ["textMuted", skin.tokens.textMuted],
    ]) {
      const cr = Math.min(contrast(parseColor(fg), bare), contrast(parseColor(fg), glass));
      if (cr < 4.5) return { ok: false, worst: Math.round(cr * 100) / 100, where: `${label}:${name}` };
      worst = Math.min(worst, cr);
    }
    const crAccent = Math.min(contrast(parseColor(skin.tokens.accentText), glass), contrast(parseColor(skin.tokens.accentText), tinted));
    if (crAccent < 4.5) return { ok: false, worst: Math.round(crAccent * 100) / 100, where: `${label}:accentText` };
    worst = Math.min(worst, crAccent);
    void accent;
  }
  return { ok: true, worst: Math.round(worst * 100) / 100 };
}

/* ---------- 离线资产：新 Logo ---------- */
const res = path.join(appRoot, "resources");
for (const f of ["icon.ico", "icon.png", "icon-256.png", "tray.png", "installerHeader.bmp", "installerSidebar.bmp", "uninstallerSidebar.bmp", "installer.nsh"]) {
  const p = path.join(res, f);
  expect(fs.existsSync(p) && fs.statSync(p).size > 0, `资源存在：${f}`);
}
try {
  const ico = fs.readFileSync(path.join(res, "icon.ico"));
  const count = ico.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    sizes.push(ico[off] === 0 ? 256 : ico[off]);
  }
  for (const s of [16, 24, 32, 48, 64, 128, 256]) expect(sizes.includes(s), `icon.ico 含 ${s}px`);
} catch (e) {
  expect(false, `icon.ico 解析失败：${e?.message || e}`);
}
const logoRes = fs.readFileSync(path.join(res, "icon.png"));
const logoSrc = fs.readFileSync(path.join(appRoot, "src/renderer/src/assets/logo.png"));
expect(logoRes.equals(logoSrc), "关于页 logo 与应用图标一致");
// 新图标源自移动端暖色玻璃猫：应当是彩色（非纯黑白剪影）
const icon256 = require("node:zlib") && fs.readFileSync(path.join(res, "icon-256.png"));
expect(icon256.length > 50_000, "icon-256.png 为完整彩色图标（非旧黑白剪影）");

/* ---------- 生成三张背景图 ---------- */
const mixedPath = path.join(fixtures, "v041-mixed.png");
const lightPath = path.join(fixtures, "v041-light.png");
const darkPath = path.join(fixtures, "v041-dark.png");
// 左 2/3 深色 + 右 1/3 亮色：整体偏暗 → 深色方案，但亮区迫使遮罩/文字自适应
fs.writeFileSync(
  mixedPath,
  makePng(240, 160, (x) => (x < 160 ? [14, 22, 32] : [248, 236, 218]))
);
fs.writeFileSync(
  lightPath,
  makePng(180, 120, (x, y) => [
    Math.round(228 + (x / 180) * 20),
    Math.round(232 + (y / 120) * 12),
    240,
  ])
);
fs.writeFileSync(
  darkPath,
  makePng(180, 120, (x, y) => [
    Math.round(12 + (x / 180) * 24),
    Math.round(16 + (y / 120) * 18),
    Math.round(30 + (x / 180) * 34),
  ])
);

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let exited = false;
app.process().on("exit", () => {
  exited = true;
});
let createdSkinId = "";
try {
  const win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForSelector(".side-item", { timeout: 15000 });
  await win.waitForTimeout(600);

  await win.click('.side-item:has-text("外观")');
  await win.waitForSelector(".appearance-page .skin-side-item", { timeout: 10000 });

  /* ---- 1. 改强调色克隆出自定义皮肤 ---- */
  await setInput(win.locator('input[aria-label="强调颜色"]'), "#3f7a6a");
  await win.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--accent").trim().toLowerCase() === "#3f7a6a",
    null,
    { timeout: 8000 }
  );
  createdSkinId = await win.evaluate(() => document.documentElement.dataset.skin || "");
  expect(/^custom-\d+$/.test(createdSkinId), `已克隆出自定义皮肤 ${createdSkinId}`);

  /* ---- 2. 导入混色背景图：区域分析 + 自动配色 + 液态玻璃 ---- */
  const mixed = await win.evaluate(async (p) => {
    const r = await window.freetune.skin.setBackground(p);
    return r.ok ? r.data : { error: r.error?.message || "failed" };
  }, mixedPath);
  expect(!mixed.error && Boolean(mixed.skin?.background?.image), "背景图已载入并生成 data URL");
  const anM = mixed.skin?.backgroundAnalysis;
  log("mixed analysis |", JSON.stringify({ scheme: anM?.scheme, average: anM?.average, glass: anM?.glass, alpha: anM?.glassAlpha, scrim: anM?.scrim, regions: anM?.regions?.map((r) => r.color) }));
  expect(Boolean(anM) && anM.regions.length === 9, "混色图产出 3×3 区域取色（9 区）");
  expect(anM.regions[0].color !== anM.regions[2].color, "左右区域颜色被分别识别");
  expect(anM.scheme === "dark", "偏暗混色图自动选深色方案");
  const surfaceM = parseColor(mixed.skin.tokens.surface);
  expect(surfaceM.a > 0.25 && surfaceM.a < 0.9, `面板为半透明玻璃 rgba（alpha=${surfaceM.a}）`);
  expect(parseColor(anM.scrim).a > 0.15, "亮区迫使壁纸加上可读性遮罩");
  const cM = checkContrast("mixed", mixed.skin);
  log("mixed contrast |", JSON.stringify(cM));
  expect(cM.ok, `混色图文字/次要/弱化/强调色在全部区域 ≥4.5:1（最低 ${cM.worst}）`);

  await win.waitForSelector('.app[data-wallpaper="true"] .skin-wallpaper', { timeout: 8000 });
  await win.waitForTimeout(500);
  const domM = await win.evaluate(() => {
    const cs = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, backdrop: s.backdropFilter || s.webkitBackdropFilter, shadow: s.boxShadow };
    };
    const wp = document.querySelector(".skin-wallpaper");
    const scrim = document.querySelector(".skin-scrim");
    return {
      wallpaper: Boolean(wp),
      bgImage: wp ? getComputedStyle(wp).backgroundImage.slice(0, 30) : "",
      scrimBg: scrim ? getComputedStyle(scrim).backgroundColor : null,
      sidebar: cs(".sidebar"),
      player: cs(".player"),
      section: cs(".skin-section"),
      current: cs(".skin-current"),
      adaptNote: (document.querySelector(".skin-bg-adapt")?.textContent || "").trim(),
      scheme: document.querySelector(".app")?.getAttribute("data-scheme"),
    };
  });
  log("mixed dom |", JSON.stringify(domM));
  expect(domM.wallpaper && domM.bgImage.includes("data:image"), "页面渲染背景图层");
  expect(Boolean(domM.scrimBg) && domM.scrimBg.startsWith("rgba"), "页面渲染区域自适应遮罩层");
  expect(String(domM.sidebar?.backdrop || "").includes("blur"), "侧栏使用液态玻璃 backdrop-filter");
  expect(String(domM.player?.backdrop || "").includes("blur"), "播放栏使用液态玻璃 backdrop-filter");
  expect(String(domM.section?.backdrop || "").includes("blur"), "外观面板使用液态玻璃 backdrop-filter");
  const secBg = parseColor(domM.section?.bg || "#ffffff");
  expect(secBg.a < 0.95, `面板背景为半透明（alpha=${secBg.a}）`);
  expect(String(domM.section?.shadow || "").includes("inset"), "玻璃面板有高光内阴影");
  expect(domM.adaptNote.includes("深色液态玻璃"), "外观页显示自动配色状态");
  await win.screenshot({ path: path.join(shots, "v041-appearance-mixed.png") });

  /* ---- 3. 调透明度 / 朦胧度后图片不丢失 ---- */
  await setInput(win.locator('input[aria-label="背景透明度"]'), "55");
  await win.waitForFunction(
    async () => {
      const r = await window.freetune.skin.active();
      return r.ok && Math.abs(r.data.background.visibility - 0.55) < 0.001;
    },
    null,
    { timeout: 8000 }
  );
  await win.waitForTimeout(400);
  const afterVis = await win.evaluate(async () => {
    const r = await window.freetune.skin.active();
    return {
      skin: r.ok ? r.data : null,
      hasWallpaperEl: Boolean(document.querySelector('.app[data-wallpaper="true"] .skin-wallpaper')),
      sliderVal: document.querySelector('input[aria-label="背景透明度"]')?.value,
    };
  });
  expect(Boolean(afterVis.skin?.background?.image), "调透明度后背景图仍保留");
  expect(afterVis.hasWallpaperEl && afterVis.sliderVal === "55", "调透明度后壁纸图层仍在且滑杆为 55");
  const skinJson1 = JSON.parse(fs.readFileSync(path.join(userData, "skins", createdSkinId, "skin.json"), "utf8"));
  expect(typeof skinJson1.background.image === "string" && skinJson1.background.image.length > 0, "调透明度后 skin.json 仍记录图片文件名");
  expect(afterVis.skin.backgroundAnalysis?.scheme === "dark", "调透明度后仍自动配色");

  await setInput(win.locator('input[aria-label="背景朦胧度"]'), "12");
  await win.waitForFunction(
    async () => {
      const r = await window.freetune.skin.active();
      return r.ok && r.data.background.blur === 12;
    },
    null,
    { timeout: 8000 }
  );
  await win.waitForTimeout(400);
  const afterBlur = await win.evaluate(async () => {
    const r = await window.freetune.skin.active();
    return {
      skin: r.ok ? r.data : null,
      hasWallpaperEl: Boolean(document.querySelector('.app[data-wallpaper="true"] .skin-wallpaper')),
      wpFilter: getComputedStyle(document.querySelector(".skin-wallpaper") || document.body).filter,
    };
  });
  expect(Boolean(afterBlur.skin?.background?.image), "调朦胧度后背景图仍保留");
  expect(afterBlur.hasWallpaperEl && afterBlur.wpFilter.includes("blur(12px)"), "调朦胧度后壁纸图层仍在且 blur=12px");
  const skinJson2 = JSON.parse(fs.readFileSync(path.join(userData, "skins", createdSkinId, "skin.json"), "utf8"));
  expect(Boolean(skinJson2.background.image) && skinJson2.background.blur === 12 && Math.abs(skinJson2.background.visibility - 0.55) < 0.001, "skin.json 同时保留图片/透明度/朦胧度");
  const cAfter = checkContrast("afterBlur", afterBlur.skin);
  expect(cAfter.ok, `调参后自动配色仍保证全部区域对比度 ≥4.5:1（最低 ${cAfter.worst}）`);

  /* ---- 4. 亮色图自动切浅色玻璃 + 深色字 ---- */
  await win.evaluate(async (p) => window.freetune.skin.setBackground(p), lightPath);
  await win.waitForFunction(
    () => document.querySelector(".skin-bg-adapt")?.textContent?.includes("浅色液态玻璃"),
    null,
    { timeout: 8000 }
  );
  await win.waitForTimeout(400);
  const lightRes = await win.evaluate(async () => {
    const r = await window.freetune.skin.active();
    return r.ok ? r.data : null;
  });
  log("light |", JSON.stringify({ scheme: lightRes.backgroundAnalysis?.scheme, text: lightRes.tokens.text, surface: lightRes.tokens.surface, glass: lightRes.backgroundAnalysis?.glass, alpha: lightRes.backgroundAnalysis?.glassAlpha }));
  expect(lightRes.backgroundAnalysis?.scheme === "light", "亮色图自动选浅色方案");
  expect(luminance(parseColor(lightRes.tokens.text)) < 0.5, "亮色图自动配深色文字");
  expect(parseColor(lightRes.backgroundAnalysis.glass).r > 180, "亮色图配浅色玻璃底");
  const cL = checkContrast("light", lightRes);
  expect(cL.ok, `亮色图对比度 ≥4.5:1（最低 ${cL.worst}）`);
  await win.screenshot({ path: path.join(shots, "v041-appearance-light.png") });

  /* ---- 5. 恢复纯色：移除壁纸并清理 ---- */
  await win.click('.skin-bg-sec button:has-text("恢复纯色")');
  await win.waitForFunction(() => !document.querySelector(".skin-wallpaper"), null, { timeout: 8000 });
  await win.waitForTimeout(300);
  const solid = await win.evaluate(async () => {
    const r = await window.freetune.skin.active();
    return {
      skin: r.ok ? r.data : null,
      wallpaperAttr: document.querySelector(".app")?.getAttribute("data-wallpaper"),
      hasScrim: Boolean(document.querySelector(".skin-scrim")),
    };
  });
  expect(solid.skin.background.type === "solid" && solid.skin.background.image === null, "恢复纯色后清除背景图");
  expect(solid.wallpaperAttr === "false" && !solid.hasScrim, "恢复纯色后移除壁纸与遮罩层");
  const skinJson3 = JSON.parse(fs.readFileSync(path.join(userData, "skins", createdSkinId, "skin.json"), "utf8"));
  expect(skinJson3.background.image === null, "恢复纯色后 skin.json 图片字段清空");

  /* ---- 6. 深色图自动切深色玻璃 + 浅色字 ---- */
  await win.evaluate(async (p) => window.freetune.skin.setBackground(p), darkPath);
  await win.waitForFunction(
    () => document.querySelector(".skin-bg-adapt")?.textContent?.includes("深色液态玻璃"),
    null,
    { timeout: 8000 }
  );
  await win.waitForTimeout(300);
  const darkRes = await win.evaluate(async () => {
    const r = await window.freetune.skin.active();
    return r.ok ? r.data : null;
  });
  expect(darkRes.backgroundAnalysis?.scheme === "dark", "深色图自动选深色方案");
  expect(luminance(parseColor(darkRes.tokens.text)) > 0.6, "深色图自动配浅色文字");
  const cD = checkContrast("dark", darkRes);
  expect(cD.ok, `深色图对比度 ≥4.5:1（最低 ${cD.worst}）`);
  await win.screenshot({ path: path.join(shots, "v041-appearance-dark.png") });

  /* ---- 7. 关于页展示新 Logo ---- */
  await win.click('.side-item:has-text("设置")');
  await win.waitForSelector(".settings-about-logo", { timeout: 8000 });
  await win.waitForTimeout(400);
  const aboutLogo = await win.evaluate(() => {
    const img = document.querySelector(".settings-about-logo");
    return img ? { w: img.naturalWidth, h: img.naturalHeight, src: img.getAttribute("src") || "" } : null;
  });
  expect(Boolean(aboutLogo) && aboutLogo.w > 0 && aboutLogo.src.includes("logo"), "关于页正常加载新 Logo");
  await win.screenshot({ path: path.join(shots, "v041-about-logo.png") });
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  try {
    if (createdSkinId) {
      const sf = path.join(userData, "settings.json");
      if (fs.existsSync(sf)) {
        const s = JSON.parse(fs.readFileSync(sf, "utf8"));
        s.activeSkin = "morning-fog";
        fs.writeFileSync(sf, JSON.stringify(s, null, 2), "utf8");
      }
      const dir = path.join(userData, "skins", createdSkinId);
      if (/^custom-\d+$/.test(createdSkinId) && fs.existsSync(dir)) {
        try {
          const sj = JSON.parse(fs.readFileSync(path.join(dir, "skin.json"), "utf8"));
          const img = sj?.background?.image;
          if (img) fs.rmSync(path.join(userData, "backgrounds", path.basename(String(img))), { force: true });
        } catch {
          // 忽略
        }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    for (const f of [mixedPath, lightPath, darkPath]) fs.rmSync(f, { force: true });
  } catch (e) {
    log("cleanup warn:", e?.message || e);
  }
  if (!exited) await app.close().catch(() => {});
}
if (failures.length) {
  log("FAILED:", failures.join(" ; "));
  process.exitCode = 1;
} else {
  log("DONE");
}

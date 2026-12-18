import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { appRoot, fixtures, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[p1b]", ...a);

/* ---------- 生成皮肤包夹具（stored zip + 纯色 PNG） ---------- */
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
function makePng(w, h, rgb) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y += 1) {
    const row = y * (1 + w * 3);
    raw[row] = 0;
    for (let x = 0; x < w; x += 1) {
      const o = row + 1 + x * 3;
      const t = x / w;
      raw[o] = Math.round(rgb[0] * (0.7 + 0.3 * t));
      raw[o + 1] = Math.round(rgb[1] * (0.7 + 0.3 * t));
      raw[o + 2] = Math.round(rgb[2] * (0.7 + 0.3 * t));
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function writeStoredZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, f.data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.data.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + f.data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const NIGHT_SKIN = {
  skinVersion: 1,
  id: "night-sail",
  name: "夜航",
  author: "FreeTune 测试",
  scheme: "dark",
  tokens: {
    accent: "#D9A05B",
    accentTint: "#2A2418",
    background: "#12171A",
    surface: "#1B2226",
    border: "rgba(236,241,239,0.10)",
    text: "#ECF1EF",
    textSecondary: "#B4C0BC",
    textMuted: "#8A9894",
    danger: "#E0786F",
  },
  background: { type: "image", value: "#12171A", image: "wallpaper.png", visibility: 0.5, autoContrast: true },
  player: { coverShape: "circle", progressStyle: "bar", vinylSpin: true },
  lyrics: { align: "left", highlight: "karaoke", fontScale: 1.1 },
  ambient: { motion: "subtle" },
};
const fixtureDir = path.join(fixtures, "night-sail");
fs.mkdirSync(fixtureDir, { recursive: true });
fs.writeFileSync(path.join(fixtureDir, "skin.json"), JSON.stringify(NIGHT_SKIN, null, 2));
const wallpaperPng = makePng(160, 96, [64, 104, 112]);
const coverPng = makePng(96, 96, [217, 160, 91]);
fs.writeFileSync(path.join(fixtureDir, "wallpaper.png"), wallpaperPng);
fs.writeFileSync(path.join(fixtureDir, "cover.png"), coverPng);
const fskinPath = path.join(fixtures, "night-sail.fskin");
fs.writeFileSync(
  fskinPath,
  writeStoredZip([
    { name: "skin.json", data: fs.readFileSync(path.join(fixtureDir, "skin.json")) },
    { name: "wallpaper.png", data: wallpaperPng },
    { name: "cover.png", data: coverPng },
  ])
);
const badScriptPath = path.join(fixtures, "bad-script.json");
fs.writeFileSync(badScriptPath, JSON.stringify({ ...NIGHT_SKIN, id: "bad-skin", script: "alert(1)" }));
const badColorPath = path.join(fixtures, "bad-color.json");
fs.writeFileSync(
  badColorPath,
  JSON.stringify({ ...NIGHT_SKIN, id: "bad-color", tokens: { ...NIGHT_SKIN.tokens, accent: "javascript:alert(1)" } })
);
const reservedPath = path.join(fixtures, "bad-reserved.json");
fs.writeFileSync(reservedPath, JSON.stringify({ ...NIGHT_SKIN, id: "morning-fog" }));

/* 重置测试状态：内置皮肤、默认桌面歌词偏好、清掉残留的自装皮肤 */
{
  const settingsPath = path.join(userData, "settings.json");
  if (fs.existsSync(settingsPath)) {
    const s = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    s.activeSkin = "morning-fog";
    s.autoTheme = false;
    s.daySkinId = "morning-fog";
    s.nightSkinId = "ink-night";
    s.desktopLyrics = { open: false, locked: false, fontSize: 28, opacity: 0.85, bounds: null };
    fs.writeFileSync(settingsPath, JSON.stringify(s, null, 2));
  }
  fs.rmSync(path.join(userData, "skins", "night-sail"), { recursive: true, force: true });
}

const app = await electron.launch({ args: [appRoot], cwd: appRoot });let lyricWin = null;
try {
  const win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 400)));
  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  const cssVar = (name) => win.evaluate((n) => document.documentElement.style.getPropertyValue(n).trim(), name);
  const settingsFile = path.join(userData, "settings.json");
  const readSettings = () => JSON.parse(fs.readFileSync(settingsFile, "utf8"));

  // ---- 1. 默认晨雾 ----
  log("default --bg:", await cssVar("--bg"), "| skin id:", await win.evaluate(() => document.documentElement.dataset.skin));
  await win.click('.sidebar .side-item:has-text("外观")');
  await win.waitForSelector(".appearance-page", { timeout: 5000 });
  log("skins default:", await win.locator(".skin-side-item").count(), "| name:", (await win.locator(".skin-side-item .skin-side-name").first().innerText()).trim());
  await win.screenshot({ path: path.join(shots, "20-appearance-default.png") });

  // ---- 2. 校验拒绝危险字段 ----
  for (const [label, file] of [
    ["script", badScriptPath],
    ["javascript-color", badColorPath],
    ["reserved-id", reservedPath],
  ]) {
    const r = await win.evaluate((p) => window.freetune.skin.import(p), file);
    log(`reject ${label}: ok=${r.ok}`, r.ok ? "!!UNEXPECTED" : `| ${r.error.message}`);
  }

  // ---- 3. 导入 .fskin → 即时换肤 ----
  const imp = await win.evaluate((p) => window.freetune.skin.import(p), fskinPath);
  log("import fskin:", imp.ok ? `ok name=${imp.data.skin.name}` : `ERR ${imp.error.message}`);
  if (!imp.ok) throw new Error("import fskin failed");
  await win.waitForFunction(() => document.getElementById("root")?.querySelector(".app")?.getAttribute("data-cover-shape") === "circle", null, { timeout: 5000 });
  await win.waitForTimeout(300);
  log("night --bg:", await cssVar("--bg"), "| --accent:", await cssVar("--accent"), "| --accent-text:", await cssVar("--accent-text"), "| --on-accent:", await cssVar("--on-accent"), "| --text:", await cssVar("--text"));
  const attrs = await win.evaluate(() => {
    const a = document.querySelector(".app");
    return ["scheme", "cover-shape", "vinyl-spin", "progress-style", "lyrics-align", "lyrics-highlight", "motion"].map((k) => `${k}=${a?.getAttribute(`data-${k}`)}`).join(" ");
  });
  log("attrs:", attrs);
  log("wallpaper layer:", await win.locator(".skin-wallpaper").count(), "| cards:", await win.locator(".skin-side-item").count(), "| active:", (await win.locator(".skin-side-item.is-active .skin-side-name").innerText()).trim());
  log("settings activeSkin:", readSettings().activeSkin);
  await win.screenshot({ path: path.join(shots, "21-appearance-night.png") });

  // ---- 4. 应用按钮切换 ----
  await win.click('.skin-side-item:has-text("晨雾")');
  await win.waitForFunction(() => document.querySelector(".app")?.getAttribute("data-cover-shape") === "card", null, { timeout: 5000 });
  log("back to morning-fog --bg:", await cssVar("--bg"), "| --on-accent:", await cssVar("--on-accent"), "| activeSkin:", readSettings().activeSkin, "| wallpaper:", await win.locator(".skin-wallpaper").count());
  const toastContrast = async () => {
    const el = win.locator(".toast").last();
    if (!(await el.count())) return "no-toast";
    const st = await el.evaluate((n) => {
      const c = getComputedStyle(n);
      return `${c.color} on ${c.backgroundColor}`;
    });
    return st;
  };
  log("toast (light scheme):", await toastContrast());
  await win.click('.skin-side-item:has-text("夜航")');
  await win.waitForFunction(() => document.querySelector(".app")?.getAttribute("data-cover-shape") === "circle", null, { timeout: 5000 });
  log("toast (dark scheme):", await toastContrast());
  log("re-apply night-sail, activeSkin:", readSettings().activeSkin);
  await win.screenshot({ path: path.join(shots, "21b-appearance-night-active.png") });

  // ---- 5. 播放一首歌（用于桌面歌词） ----
  await win.click('.sidebar .side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 5000 });
  await win.selectOption(".search-source", "ne-source");
  await win.waitForTimeout(400);
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForSelector(".search-bar", { timeout: 10000 });
  await win.waitForFunction(() => document.querySelectorAll(".song-row").length > 0, null, { timeout: 45000 });
  // 等换肤 toast 消失，避免误判第一行不可播而跳到无歌词的翻唱
  await win.waitForFunction(() => document.querySelectorAll(".toast").length === 0, null, { timeout: 10000 }).catch(() => {});
  let played = false;
  let playedRow = "";
  const rows = await win.locator(".song-row").allTextContents();
  for (let i = 0; i < Math.min(rows.length, 6) && !played; i += 1) {
    const row = win.locator(".song-row").nth(i);
    playedRow = (await row.innerText()).replace(/\n+/g, " ").slice(0, 50);
    await row.click();
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const label = await win.locator(".play-btn").first().getAttribute("aria-label");
      const toastText = await win.locator(".toast").allTextContents();
      if (label === "暂停" && !toastText.length) {
        played = true;
        break;
      }
      if (toastText.length) {
        log(`row ${i + 1} ->`, toastText.join(" | "));
        await win.waitForTimeout(3400);
        break;
      }
      await win.waitForTimeout(400);
    }
  }
  log("played:", played, "| row:", playedRow);
  if (!played) throw new Error("没有找到可播放的免费曲");

  await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
  await win.waitForSelector(".stage", { timeout: 5000 });
  await win.waitForFunction(() => document.querySelectorAll(".stage-line").length > 0, null, { timeout: 30000 });
  await win.waitForTimeout(600);
  log("stage --bg under skin:", await cssVar("--bg"), "| lines:", await win.locator(".stage-line").count());
  await win.screenshot({ path: path.join(shots, "22-stage-night.png") });

  // ---- 6. 打开桌面歌词悬窗 ----
  const winP = app.waitForEvent("window", { timeout: 10000 });
  await win.click('.stage .stage-imm-btn[aria-label="桌面歌词"]');
  lyricWin = await winP;
  await lyricWin.waitForSelector(".dlw", { timeout: 10000 });
  await lyricWin.waitForFunction(() => {
    const el = document.querySelector(".dlw-cur");
    return Boolean(el && el.textContent && el.textContent.trim().length > 0);
  }, null, { timeout: 10000 });
  await lyricWin.waitForTimeout(600);
  const curText = (await lyricWin.locator(".dlw-cur").innerText()).trim();
  const nextText = (await lyricWin.locator(".dlw-next").innerText()).trim();
  const pVal = await lyricWin.locator(".dlw-cur").evaluate((el) => el.style.getPropertyValue("--p"));
  const curStyle = await lyricWin.locator(".dlw-cur").evaluate((el) => getComputedStyle(el).fontSize);
  log("lyric win cur:", JSON.stringify(curText), "| next:", JSON.stringify(nextText), "| --p:", pVal, "| font:", curStyle);
  log("lyric win theme --bg:", await lyricWin.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()), "| scheme:", await lyricWin.evaluate(() => document.documentElement.dataset.scheme));
  log("main btn pressed:", await win.locator('.stage .stage-imm-btn[aria-label="桌面歌词"]').getAttribute("aria-pressed"));
  await win.screenshot({ path: path.join(shots, "23-stage-lyric-btn.png") });
  await lyricWin.screenshot({ path: path.join(shots, "24-desk-lyrics.png") });

  // 悬停显示控制条
  await lyricWin.hover(".dlw-box");
  await lyricWin.waitForTimeout(300);
  log("ctrl opacity on hover:", await lyricWin.locator(".dlw-ctrl").evaluate((el) => getComputedStyle(el).opacity));
  await lyricWin.screenshot({ path: path.join(shots, "25-desk-lyrics-ctrl.png") });

  // A+ / A-
  await lyricWin.click('.dlw-ctrl button[aria-label="放大歌词字号"]');
  await lyricWin.waitForTimeout(250);
  log("A+ -> font:", await lyricWin.evaluate(() => getComputedStyle(document.querySelector(".dlw")).getPropertyValue("--dlw-font").trim()), "| prefs.fontSize:", readSettings().desktopLyrics.fontSize);
  await lyricWin.click('.dlw-ctrl button[aria-label="缩小歌词字号"]');
  await lyricWin.waitForTimeout(250);
  log("A- -> prefs.fontSize:", readSettings().desktopLyrics.fontSize);

  // 透明度滑杆（键盘左移一档 0.05）
  await lyricWin.locator(".dlw-range").focus();
  await lyricWin.keyboard.press("ArrowLeft");
  await lyricWin.waitForTimeout(250);
  log("opacity after ArrowLeft:", await lyricWin.evaluate(() => getComputedStyle(document.querySelector(".dlw")).getPropertyValue("--dlw-alpha").trim()), "| prefs.opacity:", readSettings().desktopLyrics.opacity);

  // 锁定穿透 → 点击歌词显示解锁胶囊
  await lyricWin.click('.dlw-ctrl button[aria-label^="锁定"]');
  await lyricWin.waitForSelector(".dlw.is-locked", { timeout: 3000 });
  log("locked:", await lyricWin.locator(".dlw.is-locked").count(), "| prefs.locked:", readSettings().desktopLyrics.locked);
  await lyricWin.waitForTimeout(200);
  const frameHidden = await lyricWin.locator(".dlw-box").evaluate((el) => {
    const cs = getComputedStyle(el);
    return cs.boxShadow === "none" && cs.borderTopColor === "rgba(0, 0, 0, 0)";
  });
  log("locked frame hidden:", frameHidden, "| hint opacity:", await lyricWin.locator(".dlw-lock-hint").evaluate((el) => getComputedStyle(el).opacity));
  await lyricWin.screenshot({ path: path.join(shots, "26-desk-lyrics-locked.png") });
  await lyricWin.locator(".dlw-cur-wrap, .dlw-empty").first().click();
  await lyricWin.waitForSelector(".dlw.is-locked.is-revealed", { timeout: 3000 });
  await lyricWin.waitForTimeout(250);
  log("click lyric -> is-revealed:", await lyricWin.locator(".dlw.is-revealed").count(), "| hint opacity:", await lyricWin.locator(".dlw-lock-hint").evaluate((el) => getComputedStyle(el).opacity));
  await lyricWin.click('.dlw-lock-hint');
  await lyricWin.waitForFunction(() => !document.querySelector(".dlw.is-locked"), null, { timeout: 3000 });
  log("unlocked, prefs.locked:", readSettings().desktopLyrics.locked);

  // 拖动位置保存（Playwright 可直接 evaluate 设置窗口位置？通过 moved 事件验证 bounds 持久化）
  // 关闭桌面歌词
  await lyricWin.hover(".dlw-box");
  await lyricWin
    .locator('.dlw-ctrl button[aria-label="关闭桌面歌词"]')
    .evaluate((el) => el.click())
    .catch(() => {});
  await win.waitForFunction(() => document.querySelector('.stage .stage-imm-btn[aria-label="桌面歌词"]')?.getAttribute("aria-pressed") !== "true", null, { timeout: 5000 }).catch(() => {});
  await win.waitForTimeout(500);
  lyricWin = null;
  log("windows after close:", app.windows().length, "| btn pressed:", await win.locator('.stage .stage-imm-btn[aria-label="桌面歌词"]').getAttribute("aria-pressed"), "| prefs.open:", readSettings().desktopLyrics.open);

  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);

  // ---- 7. 删除自装皮肤 → 回落晨雾 ----
  await win.click('.sidebar .side-item:has-text("外观")');
  await win.waitForSelector(".appearance-page", { timeout: 5000 });
  await win.click('.skin-current-actions button:has-text("删除")');
  await win.click('.skin-current-actions button:has-text("再点一次确认")');
  await win.waitForFunction(() => document.querySelectorAll(".skin-side-item").length === 2, null, { timeout: 5000 });
  log("after delete -> cards:", await win.locator(".skin-side-item").count(), "| --bg:", await cssVar("--bg"), "| activeSkin:", readSettings().activeSkin);

  // ---- 8. 模拟双击 .fskin（第二实例带文件参数启动） ----
  const electronBin = path.join(repo, "node_modules/electron/dist/electron.exe");
  const exitCode = await new Promise((resolve) => {
    const child = spawn(electronBin, [appRoot, fskinPath], { cwd: appRoot, stdio: "ignore" });
    const t = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve(-1);
    }, 15000);
    child.on("exit", (code) => {
      clearTimeout(t);
      resolve(code);
    });
  });
  log("second-instance exit code:", exitCode);
  const deadline = Date.now() + 8000;
  let dark = false;
  while (Date.now() < deadline) {
    if ((await cssVar("--bg")).toLowerCase() === "#12171a") {
      dark = true;
      break;
    }
    await win.waitForTimeout(250);
  }
  await win.waitForTimeout(400);
  log("argv install -> dark:", dark, "| activeSkin:", readSettings().activeSkin, "| cards:", await win.locator(".skin-side-item").count());
  await win.screenshot({ path: path.join(shots, "27-appearance-argv-installed.png") });

  // 收尾：删掉测试皮肤，恢复晨雾
  const rm = await win.evaluate(() => window.freetune.skin.remove("night-sail"));
  log("cleanup remove:", rm.ok ? `active=${rm.data.list.activeId}` : rm.error.message);
  await win.waitForFunction(() => document.querySelector(".app")?.getAttribute("data-cover-shape") === "card", null, { timeout: 5000 });
  log("final --bg:", await cssVar("--bg"), "| skin dir exists:", fs.existsSync(path.join(userData, "skins", "night-sail")));

  log("DONE");
} catch (e) {
  log("FAILED:", e?.stack || e);
  try {
    const pages = app.windows();
    if (pages[0]) await pages[0].screenshot({ path: path.join(shots, "98-p1b-failure.png") });
    if (pages[1]) await pages[1].screenshot({ path: path.join(shots, "97-p1b-lyric-failure.png") });
  } catch {}
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
}

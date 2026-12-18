import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, fixtures, repo, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v0413]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const expect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else {
    log("FAIL", msg);
    failures.push(msg);
  }
};

function makeWavBuffer(seconds, freq, tags) {
  const rate = 8000;
  const n = rate * seconds;
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i += 1) {
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 7000), i * 2);
  }
  const fmt = Buffer.alloc(8 + 16);
  fmt.write("fmt ", 0, "ascii");
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(1, 8);
  fmt.writeUInt16LE(1, 10);
  fmt.writeUInt32LE(rate, 12);
  fmt.writeUInt32LE(rate * 2, 16);
  fmt.writeUInt16LE(2, 20);
  fmt.writeUInt16LE(16, 22);
  const parts = [fmt];
  if (tags && Object.keys(tags).length) {
    const subs = Object.entries(tags).map(([id, val]) => {
      const payload = Buffer.from(`${val}\u0000`, "utf8");
      const head = Buffer.alloc(8);
      head.write(id, 0, "ascii");
      head.writeUInt32LE(payload.length, 4);
      return Buffer.concat([head, payload, Buffer.alloc(payload.length % 2)]);
    });
    const body = Buffer.concat([Buffer.from("INFO", "ascii"), ...subs]);
    const listHead = Buffer.alloc(8);
    listHead.write("LIST", 0, "ascii");
    listHead.writeUInt32LE(body.length, 4);
    parts.push(listHead, body);
  }
  const dataHead = Buffer.alloc(8);
  dataHead.write("data", 0, "ascii");
  dataHead.writeUInt32LE(data.length, 4);
  parts.push(dataHead, data);
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(4 + parts.reduce((s, b) => s + b.length, 0), 4);
  riff.write("WAVE", 8, "ascii");
  return Buffer.concat([riff, ...parts]);
}

/* ---------- 本地曲目夹具：30 秒 WAV + 同目录同名 LRC ---------- */
fs.mkdirSync(fixtures, { recursive: true });
fs.mkdirSync(userData, { recursive: true });
const wav = path.join(fixtures, "p5-v0413.wav");
const lrc = path.join(fixtures, "p5-v0413.lrc");
fs.writeFileSync(wav, makeWavBuffer(30, 330, { INAM: "Lyric Stage Test", IART: "Tester" }));
fs.writeFileSync(
  lrc,
  "[00:00.00]First line\n[00:04.00]Second line\n[00:08.00]Third line\n[00:12.00]Fourth line\n[00:16.00]Fifth line\n"
);
const libFile = path.join(userData, "library.json");
const base = fs.existsSync(libFile) ? JSON.parse(fs.readFileSync(libFile, "utf8")) : {};
const track = { id: wav, platform: "local", title: "Lyric Stage Test", artist: "Tester", album: "本地音乐", duration: 30, path: wav };
fs.writeFileSync(
  libFile,
  JSON.stringify(
    {
      favorites: base.favorites ?? [],
      history: base.history ?? [],
      playlists: base.playlists ?? [],
      localTracks: [track, ...(base.localTracks ?? []).filter((t) => t && t.id !== wav)],
    },
    null,
    2
  ),
  "utf8"
);
const settingsFile = path.join(userData, "settings.json");
const readSettings = () => (fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, "utf8")) : {});
const hexToRgb = (hex) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
  return m ? `rgb(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)})` : null;
};

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let exited = false;
app.process().on("exit", () => {
  exited = true;
});
try {
  const win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  /* ---- A. 播放本地曲目并打开歌词舞台 ---- */
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 8000 });
  await win.click('.lib-tab:has-text("本地音乐")');
  const row = '.library-page .song-row[aria-label="播放 Lyric Stage Test - Tester"]';
  await win.waitForSelector(row, { timeout: 8000 });
  await win.click(row);
  await win.waitForFunction(() => (document.querySelector(".player-title")?.textContent || "").trim() === "Lyric Stage Test", null, { timeout: 10000 });
  await win.click(".player-now");
  await win.waitForSelector(".stage", { timeout: 6000 });
  await win.waitForSelector(".stage .stage-line", { timeout: 6000 });
  await win.waitForTimeout(400);
  expect((await win.locator(".stage .stage-line").count()) >= 3, "歌词舞台渲染本地 LRC 多行歌词");

  const readHead = () =>
    win.evaluate(() => {
      const head = document.querySelector(".stage-head");
      return {
        idle: Boolean(document.querySelector(".stage.is-head-idle")),
        opacity: head ? Number(getComputedStyle(head).opacity) : -1,
        immersive: Boolean(document.querySelector(".stage.is-immersive")),
        panel: Boolean(document.querySelector(".stage-song-panel")),
      };
    });

  /* ---- B. 顶部工具栏 3 秒静置自动隐藏，鼠标移动即唤醒 ---- */
  const h0 = await readHead();
  expect(!h0.idle && h0.opacity > 0.9, "进入歌词页时顶部工具栏可见");
  await sleep(3600);
  const h1 = await readHead();
  expect(h1.idle && h1.opacity < 0.1, "静置 3 秒后顶部工具栏自动淡出");
  await win.mouse.move(420, 360);
  await sleep(400);
  const h2 = await readHead();
  expect(!h2.idle && h2.opacity > 0.9, "鼠标移动后顶部工具栏恢复显示");

  /* ---- C. 进入沉浸歌词 ---- */
  await win.click('.stage-head [aria-label="沉浸歌词"]');
  await win.waitForSelector(".stage.is-immersive", { timeout: 4000 });
  await win.mouse.move(520, 420);
  await sleep(3600);
  const h3 = await readHead();
  expect(h3.immersive && h3.idle, "沉浸歌词页静置后工具栏同样自动隐藏");

  /* ---- D. 隐藏状态下仍可点开歌曲设置，弹层完整落在视口内 ---- */
  await win.locator(".stage-head .stage-song-btn").click({ timeout: 5000 });
  await win.waitForSelector(".stage-song-panel", { timeout: 3000 });
  await win.waitForTimeout(350);
  const panelRect = await win.evaluate(() => {
    const p = document.querySelector(".stage-song-panel");
    if (!p) return null;
    const r = p.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight };
  });
  expect(
    Boolean(panelRect) &&
      panelRect.left >= 0 &&
      panelRect.top >= 0 &&
      panelRect.right <= panelRect.w + 1 &&
      panelRect.bottom <= panelRect.h + 1,
    `歌曲设置弹层完整位于窗口内（left=${Math.round(panelRect?.left ?? -1)}, right=${Math.round(panelRect?.right ?? -1)}, vw=${panelRect?.w})`
  );

  /* ---- E. 弹层打开期间工具栏不隐藏 ---- */
  await sleep(3300);
  const h4 = await readHead();
  expect(!h4.idle, "歌曲设置弹层打开期间顶部工具栏保持显示");

  /* ---- F. 歌词字号对歌词页生效并持久化 ---- */
  const range = win.locator(".stage-song-panel .stage-song-range");
  const beforeSize = await range.inputValue();
  expect(beforeSize === "28", "默认歌词字号为 28");
  await range.evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, "40");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sleep(450);
  const sizeState = await win.evaluate(() => {
    const cur = document.querySelector(".stage.is-immersive .stage-line.is-current") || document.querySelector(".stage.is-immersive .stage-line");
    return {
      rootSize: document.documentElement.style.getPropertyValue("--lyric-size").trim(),
      fontSize: cur ? parseFloat(getComputedStyle(cur).fontSize) : -1,
    };
  });
  expect(sizeState.rootSize === "40px" && Math.abs(sizeState.fontSize - 56) < 1.5, `歌词字号滑块驱动沉浸歌词字号（--lyric-size=${sizeState.rootSize}, 当前行=${sizeState.fontSize}px）`);
  await sleep(250);
  expect(readSettings().appearance?.lyricSize === 40, "歌词字号写入 settings.json 持久化");

  /* ---- G. 歌词颜色对歌词页生效并持久化 ---- */
  const swatches = win.locator(".stage-song-panel .lyric-color-swatch");
  const swatchCount = await swatches.count();
  expect(swatchCount > 1, "歌曲设置提供歌词颜色色板");
  if (swatchCount > 1) {
    await swatches.nth(1).click();
    await sleep(450);
    const colorState = await win.evaluate(() => {
      const cur = document.querySelector(".stage.is-immersive .stage-line.is-current") || document.querySelector(".stage.is-immersive .stage-line");
      return {
        rootColor: document.documentElement.style.getPropertyValue("--lyric-color").trim().toLowerCase(),
        color: cur ? getComputedStyle(cur).color : "",
      };
    });
    expect(
      /^#[0-9a-f]{6}$/.test(colorState.rootColor) && colorState.color === hexToRgb(colorState.rootColor),
      `歌词颜色色板驱动歌词页配色（--lyric-color=${colorState.rootColor}, 行颜色=${colorState.color}）`
    );
    await sleep(250);
    expect(String(readSettings().appearance?.lyricColor || "").toLowerCase() === colorState.rootColor, "歌词颜色写入 settings.json 持久化");
  }

  /* ---- H. Esc 只关闭设置弹层，不退出沉浸 ---- */
  await win.keyboard.press("Escape");
  await sleep(450);
  const h5 = await readHead();
  expect(!h5.panel && h5.immersive, "Esc 仅关闭歌曲设置弹层，保持沉浸歌词页");

  /* ---- I. 收起播放舞台 ---- */
  await win.mouse.move(420, 360);
  await sleep(350);
  await win.click('.stage-head [aria-label="收起播放舞台"]');
  await win.waitForSelector(".stage", { state: "detached", timeout: 5000 }).catch(() => {});

  /* ---- J. 队列抽屉焦点圈定与归还 ---- */
  const trigger = '.player-side .icon-btn[aria-label="播放队列"]';
  await win.waitForFunction((sel) => {
    const b = document.querySelector(sel);
    return b && !b.hasAttribute("disabled");
  }, trigger, { timeout: 6000 });
  await win.click(trigger);
  await win.waitForSelector(".drawer-queue.is-open", { timeout: 6000 });
  await sleep(300);
  const inside0 = await win.evaluate(() => Boolean(document.querySelector(".drawer-queue")?.contains(document.activeElement)));
  expect(inside0, "打开队列抽屉后焦点进入抽屉");
  let escaped = false;
  for (let i = 0; i < 25; i += 1) {
    await win.keyboard.press("Tab");
    const ok = await win.evaluate(() => Boolean(document.querySelector(".drawer-queue")?.contains(document.activeElement)));
    if (!ok) {
      escaped = true;
      log("escaped at Tab", i, await win.evaluate(() => document.activeElement?.outerHTML?.slice(0, 120)));
      break;
    }
  }
  expect(!escaped, "Tab 循环不逃逸出队列抽屉");
  await win.keyboard.press("Escape");
  await sleep(450);
  const closed = (await win.locator(".drawer-queue.is-open").count()) === 0;
  const returned = await win.evaluate(() => Boolean(document.activeElement?.closest?.(".player-side")));
  expect(closed && returned, "Esc 关闭队列抽屉后焦点归还触发按钮");
} catch (e) {
  failures.push(String(e?.message || e));
  log("ERROR", e?.stack || e);
} finally {
  if (!exited) await app.close().catch(() => {});
  for (const f of [wav, lrc]) fs.rmSync(f, { force: true });
}
if (failures.length) {
  log("FAILED:", failures.join(" ; "));
  process.exitCode = 1;
} else log("DONE");

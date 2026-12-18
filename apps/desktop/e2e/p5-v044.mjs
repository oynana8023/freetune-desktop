import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, fixtures, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v044]", ...a);
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const expect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else {
    log("FAIL", msg);
    failures.push(msg);
  }
};

/* ---------- 夹具：本地 WAV / MP3(带 ID3 + APIC 封面) / 扫描文件夹 ---------- */
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(fixtures, { recursive: true });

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

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function id3Frame(id, payload) {
  const head = Buffer.alloc(10);
  head.write(id, 0, "ascii");
  head.writeUInt32BE(payload.length, 4);
  return Buffer.concat([head, payload]);
}

function makeMp3Buffer(title, artist, png) {
  const textFrame = (id, s) => id3Frame(id, Buffer.concat([Buffer.from([3]), Buffer.from(s, "utf8")]));
  const apic = Buffer.concat([
    Buffer.from([3]),
    Buffer.from("image/png\u0000", "latin1"),
    Buffer.from([3]),
    Buffer.from([0]),
    png,
  ]);
  const frames = Buffer.concat([textFrame("TIT2", title), textFrame("TPE1", artist), id3Frame("APIC", apic)]);
  const header = Buffer.alloc(10);
  header.write("ID3", 0, "ascii");
  header[3] = 3;
  header[4] = 0;
  header[5] = 0;
  header[6] = (frames.length >> 21) & 0x7f;
  header[7] = (frames.length >> 14) & 0x7f;
  header[8] = (frames.length >> 7) & 0x7f;
  header[9] = frames.length & 0x7f;
  return Buffer.concat([header, frames, Buffer.alloc(256)]);
}

const oneWav = path.join(fixtures, "v044-one.wav");
const twoWav = path.join(fixtures, "v044-two.wav");
const threeWav = path.join(fixtures, "v044-three.wav");
const scanDir = path.join(fixtures, "v044-scan");
const scanSub = path.join(scanDir, "sub");
const exportM3u = path.join(fixtures, "v044-export.m3u");
const exportJson = path.join(fixtures, "v044-export.json");

fs.rmSync(scanDir, { recursive: true, force: true });
fs.mkdirSync(scanSub, { recursive: true });
fs.writeFileSync(oneWav, makeWavBuffer(40, 330, null));
fs.writeFileSync(twoWav, makeWavBuffer(40, 440, null));
fs.writeFileSync(threeWav, makeWavBuffer(30, 550, null));
fs.writeFileSync(path.join(scanDir, "alpha.mp3"), makeMp3Buffer("Alpha Song", "V044 Artist", PNG_1X1));
fs.writeFileSync(
  path.join(scanSub, "beta.wav"),
  makeWavBuffer(4, 660, { INAM: "Beta Tone", IART: "V044 Artist", IPRD: "V044 Album" })
);
fs.writeFileSync(path.join(scanSub, "folder.png"), PNG_1X1);
fs.writeFileSync(path.join(scanDir, "ignore.txt"), "not audio\n");
fs.rmSync(exportM3u, { force: true });
fs.rmSync(exportJson, { force: true });

/* ---------- 音乐库种子：V044 歌单（本地 + 远端）+ 3 首本地曲目 ---------- */
const localTrack = (file, title, duration) => ({
  id: file,
  platform: "local",
  title,
  artist: "V044 本地",
  album: "本地音乐",
  duration,
  path: file,
});
const tOne = localTrack(oneWav, "V044 One", 40);
const tTwo = localTrack(twoWav, "V044 Two", 40);
const tThree = localTrack(threeWav, "V044 Three", 30);
const remoteItem = {
  id: "v044-remote",
  platform: "kg-lite",
  title: "V044 Remote",
  artist: "远端歌手",
  album: "远端专辑",
  duration: 200,
};
const testPl = { id: "pl_v044_test", name: "V044 歌单", createdAt: 1760000000000, items: [tOne, tTwo, remoteItem] };
const testLocalIds = new Set([oneWav, twoWav, threeWav, path.join(scanDir, "alpha.mp3"), path.join(scanSub, "beta.wav")]);

const libFile = path.join(userData, "library.json");
const origLibRaw = fs.existsSync(libFile) ? fs.readFileSync(libFile, "utf8") : null;
const statsFile = path.join(userData, "stats.json");
const origStatsRaw = fs.existsSync(statsFile) ? fs.readFileSync(statsFile, "utf8") : null;
const coverDir = path.join(userData, "local-covers");
const origCovers = new Set(fs.existsSync(coverDir) ? fs.readdirSync(coverDir) : []);
const baseLib = origLibRaw ? JSON.parse(origLibRaw) : {};
fs.writeFileSync(
  libFile,
  JSON.stringify(
    {
      favorites: baseLib.favorites ?? [],
      history: baseLib.history ?? [],
      playlists: [...(baseLib.playlists ?? []).filter((p) => p && p.id !== "pl_v044_test"), testPl],
      localTracks: [tOne, tTwo, tThree, ...(baseLib.localTracks ?? []).filter((t) => t && !testLocalIds.has(t.id))],
    },
    null,
    2
  ),
  "utf8"
);

const PREF_KEYS = ["ft.libraryTab", "ft.libraryPlaylist", "ft.lyricOffset", "ft.resume.v1"];

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let exited = false;
app.process().on("exit", () => {
  exited = true;
});
let win = null;
let savedPrefs = null;

try {
  win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForSelector(".side-item", { timeout: 15000 });
  await win.waitForTimeout(500);

  savedPrefs = await win.evaluate((keys) => {
    const out = {};
    for (const k of keys) {
      try {
        out[k] = localStorage.getItem(k);
      } catch {
        out[k] = null;
      }
    }
    return out;
  }, PREF_KEYS);
  await win.evaluate((keys) => {
    for (const k of keys) {
      try {
        localStorage.removeItem(k);
      } catch {
        // 忽略
      }
    }
  }, PREF_KEYS);

  const mockSave = (p) =>
    app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, p);
  const mockOpen = (files) =>
    app.evaluate(({ dialog }, list) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: list });
    }, files);
  const waitToast = (re, timeout = 10000) =>
    win.waitForFunction(
      (src) => [...document.querySelectorAll(".toast")].some((el) => new RegExp(src).test(el.textContent || "")),
      re.source,
      { timeout }
    );
  const queueTitles = () =>
    win.evaluate(() => [...document.querySelectorAll(".drawer-queue .queue-title")].map((el) => (el.textContent || "").trim()));
  const openPlaylist = async (name) => {
    await win.waitForFunction(
      (n) => [...document.querySelectorAll(".playlist-open")].some((el) => (el.querySelector(".playlist-name")?.textContent || "").trim() === n),
      name,
      { timeout: 8000 }
    );
    await win.evaluate((n) => {
      [...document.querySelectorAll(".playlist-open")]
        .find((el) => (el.querySelector(".playlist-name")?.textContent || "").trim() === n)
        ?.click();
    }, name);
  };

  /* ---- A. 音乐库页签与歌单选中状态在切页后保持 ---- */
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 10000 });
  await win.click('.lib-tab:has-text("本地音乐")');
  await win.waitForSelector('.lib-tab.is-active:has-text("本地音乐")', { timeout: 5000 });
  await win.click('.side-item:has-text("发现")');
  await win.waitForSelector(".discover", { timeout: 10000 });
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 10000 });
  const activeAfterBack = clean(await win.evaluate(() => document.querySelector(".lib-tab.is-active")?.textContent));
  expect(activeAfterBack.includes("本地音乐"), `音乐库切页返回后保持页签（${activeAfterBack}）`);

  await win.click('.lib-tab:has-text("我的歌单")');
  await win.waitForSelector(".playlist-open", { timeout: 8000 });
  await openPlaylist("V044 歌单");
  await win.waitForSelector(".playlist-detail .playlist-name", { timeout: 8000 });
  expect(clean(await win.textContent(".playlist-detail .playlist-name")) === "V044 歌单", "打开 V044 歌单详情");
  await win.click('.side-item:has-text("发现")');
  await win.waitForSelector(".discover", { timeout: 10000 });
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".playlist-detail .playlist-name", { timeout: 8000 });
  expect(clean(await win.textContent(".playlist-detail .playlist-name")) === "V044 歌单", "音乐库切页返回后保持歌单选中");

  /* ---- B. 歌单导出 M3U / JSON 并重新导入 ---- */
  await mockSave(exportM3u);
  await win.click('button[aria-label="导出歌单 V044 歌单 为 M3U"]');
  await waitToast(/v044-export\.m3u/);
  const m3uText = fs.existsSync(exportM3u) ? fs.readFileSync(exportM3u, "utf8") : "";
  const m3uLines = m3uText.split(/\r?\n/).map((l) => l.trim());
  expect(m3uText.startsWith("#EXTM3U"), "M3U 导出带 #EXTM3U");
  expect(m3uText.includes("#PLAYLIST:V044 歌单"), "M3U 导出保留歌单名");
  const ftCount = (m3uText.match(/#FTITEM:/g) || []).length;
  expect(ftCount === 1 && (m3uText.match(/#EXTINF:/g) || []).length === 3, `M3U 导出条目数正确（EXTINF=3, FTITEM=${ftCount}）`);
  expect(m3uLines.includes(oneWav) && m3uLines.includes(twoWav), "M3U 本地曲目只写本地路径");

  await mockSave(exportJson);
  await win.click('button[aria-label="导出歌单 V044 歌单 为 JSON"]');
  await waitToast(/v044-export\.json/);
  const exportJsonRaw = fs.existsSync(exportJson) ? JSON.parse(fs.readFileSync(exportJson, "utf8")) : null;
  expect(
    exportJsonRaw?.format === "freetune-playlist" && exportJsonRaw?.name === "V044 歌单" && exportJsonRaw?.items?.length === 3,
    "JSON 导出格式与条目数正确"
  );

  await win.click('.playlist-detail-head button:has-text("返回歌单")');
  await win.waitForSelector(".playlist-create", { timeout: 5000 });

  await mockOpen([exportJson]);
  await win.click('.playlist-create button:has-text("导入歌单")');
  await win.waitForFunction(
    () => [...document.querySelectorAll(".playlist-open .playlist-name")].some((el) => (el.textContent || "").trim() === "V044 歌单 (2)"),
    null,
    { timeout: 10000 }
  );
  await waitToast(/已导入歌单「V044 歌单 \(2\)」· 3 首/);
  let libNow = JSON.parse(fs.readFileSync(libFile, "utf8"));
  const importedJson = libNow.playlists.find((p) => p.name === "V044 歌单 (2)");
  expect(Boolean(importedJson) && importedJson.items.length === 3, "JSON 歌单导入为 3 首");
  expect(
    Boolean(importedJson) &&
      importedJson.items[0].platform === "local" &&
      importedJson.items[0].title === "V044 One" &&
      importedJson.items[2].platform === "kg-lite" &&
      importedJson.items[2].id === "v044-remote",
    "JSON 歌单导入条目内容正确"
  );

  await mockOpen([exportM3u]);
  await win.click('.playlist-create button:has-text("导入歌单")');
  await win.waitForFunction(
    () => [...document.querySelectorAll(".playlist-open .playlist-name")].some((el) => (el.textContent || "").trim() === "V044 歌单 (3)"),
    null,
    { timeout: 10000 }
  );
  libNow = JSON.parse(fs.readFileSync(libFile, "utf8"));
  const importedM3u = libNow.playlists.find((p) => p.name === "V044 歌单 (3)");
  const m3 = importedM3u?.items ?? [];
  expect(m3.length === 3, `M3U 歌单导入为 3 首（实际 ${m3.length}）`);
  const m3Local = m3.filter((x) => x.platform === "local");
  expect(
    m3Local.length === 2 && m3Local.every((x) => x.path === oneWav || x.path === twoWav) && new Set(m3Local.map((x) => x.path)).size === 2,
    "M3U 导入的本地曲目保留路径且不重复"
  );
  expect(m3.some((x) => x.platform === "kg-lite" && x.id === "v044-remote"), "M3U 导入保留远端曲目");

  /* ---- C. 扫描文件夹：元数据 / 内嵌封面 / 时长补齐 ---- */
  await win.click('.lib-tab:has-text("本地音乐")');
  await win.waitForSelector(".lib-actions", { timeout: 5000 });
  await mockOpen([scanDir]);
  await win.click('.lib-actions button:has-text("扫描文件夹")');
  await waitToast(/已扫描文件夹/);
  const scanToastTexts = await win.evaluate(() => [...document.querySelectorAll(".toast")].map((el) => (el.textContent || "").trim()));
  await win.waitForSelector('.library-page .song-row:has-text("Alpha Song")', { timeout: 10000 });
  libNow = JSON.parse(fs.readFileSync(libFile, "utf8"));
  const alpha = libNow.localTracks.find((t) => t.title === "Alpha Song");
  const beta = libNow.localTracks.find((t) => t.title === "Beta Tone");
  expect(
    scanToastTexts.some((t) => t.includes(`已扫描文件夹，本地音乐共 ${libNow.localTracks.length} 首`)),
    "扫描完成提示本地音乐总数"
  );
  expect(Boolean(alpha) && alpha.artist === "V044 Artist" && alpha.platform === "local", "扫描文件夹读到 MP3 标题/歌手");
  expect(Boolean(alpha?.artwork) && String(alpha.artwork).startsWith("ft-cover://local?p="), "MP3 内嵌封面导出为本地封面地址");
  let alphaCoverFile = "";
  if (alpha?.artwork) {
    try {
      alphaCoverFile = decodeURIComponent(String(alpha.artwork).split("p=")[1] || "");
    } catch {
      alphaCoverFile = "";
    }
  }
  expect(Boolean(alphaCoverFile) && fs.existsSync(alphaCoverFile), "本地封面文件已写入 local-covers");
  expect(
    Boolean(beta) && beta.artist === "V044 Artist" && beta.album === "V044 Album" && Math.abs((beta.duration || 0) - 4) <= 0.2,
    `扫描文件夹读到 WAV 标签与时长（duration=${beta?.duration}）`
  );
  let betaCoverFile = "";
  if (beta?.artwork) {
    try {
      betaCoverFile = decodeURIComponent(String(beta.artwork).split("p=")[1] || "");
    } catch {
      betaCoverFile = "";
    }
  }
  expect(
    Boolean(beta?.artwork) &&
      String(beta.artwork).startsWith("ft-cover://local?p=") &&
      Boolean(betaCoverFile) &&
      fs.existsSync(betaCoverFile),
    "无内嵌封面时回退读取同目录 folder.png 并写入 local-covers"
  );
  expect(
    !libNow.localTracks.some((t) => /ignore\.txt/i.test(String(t.path || t.id || "")) || /ignore/i.test(String(t.title || ""))),
    "非音频文件被忽略"
  );
  const localTitles = libNow.localTracks.map((t) => t.title);
  expect(
    localTitles.indexOf("Alpha Song") >= 0 &&
      localTitles.indexOf("Beta Tone") === localTitles.indexOf("Alpha Song") + 1 &&
      localTitles.indexOf("V044 One") === localTitles.indexOf("Beta Tone") + 1,
    "扫描结果排在本地列表前面"
  );
  let coverRendered = true;
  try {
    await win.waitForFunction(
      () => {
        const row = [...document.querySelectorAll(".library-page .song-row")].find(
          (el) => (el.querySelector(".song-title")?.textContent || "").trim() === "Alpha Song"
        );
        const img = row?.querySelector(".song-cover img");
        return Boolean(img && img.complete && img.naturalWidth > 0 && /^ft-cover:\/\/local\?p=/.test(img.getAttribute("src") || ""));
      },
      null,
      { timeout: 8000 }
    );
  } catch {
    coverRendered = false;
  }
  expect(coverRendered, "本地封面在列表中正常渲染");
  await win.screenshot({ path: path.join(shots, "v044-library-local.png") });

  /* ---- D. 播放：MediaSession / 睡眠定时 / 队列下一首・拖拽・移出 ---- */
  await win.click('.library-page .song-row[aria-label="播放 V044 One - V044 本地"]');
  await win.waitForFunction(() => (document.querySelector(".player-title")?.textContent || "").trim() === "V044 One", null, {
    timeout: 10000,
  });
  await win.waitForSelector('.play-btn[aria-label="暂停"]', { timeout: 10000 });
  let msOk = true;
  try {
    await win.waitForFunction(() => navigator.mediaSession?.metadata?.title === "V044 One", null, { timeout: 5000 });
  } catch {
    msOk = false;
  }
  expect(msOk, "系统媒体控制（MediaSession）同步当前曲目");

  await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
  await win.waitForSelector(".stage", { timeout: 8000 });

  await win.click('.stage button[title="睡眠定时"]');
  await win.waitForSelector(".stage-sleep-menu", { timeout: 5000 });
  await win.click('.stage-sleep-menu [role="menuitem"]:has-text("播完当前这首后暂停")');
  await win.waitForSelector('.stage button[aria-label="睡眠定时：播完当前暂停"]', { timeout: 5000 });
  expect(true, "睡眠定时：播完当前后暂停");
  await win.click('.stage button[title="睡眠定时"]');
  await win.click('.stage-sleep-menu [role="menuitem"]:has-text("关闭定时")');
  await win.waitForSelector('.stage button[aria-label="睡眠定时"]', { timeout: 5000 });
  const closedToast = await waitToast(/已关闭睡眠定时/).then(() => true).catch(() => false);
  expect(closedToast, "睡眠定时可关闭");
  await win.click('.stage button[title="睡眠定时"]');
  await win.click('.stage-sleep-menu [role="menuitem"]:has-text("15 分钟后暂停")');
  await win.waitForFunction(
    () => /^睡眠定时：剩余 1[45] 分钟$/.test(document.querySelector(".stage button[title='睡眠定时']")?.getAttribute("aria-label") || ""),
    null,
    { timeout: 5000 }
  );
  expect(true, "睡眠定时：15 分钟倒计时");
  await win.click('.stage button[title="睡眠定时"]');
  await win.click('.stage-sleep-menu [role="menuitem"]:has-text("关闭定时")');
  await win.waitForSelector('.stage button[aria-label="睡眠定时"]', { timeout: 5000 });

  await win.click('.stage .icon-btn[aria-label="播放队列"]');
  await win.waitForSelector(".drawer-queue.is-open", { timeout: 5000 });
  const q0 = await queueTitles();
  expect(
    q0.slice(0, 5).join("|") === "Alpha Song|Beta Tone|V044 One|V044 Two|V044 Three",
    `播放队列初始顺序正确（${q0.slice(0, 5).join(" / ")}）`
  );

  await win.click('button[aria-label="将 V044 Three 设为下一首播放"]');
  await win.waitForFunction(
    () => {
      const t = [...document.querySelectorAll(".drawer-queue .queue-title")].map((el) => (el.textContent || "").trim());
      const a = t.indexOf("V044 One");
      const b = t.indexOf("V044 Three");
      return a >= 0 && b === a + 1;
    },
    null,
    { timeout: 5000 }
  );
  expect(true, "下一首播放：V044 Three 移到当前曲目之后");

  await win.evaluate(async () => {
    const rows = [...document.querySelectorAll(".drawer-queue .queue-row")];
    const titleOf = (r) => (r.querySelector(".queue-title")?.textContent || "").trim();
    const src = rows.find((r) => titleOf(r) === "V044 Two");
    const dst = rows.find((r) => titleOf(r) === "V044 One");
    if (!src || !dst) throw new Error("找不到拖拽行");
    const dt = new DataTransfer();
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    fire(src, "dragstart");
    await new Promise((r) => setTimeout(r, 80));
    fire(dst, "dragover");
    await new Promise((r) => setTimeout(r, 80));
    fire(dst, "drop");
    fire(src, "dragend");
  });
  await win.waitForFunction(
    () => {
      const t = [...document.querySelectorAll(".drawer-queue .queue-title")].map((el) => (el.textContent || "").trim());
      const a = t.indexOf("V044 One");
      const b = t.indexOf("V044 Two");
      return a >= 0 && b === a - 1;
    },
    null,
    { timeout: 5000 }
  );
  const q1 = await queueTitles();
  const curTitle = clean(
    await win.evaluate(() => document.querySelector(".drawer-queue .queue-item.is-current .queue-title")?.textContent)
  );
  expect(q1.indexOf("V044 Two") === q1.indexOf("V044 One") - 1 && curTitle === "V044 One", "拖拽排序：V044 Two 放到 V044 One 前且当前曲目不变");
  await win.screenshot({ path: path.join(shots, "v044-queue.png") });

  await win.click('button[aria-label="移除 V044 Three"]');
  await win.waitForFunction(
    () => ![...document.querySelectorAll(".drawer-queue .queue-title")].some((el) => (el.textContent || "").trim() === "V044 Three"),
    null,
    { timeout: 5000 }
  );
  expect(true, "移出队列：V044 Three 已移除");

  await win.click('button[aria-label="移除 V044 One"]');
  await win.waitForFunction(
    () =>
      (document.querySelector(".player-title")?.textContent || "").trim() === "V044 Two" &&
      (document.querySelector(".drawer-queue .queue-item.is-current .queue-title")?.textContent || "").trim() === "V044 Two",
    null,
    { timeout: 8000 }
  );
  expect(!(await queueTitles()).includes("V044 One"), "移出正在播放的曲目后自动接上下一首");

  /* ---- E. 上次播放进度续播 ---- */
  const twoKey = `local:${twoWav}`;
  let resumeEntry = null;
  const deadline = Date.now() + 16000;
  while (Date.now() < deadline) {
    resumeEntry = await win.evaluate((key) => {
      try {
        const m = JSON.parse(localStorage.getItem("ft.resume.v1") || "{}");
        return m[key] || null;
      } catch {
        return null;
      }
    }, twoKey);
    if (resumeEntry && resumeEntry.t >= 5) break;
    await sleep(300);
  }
  expect(Boolean(resumeEntry) && resumeEntry.t >= 5, `播放进度写入续播记录（t=${resumeEntry?.t ?? "无"}）`);

  await win.click('.drawer-queue button[aria-label="关闭播放队列"]');
  await win.waitForSelector(".drawer-queue", { state: "hidden", timeout: 5000 }).catch(() => {});
  await win.click('.stage button[aria-label="收起播放舞台"]');
  await win.waitForSelector(".stage", { state: "hidden", timeout: 5000 }).catch(() => {});
  await win.click('.library-page .song-row[aria-label="播放 V044 One - V044 本地"]');
  await win.waitForFunction(() => (document.querySelector(".player-title")?.textContent || "").trim() === "V044 One", null, {
    timeout: 8000,
  });
  const finalEntry = await win.evaluate((key) => {
    try {
      const m = JSON.parse(localStorage.getItem("ft.resume.v1") || "{}");
      return m[key] || null;
    } catch {
      return null;
    }
  }, twoKey);
  const resumeSec = Math.floor(finalEntry?.t ?? 0);
  const expectResumeToast = `已续播至 ${Math.floor(resumeSec / 60)}:${String(resumeSec % 60).padStart(2, "0")}`;
  await win.click('.library-page .song-row[aria-label="播放 V044 Two - V044 本地"]');
  let resumed = true;
  try {
    await win.waitForFunction(
      (want) =>
        (document.querySelector(".player-title")?.textContent || "").trim() === "V044 Two" &&
        [...document.querySelectorAll(".toast")].some((el) => (el.textContent || "").includes(want)),
      expectResumeToast,
      { timeout: 8000 }
    );
  } catch {
    resumed = false;
  }
  expect(resumed, `重新播放时续播到上次位置（${expectResumeToast}）`);
  await win.click('.play-btn[aria-label="暂停"]').catch(() => {});
  await win.waitForTimeout(200);

  /* ---- F. 设置页分组锚点导航 ---- */
  await win.click('.side-item:has-text("设置")');
  await win.waitForSelector(".settings-page", { timeout: 8000 });
  await win.waitForSelector(".settings-nav", { timeout: 5000 });
  const navInfo = await win.evaluate(() => ({
    count: document.querySelectorAll(".settings-nav .settings-nav-btn").length,
    active: (document.querySelector(".settings-nav-btn.is-active")?.textContent || "").trim(),
  }));
  expect(navInfo.count === 9 && navInfo.active === "通用", `设置页分组锚点导航（${navInfo.count} 项，默认高亮 ${navInfo.active}）`);
  const sectionVisible = (id, label, allowBottom = false) =>
    win.waitForFunction(
      ({ secId, want, bottomOk }) => {
        const active = (document.querySelector(".settings-nav-btn.is-active")?.textContent || "").trim();
        const content = document.querySelector(".content");
        const sec = document.getElementById(secId);
        if (active !== want || !content || !sec) return false;
        const diff = sec.getBoundingClientRect().top - content.getBoundingClientRect().top;
        const atBottom = content.scrollTop + content.clientHeight >= content.scrollHeight - 4;
        return (diff >= 10 && diff <= 240) || (bottomOk && atBottom);
      },
      { secId: id, want: label, bottomOk: allowBottom },
      { timeout: 6000 }
    );
  let aboutOk = true;
  try {
    await win.click('.settings-nav-btn:has-text("关于")');
    await sectionVisible("settings-sec-about", "关于", true);
  } catch {
    aboutOk = false;
  }
  expect(aboutOk, "点击「关于」滚动到对应分组并高亮");
  let dataOk = true;
  try {
    await win.click('.settings-nav-btn:has-text("数据与播放")');
    await sectionVisible("settings-sec-data", "数据与播放");
  } catch {
    dataOk = false;
  }
  expect(dataOk, "点击「数据与播放」切换分组并高亮");
  await win.screenshot({ path: path.join(shots, "v044-settings-nav.png") });

  /* ---- G. 1024 宽度自适应列数：心情 2 列 / 推荐 3 列 / 榜单 2 列 ---- */
  const origSize = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes("lyrics")) || BrowserWindow.getAllWindows()[0];
    const c = w.getContentBounds();
    return { id: w.id, width: c.width, height: c.height };
  });
  await app.evaluate(({ BrowserWindow }, s) => {
    const w = BrowserWindow.fromId(s.id);
    if (w) w.setContentSize(1024, Math.max(680, s.height));
  }, origSize);
  try {
    await win.waitForFunction(() => window.innerWidth <= 1030, null, { timeout: 12000 });
    const innerW = await win.evaluate(() => window.innerWidth);
    log("responsive innerWidth |", innerW);
    await win.click('.side-item:has-text("发现")');
    await win.waitForSelector(".discover", { timeout: 10000 });
    await win.waitForTimeout(500);
    let cols = { mood: 0, recs: 0, rank: 0 };
    const cDeadline = Date.now() + 25000;
    while (Date.now() < cDeadline) {
      cols = await win.evaluate(() => {
        const count = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return 0;
          const tpl = getComputedStyle(el).gridTemplateColumns || "";
          return tpl.trim() ? tpl.trim().split(/\s+/).length : 0;
        };
        return { mood: count(".mood-grid"), recs: count(".discover-recs .media-grid"), rank: count(".rank-cards") };
      });
      if (cols.mood > 0 && cols.recs > 0 && cols.rank > 0) break;
      await sleep(500);
    }
    log("responsive cols @1024 |", JSON.stringify(cols));
    expect(cols.mood === 2, `1024 宽度下心情电台 2 列（实际 ${cols.mood || "未渲染"}）`);
    if (cols.recs > 0) expect(cols.recs === 3, `1024 宽度下推荐歌单 3 列（实际 ${cols.recs}）`);
    else log("SKIP 推荐歌单未加载（接口不可用），未校验列数");
    if (cols.rank > 0) expect(cols.rank === 2, `1024 宽度下榜单卡片 2 列（实际 ${cols.rank}）`);
    else log("SKIP 榜单未加载（接口不可用），未校验列数");
    await win.screenshot({ path: path.join(shots, "v044-discover-1024.png") });
  } finally {
    await app
      .evaluate(({ BrowserWindow }, s) => {
        const w = BrowserWindow.fromId(s.id);
        if (w) w.setContentSize(s.width, s.height);
      }, origSize)
      .catch(() => {});
  }
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  try {
    if (win && savedPrefs) {
      await win.evaluate(
        ({ keys, prefs }) => {
          for (const k of keys) {
            try {
              if (prefs[k] === null || prefs[k] === undefined) localStorage.removeItem(k);
              else localStorage.setItem(k, prefs[k]);
            } catch {
              // 忽略
            }
          }
        },
        { keys: PREF_KEYS, prefs: savedPrefs }
      );
    }
  } catch (e) {
    log("prefs restore warn:", e?.message || e);
  }
  if (!exited) await app.close().catch(() => {});
  try {
    fs.mkdirSync(userData, { recursive: true });
    if (origLibRaw !== null) fs.writeFileSync(libFile, origLibRaw, "utf8");
    else fs.rmSync(libFile, { force: true });
    if (origStatsRaw !== null) fs.writeFileSync(statsFile, origStatsRaw, "utf8");
    else fs.rmSync(statsFile, { force: true });
    if (fs.existsSync(coverDir)) {
      for (const f of fs.readdirSync(coverDir)) {
        if (!origCovers.has(f)) fs.rmSync(path.join(coverDir, f), { force: true });
      }
    }
    for (const f of [oneWav, twoWav, threeWav, exportM3u, exportJson]) fs.rmSync(f, { force: true });
    fs.rmSync(scanDir, { recursive: true, force: true });
  } catch (e) {
    log("cleanup warn:", e?.message || e);
  }
}
if (failures.length) {
  log("FAILED:", failures.join(" ; "));
  process.exitCode = 1;
} else {
  log("DONE");
}

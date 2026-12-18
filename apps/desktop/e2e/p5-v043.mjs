import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, fixtures, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v043]", ...a);
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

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

/* ---------- 夹具：本地测试 WAV + 媒体缓存占位文件 ---------- */
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(fixtures, { recursive: true });

function makeWav(file, seconds = 6, freq = 440) {
  const rate = 22050;
  const n = rate * seconds;
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i += 1) {
    const v = Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000);
    data.writeInt16LE(v, i * 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii");
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8, "ascii");
  h.write("fmt ", 12, "ascii");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii");
  h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}

const wavPath = path.join(fixtures, "v043-tone.wav");
makeWav(wavPath);

const localTrack = {
  id: wavPath,
  platform: "local",
  title: "v043-tone",
  artist: "本地文件",
  album: "本地音乐",
  duration: 0,
  path: wavPath,
};

const libFile = path.join(userData, "library.json");
const origLibRaw = fs.existsSync(libFile) ? fs.readFileSync(libFile, "utf8") : null;
fs.mkdirSync(userData, { recursive: true });
const baseLib = origLibRaw ? JSON.parse(origLibRaw) : {};
fs.writeFileSync(
  libFile,
  JSON.stringify(
    {
      favorites: baseLib.favorites ?? [],
      history: baseLib.history ?? [],
      playlists: baseLib.playlists ?? [],
      localTracks: [...(baseLib.localTracks ?? []).filter((t) => t && t.id !== wavPath), localTrack],
    },
    null,
    2
  ),
  "utf8"
);

const fakeCover = path.join(userData, "cache", "covers", "v043-e2e-cover.bin");
fs.mkdirSync(path.dirname(fakeCover), { recursive: true });
fs.writeFileSync(fakeCover, Buffer.alloc(1024 * 1024, 7));

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let exited = false;
app.process().on("exit", () => {
  exited = true;
});
let savedPrefs = null;
try {
  const win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForSelector(".side-item", { timeout: 15000 });
  savedPrefs = await win.evaluate(() => {
    const read = (k) => {
      try {
        return window.localStorage.getItem(k);
      } catch {
        return null;
      }
    };
    return {
      volume: read("ft.volume"),
      shuffle: read("ft.shuffle"),
      repeat: read("ft.repeat"),
      searchHistory: read("ft.searchHistory"),
    };
  });

  /* ---- A. 发现页首屏：今日精选 + 新碟速报并排双卡 ---- */
  await win.waitForSelector(".discover .hero-card:not(.is-loading)", { timeout: 30000 }).catch(() => {});
  await win.waitForSelector(".discover .fresh-card", { timeout: 15000 });
  await win.waitForSelector(".fresh-row:not(.is-skeleton)", { timeout: 20000 }).catch(() => {});
  await win.waitForTimeout(500);
  const duo = await win.evaluate(() => {
    const row = document.querySelector(".hero-row");
    const hero = row?.querySelector(".hero-card");
    const fresh = row?.querySelector(".fresh-card");
    const r = (el) => {
      const b = el?.getBoundingClientRect();
      return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
    };
    return {
      cols: row ? getComputedStyle(row).gridTemplateColumns.split(" ").length : 0,
      row: r(row),
      hero: r(hero),
      fresh: r(fresh),
      freshRows: document.querySelectorAll(".fresh-row:not(.is-skeleton)").length,
      freshTitle: (document.querySelector(".fresh-title")?.textContent || "").trim(),
    };
  });
  log("A duo |", JSON.stringify(duo));
  expect(duo.cols === 2 && duo.hero && duo.fresh, "发现页首屏为并排双卡布局");
  expect(Boolean(duo.hero && duo.fresh && duo.hero.x + duo.hero.w <= duo.fresh.x + 1), "今日精选与新碟速报左右并排");
  expect(Boolean(duo.hero && duo.row && duo.hero.w <= duo.row.w * 0.66 && duo.fresh.w >= 280), "今日精选不再独占整行（左卡约 6 成宽，右卡有足够宽度）");
  expect(duo.freshRows >= 1 && duo.freshTitle === "新碟速报", `新碟速报卡展示 ${duo.freshRows} 张新碟`);
  await win.screenshot({ path: path.join(shots, "v043-discover-duo.png") });

  if (duo.freshRows >= 1) {
    await win.locator(".fresh-row:not(.is-skeleton)").first().click();
    await win.waitForSelector(".detail-page .detail-title", { timeout: 10000 });
    const albumTitle = clean(await win.locator(".detail-page .detail-title").textContent().catch(() => ""));
    log("A album detail |", albumTitle);
    expect(albumTitle.length > 0, "点击新碟条目可进入专辑详情");
    await win.click(".detail-page .detail-back");
    await win.waitForSelector(".discover .hero-row", { timeout: 8000 });
  }

  /* ---- B. 搜索：历史记录 + 加载更多 ---- */
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 8000 });
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForFunction(
    () => {
      const p = document.querySelector(".search-page");
      if (!p) return false;
      if (p.querySelector(".song-row, .search-state.is-error")) return true;
      const st = p.querySelector(".search-state");
      return Boolean(st && !p.querySelector(".search-state[role=status]") && /没有找到/.test(st.textContent || ""));
    },
    null,
    { timeout: 30000 }
  );
  const searchInfo = await win.evaluate(() => ({
    rows: document.querySelectorAll(".search-page .song-row").length,
    error: (document.querySelector(".search-page .search-state.is-error")?.textContent || "").trim(),
    hasMore: Boolean(document.querySelector(".search-more-btn")),
    stored: (() => {
      try {
        return JSON.parse(window.localStorage.getItem("ft.searchHistory") || "[]");
      } catch {
        return [];
      }
    })(),
  }));
  log("B search |", JSON.stringify({ ...searchInfo, error: searchInfo.error.slice(0, 80) }));
  expect(searchInfo.rows > 0, `搜索返回结果（${searchInfo.rows} 条）`);
  expect(Array.isArray(searchInfo.stored) && searchInfo.stored[0] === "晴天", "搜索词写入本地搜索历史");

  if (searchInfo.hasMore && searchInfo.rows > 0) {
    await win.click(".search-more-btn");
    await win.waitForFunction(
      (before) => {
        const n = document.querySelectorAll(".search-page .song-row, .search-page .media-card").length;
        return n > before || !document.querySelector(".search-more-btn") || Boolean(document.querySelector(".search-more .search-state.is-error"));
      },
      searchInfo.rows,
      { timeout: 30000 }
    );
    const after = await win.evaluate(() => ({
      rows: document.querySelectorAll(".search-page .song-row, .search-page .media-card").length,
      error: (document.querySelector(".search-more .search-state.is-error")?.textContent || "").trim(),
    }));
    log("B more |", JSON.stringify({ ...after, error: after.error.slice(0, 60) }));
    expect(after.rows > searchInfo.rows && !after.error, `加载更多追加结果（${searchInfo.rows} → ${after.rows}）`);
  } else {
    log("B more | 首屏已到底，无加载更多按钮");
  }

  // 离开搜索页再回来：输入框为空时展示最近搜索并可一键重搜
  await win.click('.side-item:has-text("发现")');
  await win.waitForSelector(".discover-head", { timeout: 8000 });
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 8000 });
  await win.waitForSelector(".search-history-chip", { timeout: 5000 }).catch(() => {});
  const historyChips = await win.evaluate(() =>
    [...document.querySelectorAll(".search-history-chip")].map((el) => (el.textContent || "").trim())
  );
  log("B history chips |", JSON.stringify(historyChips));
  expect(historyChips.includes("晴天"), "搜索页空态展示最近搜索");
  if (historyChips.includes("晴天")) {
    await win.locator('.search-history-chip:has-text("晴天")').first().click();
    await win.waitForSelector(".search-page .song-row, .search-page .search-state.is-error", { timeout: 30000 });
    expect(true, "点击最近搜索可重新发起搜索");
  }
  await win.screenshot({ path: path.join(shots, "v043-search.png") });

  /* ---- C. 设置页：媒体缓存统计与两步确认清理 ---- */
  await win.click('.side-item:has-text("设置")');
  await win.waitForSelector(".settings-page", { timeout: 8000 });
  await win.waitForSelector('.settings-row:has-text("媒体缓存")', { timeout: 8000 });
  await win.waitForFunction(
    () => {
      const row = [...document.querySelectorAll(".settings-row")].find((el) => (el.textContent || "").includes("媒体缓存"));
      return /音频 \d+(\.\d+)? MB · 封面 \d+(\.\d+)? MB/.test(row?.querySelector(".settings-row-desc")?.textContent || "");
    },
    null,
    { timeout: 8000 }
  );
  const beforeCache = await win.evaluate(() => {
    const row = [...document.querySelectorAll(".settings-row")].find((el) => (el.textContent || "").includes("媒体缓存"));
    return {
      desc: (row?.querySelector(".settings-row-desc")?.textContent || "").trim(),
      btn: (row?.querySelector("button")?.textContent || "").trim(),
    };
  });
  log("C cache before |", JSON.stringify(beforeCache));
  expect(/音频 \d+(\.\d+)? MB · 封面 \d+(\.\d+)? MB/.test(beforeCache.desc), "设置页展示音频/封面缓存统计");
  expect(!/封面 0 MB/.test(beforeCache.desc), "测试占位文件计入封面缓存");
  await win.click('.settings-row:has-text("媒体缓存") button');
  await win.waitForFunction(
    () => {
      const row = [...document.querySelectorAll(".settings-row")].find((el) => (el.textContent || "").includes("媒体缓存"));
      return /再点一次确认/.test(row?.querySelector("button")?.textContent || "");
    },
    null,
    { timeout: 3000 }
  );
  const stillThere = fs.existsSync(fakeCover);
  expect(stillThere, "清理缓存需二次确认（第一次点击不删除）");
  await win.click('.settings-row:has-text("媒体缓存") button:has-text("再点一次确认")');
  await win.waitForFunction(
    () => {
      const row = [...document.querySelectorAll(".settings-row")].find((el) => (el.textContent || "").includes("媒体缓存"));
      return /音频 0 MB · 封面 0 MB/.test(row?.querySelector(".settings-row-desc")?.textContent || "");
    },
    null,
    { timeout: 8000 }
  );
  const afterCache = await win.evaluate(() => {
    const row = [...document.querySelectorAll(".settings-row")].find((el) => (el.textContent || "").includes("媒体缓存"));
    return {
      desc: (row?.querySelector(".settings-row-desc")?.textContent || "").trim(),
      disabled: Boolean(row?.querySelector("button")?.disabled),
    };
  });
  log("C cache after |", JSON.stringify(afterCache));
  expect(!fs.existsSync(fakeCover) && /音频 0 MB · 封面 0 MB/.test(afterCache.desc) && afterCache.disabled, "确认后缓存清空且按钮置灰");
  await win.screenshot({ path: path.join(shots, "v043-settings-cache.png") });

  /* ---- D. 播放偏好：音量 / 随机 / 循环持久化 ---- */
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 8000 });
  await win.click('.lib-tab:has-text("本地音乐")');
  await win.waitForFunction(() => (document.querySelector(".library-page .song-row")?.textContent || "").includes("v043-tone"), null, {
    timeout: 8000,
  });
  const startLocal = async () => {
    await win.click('.lib-tab:has-text("本地音乐")');
    await win.waitForFunction(() => [...document.querySelectorAll(".library-page .song-row")].some((r) => (r.textContent || "").includes("v043-tone")), null, { timeout: 8000 });
    await win.locator(".library-page .song-row", { hasText: "v043-tone" }).first().click();
    await win.waitForFunction(() => document.querySelector(".play-btn")?.getAttribute("aria-label") === "暂停", null, { timeout: 10000 });
    await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
    await win.waitForSelector(".stage", { timeout: 8000 });
  };
  await startLocal();

  await win.click('.stage button[aria-label="随机播放"]');
  await win.waitForSelector('.stage button[aria-label="随机播放"][aria-pressed="true"]', { timeout: 5000 });
  await win.click('.stage button[aria-label="循环：关"]');
  await win.waitForSelector('.stage button[aria-label="循环：列表"]', { timeout: 5000 });
  await setInput(win.locator('.stage input[aria-label="音量"]'), "0.35");
  await win.waitForFunction(
    () =>
      window.localStorage.getItem("ft.shuffle") === "1" &&
      window.localStorage.getItem("ft.repeat") === "all" &&
      Math.abs(Number(window.localStorage.getItem("ft.volume")) - 0.35) < 0.011,
    null,
    { timeout: 5000 }
  );
  expect(true, "随机 / 循环 / 音量偏好写入本地存储");

  // 播放历史页的「清空记录」也要两步确认
  await win.click('.stage button[aria-label="收起播放舞台"]');
  await win.waitForSelector(".stage", { state: "detached", timeout: 5000 });
  await win.click('.lib-tab:has-text("最近播放")');
  await win.waitForSelector(".lib-clear", { timeout: 5000 });
  const beforeClearText = clean(await win.locator(".lib-clear").textContent());
  await win.click(".lib-clear");
  const confirmClearText = clean(await win.locator(".lib-clear").textContent());
  log("D clear history |", JSON.stringify({ beforeClearText, confirmClearText }));
  expect(beforeClearText === "清空记录" && confirmClearText === "再点一次确认", "音乐库清空记录需二次确认");

  // 重启渲染进程（reload）后偏好保留
  await win.reload();
  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForSelector(".side-item", { timeout: 15000 });
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 8000 });
  await startLocal();
  const restored = await win.evaluate(() => ({
    shuffle: document.querySelector('.stage button[aria-label="随机播放"]')?.getAttribute("aria-pressed"),
    repeat: document.querySelector('.stage button[aria-label^="循环"]')?.getAttribute("aria-label"),
    volume: document.querySelector('.stage input[aria-label="音量"]')?.value,
  }));
  log("D restored |", JSON.stringify(restored));
  expect(restored.shuffle === "true" && restored.repeat === "循环：列表" && Math.abs(Number(restored.volume) - 0.35) < 0.011, "重载后随机 / 循环 / 音量偏好恢复");
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  try {
    if (savedPrefs && !exited) {
      const win = app.windows()[0];
      if (win) {
        await win.evaluate((prefs) => {
          try {
            for (const [k, storageKey] of [
              ["volume", "ft.volume"],
              ["shuffle", "ft.shuffle"],
              ["repeat", "ft.repeat"],
              ["searchHistory", "ft.searchHistory"],
            ]) {
              if (prefs[k] == null) window.localStorage.removeItem(storageKey);
              else window.localStorage.setItem(storageKey, prefs[k]);
            }
          } catch {
            // 忽略
          }
        }, savedPrefs);
      }
    }
  } catch (e) {
    log("prefs cleanup warn:", e?.message || e);
  }
  if (!exited) await app.close().catch(() => {});
  try {
    fs.rmSync(wavPath, { force: true });
    fs.rmSync(fakeCover, { force: true });
    if (origLibRaw !== null) fs.writeFileSync(libFile, origLibRaw, "utf8");
    else fs.rmSync(libFile, { force: true });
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

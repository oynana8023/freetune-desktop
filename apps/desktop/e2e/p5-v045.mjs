import { createRequire } from "node:module";
import path from "node:path";

import { appRoot, repo, shots } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v045]", ...a);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const failures = [];
const expect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else {
    log("FAIL", msg);
    failures.push(msg);
  }
};
// 外网封面 CDN 抖动只记录不判失败；封面走本地缓存协议由硬断言把关
const softExpect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else log("WARN", `${msg}（外网资源不可用，仅记录）`);
};

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let exited = false;
app.process().on("exit", () => {
  exited = true;
});
try {
  const win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  /* ---- A. 网易云封面：搜索行 + 迷你播放器 ---- */
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 8000 });
  await win.selectOption(".search-source", "ne-source");
  await win.waitForTimeout(400);
  await win.fill(".search-bar input", "关键词");
  await win.press(".search-bar input", "Enter");
  await win.waitForFunction(() => document.querySelectorAll(".search-page .song-row").length > 0, null, { timeout: 45000 });
  await win.waitForTimeout(600);
  const coverStats = await win.evaluate(async () => {
    const imgs = [...document.querySelectorAll(".search-page .song-row .song-cover img")].slice(0, 6);
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      if (imgs.length && imgs.every((im) => im.complete)) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    return imgs.map((im) => ({ src: im.getAttribute("src") || "", ok: im.complete && im.naturalWidth > 0, w: im.naturalWidth }));
  });
  log("A search covers |", JSON.stringify(coverStats.map((c) => ({ ok: c.ok, w: c.w, src: c.src.slice(0, 24) }))));
  softExpect(coverStats.length > 0 && coverStats.every((c) => c.ok), "网易云搜索结果前 6 行封面全部加载成功");
  expect(coverStats.every((c) => !c.src.startsWith("http://")), "封面不再直连 http（走 ft-cover 缓存协议）");

  let playing = false;
  for (let i = 0; i < 4 && !playing; i += 1) {
    await win.locator(".search-page .song-row").nth(i).click();
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      const label = await win.locator(".play-btn").first().getAttribute("aria-label");
      const toastN = await win.locator(".toast").count();
      if (label === "暂停" && !toastN) {
        playing = true;
        break;
      }
      if (toastN) {
        await win.waitForTimeout(3400);
        break;
      }
      await win.waitForTimeout(350);
    }
  }
  expect(playing, "网易云免费曲可播放");
  await win.waitForTimeout(900);
  const playerCover = await win.evaluate(() => {
    const im = document.querySelector(".player-cover img");
    return im ? { src: im.getAttribute("src") || "", ok: im.complete && im.naturalWidth > 0 } : null;
  });
  log("A player cover |", JSON.stringify(playerCover));
  softExpect(playerCover && playerCover.ok, "播放器封面加载成功");
  expect(playerCover && playerCover.src.includes("ft-cover://"), "播放器封面走 ft-cover 缓存协议");
  await win.screenshot({ path: path.join(shots, "v045-ne-covers.png") });

  /* ---- A2. 酷狗音源封面：普通源 + 概念版 ---- */
  for (const [platform, label] of [
    ["kg-source", "酷狗音源"],
    ["kg-lite", "酷狗概念版"],
  ]) {
    await win.selectOption(".search-source", platform);
    await win.waitForTimeout(400);
    await win.fill(".search-bar input", "热门歌曲");
    await win.press(".search-bar input", "Enter");
    await win.waitForFunction(() => document.querySelectorAll(".search-page .song-row").length > 0, null, { timeout: 45000 });
    await win.waitForTimeout(600);
    const stats = await win.evaluate(async () => {
      const imgs = [...document.querySelectorAll(".search-page .song-row .song-cover img")].slice(0, 6);
      const until = Date.now() + 12000;
      while (Date.now() < until) {
        if (imgs.length && imgs.every((im) => im.complete)) break;
        await new Promise((r) => setTimeout(r, 300));
      }
      return imgs.map((im) => ({ src: im.getAttribute("src") || "", ok: im.complete && im.naturalWidth > 0 }));
    });
    log("A2", label, "covers |", JSON.stringify(stats.map((c) => ({ ok: c.ok, src: c.src.slice(0, 32) }))));
    softExpect(stats.length > 0 && stats.every((c) => c.ok), `${label}搜索结果前 6 行封面全部加载成功`);
    expect(stats.every((c) => c.src.startsWith("ft-cover://")), `${label}封面走 ft-cover 缓存协议`);
  }

  /* ---- B. 免费听：歌单详情只留免费曲，播放不弹会员提示 ---- */
  await win.click('.side-item:has-text("免费听")');
  await win.waitForSelector(".free-listen .free-search", { timeout: 8000 });
  await win.waitForFunction(
    () => document.querySelectorAll(".free-listen .media-card.is-sheet").length > 0 || document.querySelector(".free-listen .free-state-inline"),
    null,
    { timeout: 45000 }
  );
  await win.waitForTimeout(500);
  const freeHotCovers = await win.evaluate(async () => {
    const imgs = [...document.querySelectorAll(".free-listen .song-row .song-cover img")].slice(0, 5);
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      if (imgs.length && imgs.every((im) => im.complete)) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    return imgs.map((im) => im.complete && im.naturalWidth > 0);
  });
  log("B free-hot covers |", JSON.stringify(freeHotCovers));
  softExpect(freeHotCovers.length > 0 && freeHotCovers.every(Boolean), "免费热门歌曲封面加载成功");

  const sheetCount = await win.locator(".free-listen .media-card.is-sheet").count();
  expect(sheetCount > 0, "免费精选有歌单卡片");
  if (sheetCount > 0) {
    await win.locator(".free-listen .media-card.is-sheet").first().click();
    await win.waitForSelector(".detail-page", { timeout: 8000 });
    await win.waitForFunction(
      () => {
        const d = document.querySelector(".detail-page");
        if (!d) return false;
        if (d.querySelectorAll(".song-row").length > 0) return true;
        const state = d.querySelector(".search-state")?.textContent || "";
        return Boolean(state && !/正在加载|加载中/.test(state));
      },
      null,
      { timeout: 45000 }
    );
    await win.waitForTimeout(700);
    const detail = await win.evaluate(() => ({
      title: (document.querySelector(".detail-title")?.textContent || "").trim(),
      rows: document.querySelectorAll(".detail-page .song-row").length,
      count: (document.querySelector(".detail-count")?.textContent || "").trim(),
      empty: (document.querySelector(".detail-page .search-state")?.textContent || "").trim(),
    }));
    log("B playlist detail |", JSON.stringify(detail));
    expect(detail.count.includes("免费曲"), "歌单详情标注仅展示免费曲");
    expect(detail.rows > 0, "免费精选歌单打开后有可播曲目");

    const covers = await win.evaluate(async () => {
      const imgs = [...document.querySelectorAll(".detail-page .song-row .song-cover img")].slice(0, 5);
      const until = Date.now() + 10000;
      while (Date.now() < until) {
        if (imgs.length && imgs.every((im) => im.complete)) break;
        await new Promise((r) => setTimeout(r, 300));
      }
      return { n: imgs.length, ok: imgs.every((im) => im.complete && im.naturalWidth > 0) };
    });
    log("B detail covers |", JSON.stringify(covers));
    softExpect(covers.n > 0 && covers.ok, "免费听歌单详情封面加载成功");

    // 逐首点播歌单里的免费曲：每首都必须真正切到该曲并进入播放，不弹会员/登录/播放失败提示
    const rowTitles = (await win.locator(".detail-page .song-row .song-title").allInnerTexts()).map(clean);
    log("B free rows |", rowTitles.join(" / "));
    let authToast = false;
    let playedOk = 0;
    for (let i = 0; i < rowTitles.length; i += 1) {
      const want = rowTitles[i];
      await win.locator(".detail-page .song-row").nth(i).click();
      const until = Date.now() + 15000;
      let ok = false;
      while (Date.now() < until) {
        const toasts = await win.locator(".toast").allInnerTexts();
        if (toasts.some((t) => /会员|登录|播放失败|换源/.test(t))) {
          authToast = true;
          log("B toast |", want, "->", toasts.join(" / "));
          break;
        }
        const titleNow = clean(await win.locator(".player-title").innerText());
        const label = await win.locator(".play-btn").first().getAttribute("aria-label");
        if (titleNow === want && label === "暂停") {
          ok = true;
          break;
        }
        await win.waitForTimeout(350);
      }
      if (authToast) break;
      log("B play", i, "|", want, "| ok:", ok);
      if (ok) playedOk += 1;
      await win.waitForTimeout(500);
    }
    expect(!authToast && playedOk === rowTitles.length && rowTitles.length > 0, `歌单内 ${rowTitles.length} 首免费曲逐首点播均成功且无会员提示`);
    await win.screenshot({ path: path.join(shots, "v045-free-playlist.png") });
    await win.click(".detail-back");
    await win.waitForTimeout(400);
  }

  // 免费听搜索：结果全部免费
  await win.fill(".free-search-input", "晴天");
  await win.press(".free-search-input", "Enter");
  await win.waitForFunction(
    () => document.querySelectorAll(".free-results .song-row").length > 0 || document.querySelector(".free-results .free-state"),
    null,
    { timeout: 45000 }
  );
  await win.waitForTimeout(500);
  const resultRows = await win.locator(".free-results .song-row").count();
  log("B search rows |", resultRows, "| note:", clean(await win.locator(".free-results .free-note").textContent().catch(() => "")));
  expect(resultRows > 0, "免费听搜索有免费结果");
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  if (!exited) await app.close().catch(() => {});
}
if (failures.length) {
  log("FAILED:", failures.join(" ; "));
  process.exitCode = 1;
} else {
  log("DONE");
}

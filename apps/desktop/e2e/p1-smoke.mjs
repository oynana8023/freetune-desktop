import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[p1]", ...a);

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
try {
  const win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 400)));

  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  // 搜索并播放一首免费曲
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 10000 });
  await win.selectOption(".search-source", "ne-source");
  await win.waitForTimeout(400);
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForSelector(".search-bar", { timeout: 10000 });
  await win.waitForFunction(() => document.querySelectorAll(".song-row").length > 0, null, { timeout: 45000 });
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
      if (label === "暂停" && !toastText.length) { played = true; break; }
      if (toastText.length) { log(`row ${i + 1} ->`, toastText.join(" | ")); await win.waitForTimeout(3400); break; }
      await win.waitForTimeout(400);
    }
  }
  log("played:", played, "| row:", playedRow);
  if (!played) throw new Error("没有找到可播放的免费曲");

  // 收藏
  const favBtn = win.locator(".player-side .icon-fav");
  log("fav before:", await favBtn.getAttribute("aria-pressed"));
  if ((await favBtn.getAttribute("aria-pressed")) === "false") {
    await favBtn.click();
    await win.waitForTimeout(300);
  }
  log("fav after:", await favBtn.getAttribute("aria-pressed"));
  await win.screenshot({ path: path.join(shots, "10-fav.png") });

  // 播放舞台
  await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
  await win.waitForSelector(".stage", { timeout: 5000 });
  await win.waitForTimeout(1200);
  log("stage title:", await win.textContent(".stage-title"));
  log("stage source:", await win.textContent(".stage-source").catch(() => ""));
  log("stage current line:", (await win.locator(".stage-line.is-current").textContent().catch(() => "(none)"))?.trim());
  log("stage lines:", await win.locator(".stage-line").count());
  // 视差：鼠标移入封面
  const cover = await win.locator(".stage-cover").boundingBox();
  if (cover) await win.mouse.move(cover.x + cover.width * 0.8, cover.y + cover.height * 0.25);
  await win.waitForTimeout(450);
  const coverStyle = await win.locator(".stage-cover").evaluate((el) => el.getAttribute("style") || "");
  log("cover parallax style:", coverStyle.replace(/\s+/g, " ").slice(0, 80));
  await win.screenshot({ path: path.join(shots, "11-stage.png") });

  // 舞台内队列抽屉
  await win.click('.stage .icon-btn[aria-label="播放队列"]');
  await win.waitForSelector(".drawer-queue.is-open", { timeout: 3000 });
  const qCount = await win.locator(".queue-item").count();
  const qCurrent = await win.locator(".queue-item.is-current").textContent();
  log("queue items:", qCount, "| current:", qCurrent.replace(/\n+/g, " ").slice(0, 40));
  await win.screenshot({ path: path.join(shots, "12-queue.png") });
  // 跳到队列第 3 首
  const beforeTitle = await win.textContent(".stage-title");
  if (qCount >= 3) {
    await win.locator(".queue-item").nth(2).click();
    await win.waitForTimeout(2500);
    log("jump 3rd: before =", beforeTitle, "| after =", await win.textContent(".stage-title"));
  }
  await win.click('.drawer-queue .icon-btn[aria-label="关闭播放队列"]');
  await win.waitForSelector(".drawer-queue.is-open", { state: "detached", timeout: 2000 }).catch(() => {});

  // 循环 / 随机按钮
  const repeatBtn = win.locator('.stage .icon-btn[aria-label^="循环"]');
  log("repeat before:", await repeatBtn.getAttribute("aria-label"));
  await repeatBtn.click();
  log("repeat after:", await repeatBtn.getAttribute("aria-label"));
  await win.click('.stage .icon-btn[aria-label="随机播放"]');
  log("shuffle pressed:", await win.locator('.stage .icon-btn[aria-label="随机播放"]').getAttribute("aria-pressed"));
  await win.click('.stage .icon-btn[aria-label="随机播放"]');

  // 沉浸歌词
  await win.click('.stage .stage-imm-btn[aria-label="沉浸歌词"]');
  await win.waitForSelector(".stage.is-immersive", { timeout: 3000 });
  await win.waitForTimeout(1200);
  log("immersive current:", (await win.locator(".stage.is-immersive .stage-line.is-current").textContent().catch(() => "(none)"))?.trim());
  await win.screenshot({ path: path.join(shots, "13-immersive.png") });
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
  log("after esc #1 -> stage open:", await win.locator(".stage").count(), "| immersive:", await win.locator(".stage.is-immersive").count());
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
  log("after esc #2 -> stage open:", await win.locator(".stage").count());

  // 音乐库
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 5000 });
  await win.waitForTimeout(500);
  log("fav tab:", (await win.locator(".lib-tab").first().innerText()).replace(/\n+/g, " "));
  log("fav rows:", await win.locator(".song-row").count(), "| first:", (await win.locator(".song-row").first().innerText().catch(() => "")).replace(/\n+/g, " ").slice(0, 50));
  await win.screenshot({ path: path.join(shots, "14-library-fav.png") });
  await win.click('.lib-tab:has-text("最近播放")');
  await win.waitForTimeout(400);
  log("history tab:", (await win.locator(".lib-tab").nth(1).innerText()).replace(/\n+/g, " "));
  log("history rows:", await win.locator(".song-row").count(), "| first:", (await win.locator(".song-row").first().innerText().catch(() => "")).replace(/\n+/g, " ").slice(0, 50));
  await win.screenshot({ path: path.join(shots, "15-library-history.png") });

  const libFile = path.join(userData, "library.json");
  const lib = JSON.parse(fs.readFileSync(libFile, "utf8"));
  log("library.json -> favorites:", lib.favorites.length, "| history:", lib.history.length, "| fav title:", lib.favorites[0]?.title);

  log("DONE");
} catch (e) {
  log("FAILED:", e?.stack || e);
  try {
    const pages = app.windows();
    if (pages[0]) await pages[0].screenshot({ path: path.join(shots, "99-p1-failure.png") });
  } catch {}
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
}

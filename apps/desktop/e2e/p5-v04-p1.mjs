import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v04-p1]", ...a);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const settingsFile = path.join(userData, "settings.json");
const readSettings = () => JSON.parse(fs.readFileSync(settingsFile, "utf8"));

const failures = [];
const expect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else {
    log("FAIL", msg);
    failures.push(msg);
  }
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

  /* ---- A. 设置页「关闭窗口时」 ---- */
  await win.click('.side-item:has-text("设置")');
  await win.waitForSelector(".settings-seg", { timeout: 8000 });
  const closeSeg = win.locator('.settings-row:has-text("关闭窗口时") .settings-seg');
  const segs = (await closeSeg.locator(".settings-seg-btn").allInnerTexts()).map(clean);
  const activeSeg = clean(await closeSeg.locator(".settings-seg-btn.is-active").innerText());
  log("A close seg:", segs.join(" / "), "| active:", activeSeg);
  expect(segs.join("|") === "每次询问|最小化到托盘|彻底退出", "关闭窗口时提供 3 个选项");
  expect(activeSeg === "每次询问", "默认每次询问");
  await win.click('.settings-row:has-text("关闭窗口时") .settings-seg-btn:has-text("彻底退出")');
  await win.waitForTimeout(500);
  expect(readSettings().closeAction === "quit", "设置页可切换关闭行为并持久化");
  await win.click('.settings-seg-btn:has-text("每次询问")');
  await win.waitForTimeout(500);
  expect(readSettings().closeAction === "ask", "可改回每次询问");

  /* ---- B. 关闭弹框：取消 / 记住最小化 ---- */
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await win.waitForSelector('.modal:has-text("关闭 FreeTune")', { timeout: 6000 });
  log("B dialog opts:", (await win.locator(".close-choice-opt strong").allInnerTexts()).map(clean).join(" / "));
  await win.screenshot({ path: path.join(shots, "v04-close-dialog.png") });
  await win.keyboard.press("Escape");
  await win.waitForSelector('.modal:has-text("关闭 FreeTune")', { state: "detached", timeout: 4000 });
  expect((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())) === true, "Esc 取消后窗口仍在");

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await win.waitForSelector('.modal:has-text("关闭 FreeTune")', { timeout: 6000 });
  await win.check(".close-choice-remember input");
  await win.click('.close-choice-opt:has-text("最小化到托盘")');
  await win.waitForSelector('.modal:has-text("关闭 FreeTune")', { state: "detached", timeout: 4000 });
  await win.waitForTimeout(600);
  const visibleAfterTray = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible());
  log("B tray | visible:", visibleAfterTray, "| closeAction:", readSettings().closeAction, "| exited:", exited);
  expect(visibleAfterTray === false && !exited, "最小化到托盘：窗口隐藏、进程仍在");
  expect(readSettings().closeAction === "tray", "勾选记住后写入 closeAction=tray");

  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w?.show();
    w?.focus();
  });
  await win.waitForTimeout(500);
  // 记住后再次关闭 → 不再弹框，直接隐藏
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await win.waitForTimeout(900);
  const visibleSecond = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible());
  expect(visibleSecond === false && (await win.locator('.modal:has-text("关闭 FreeTune")').count()) === 0, "记住后再次关闭不再弹框，直接最小化");
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w?.show();
    w?.focus();
  });
  await win.waitForTimeout(600);
  // 设置页改回每次询问
  await win.click('.settings-seg-btn:has-text("每次询问")');
  await win.waitForTimeout(500);
  expect(readSettings().closeAction === "ask", "改回每次询问");

  /* ---- C. 音质真按钮 ---- */
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 8000 });
  await win.selectOption(".search-source", "ne-source");
  await win.waitForTimeout(400);
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForFunction(() => document.querySelectorAll(".song-row").length > 0, null, { timeout: 45000 });
  let playing = false;
  for (let i = 0; i < 6 && !playing; i += 1) {
    const row = win.locator(".song-row").nth(i);
    await row.click();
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
  expect(playing, "搜索并播放一首免费曲");
  await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
  await win.waitForSelector(".stage .stage-song-btn", { timeout: 6000 });
  await win.click('.stage-controls button[aria-label="歌曲设置"]');
  await win.waitForSelector(".stage-song-panel .stage-song-seg", { timeout: 4000 });
  const opts = (await win.locator(".stage-song-panel .stage-song-seg-btn").allInnerTexts()).map(clean);
  const checked = clean(await win.locator('.stage-song-panel .stage-song-seg-btn[aria-checked="true"]').innerText());
  log("C quality | opts:", opts.join(" / "), "| checked:", checked);
  await win.screenshot({ path: path.join(shots, "v04-quality-menu.png") });
  expect(opts.join("|") === "标准|较高|无损", "歌曲设置内音质含 标准/较高/无损");
  await win.click('.stage-song-panel .stage-song-seg-btn:has-text("无损")');
  await win.waitForSelector(".toast", { timeout: 10000 });
  const qToast = (await win.locator(".toast").allInnerTexts()).map(clean);
  const lsQ = await win.evaluate(() => localStorage.getItem("ft.quality"));
  const afterQ = clean(await win.textContent(".stage-source"));
  log("C after pick super | source:", afterQ, "| toast:", qToast.join(" | "), "| localStorage:", lsQ, "| playing:", await win.locator(".stage .play-btn").getAttribute("aria-label"));
  expect(lsQ === "super", "音质偏好持久化 ft.quality=super");
  expect(qToast.length > 0, "切换音质有实际档位提示");
  expect(afterQ.includes("·"), "底部来源标识显示 来源 · 实际档位");
  // 恢复默认「较高」
  await win.waitForTimeout(3400);
  if (!(await win.locator(".stage-song-panel").count())) {
    await win.click('.stage-controls button[aria-label="歌曲设置"]');
    await win.waitForSelector(".stage-song-panel", { timeout: 3000 });
  }
  await win.click('.stage-song-panel .stage-song-seg-btn:has-text("较高")');
  await win.waitForTimeout(800);
  expect((await win.evaluate(() => localStorage.getItem("ft.quality"))) === "high", "改回较高并持久化");

  /* ---- D. Esc 关闭舞台 → 彻底退出（不记住，保持每次询问） ---- */
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
  const panelGone = (await win.locator(".stage-song-panel").count()) === 0 && (await win.locator(".stage").count()) === 1;
  log("D panel esc |", panelGone);
  expect(panelGone, "Esc 先关歌曲设置面板，不关播放舞台");
  await win.keyboard.press("Escape");
  await win.waitForTimeout(400);
  const stageGone = (await win.locator(".stage").count()) === 0;
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await win.waitForSelector('.modal:has-text("关闭 FreeTune")', { timeout: 6000 });
  // 点击后进程立即退出，页面关闭导致的 click 中断属预期
  await win.click('.close-choice-opt:has-text("彻底退出")').catch(() => {});
  const deadline = Date.now() + 8000;
  while (!exited && Date.now() < deadline) await new Promise((r) => setTimeout(r, 150));
  log("D quit | stageGone:", stageGone, "| exited:", exited, "| closeAction:", readSettings().closeAction);
  expect(exited, "彻底退出：进程结束");
  expect(readSettings().closeAction === "ask", "未勾选记住时不改设置");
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

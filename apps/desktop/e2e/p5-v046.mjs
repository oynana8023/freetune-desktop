import { createRequire } from "node:module";
import path from "node:path";

import { appRoot, repo, shots } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v046]", ...a);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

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

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let exited = false;
app.process().on("exit", () => {
  exited = true;
});
let win = null;
try {
  win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  /* ---- A. 搜一首可播放且带歌词的歌 ---- */
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 8000 });
  await win.selectOption(".search-source", "ne-source");
  await win.waitForTimeout(400);
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForFunction(() => document.querySelectorAll(".search-page .song-row").length > 0, null, { timeout: 45000 });
  await win.waitForTimeout(500);

  let playing = false;
  for (let i = 0; i < 8 && !playing; i += 1) {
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
  expect(playing, "搜索到可播放的免费曲");

  /* ---- B. 歌词抽屉不再常驻偏移按钮 ---- */
  await win.click('.player-side .icon-btn[aria-label="歌词"]');
  await win.waitForSelector(".drawer.is-open", { timeout: 8000 });
  await win.waitForTimeout(700);
  const drawerOffset = await win.locator(".drawer .drawer-offset, .drawer [aria-label=\"歌词偏移\"]").count();
  log("B drawer offset controls |", drawerOffset);
  expect(drawerOffset === 0, "歌词抽屉不再常驻歌词偏移按钮");
  await win.waitForTimeout(1200);
  const drawerScroll = await win.evaluate(() => ({
    drawerTop: document.querySelector(".drawer.is-open .drawer-body")?.scrollTop ?? -1,
    contentTop: document.querySelector(".content")?.scrollTop ?? -1,
    docTop: document.scrollingElement?.scrollTop ?? -1,
    winY: window.scrollY,
  }));
  log("B drawer scroll |", JSON.stringify(drawerScroll));
  expect(drawerScroll.drawerTop >= 0 && drawerScroll.contentTop === 0 && drawerScroll.docTop === 0 && drawerScroll.winY === 0, "歌词抽屉滚动不影响页面外层");
  await win.click('.drawer.is-open button[aria-label="关闭歌词"]');
  await win.waitForTimeout(400);

  /* ---- C. 播放舞台不再常驻偏移按钮，底部有歌曲设置 ---- */
  await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
  await win.waitForSelector(".stage", { timeout: 8000 });
  await win.waitForFunction(
    () => document.querySelectorAll(".stage-line").length > 0 || Boolean(document.querySelector(".stage-lyric-state")),
    null,
    { timeout: 20000 }
  );
  await win.waitForTimeout(800);
  const stageOffset = await win.locator(".stage .stage-offset, .stage-right [aria-label=\"歌词偏移\"]").count();
  log("C stage offset controls |", stageOffset);
  expect(stageOffset === 0, "播放页不再常驻歌词偏移按钮");
  const linesN = await win.locator(".stage-line").count();
  log("C lyric lines |", linesN);
  expect(linesN > 0, "舞台歌词已加载");
  const scattered = await win.evaluate(() => ({
    lyricSource: document.querySelectorAll(".stage-right .source-switch, .stage-lyric-source").length,
    inlineSource: document.querySelectorAll(".stage-metaline .cap-inline-btn").length,
    railSource: document.querySelectorAll(".rail-head-row .source-switch").length,
    headerTrans: document.querySelectorAll('.stage-head-actions button[aria-label="译文"]').length,
    footerQuality: document.querySelectorAll(".stage-controls .stage-quality:not(.stage-sleep)").length,
  }));
  log("C scattered controls |", JSON.stringify(scattered));
  expect(
    scattered.lyricSource === 0 && scattered.inlineSource === 0 && scattered.railSource === 0 && scattered.headerTrans === 0 && scattered.footerQuality === 0,
    "舞台外部不再散落换源/译文/音质控件"
  );

  const settingsBtn = win.locator('.stage-controls button[aria-label="歌曲设置"]');
  expect((await settingsBtn.count()) === 1 && (await settingsBtn.isVisible()), "底部有歌曲设置按钮");
  await settingsBtn.click();
  await win.waitForSelector(".stage-song-panel", { timeout: 4000 });
  const panelInfo = await win.evaluate(() => {
    const p = document.querySelector(".stage-song-panel");
    const labels = p ? [...p.querySelectorAll(".stage-song-label")].map((el) => (el.textContent || "").trim()) : [];
    return {
      offsetButtons: p ? p.querySelectorAll(".stage-song-offset button").length : 0,
      range: p ? Boolean(p.querySelector('input[type="range"][aria-label="歌词字号"]')) : false,
      swatches: p ? p.querySelectorAll(".lyric-color-swatch").length : 0,
      toggle: p ? Boolean(p.querySelector(".stage-song-toggle .switch")) : false,
      labels,
    };
  });
  log("C panel |", JSON.stringify(panelInfo));
  expect(panelInfo.offsetButtons === 3, "歌曲设置含歌词偏移 -0.5s / 归零 / +0.5s");
  expect(panelInfo.range, "歌曲设置含歌词字号滑杆");
  expect(panelInfo.swatches >= 2, "歌曲设置含歌词颜色选项");
  expect(panelInfo.labels.includes("歌曲源") && panelInfo.labels.includes("音质"), "歌曲设置含歌曲源与音质");
  const sourceBlock = win.locator('.stage-song-panel .stage-song-block:has(.stage-song-label:text-is("歌曲源"))');
  expect((await sourceBlock.count()) === 1 && (await sourceBlock.locator('button:has-text("换源")').count()) === 1, "歌曲设置内提供换源按钮");

  /* 偏移调节 + 归零 + 本地持久化 */
  await win.click('.stage-song-panel button[aria-label="歌词延后 0.5 秒"]');
  await win.waitForTimeout(300);
  const offsetVal = win.locator(".stage-song-panel .stage-song-block:has(.stage-song-offset) .stage-song-val");
  const offsetAfter = clean(await offsetVal.innerText());
  const storedOffset = await win.evaluate(() => localStorage.getItem("ft.lyricOffset"));
  log("C offset +0.5 |", offsetAfter, "| stored:", storedOffset);
  expect(offsetAfter === "+0.5s" && storedOffset === "0.5", "歌词偏移 +0.5s 生效并记录");

  await win.click('.stage-song-panel button[title="点击归零"]');
  await win.waitForTimeout(300);
  const offsetReset = clean(await offsetVal.innerText());
  const storedReset = await win.evaluate(() => localStorage.getItem("ft.lyricOffset"));
  log("C offset reset |", offsetReset, "| stored:", storedReset);
  expect(offsetReset === "0.0s" && storedReset === "0", "歌词偏移可归零");

  /* 字号即时生效并持久化 */
  const sizeSlider = win.locator('.stage-song-panel input[type="range"][aria-label="歌词字号"]');
  await setInput(sizeSlider, 36);
  await win.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--lyric-size").trim() === "36px",
    null,
    { timeout: 5000 }
  );
  await win.waitForTimeout(300);
  const sizeNow = await win.evaluate(() => {
    const cur = document.querySelector(".stage-line.is-current");
    const rows = [...document.querySelectorAll(".stage-song-panel .stage-song-row")];
    const sizeRow = rows.find((r) => (r.querySelector(".stage-song-label")?.textContent || "").trim() === "歌词字号");
    return {
      varSize: document.documentElement.style.getPropertyValue("--lyric-size").trim(),
      lineSize: cur ? getComputedStyle(cur).fontSize : "",
      label: sizeRow?.querySelector(".stage-song-val")?.textContent || "",
    };
  });
  log("C size 36 |", JSON.stringify(sizeNow));
  expect(sizeNow.varSize === "36px" && Math.abs(parseFloat(sizeNow.lineSize) - (36 * 6) / 7) < 0.6, "歌词字号 36px 即时作用于舞台歌词");

  /* 颜色即时生效并持久化 */
  await win.click('.stage-song-panel .lyric-color-swatch[aria-label="歌词颜色：靛蓝"]');
  await win.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--lyric-color").trim().toLowerCase() === "#3d5a80",
    null,
    { timeout: 5000 }
  );
  await win.waitForTimeout(300);
  const colorNow = await win.evaluate(() => {
    const lines = [...document.querySelectorAll(".stage-line")];
    const cur = lines.find((el) => el.classList.contains("is-current"));
    const other = lines.find((el) => !el.classList.contains("is-current"));
    const curText = cur?.querySelector(".stage-line-text");
    return {
      varColor: document.documentElement.style.getPropertyValue("--lyric-color").trim().toLowerCase(),
      otherColor: other ? getComputedStyle(other).color : "",
      curBg: curText ? getComputedStyle(curText).backgroundImage : "",
      curColor: cur ? getComputedStyle(cur).color : "",
    };
  });
  log("C color |", JSON.stringify(colorNow));
  expect(colorNow.varColor === "#3d5a80", "歌词颜色写入 --lyric-color");
  expect(colorNow.otherColor === "rgb(61, 90, 128)", "舞台其余歌词即时变为所选颜色");
  expect(colorNow.curBg.includes("rgb(61, 90, 128)"), "当前歌词卡拉OK已着色为所选颜色");

  const saved = await win.evaluate(async () => {
    const r = await window.freetune.settings.get();
    return r.ok ? r.data.appearance : null;
  });
  log("C saved appearance |", JSON.stringify(saved));
  expect(saved && saved.lyricSize === 36 && saved.lyricColor === "#3d5a80", "字号/颜色已持久化到设置");

  /* 译文开关（有译文时） */
  if (panelInfo.toggle) {
    const sw = win.locator(".stage-song-panel .stage-song-toggle .switch");
    const before = await sw.getAttribute("aria-checked");
    await sw.click();
    await win.waitForTimeout(250);
    const after = await sw.getAttribute("aria-checked");
    log("C trans toggle |", before, "->", after);
    expect(before !== after, "歌曲设置内译文开关可切换");
    await sw.click();
    await win.waitForTimeout(250);
  } else {
    log("C trans toggle | 当前歌词无译文，跳过");
  }

  await win.screenshot({ path: path.join(shots, "v046-song-settings.png") });

  /* 歌词滚动只发生在歌词容器内，不带动舞台/页面外层滚动 */
  const readScroll = () =>
    win.evaluate(() => {
      const stage = document.querySelector(".stage");
      const lyrics = document.querySelector(".stage-lyrics");
      const content = document.querySelector(".content");
      return {
        stageTop: stage?.scrollTop ?? -1,
        stageRectTop: stage ? Math.round(stage.getBoundingClientRect().top) : -999,
        titlebarH: Math.round(document.querySelector(".titlebar")?.getBoundingClientRect().height ?? -1),
        lyricsTop: lyrics?.scrollTop ?? -1,
        contentTop: content?.scrollTop ?? -1,
        docTop: document.scrollingElement?.scrollTop ?? -1,
        bodyTop: document.body.scrollTop,
        winY: window.scrollY,
      };
    });
  let scrollGuard = await readScroll();
  const scrollDeadline = Date.now() + 45000;
  while (Date.now() < scrollDeadline && !(scrollGuard.lyricsTop > 0)) {
    await win.waitForTimeout(500);
    scrollGuard = await readScroll();
  }
  log("C scroll guard |", JSON.stringify(scrollGuard));
  expect(scrollGuard.lyricsTop > 0, "歌词容器随播放滚动");
  expect(
    scrollGuard.stageTop === 0 &&
      scrollGuard.titlebarH > 0 &&
      scrollGuard.stageRectTop === scrollGuard.titlebarH &&
      scrollGuard.contentTop === 0 &&
      scrollGuard.docTop === 0 &&
      scrollGuard.bodyTop === 0 &&
      scrollGuard.winY === 0,
    "歌词滚动不会带动舞台或页面向下偏移"
  );

  /* Esc 只关面板不关舞台 */
  await win.keyboard.press("Escape");
  await win.waitForTimeout(350);
  const escState = await win.evaluate(() => ({
    panel: document.querySelectorAll(".stage-song-panel").length,
    stage: document.querySelectorAll(".stage").length,
  }));
  log("C Esc |", JSON.stringify(escState));
  expect(escState.panel === 0 && escState.stage === 1, "Esc 先关歌曲设置面板，不关播放舞台");

  /* 点外部也关面板 */
  await settingsBtn.click();
  await win.waitForSelector(".stage-song-panel", { timeout: 3000 });
  await win.click(".stage-title");
  await win.waitForTimeout(250);
  expect((await win.locator(".stage-song-panel").count()) === 0 && (await win.locator(".stage").count()) === 1, "点击外部关闭歌曲设置面板");

  /* ---- D. 收起舞台后，底部迷你播放栏也有歌曲设置 ---- */
  await win.click('.stage button[aria-label="收起播放舞台"]');
  await win.waitForFunction(() => !document.querySelector(".stage"), null, { timeout: 5000 });
  const miniBtn = win.locator('.player-side button[aria-label="歌曲设置"]');
  expect((await miniBtn.count()) === 1 && (await miniBtn.isVisible()), "底部播放栏有歌曲设置按钮");
  await miniBtn.click();
  await win.waitForSelector(".player-side .stage-song-panel", { timeout: 3000 });
  const miniPanel = await win.evaluate(() => {
    const p = document.querySelector(".player-side .stage-song-panel");
    return {
      offset: p ? p.querySelectorAll(".stage-song-offset button").length : 0,
      range: p ? Boolean(p.querySelector('input[type="range"]')) : false,
      swatches: p ? p.querySelectorAll(".lyric-color-swatch").length : 0,
    };
  });
  log("D mini panel |", JSON.stringify(miniPanel));
  expect(miniPanel.offset === 3 && miniPanel.range && miniPanel.swatches >= 2, "底部歌曲设置同样含偏移/字号/颜色");
  await win.screenshot({ path: path.join(shots, "v046-song-settings-mini.png") });

  // 恢复默认：字号 28、颜色跟随主题
  await setInput(win.locator('.player-side .stage-song-panel input[type="range"][aria-label="歌词字号"]'), 28);
  await win.click('.player-side .lyric-color-swatch[aria-label="歌词颜色：跟随主题"]');
  await win.waitForFunction(
    () =>
      document.documentElement.style.getPropertyValue("--lyric-size").trim() === "28px" &&
      !document.documentElement.style.getPropertyValue("--lyric-color").trim(),
    null,
    { timeout: 5000 }
  );
  await win.waitForFunction(
    () => {
      const cur = document.querySelector(".lyric-line.is-current, .stage-line.is-current");
      return Boolean(cur) && getComputedStyle(cur).color !== "rgb(61, 90, 128)";
    },
    null,
    { timeout: 5000 }
  );
  const restored = await win.evaluate(async () => {
    const r = await window.freetune.settings.get();
    const cur = document.querySelector(".lyric-line.is-current, .stage-line.is-current");
    return {
      appearance: r.ok ? r.data.appearance : null,
      varColor: document.documentElement.style.getPropertyValue("--lyric-color").trim(),
      lyricColor: cur ? getComputedStyle(cur).color : "",
    };
  });
  log("D restored |", JSON.stringify(restored));
  expect(restored.appearance && restored.appearance.lyricSize === 28 && restored.appearance.lyricColor === null, "恢复默认字号与跟随主题颜色");
  expect(restored.varColor === "" && restored.lyricColor !== "rgb(61, 90, 128)", "跟随主题后歌词颜色回到主题色");
  await win.keyboard.press("Escape");
  await win.waitForTimeout(250);
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  try {
    if (win) {
      await win.evaluate(async () => {
        localStorage.setItem("ft.lyricOffset", "0");
        const r = await window.freetune.settings.get();
        if (r.ok) {
          await window.freetune.settings.set({
            appearance: { ...r.data.appearance, lyricSize: 28, lyricColor: null },
          });
        }
      });
    }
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

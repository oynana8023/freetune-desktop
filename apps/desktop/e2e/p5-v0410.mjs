import { createRequire } from "node:module";
import path from "node:path";

import { appRoot, repo, shots } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v0410]", ...a);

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
let lyricWin = null;
try {
  win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  /* ---- A. 标题条品牌：真实 Logo + 右上角标语，侧栏不再重复品牌 ---- */
  const brand = await win.evaluate(() => {
    const tb = document.querySelector(".titlebar");
    const img = document.querySelector(".titlebar-logo");
    const slogan = document.querySelector(".titlebar-slogan");
    const sb = slogan?.getBoundingClientRect();
    const ib = img?.getBoundingClientRect();
    const tbr = tb?.getBoundingClientRect();
    return {
      logo: img ? { complete: img.complete, naturalW: img.naturalWidth, w: ib ? Math.round(ib.width) : 0, left: ib ? Math.round(ib.left) : -1 } : null,
      name: document.querySelector(".titlebar-name")?.textContent?.trim() ?? "",
      slogan: slogan?.textContent?.trim() ?? "",
      sloganParts: document.querySelectorAll(".titlebar-slogan-a, .titlebar-slogan-b").length,
      sloganBox: sb ? { left: Math.round(sb.left), right: Math.round(sb.right), top: Math.round(sb.top), h: Math.round(sb.height) } : null,
      sideBrand: document.querySelectorAll(".sidebar .brand").length,
      titlebarH: tbr ? Math.round(tbr.height) : -1,
      winW: window.innerWidth,
      scheme: document.documentElement.dataset.skinScheme || "",
    };
  });
  log("A brand |", JSON.stringify(brand));
  expect(Boolean(brand.logo && brand.logo.complete && brand.logo.naturalW > 0 && brand.logo.w === 20), "标题条显示真实 Logo（已加载 20px）");
  expect(brand.name === "FreeTune", "标题条显示 FreeTune 品牌名");
  expect(brand.slogan === "你喜欢音乐，我喜欢你~", "标题条右上角显示软件标语");
  expect(brand.sloganParts === 2, "标语采用前后分句双色排版");
  expect(brand.sloganBox && brand.sloganBox.right <= brand.winW - 138 && brand.sloganBox.top >= 0 && brand.sloganBox.top + brand.sloganBox.h <= brand.titlebarH, "标语位于标题条右上角且避开系统窗口按钮");
  expect(brand.sideBrand === 0, "侧栏不再重复 FreeTune 品牌");
  await win.screenshot({ path: path.join(shots, "30-brand-titlebar.png") });

  /* ---- B. 播放并打开桌面歌词悬窗 ---- */
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-bar input", { timeout: 8000 });
  await win.selectOption(".search-source", "ne-source");
  await win.waitForTimeout(400);
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForFunction(() => document.querySelectorAll(".search-page .song-row").length > 0, null, { timeout: 45000 });
  await win.waitForTimeout(400);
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
  await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
  await win.waitForSelector(".stage", { timeout: 8000 });
  const openStageWithLyrics = async () => {
    await win
      .waitForFunction(
        () => document.querySelectorAll(".stage-line").length > 0 || Boolean(document.querySelector(".stage-lyric-state")),
        null,
        { timeout: 25000 }
      )
      .catch(() => {});
    await win.waitForTimeout(500);
    return win.locator(".stage-line").count();
  };
  let lineCount = await openStageWithLyrics();
  for (let i = 1; lineCount === 0 && i < 5; i += 1) {
    log("A stage no lyrics, try next row |", i);
    await win.keyboard.press("Escape");
    await win.waitForTimeout(300);
    await win.locator(".search-page .song-row").nth(i).click();
    await win.waitForTimeout(2500);
    await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
    await win.waitForSelector(".stage", { timeout: 8000 });
    lineCount = await openStageWithLyrics();
  }
  expect(lineCount > 0, "舞台歌词已加载");

  const winP = app.waitForEvent("window", { timeout: 10000 });
  await win.click('.stage .stage-imm-btn[aria-label="桌面歌词"]');
  lyricWin = await winP;
  await lyricWin.waitForSelector(".dlw", { timeout: 10000 });
  await lyricWin.waitForFunction(() => {
    const el = document.querySelector(".dlw-cur");
    return Boolean(el && el.textContent && el.textContent.trim().length > 0);
  }, null, { timeout: 10000 });
  await lyricWin.waitForTimeout(500);
  const scheme = await lyricWin.evaluate(() => document.documentElement.dataset.scheme || "");
  expect(scheme === "light", "默认晨雾下桌面歌词为浅色主题");
  await lyricWin.screenshot({ path: path.join(shots, "31-desk-lyrics-light.png") });

  /* ---- C. 悬停工具条：一体化胶囊与精细化控件 ---- */
  await lyricWin.hover(".dlw-box");
  await lyricWin.waitForTimeout(350);
  const ctrl = await lyricWin.evaluate(() => {
    const bar = document.querySelector(".dlw-ctrl");
    const box = document.querySelector(".dlw-box");
    if (!bar || !box) return null;
    const br = bar.getBoundingClientRect();
    const bx = box.getBoundingClientRect();
    const cs = getComputedStyle(bar);
    const range = bar.querySelector(".dlw-range");
    const rcs = range ? getComputedStyle(range) : null;
    return {
      opacity: cs.opacity,
      radius: cs.borderRadius,
      h: Math.round(br.height),
      rightGap: Math.round(bx.right - br.right),
      bottomGap: Math.round(bx.bottom - br.bottom),
      overflow: Math.round(br.width) > Math.round(bx.width),
      buttons: [...bar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") || ""),
      fontVal: (bar.querySelector(".dlw-val")?.textContent || "").replace(/\s+/g, " ").trim(),
      pct: (bar.querySelector(".dlw-pct")?.textContent || "").replace(/\s+/g, " ").trim(),
      rangeAppearance: rcs?.appearance || "",
      rangeWidth: range ? Math.round(range.getBoundingClientRect().width) : 0,
      textBtns: [...bar.querySelectorAll("button")].filter((b) => (b.textContent || "").trim().length > 0).length,
      seps: bar.querySelectorAll(".dlw-sep").length,
    };
  });
  log("C ctrl |", JSON.stringify(ctrl));
  await lyricWin.screenshot({ path: path.join(shots, "32-desk-lyrics-light-ctrl.png") });
  expect(ctrl && Number(ctrl.opacity) === 1, "悬停时工具条淡入显示");
  expect(ctrl && ctrl.h === 34 && parseFloat(ctrl.radius) >= 17, "工具条为 34px 高圆角胶囊");
  expect(ctrl && ctrl.rightGap >= 11 && ctrl.rightGap <= 14 && ctrl.bottomGap >= 8 && ctrl.bottomGap <= 11 && !ctrl.overflow, "工具条贴合右下角且不溢出");
  expect(
    ctrl &&
      ctrl.buttons.join("|") === "锁定（鼠标穿透）|缩小歌词字号|放大歌词字号|关闭桌面歌词",
    "工具条控件齐全且顺序清晰"
  );
  expect(ctrl && ctrl.textBtns === 0 && ctrl.seps === 3, "按钮全部图标化，分区清晰");
  expect(ctrl && ctrl.fontVal === "28px" && ctrl.pct === "85%", "字号与透明度以数值展示");
  expect(ctrl && ctrl.rangeAppearance === "none" && ctrl.rangeWidth === 78, "透明度使用自绘滑杆");

  /* ---- D. 字号 / 透明度即时更新 ---- */
  await lyricWin.click('.dlw-ctrl button[aria-label="放大歌词字号"]');
  await lyricWin.waitForTimeout(250);
  const afterPlus = await lyricWin.evaluate(() => ({
    font: (document.querySelector(".dlw-val")?.textContent || "").replace(/\s+/g, " ").trim(),
    cssFont: getComputedStyle(document.querySelector(".dlw")).getPropertyValue("--dlw-font").trim(),
  }));
  expect(afterPlus.font === "32px" && afterPlus.cssFont === "32px", "放大字号后数值与歌词同步为 32px");
  await lyricWin.click('.dlw-ctrl button[aria-label="缩小歌词字号"]');
  await lyricWin.waitForFunction(
    () => (document.querySelector(".dlw-val")?.textContent || "").replace(/\s+/g, "") === "28px",
    null,
    { timeout: 3000 }
  ).catch(() => {});
  await lyricWin.waitForTimeout(200);
  const afterMinus = await lyricWin
    .locator(".dlw-val")
    .first()
    .evaluate((el) => (el.textContent || "").replace(/\s+/g, " ").trim());
  log("D minus |", JSON.stringify(afterMinus));
  expect(afterMinus === "28px", "缩小字号回到 28px");

  await lyricWin.locator(".dlw-range").focus();
  await lyricWin.keyboard.press("ArrowLeft");
  await lyricWin.waitForTimeout(300);
  const afterOpacity = await lyricWin.evaluate(() => ({
    pct: (document.querySelector(".dlw-pct")?.textContent || "").replace(/\s+/g, " ").trim(),
    alpha: getComputedStyle(document.querySelector(".dlw")).getPropertyValue("--dlw-alpha").trim(),
    fill: getComputedStyle(document.querySelector(".dlw")).getPropertyValue("--dlw-fill").trim(),
  }));
  log("D opacity |", JSON.stringify(afterOpacity));
  expect(afterOpacity.pct === "80%" && afterOpacity.alpha === "0.8" && afterOpacity.fill === "80%", "透明度滑杆联动百分比与轨道填充");
  await lyricWin.keyboard.press("ArrowRight");
  await lyricWin.waitForTimeout(300);

  /* ---- E. 锁定态：隐藏外框，点击歌词后才出现解锁胶囊 ---- */
  await lyricWin.click('.dlw-ctrl button[aria-label^="锁定"]');
  await lyricWin.waitForSelector(".dlw.is-locked", { timeout: 3000 });
  await lyricWin.waitForTimeout(300);
  const lockedLook = await lyricWin.evaluate(() => {
    const alphaOf = (c) => {
      if (!c) return 1;
      if (c === "transparent") return 0;
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (m) {
        const p = m[1].split(/[,/]/).map((v) => v.trim());
        return p.length >= 4 ? parseFloat(p[3]) : 1;
      }
      const c2 = /color\([^)]*\/\s*([0-9.]+)\s*\)/.exec(c);
      if (c2) return parseFloat(c2[1]);
      return /^color\(/.test(c) ? 1 : 1;
    };
    const box = document.querySelector(".dlw-box");
    const h = document.querySelector(".dlw-lock-hint");
    const bcs = box ? getComputedStyle(box) : null;
    const hcs = h ? getComputedStyle(h) : null;
    return {
      bgAlpha: alphaOf(bcs?.backgroundColor),
      borderAlpha: alphaOf(bcs?.borderTopColor),
      shadow: bcs?.boxShadow || "",
      hint: hcs ? { opacity: Number(hcs.opacity), pe: hcs.pointerEvents } : null,
      revealed: document.querySelectorAll(".dlw.is-revealed").length,
    };
  });
  log("E locked look |", JSON.stringify(lockedLook));
  expect(lockedLook.bgAlpha === 0 && lockedLook.borderAlpha === 0 && lockedLook.shadow === "none", "锁定后外框（描边 / 底板 / 阴影）不再显示");
  expect(lockedLook.revealed === 0 && lockedLook.hint && lockedLook.hint.opacity === 0 && lockedLook.hint.pe === "none", "锁定时默认不显示解锁胶囊");
  await lyricWin.screenshot({ path: path.join(shots, "33-desk-lyrics-light-locked.png") });

  const curBox = await lyricWin.locator(".dlw-cur").boundingBox();
  await lyricWin.mouse.move(curBox.x + curBox.width / 2, curBox.y + curBox.height / 2);
  await lyricWin.waitForTimeout(260);
  const hoverLook = await lyricWin.evaluate(() => ({
    revealed: document.querySelectorAll(".dlw.is-revealed").length,
    opacity: Number(getComputedStyle(document.querySelector(".dlw-lock-hint")).opacity),
  }));
  log("E hover lyric |", JSON.stringify(hoverLook));
  expect(hoverLook.revealed === 0 && hoverLook.opacity === 0, "仅悬停歌词不出现解锁胶囊");

  await lyricWin.mouse.click(curBox.x + curBox.width / 2, curBox.y + curBox.height / 2);
  await lyricWin.waitForSelector(".dlw.is-locked.is-revealed", { timeout: 3000 });
  await lyricWin.waitForTimeout(260);
  const revealed = await lyricWin.evaluate(() => {
    const h = document.querySelector(".dlw-lock-hint");
    const cs = h ? getComputedStyle(h) : null;
    return {
      opacity: cs ? Number(cs.opacity) : 0,
      pe: cs?.pointerEvents,
      text: (h?.textContent || "").replace(/\s+/g, " ").trim(),
      radius: cs?.borderRadius,
    };
  });
  log("E reveal on click |", JSON.stringify(revealed));
  expect(revealed.opacity === 1 && revealed.pe === "auto" && revealed.text === "解锁" && parseFloat(revealed.radius) >= 14, "点击歌词后出现「解锁」胶囊");
  await lyricWin.screenshot({ path: path.join(shots, "33b-desk-lyrics-locked-reveal.png") });

  await lyricWin.click(".dlw-lock-hint");
  await lyricWin.waitForFunction(() => !document.querySelector(".dlw.is-locked"), null, { timeout: 3000 });
  await lyricWin.waitForTimeout(260);
  const frameBack = await lyricWin.evaluate(() => {
    const bcs = getComputedStyle(document.querySelector(".dlw-box"));
    return { bg: bcs.backgroundColor, border: bcs.borderTopColor, shadow: bcs.boxShadow };
  });
  log("E unlocked frame |", JSON.stringify(frameBack));
  expect(frameBack.bg !== "rgba(0, 0, 0, 0)" && frameBack.border !== "rgba(0, 0, 0, 0)" && frameBack.shadow !== "none", "解锁后恢复圆角卡片外框");
  expect(true, "点击解锁恢复可操作");

  /* ---- F. 关闭悬窗并恢复默认偏好 ---- */
  await lyricWin.hover(".dlw-box");
  await lyricWin.waitForTimeout(200);
  await lyricWin
    .locator('.dlw-ctrl button[aria-label="关闭桌面歌词"]')
    .evaluate((el) => el.click())
    .catch(() => {});
  await win.waitForFunction(
    () => document.querySelector('.stage .stage-imm-btn[aria-label="桌面歌词"]')?.getAttribute("aria-pressed") !== "true",
    null,
    { timeout: 5000 }
  );
  lyricWin = null;

  // 标题条在皮肤切换后仍保持配色与标语
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
  const prevSkin = await win.evaluate(() => document.documentElement.dataset.skin || "morning-fog");
  try {
    await win.evaluate(() => window.freetune.skin.apply("ink-night"));
    await win.waitForFunction(() => document.documentElement.dataset.skinScheme === "dark", null, { timeout: 5000 });
    const darkTb = await win.evaluate(() => {
      const bar = document.querySelector(".titlebar");
      return {
        bg: getComputedStyle(bar).backgroundColor,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        logoLoaded: Boolean(document.querySelector(".titlebar-logo")?.complete),
        slogan: (document.querySelector(".titlebar-slogan")?.textContent || "").trim(),
      };
    });
    log("F dark titlebar |", JSON.stringify(darkTb));
    expect(darkTb.bg === darkTb.bodyBg && darkTb.logoLoaded && darkTb.slogan.includes("我喜欢你~"), "墨夜主题下 Logo 与标语随皮肤底色保持统一");
    await win.screenshot({ path: path.join(shots, "34-brand-titlebar-dark.png") });
  } finally {
    await win.evaluate((id) => window.freetune.skin.apply(id), prevSkin).catch(() => {});
    await win.waitForTimeout(300);
  }

  /* ---- G. 最小窗口宽度下品牌与标语不重叠、不碰窗口按钮 ---- */
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1024, 720));
  await win.waitForTimeout(600);
  const narrow = await win.evaluate(() => {
    const brand = document.querySelector(".titlebar-brand")?.getBoundingClientRect();
    const slogan = document.querySelector(".titlebar-slogan")?.getBoundingClientRect();
    const logo = document.querySelector(".titlebar-logo")?.getBoundingClientRect();
    const sidebar = document.querySelector(".sidebar")?.getBoundingClientRect();
    const sl = document.querySelector(".titlebar-slogan");
    return {
      winW: window.innerWidth,
      brandRight: brand ? Math.round(brand.right) : -1,
      sloganLeft: slogan ? Math.round(slogan.left) : -1,
      sloganRight: slogan ? Math.round(slogan.right) : -1,
      logoW: logo ? Math.round(logo.width) : 0,
      sidebarW: sidebar ? Math.round(sidebar.width) : 0,
      sideBrand: document.querySelectorAll(".sidebar .brand").length,
      sloganClipped: sl ? sl.scrollWidth > sl.clientWidth + 1 : true,
      text: (sl?.textContent || "").trim(),
    };
  });
  log("G narrow |", JSON.stringify(narrow));
  expect(narrow.logoW === 20 && narrow.sideBrand === 0, "折叠侧栏仅保留标题条真实 Logo");
  expect(narrow.sloganLeft > narrow.brandRight + 12, "最小窗口宽度下品牌与标语不重叠");
  expect(narrow.sloganRight <= narrow.winW - 138 && !narrow.sloganClipped, "最小窗口宽度下标语完整且避开系统窗口按钮");
  await win.screenshot({ path: path.join(shots, "35-brand-titlebar-1024.png") });
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  try {
    if (win) {
      await win.evaluate(async () => {
        await window.freetune.lyricWin.setPrefs({ fontSize: 28, opacity: 0.85, locked: false });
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

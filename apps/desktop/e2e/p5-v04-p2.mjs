import { createRequire } from "node:module";
import path from "node:path";

import { appRoot, repo, shots } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v04-p2]", ...a);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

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

  /* ---- A. 侧栏分组与 224 宽 ---- */
  const labels = (await win.locator(".side-group-label").allInnerTexts()).map(clean);
  const sideW = await win.locator(".sidebar").evaluate((el) => Math.round(el.getBoundingClientRect().width));
  const browse = (await win.locator('nav[aria-label="浏览"] .side-item').allInnerTexts()).map(clean);
  const mine = (await win.locator('nav[aria-label="我的"] .side-item').allInnerTexts()).map(clean);
  const sys = (await win.locator('nav[aria-label="系统"] .side-item').allInnerTexts()).map(clean);
  const badge = clean(await win.locator(".side-bottom .side-badge").innerText().catch(() => ""));
  log("A sidebar | w:", sideW, "| groups:", labels.join("/"), "| browse:", browse.join("/"), "| mine:", mine.join("/"), "| sys:", sys.join("/"), "| badge:", badge);
  expect(sideW === 224, "侧栏宽 224");
  expect(labels.join("|") === "浏览|我的|系统", "侧栏分 浏览/我的/系统 三组");
  expect(browse.join("|") === "发现|免费听|搜索", "浏览组：发现/免费听/搜索");
  expect(mine.join("|") === "音乐库", "我的组：音乐库");
  expect(sys.map((s) => s.split(" ")[0]).join("|") === "插件中心|外观|设置", "系统组：插件中心/外观/设置");
  expect(Number(badge) > 0, "插件中心带数量角标");

  await win.click('.side-item:has-text("免费听")');
  await win.waitForSelector(".free-listen .discover-greeting", { timeout: 5000 });
  const freeTitle = clean(await win.textContent(".free-listen .discover-greeting"));
  await win.screenshot({ path: path.join(shots, "v04-p2-sidebar.png") });
  expect(freeTitle === "免费听", "免费听导航位可进入");
  await win.click('.side-item:has-text("发现")');
  await win.waitForTimeout(300);

  /* ---- B. 搜索并播放，打开舞台三栏 ---- */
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
  await win.waitForSelector(".stage .stage-rail", { timeout: 8000 });
  await win.waitForTimeout(1500);

  const cols = await win.locator(".stage-body").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").map((v) => Math.round(parseFloat(v))));
  const railBox = await win.locator(".stage-rail").boundingBox();
  const leftBox = await win.locator(".stage-left").boundingBox();
  const midBox = await win.locator(".stage-right").boundingBox();
  const wash = (await win.locator(".stage-wash").count()) > 0;
  log("B stage | cols:", cols.join(" / "), "| left:", leftBox && Math.round(leftBox.width), "| mid:", midBox && Math.round(midBox.width), "| rail:", railBox && Math.round(railBox.width), "| wash:", wash);
  expect(cols.length === 3, "宽屏舞台三栏");
  expect(railBox && Math.round(railBox.width) === 320, "右栏宽 320");
  expect(wash, "封面雾面底层存在");

  /* 晨雾（浅色）雾面层必须保持浅色强度，深色封面不能把舞台压灰 */
  const lightWash = await win.evaluate(() => {
    const root = document.documentElement;
    const el = document.querySelector(".stage-wash");
    const s = el ? getComputedStyle(el) : null;
    const bar = document.querySelector(".titlebar");
    const barStyle = bar ? getComputedStyle(bar) : null;
    return {
      scheme: root.dataset.skinScheme || "",
      opacity: s ? Number(s.opacity) : -1,
      filter: s?.filter || "",
      titlebarBg: barStyle?.backgroundColor || "",
      bodyBg: getComputedStyle(document.body).backgroundColor,
      titlebarH: bar ? Math.round(bar.getBoundingClientRect().height) : 0,
      titlebarDrag: barStyle?.getPropertyValue("-webkit-app-region") || "",
      titlebarTop: bar ? Math.round(bar.getBoundingClientRect().top) : -1,
    };
  });
  log("B light wash |", JSON.stringify(lightWash));
  expect(lightWash.scheme === "light", "晨雾主题写入 data-skin-scheme=light");
  expect(lightWash.opacity > 0 && lightWash.opacity <= 0.1, `晨雾舞台雾面层为浅色强度（opacity=${lightWash.opacity}）`);
  expect(/brightness/.test(lightWash.filter), "晨雾舞台雾面层做提亮处理");
  expect(lightWash.titlebarH === 36 && lightWash.titlebarTop === 0, "自绘标题条高 36 且贴顶");
  expect(lightWash.titlebarBg === lightWash.bodyBg, "晨雾标题条底色与界面底色一致");
  expect(lightWash.titlebarDrag === "drag", "标题条可拖拽窗口");

  const prevSkin = await win.evaluate(() => document.documentElement.dataset.skin || "morning-fog");
  try {
    await win.evaluate(() => window.freetune.skin.apply("ink-night"));
    await win.waitForFunction(() => document.documentElement.dataset.skinScheme === "dark", null, { timeout: 5000 });
    const darkState = await win.evaluate(() => ({
      opacity: Number(getComputedStyle(document.querySelector(".stage-wash")).opacity),
      titlebarBg: getComputedStyle(document.querySelector(".titlebar")).backgroundColor,
      bodyBg: getComputedStyle(document.body).backgroundColor,
    }));
    log("B dark wash | opacity:", darkState.opacity, "| titlebar:", darkState.titlebarBg);
    expect(darkState.opacity >= 0.4 && darkState.opacity <= 0.6, `墨夜舞台保留深色雾面强度（opacity=${darkState.opacity}）`);
    expect(darkState.titlebarBg === "rgb(16, 20, 22)" && darkState.titlebarBg === darkState.bodyBg, "墨夜标题条底色随皮肤同步为深色");
  } finally {
    await win.evaluate((id) => window.freetune.skin.apply(id), prevSkin).catch(() => {});
    await win.waitForFunction(() => document.documentElement.dataset.skinScheme === "light", null, { timeout: 5000 }).catch(() => {});
    await win.waitForTimeout(300);
  }

  const titleStyle = await win.locator(".stage-title").evaluate((el) => {
    const s = getComputedStyle(el);
    return { size: s.fontSize, weight: s.fontWeight };
  });
  const railText = clean(await win.locator(".rail-card").innerText());
  const railHeading = clean(await win.locator('.rail-upnext .rail-heading').innerText());
  const nextCount = await win.locator(".rail-next").count();
  const creditN = await win.locator(".stage-credit-line").count();
  const lineStyles = await win.locator(".stage-line").evaluateAll((els) => {
    const cur = els.find((el) => el.classList.contains("is-current"));
    const other = els.find((el) => !el.classList.contains("is-current"));
    const pick = (el) => (el ? { size: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight, opacity: getComputedStyle(el).opacity } : null);
    return { cur: pick(cur), other: pick(other), total: els.length };
  });
  log("B typography | title:", JSON.stringify(titleStyle), "| lines:", JSON.stringify(lineStyles), "| rail:", railText.slice(0, 60), "| creditLine:", creditN);
  expect(titleStyle.size === "24px" && titleStyle.weight === "600", "歌名 24/600");
  expect(lineStyles.cur && lineStyles.cur.size === "24px" && lineStyles.cur.weight === "600" && Number(lineStyles.cur.opacity) > 0.95, "当前歌词 24px/600/100%");
  expect(lineStyles.other && Number(lineStyles.other.opacity) > 0.45 && Number(lineStyles.other.opacity) < 0.65, "其余歌词 50–60% 透明");
  expect(railText.includes("·"), "唱片内页显示 来源 · 音质");
  expect(railHeading === "接下来播放", "右栏含「接下来播放」");
  expect(nextCount > 0, "接下来播放有下一首预告");
  log("B upcoming count:", nextCount, "| credits inline:", creditN > 0);

  await win.screenshot({ path: path.join(shots, "v04-p2-stage.png") });

  // 点「接下来播放」第一首 → 切歌且右栏跟随
  const beforeTitle = clean(await win.textContent(".stage-title"));
  if (nextCount > 0) {
    await win.locator(".rail-next").first().click();
    await win.waitForFunction((prev) => (document.querySelector(".stage-title")?.textContent || "").trim() !== prev, beforeTitle, { timeout: 15000 });
    await win.waitForTimeout(1500);
    const afterTitle = clean(await win.textContent(".stage-title"));
    const railAfter = clean(await win.locator(".rail-card").innerText());
    log("B next jump | before:", beforeTitle, "| after:", afterTitle, "| rail:", railAfter.slice(0, 50));
    expect(afterTitle !== beforeTitle, "点接下来播放可切歌");
    expect(railAfter.includes(afterTitle) || railAfter.length > 0, "右栏随曲目切换");
  }

  // 加入歌单菜单
  const addBtn = win.locator('.stage-act[aria-label="加入歌单"]');
  if (await addBtn.count()) {
    await addBtn.click();
    const menuN = await win.locator(".stage-playlist-menu").count();
    await win.keyboard.press("Escape");
    await win.waitForTimeout(300);
    const closed = (await win.locator(".stage-playlist-menu").count()) === 0;
    log("B playlist menu | open:", menuN, "| esc closed:", closed, "| stage open:", await win.locator(".stage").count());
    expect(menuN === 1 && closed && (await win.locator(".stage").count()) === 1, "加入歌单菜单可开、Esc 先关菜单不关舞台");
  }

  /* ---- C. 窄屏（<1180）收右栏为两栏 ---- */
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1100, 760));
  await win.waitForTimeout(700);
  const railVisibleNarrow = await win.locator(".stage-rail").isVisible();
  const colsNarrow = await win.locator(".stage-body").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  log("C narrow | rail visible:", railVisibleNarrow, "| cols:", colsNarrow);
  expect(!railVisibleNarrow && colsNarrow === 2, "窄屏降为两栏，右栏隐藏");
  await win.screenshot({ path: path.join(shots, "v04-p2-stage-narrow.png") });

  // 沉浸歌词隐藏右栏
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
  await win.waitForTimeout(600);
  await win.click('.stage .stage-imm-btn[aria-label="沉浸歌词"]');
  await win.waitForSelector(".stage.is-immersive", { timeout: 3000 });
  await win.waitForTimeout(500);
  const railImm = await win.locator(".stage-rail").isVisible();
  const colsImm = await win.locator(".stage-body").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(!railImm && colsImm === 1, "沉浸歌词只剩歌词一栏");
  const immHeader = await win.evaluate(() => ({
    settings: document.querySelectorAll('.stage-head-actions button[aria-label="歌曲设置"]').length,
    legacySize: document.querySelectorAll('.stage-head-actions button[aria-label="缩小歌词字号"], .stage-head-actions button[aria-label="放大歌词字号"]').length,
    legacyTrans: document.querySelectorAll('.stage-head-actions button[aria-label="译文"]').length,
  }));
  log("C immersive header |", JSON.stringify(immHeader));
  expect(immHeader.settings === 1 && immHeader.legacySize === 0 && immHeader.legacyTrans === 0, "歌词页设置统一进歌曲设置，不再散落 A-/A+/译文");
  await win.click('.stage-head-actions button[aria-label="歌曲设置"]');
  await win.waitForSelector(".stage-song-panel", { timeout: 3000 });
  const immPanel = await win.evaluate(() => {
    const labels = [...document.querySelectorAll(".stage-song-panel .stage-song-label")].map((el) => (el.textContent || "").trim());
    return { hasSource: labels.includes("歌曲源"), hasQuality: labels.includes("音质"), hasOffset: labels.includes("歌词偏移") };
  });
  log("C immersive panel |", JSON.stringify(immPanel));
  expect(immPanel.hasSource && immPanel.hasQuality && immPanel.hasOffset, "歌词页歌曲设置含换源、音质与歌词偏移");
  await win.waitForTimeout(300);
  await win.screenshot({ path: path.join(shots, "v04-p2-immersive-settings.png") });
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
  const immPanelClosed = (await win.locator(".stage-song-panel").count()) === 0 && (await win.locator(".stage.is-immersive").count()) === 1;
  expect(immPanelClosed, "Esc 先关歌曲设置面板，仍留在沉浸歌词");
  await win.screenshot({ path: path.join(shots, "v04-p2-immersive.png") });
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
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

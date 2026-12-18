import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v04-p4]", ...a);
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

/* ---- 离线资产检查：P6 图标与安装向导图 ---- */
const res = path.join(appRoot, "resources");
for (const f of ["icon.ico", "icon.png", "tray.png", "installerHeader.bmp", "installerSidebar.bmp", "uninstallerSidebar.bmp", "installer.nsh"]) {
  const p = path.join(res, f);
  expect(fs.existsSync(p) && fs.statSync(p).size > 0, `资源存在：${f}`);
}
try {
  const ico = fs.readFileSync(path.join(res, "icon.ico"));
  const count = ico.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    sizes.push(ico[off] === 0 ? 256 : ico[off]);
  }
  log("ico sizes |", sizes.join(","));
  for (const s of [16, 24, 32, 48, 64, 128, 256]) expect(sizes.includes(s), `icon.ico 含 ${s}px`);
} catch (e) {
  expect(false, `icon.ico 解析失败：${e?.message || e}`);
}

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let exited = false;
app.process().on("exit", () => {
  exited = true;
});
let createdSkinId = "";
let toggledPlatform = "";
let winRef = null;
try {
  const win = await app.firstWindow({ timeout: 30000 });
  winRef = win;
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForSelector(".side-item", { timeout: 15000 });
  await win.waitForTimeout(800);

  /* ---- A. 进入外观页 ---- */
  await win.click('.side-item:has-text("外观")');
  await win.waitForSelector(".appearance-page .skin-side-item", { timeout: 10000 });
  const init = await win.evaluate(() => ({
    sideCount: document.querySelectorAll(".skin-side-item").length,
    activeName: (document.querySelector(".skin-side-item.is-active .skin-side-name")?.textContent || "").trim(),
    activeBuiltin: Boolean(document.querySelector(".skin-side-item.is-active .skin-side-tag")),
    colors: document.querySelectorAll(".skin-color-field").length,
    selects: document.querySelectorAll(".skin-type-sec .skin-select").length,
    ranges: [...document.querySelectorAll(".skin-type-sec input[type=range]")].map((r) => `${r.min}-${r.max}`),
    motionBtns: document.querySelectorAll(".skin-type-sec .skin-seg-btn").length,
    bgSlidersDisabled: [...document.querySelectorAll(".skin-bg-sliders input[type=range]")].every((r) => r.disabled),
    hasReset: Boolean([...document.querySelectorAll(".skin-current-actions button")].find((b) => b.textContent?.includes("重置"))),
  }));
  log("A init |", JSON.stringify(init));
  expect(init.sideCount >= 2, "左侧皮肤列表列出内置皮肤");
  expect(init.colors === 5, "5 个可点色块");
  expect(init.selects === 2, "界面字体 / 歌词字体两个下拉");
  expect(init.ranges.includes("90-125") && init.ranges.includes("24-44"), "字号滑杆范围 90–125% 与 24–44px");
  expect(init.motionBtns === 3, "动效减弱三态选项");
  expect(init.activeBuiltin && !init.hasReset, "内置皮肤只读（无重置按钮）");

  /* ---- B. 改强调色：内置自动克隆为自定义并即时生效 ---- */
  await setInput(win.locator('input[aria-label="强调颜色"]'), "#7a4b2f");
  await win.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--accent").trim().toLowerCase() === "#7a4b2f",
    null,
    { timeout: 8000 }
  );
  await win.waitForTimeout(400);
  const afterColor = await win.evaluate(() => ({
    accent: document.documentElement.style.getPropertyValue("--accent").trim(),
    sideCount: document.querySelectorAll(".skin-side-item").length,
    activeName: (document.querySelector(".skin-side-item.is-active .skin-side-name")?.textContent || "").trim(),
    activeBuiltin: Boolean(document.querySelector(".skin-side-item.is-active .skin-side-tag")),
    hasReset: [...document.querySelectorAll(".skin-current-actions button")].some((b) => b.textContent?.includes("重置")),
    domAccent: getComputedStyle(document.querySelector(".lib-title")).color,
  }));
  log("B color |", JSON.stringify(afterColor));
  expect(afterColor.accent.toLowerCase() === "#7a4b2f", "改色即时写入全局 --accent");
  expect(afterColor.activeName.startsWith("自定义") && !afterColor.activeBuiltin, "内置皮肤一改自动克隆为「自定义」");
  expect(afterColor.sideCount === init.sideCount + 1, "皮肤列表新增自定义项");
  expect(afterColor.hasReset, "自定义皮肤可重置");
  createdSkinId = await win.evaluate(() => document.documentElement.dataset.skin || "");

  /* ---- C. 对比度红线：浅文字被拒绝 ---- */
  await setInput(win.locator('input[aria-label="文字颜色"]'), "#fafafa");
  await win.waitForTimeout(900);
  const afterBad = await win.evaluate(() => ({
    textVar: document.documentElement.style.getPropertyValue("--text").trim(),
    bodyText: document.body.innerText,
  }));
  expect(afterBad.textVar.toLowerCase() !== "#fafafa", "低对比度文字颜色被拒绝");
  const lowContrastMsg = /对比度|颜色|≥ 4\.5|4\.5:1/.test(afterBad.bodyText);
  expect(lowContrastMsg, "拒绝时给出对比度提示");
  await win.screenshot({ path: path.join(shots, "v04-p4-appearance.png") });

  /* ---- D. 重命名 / 字号 / 歌词居中 / 重置 ---- */
  await win.click('button[aria-label="重命名皮肤"]');
  await win.fill(".skin-rename-input", "验收自定义");
  await win.press(".skin-rename-input", "Enter");
  await win.waitForFunction(
    () => (document.querySelector(".skin-side-item.is-active .skin-side-name")?.textContent || "").includes("验收自定义"),
    null,
    { timeout: 8000 }
  );
  expect(true, "自定义皮肤可重命名");

  await setInput(win.locator('.skin-section[aria-label="字体与阅读"] input[aria-label="界面字号缩放"]'), "110");
  await setInput(win.locator('.skin-section[aria-label="字体与阅读"] input[aria-label="歌词字号"]'), "36");
  await win.waitForFunction(
    () =>
      document.documentElement.style.getPropertyValue("--ui-scale").trim() === "1.1" &&
      document.documentElement.style.getPropertyValue("--lyric-size").trim() === "36px",
    null,
    { timeout: 8000 }
  );
  expect(true, "界面字号 110% / 歌词字号 36px 即时生效");

  const beforeAlign = await win.evaluate(() => document.querySelector(".app")?.getAttribute("data-lyrics-align"));
  await win.click('.skin-toggle-row button[aria-label="歌词居中"]');
  await win.waitForTimeout(400);
  const afterAlign = await win.evaluate(() => document.querySelector(".app")?.getAttribute("data-lyrics-align"));
  expect(beforeAlign !== afterAlign && afterAlign === "left", "歌词居中开关切换 data-lyrics-align");

  await win.click('.skin-section[aria-label="字体与阅读"] .skin-seg-btn:has-text("开")');
  await win.waitForFunction(() => document.documentElement.dataset.reduceMotion === "true", null, { timeout: 5000 });
  expect(true, "动效减弱「开」生效");

  const savedAppearance = await win.evaluate(async () => {
    const r = await window.freetune.settings.get();
    return r.ok ? r.data.appearance : null;
  });
  log("D appearance |", JSON.stringify(savedAppearance));
  expect(
    savedAppearance && savedAppearance.uiScale === 1.1 && savedAppearance.lyricSize === 36 && savedAppearance.motion === "reduce" && savedAppearance.lyricAlign === "left",
    "外观偏好已持久化到设置"
  );

  await win.click('.skin-current-actions button:has-text("重置")');
  await win.click('.skin-current-actions button:has-text("再点一次确认")');
  await win.waitForTimeout(800);
  const afterReset = await win.evaluate(() => ({
    accent: document.documentElement.style.getPropertyValue("--accent").trim().toLowerCase(),
    name: (document.querySelector(".skin-side-item.is-active .skin-side-name")?.textContent || "").trim(),
  }));
  expect(afterReset.accent === "#2f8f7f" && afterReset.name === "验收自定义", "重置恢复默认配色并保留名称");

  /* ---- E. 插件中心空壳 ---- */
  await win.click('.side-item:has-text("插件")');
  await win.waitForSelector(".plugin-center", { timeout: 8000 });
  await win.waitForTimeout(500);
  const rowCount = await win.locator(".pc-list .pc-card").count();
  if (rowCount > 0 && !(await win.locator(".pc-sub-input").count())) {
    await win.click('.pc-head .btn-quiet:has-text("添加订阅")');
    await win.waitForSelector(".pc-sub-input", { timeout: 5000 });
  }
  const pc = await win.evaluate(() => ({
    hasLead: Boolean(document.querySelector(".pc-lead")),
    subCard: Boolean(document.querySelector(".pc-sub-card")),
    subInput: Boolean(document.querySelector(".pc-sub-input")),
    subPlaceholder: document.querySelector(".pc-sub-input")?.getAttribute("placeholder") || "",
    recommend: Boolean(document.querySelector(".pc-sub-recommend .btn-quiet")),
    details: document.querySelectorAll(".pc-list .pc-card details.pc-details").length,
    rows: document.querySelectorAll(".pc-list .pc-card").length,
    hasSwitch: document.querySelectorAll(".pc-list .pc-card .switch").length,
    uiScale: Number(document.documentElement.style.getPropertyValue("--ui-scale").trim() || "1") || 1,
    switches: [...document.querySelectorAll(".pc-list .pc-card")].map((card) => {
      const sw = card.querySelector(".switch");
      const thumb = card.querySelector(".switch-thumb");
      const r = sw?.getBoundingClientRect();
      const t = thumb?.getBoundingClientRect();
      const on = sw?.classList.contains("is-on") || false;
      return {
        w: r ? Math.round(r.width) : 0,
        h: r ? Math.round(r.height) : 0,
        on,
        label: card.querySelector(".pc-switch-state")?.textContent?.trim() || "",
        thumbAtRight: Boolean(r && t && t.left + t.width / 2 > r.left + r.width / 2) === on,
      };
    }),
  }));
  log("E plugins |", JSON.stringify(pc));
  expect(!pc.hasLead, "插件页不再出现长说明文案");
  expect(pc.subCard && pc.subInput && pc.subPlaceholder.includes("Gitee") && pc.subPlaceholder.includes("GitHub"), "订阅地址输入卡存在（支持仓库链接）");
  expect(pc.recommend, "订阅卡提供「一键使用推荐订阅」入口");
  if (pc.rows === 0) expect(pc.subCard, "空壳状态显示订阅输入卡");
  else {
    expect(pc.hasSwitch === pc.rows, "已安装列表每行有启停开关");
    expect(pc.details === pc.rows, "版本 / 标识 / 能力收进「详情」折叠");
    const scale = pc.uiScale;
    expect(
      pc.switches.every(
        (s) =>
          s.w === Math.round(40 * scale) &&
          Math.abs(s.h - 24 * scale) <= 1 &&
          s.thumbAtRight &&
          s.label === (s.on ? "已启用" : "已停用")
      ),
      `插件开关为 40×24（随界面缩放 ${scale}）标准拨动样式，滑块位置与「已启用/已停用」文案一致`
    );

    const firstCard = win.locator(".pc-list .pc-card").first();
    const firstPlatform = clean(await firstCard.locator(".pc-platform").innerText());
    const firstSwitch = firstCard.locator(".switch");
    const wasOn = (await firstSwitch.getAttribute("aria-checked")) === "true";
    if (wasOn) {
      await firstSwitch.click();
      toggledPlatform = firstPlatform;
      await win.waitForFunction(
        () => {
          const sw = document.querySelector(".pc-list .pc-card .switch");
          return sw?.getAttribute("aria-checked") === "false" && sw.closest(".pc-card")?.classList.contains("is-off");
        },
        null,
        { timeout: 8000 }
      );
      await win.waitForTimeout(300);
      const offState = await firstCard.evaluate((card) => {
        const sw = card.querySelector(".switch");
        const thumb = card.querySelector(".switch-thumb");
        const r = sw?.getBoundingClientRect();
        const t = thumb?.getBoundingClientRect();
        return {
          label: card.querySelector(".pc-switch-state")?.textContent?.trim() || "",
          atRight: Boolean(r && t && t.left + t.width / 2 > r.left + r.width / 2),
          tagGone: !card.querySelector(".pc-title-row .pc-tag"),
        };
      });
      log("E switch off |", JSON.stringify(offState));
      expect(
        offState.label === "已停用" && !offState.atRight && offState.tagGone,
        "关闭插件后开关滑块左移、文案变为「已停用」，标题行不再重复标记"
      );
      await firstSwitch.click();
      await win.waitForFunction(
        () => {
          const sw = document.querySelector(".pc-list .pc-card .switch");
          return sw?.getAttribute("aria-checked") === "true" && !sw.closest(".pc-card")?.classList.contains("is-off");
        },
        null,
        { timeout: 8000 }
      );
      toggledPlatform = "";
      const onLabel = clean(await firstCard.locator(".pc-switch-state").innerText());
      expect(onLabel === "已启用", "插件可重新启用并恢复「已启用」文案");
    }
  }

  const badSub = await win.evaluate(async () => {
    const r = await window.freetune.plugins.parseSubscription("ftp://example.com/manifest.json");
    return r.ok ? null : r.error?.message || "";
  });
  log("E bad sub |", badSub);
  expect(typeof badSub === "string" && badSub.includes("订阅地址"), "非法订阅地址被拒绝并提示");

  await win.screenshot({ path: path.join(shots, "v04-p4-plugins.png") });
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  /* 清理：恢复默认外观设置并移除本次生成的自定义皮肤 */
  try {
    if (createdSkinId) {
      const sf = path.join(userData, "settings.json");
      if (fs.existsSync(sf)) {
        const s = JSON.parse(fs.readFileSync(sf, "utf8"));
        s.activeSkin = "morning-fog";
        s.appearance = { uiFont: null, lyricFont: null, uiScale: 1, lyricSize: 28, lyricColor: null, motion: "system", lyricAlign: "follow" };
        fs.writeFileSync(sf, JSON.stringify(s, null, 2), "utf8");
      }
      const dir = path.join(userData, "skins", createdSkinId);
      if (/^custom-\d+$/.test(createdSkinId) && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch (e) {
    log("cleanup warn:", e?.message || e);
  }
  try {
    if (toggledPlatform && winRef && !exited) {
      await winRef.evaluate(async (platform) => {
        const r = await window.freetune.plugins.setEnabled(platform, true);
        return r.ok;
      }, toggledPlatform);
      log("cleanup | re-enabled", toggledPlatform);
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

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { appRoot, repo, shots, userData, work } from "./_paths.mjs";
const tmpDiag = path.join(work, ".tmp-diag");

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[p3]", ...a);
const shot = (name) => path.join(shots, name);
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
const pkgVersion = JSON.parse(fs.readFileSync(path.join(appRoot, "package.json"), "utf8")).version;

const settingsFile = path.join(userData, "settings.json");
const hadSettingsFile = fs.existsSync(settingsFile);
const origSettings = hadSettingsFile ? JSON.parse(fs.readFileSync(settingsFile, "utf8")) : {};
const statsFile = path.join(userData, "stats.json");
const playsBefore = fs.existsSync(statsFile) ? (JSON.parse(fs.readFileSync(statsFile, "utf8")).plays?.length ?? 0) : 0;
fs.writeFileSync(
  settingsFile,
  JSON.stringify(
    { ...origSettings, activeSkin: "morning-fog", autoTheme: false, daySkinId: "morning-fog", nightSkinId: "ink-night" },
    null,
    2
  )
);
const readSettings = () => JSON.parse(fs.readFileSync(settingsFile, "utf8"));

// 凭据脱敏用哨兵：临时写入假凭据，测试完恢复原文件
const credFile = path.join(userData, "credentials.json");
const origCredRaw = fs.existsSync(credFile) ? fs.readFileSync(credFile, "utf8") : "{}";
const SENTINEL_COOKIE = "SENTINEL-COOKIE-abcdef1234567890";
const SENTINEL_TOKEN = "SENTINEL-TOKEN-zyx9876543210";
fs.writeFileSync(credFile, JSON.stringify({ "kg-lite": `session=${SENTINEL_COOKIE}; token=${SENTINEL_TOKEN}` }, null, 2));

const failures = [];
const expect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else {
    log("FAIL", msg);
    failures.push(msg);
  }
};

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
let win;
try {
  win = await app.firstWindow({ timeout: 30000 });
  const pageErrors = [];
  win.on("pageerror", (e) => {
    pageErrors.push(String(e).slice(0, 300));
    log("pageerror:", String(e).slice(0, 300));
  });
  const toastsText = async () => (await win.locator(".toast").allInnerTexts()).map(clean);

  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  // 清掉问候记忆后重载：验证「第一次记一条、重进不换句」
  await win.evaluate(() => {
    try {
      localStorage.removeItem("freetune.greeting.v1");
    } catch {}
  });
  await win.reload();
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  /* ===== A. 每日问候 × 本地记忆 ===== */
  let weatherOk = true;
  try {
    await win.waitForSelector(".weather-line", { timeout: 20000 });
  } catch {
    weatherOk = false;
  }
  if (weatherOk) {
    await win.waitForTimeout(500);
    const greeting = clean(await win.textContent(".discover-greeting"));
    const weatherText = clean(await win.textContent(".weather-line"));
    const line = clean(await win.textContent(".weather-line-text"));
    const mem1 = await win.evaluate(() => JSON.parse(localStorage.getItem("freetune.greeting.v1") || "[]"));
    log("A greeting |", greeting, "|", weatherText.slice(0, 50), "| line:", line);
    log("A memory |", JSON.stringify(mem1));
    expect(mem1.length === 1, "首次展示写入 1 条问候记录");
    expect(line.length > 0 && line.length <= 22, `问候句非空且 ≤22 字（${line.length}）`);
    expect(!/[!！]/.test(greeting + line), "问候不含感叹号");
    // 离开再回来：不换句、不新增记录
    await win.click('.side-item:has-text("音乐库")');
    await win.waitForSelector(".library-page", { timeout: 5000 });
    await win.click('.side-item:has-text("发现")');
    await win.waitForSelector(".discover-greeting", { timeout: 5000 });
    await win.waitForTimeout(400);
    const greeting2 = clean(await win.textContent(".discover-greeting"));
    const line2 = clean(await win.textContent(".weather-line-text"));
    const mem2 = await win.evaluate(() => JSON.parse(localStorage.getItem("freetune.greeting.v1") || "[]"));
    log("A re-enter |", greeting2, "| line:", line2, "| memory count:", mem2.length);
    expect(greeting2 === greeting && line2 === line, "同日同时段同天气重进页面不换句");
    expect(mem2.length === 1, "同日同时段不新增记录");
  } else {
    log("A greeting | 天气不可用，跳过 DOM 校验（问候回退逻辑由单测覆盖）");
  }
  await win.screenshot({ path: shot("p3-01-discover-greeting.png") });

  /* ===== B. 心情电台 ===== */
  await win.waitForSelector(".mood-sec .mood-card", { timeout: 15000 });
  const moodLabels = (await win.locator(".mood-sec .mood-card .mood-card-label").allInnerTexts()).map(clean);
  log("B moods |", moodLabels.join(" / "));
  expect(moodLabels.length === 8, "8 个心情按钮");
  expect(moodLabels.includes("雨天"), "含「雨天」心情");
  const rainyNow = await win.evaluate(() => /雨/.test(document.querySelector(".weather-line")?.textContent || ""));
  if (weatherOk && rainyNow) expect(moodLabels[0] === "雨天", "雨天天气下「雨天」置前");
  else log("B order | 当前非雨天天气，保持默认顺序（置前逻辑由单测 rainyFirst 覆盖）");

  await win.locator('.mood-sec .mood-card:has-text("放松")').click();
  await win.waitForFunction(
    () => {
      const el = document.querySelector(".mood-status");
      return Boolean(el && /已为你放上|没找到/.test(el.textContent || ""));
    },
    null,
    { timeout: 30000 }
  );
  const moodStatus = clean(await win.textContent(".mood-status"));
  log("B status |", moodStatus, "| class:", await win.locator(".mood-status").getAttribute("class"), "| active chip:", await win.locator(".mood-card.is-active .mood-card-label").innerText().catch(() => "(none)"));
  await win.waitForTimeout(600);
  await win.screenshot({ path: shot("p3-02-mood-radio.png") });

  let started = false;
  if (/已为你放上/.test(moodStatus)) {
    try {
      await win.waitForFunction(() => document.querySelector(".play-btn")?.getAttribute("aria-label") === "暂停" && !/还没有在播放/.test(document.querySelector(".player-title")?.textContent || ""), null, { timeout: 30000 });
      started = true;
    } catch {}
  }
  log("B playing |", started, "| title:", clean(await win.textContent(".player-title")), "| artist:", clean(await win.textContent(".player-artist")), "| toasts:", (await toastsText()).join(" | "));
  expect(/已为你放上|没找到/.test(moodStatus), "点击心情后给出结果状态");
  if (!started) {
    // 兜底：搜索播一首，保证听歌报告有数据
    await win.click('.side-item:has-text("搜索")');
    await win.waitForSelector(".search-bar input", { timeout: 10000 });
    await win.fill(".search-bar input", "晴天");
    await win.press(".search-bar input", "Enter");
    await win.waitForSelector(".search-bar", { timeout: 10000 });
    await win.waitForFunction(() => document.querySelectorAll(".song-row").length > 0, null, { timeout: 45000 });
    const rowN = Math.min(await win.locator(".song-row").count(), 5);
    for (let i = 0; i < rowN && !started; i += 1) {
      await win.locator(".song-row").nth(i).click();
      try {
        await win.waitForFunction(() => document.querySelector(".play-btn")?.getAttribute("aria-label") === "暂停", null, { timeout: 12000 });
        started = true;
      } catch {
        await win.waitForTimeout(300);
      }
    }
    log("B fallback search play |", started, "| title:", clean(await win.textContent(".player-title")));
  }
  // 听歌统计改为听满阈值（时长一半，夹在 3–15 秒）才记账，这里最多等 26 秒
  let statsNow = [];
  if (started) {
    const deadline = Date.now() + 26000;
    while (Date.now() < deadline) {
      statsNow = fs.existsSync(statsFile) ? JSON.parse(fs.readFileSync(statsFile, "utf8")).plays ?? [] : [];
      if (statsNow.length > playsBefore) break;
      await win.waitForTimeout(500);
    }
  } else {
    await win.waitForTimeout(1500);
    statsNow = fs.existsSync(statsFile) ? JSON.parse(fs.readFileSync(statsFile, "utf8")).plays ?? [] : [];
  }
  log("B stats.json | plays before:", playsBefore, "-> now:", statsNow.length, "| last:", statsNow[statsNow.length - 1]?.title);
  if (started) expect(statsNow.length > playsBefore, "播放后写入 stats.json");

  /* ===== C. 听歌报告 ===== */
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 5000 });
  const tabs = (await win.locator(".lib-tabs .lib-tab").allInnerTexts()).map(clean);
  log("C tabs |", tabs.join(" / "));
  expect(tabs.some((t) => t.includes("听歌报告")), "音乐库有「听歌报告」页签");
  await win.locator('.lib-tab:has-text("听歌报告")').click();
  await win.waitForSelector(".report", { timeout: 5000 });
  await win.waitForFunction(() => document.querySelector(".report-body, .report .search-state") !== null, null, { timeout: 15000 });
  const hasReport = (await win.locator(".report-body").count()) > 0;
  if (hasReport) {
    const tiles = (await win.locator(".report-tile").allInnerTexts()).map(clean);
    const bars = await win.locator(".report-bar").count();
    const topSong = clean(await win.locator('.report-card[aria-label="常听歌曲"] .report-row').first().innerText().catch(() => ""));
    const topArtist = clean(await win.locator('.report-card[aria-label="常听歌手"] .report-row').first().innerText().catch(() => ""));
    const slots = (await win.locator(".report-slot").allInnerTexts()).map(clean);
    const foot = clean(await win.textContent(".report-foot"));
    log("C week | tiles:", tiles.join(" | "), "| bars:", bars, "| topSong:", topSong, "| topArtist:", topArtist, "| slots:", slots.join(" / "), "| foot:", foot);
    expect(tiles.length === 4, "4 个汇总块");
    expect(bars === 7, "近 7 天 7 根柱");
    expect(foot.includes("累计"), "页脚显示累计");
  } else {
    log("C report empty/unavailable:", clean(await win.locator(".report .search-state").innerText().catch(() => "")));
  }
  await win.screenshot({ path: shot("p3-03-report-week.png") });
  await win.locator('.report-ranges .lib-tab:has-text("近 30 天")').click();
  await win.waitForFunction(() => document.querySelectorAll(".report-bar").length === 30 || document.querySelector(".report .search-state"), null, { timeout: 10000 });
  log("C month bars:", await win.locator(".report-bar").count());
  await win.waitForTimeout(400);
  await win.screenshot({ path: shot("p3-04-report-month.png") });
  await win.locator('.report-ranges .lib-tab:has-text("全部")').click();
  await win.waitForFunction(() => document.querySelectorAll(".report-bar").length === 30, null, { timeout: 10000 });
  log("C all bars:", await win.locator(".report-bar").count(), "| foot:", clean(await win.textContent(".report-foot").catch(() => "")));

  /* ===== D. 外观：时段主题 ===== */
  await win.click('.side-bottom .side-item:has-text("外观")');
  await win.waitForSelector(".appearance-page", { timeout: 5000 });
  await win.waitForSelector(".auto-theme", { timeout: 5000 });
  const cssVar = (name) => win.evaluate((n) => document.documentElement.style.getPropertyValue(n).trim(), name);
  const skinCards = (await win.locator(".skin-side-item .skin-side-name").allInnerTexts()).map(clean);
  log("D skins |", skinCards.join(" || "));
  expect(skinCards.length === 2 && skinCards.includes("晨雾") && skinCards.includes("墨夜"), "内置 2 套皮肤（晨雾 + 墨夜）");
  const inkDelete = await win.locator('.skin-side-item:has-text("墨夜") button[aria-label="删除皮肤 墨夜"]').count();
  expect(inkDelete === 0, "内置皮肤不可删除");
  log(
    "D off | checked:",
    await win.locator('.auto-theme .switch[aria-label="按时段自动切换皮肤"]').getAttribute("aria-checked"),
    "| state:",
    clean(await win.textContent(".auto-theme .switch-text")),
    "| picks off:",
    await win.locator(".auto-theme-picks.is-off").count()
  );
  await win.screenshot({ path: shot("p3-05-appearance-auto-theme-off.png") });

  const hour = await win.evaluate(() => new Date().getHours());
  const isDay = hour >= 6 && hour < 18;
  const DAY_BG = "#f6f8f7";
  const NIGHT_BG = "#101416";
  const bg0 = (await cssVar("--bg")).toLowerCase();
  const desired = isDay ? "morning-fog" : "ink-night";
  log("D clock | hour:", hour, "| isDay:", isDay, "| bg0:", bg0);

  await win.click('.auto-theme .switch[aria-label="按时段自动切换皮肤"]');
  await win.waitForFunction(() => document.querySelector('.auto-theme .switch[aria-label="按时段自动切换皮肤"]')?.getAttribute("aria-checked") === "true", null, { timeout: 5000 });
  await win.waitForTimeout(1000);
  const s1 = readSettings();
  const bg1 = (await cssVar("--bg")).toLowerCase();
  log(
    "D on | settings:",
    JSON.stringify({ autoTheme: s1.autoTheme, daySkinId: s1.daySkinId, nightSkinId: s1.nightSkinId, activeSkin: s1.activeSkin }),
    "| bg:",
    bg1,
    "| current:",
    clean(await win.locator(".skin-current-name").innerText())
  );
  expect(s1.autoTheme === true, "开关写入 autoTheme=true");
  expect(s1.activeSkin === desired, `开启后按当前时段应用 ${desired}`);
  expect(bg1 === (isDay ? DAY_BG : NIGHT_BG), `自动换肤后 --bg 为当前时段皮肤（${bg1}）`);

  // 当前时段改选另一套 → 立即切换；再选回默认 → 切回
  const slotSel = win.locator(".auto-theme-pick select").nth(isDay ? 0 : 1);
  const other = isDay ? "ink-night" : "morning-fog";
  const otherBg = isDay ? NIGHT_BG : DAY_BG;
  await slotSel.selectOption(other);
  let swapped = false;
  const dl1 = Date.now() + 8000;
  while (Date.now() < dl1) {
    if ((await cssVar("--bg")).toLowerCase() === otherBg && readSettings().activeSkin === other) {
      swapped = true;
      break;
    }
    await win.waitForTimeout(200);
  }
  log("D swap | active:", readSettings().activeSkin, "| bg:", await cssVar("--bg"), "| swapped:", swapped);
  expect(swapped, `当前时段换选「${other}」后立即生效`);
  await win.waitForTimeout(500);
  await win.screenshot({ path: shot("p3-06-appearance-auto-theme-on.png") });

  // 开启时段主题后手动应用另一套 → 记到当前时段（此时激活的是 other，手动应用默认那套）
  const manualName = isDay ? "晨雾" : "墨夜";
  await win.click(`.skin-side-item:has-text("${manualName}")`);
  await win.waitForTimeout(1000);
  const s2 = readSettings();
  const slotKey = isDay ? "daySkinId" : "nightSkinId";
  log("D manual apply |", manualName, "|", slotKey, "=", s2[slotKey], "| active:", s2.activeSkin, "| bg:", await cssVar("--bg"), "| toasts:", (await toastsText()).join(" | "));
  expect(s2[slotKey] === desired, `开启时段主题后手动应用记到当前时段（${slotKey}=${desired}）`);
  expect(s2.activeSkin === desired, "手动应用后当前皮肤为所选皮肤");

  // 再用下拉切到另一套并切回默认
  await slotSel.selectOption(other);
  let swapped2 = false;
  const dl2a = Date.now() + 8000;
  while (Date.now() < dl2a) {
    if ((await cssVar("--bg")).toLowerCase() === otherBg && readSettings().activeSkin === other) {
      swapped2 = true;
      break;
    }
    await win.waitForTimeout(200);
  }
  await slotSel.selectOption(desired);
  const backBg = isDay ? DAY_BG : NIGHT_BG;
  let backed = false;
  const dl2 = Date.now() + 8000;
  while (Date.now() < dl2) {
    if ((await cssVar("--bg")).toLowerCase() === backBg && readSettings().activeSkin === desired) {
      backed = true;
      break;
    }
    await win.waitForTimeout(200);
  }
  log("D select back | swapped2:", swapped2, "| backed:", backed, "| active:", readSettings().activeSkin, "| bg:", await cssVar("--bg"));
  expect(swapped2, `下拉选「${other}」后生效`);
  expect(backed, `时段选回默认后切回「${desired}」`);
  await win.click('.auto-theme .switch[aria-label="按时段自动切换皮肤"]');
  await win.waitForFunction(() => document.querySelector('.auto-theme .switch[aria-label="按时段自动切换皮肤"]')?.getAttribute("aria-checked") === "false", null, { timeout: 5000 });
  await win.waitForTimeout(400);
  expect(readSettings().autoTheme === false, "再次点击关闭 autoTheme");
  const activeNow = clean(await win.locator(".skin-side-item.is-active .skin-side-name").innerText().catch(() => ""));
  if (activeNow !== "晨雾") {
    await win.click('.skin-side-item:has-text("晨雾")');
    await win.waitForFunction(() => document.querySelector(".app")?.getAttribute("data-cover-shape") === "card", null, { timeout: 5000 });
    await win.waitForTimeout(400);
  }
  log("D restored | bg:", await cssVar("--bg"), "| active:", readSettings().activeSkin);

  /* ===== E. 设置页 ===== */
  await win.click('.side-bottom .side-item:has-text("设置")');
  await win.waitForSelector(".settings-page", { timeout: 5000 });
  await win.waitForFunction(
    () => {
      const el = document.querySelector(".settings-path");
      return Boolean(el && !el.textContent.includes("读取中"));
    },
    null,
    { timeout: 8000 }
  );
  const secTitles = (await win.locator(".settings-sec-title").allInnerTexts()).map(clean);
  log("E sections |", secTitles.join(" / "));
  expect(secTitles.length >= 6, "设置页至少 6 个分区");
  const rows = (await win.locator(".settings-row-label").allInnerTexts()).map(clean);
  log("E rows |", rows.join(" / "));
  const versionRow = clean(await win.locator('.settings-row:has-text("当前版本")').innerText());
  log("E version |", versionRow);
  expect(versionRow.includes(pkgVersion), `更新区显示版本 ${pkgVersion}`);
  const dataDirRow = clean(await win.locator('.settings-row:has-text("数据目录") .settings-path').innerText());
  log("E dataDir |", dataDirRow);
  expect(dataDirRow.length > 0 && !/读取中/.test(dataDirRow), "数据目录已显示");
  await win.screenshot({ path: shot("p3-07-settings-top.png") });

  // 城市搜索 + 选择 + 恢复
  await win.fill(".settings-city-form input", "成都");
  await win.click(".settings-city-form button[type=submit]");
  await win.waitForFunction(
    () => document.querySelector(".settings-page .city-list .city-item, .settings-page .form-hint, .settings-page .form-error") !== null,
    null,
    { timeout: 15000 }
  );
  const cityItems = (await win.locator(".settings-page .city-item").allInnerTexts()).map(clean);
  log("E city search |", cityItems.slice(0, 5).join(" / ") || clean(await win.locator(".settings-page .form-hint, .settings-page .form-error").first().innerText().catch(() => "(none)")));
  if (cityItems.length > 0) {
    const origCity = origSettings.city;
    await win.locator(".settings-page .city-item").first().click();
    let citySaved = "";
    const dl = Date.now() + 5000;
    while (Date.now() < dl) {
      citySaved = readSettings().city?.name || "";
      if (citySaved && citySaved !== (origCity?.name || "")) break;
      await win.waitForTimeout(200);
    }
    log("E city pick |", origCity?.name, "->", citySaved, "|", clean(await win.locator('.settings-row:has-text("当前城市") .settings-row-desc').innerText()));
    expect(citySaved !== (origCity?.name || ""), "设置页选城市写入设置");
    await win.evaluate((c) => window.freetune.settings.set({ city: c }), origCity);
    await win.waitForTimeout(300);
  }
  await win.screenshot({ path: shot("p3-08-settings-city.png") });

  // 更新检查（开发态）
  const statusBefore = clean(await win.textContent(".settings-update-status"));
  await win.locator('.settings-page button:has-text("检查更新")').click();
  await win
    .waitForFunction(
      (before) => {
        const t = document.querySelector(".settings-update-status")?.textContent || "";
        return t && t !== before && !/正在检查更新/.test(t);
      },
      statusBefore,
      { timeout: 20000 }
    )
    .catch(() => {});
  await win.waitForTimeout(600);
  const updText = clean(await win.textContent(".settings-update-status"));
  const updClass = await win.locator(".settings-update-status").getAttribute("class");
  log("E updater | before:", statusBefore, "| after:", updText, "| class:", updClass, "| release btn:", await win.locator('.settings-update button:has-text("打开发布页")').count());
  expect(updText !== statusBefore, "点击检查更新后状态文案有变化");

  // 诊断包导出 + 解包检查
  await win.locator('.settings-page button:has-text("导出诊断包")').click();
  await win.waitForSelector(".settings-diag-path", { timeout: 15000 });
  const diagPath = clean(await win.textContent(".settings-diag-path"));
  const diagMeta = clean(await win.textContent(".settings-diag-meta"));
  log("E diag |", diagPath, "|", diagMeta);
  expect(fs.existsSync(diagPath), "诊断包文件存在");
  fs.rmSync(tmpDiag, { recursive: true, force: true });
  execFileSync("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${diagPath}' -DestinationPath '${tmpDiag}' -Force`], { stdio: "pipe" });
  const entries = fs.readdirSync(tmpDiag, { recursive: true }).map(String);
  log("E diag entries |", entries.join(" / "));
  const infoJson = JSON.parse(fs.readFileSync(path.join(tmpDiag, "info.json"), "utf8"));
  const readme = fs.readFileSync(path.join(tmpDiag, "README.txt"), "utf8");
  const logText = fs.existsSync(path.join(tmpDiag, "logs", "main.jsonl")) ? fs.readFileSync(path.join(tmpDiag, "logs", "main.jsonl"), "utf8") : "";
  const allDiag = readme + "\n" + JSON.stringify(infoJson) + "\n" + logText;
  log(
    "E diag info | app:",
    JSON.stringify({ version: infoJson.app?.version, packagedMode: infoJson.app?.packagedMode, isPackaged: infoJson.app?.isPackaged }),
    "| cred:",
    JSON.stringify(infoJson.credentials),
    "| plugins:",
    infoJson.plugins?.metas?.length,
    "| skins:",
    JSON.stringify(infoJson.skins),
    "| log lines:",
    logText.split("\n").filter(Boolean).length
  );
  expect(infoJson.app?.version === pkgVersion, `info.json 带版本 ${pkgVersion}`);
  expect(Array.isArray(infoJson.credentials?.platformsWithSavedCredential), "info.json 仅列出凭据平台名");
  expect(infoJson.credentials.platformsWithSavedCredential.includes("kg-lite"), "info.json 列出存有凭据的平台名 kg-lite");
  expect(infoJson.skins?.ids?.includes("ink-night") && infoJson.skins?.ids?.includes("morning-fog"), "info.json 皮肤列表含两套内置皮肤");
  const leaked = [SENTINEL_COOKIE, SENTINEL_TOKEN].filter((s) => allDiag.includes(s));
  log("E diag secret scan | sentinels:", 2, "| leaked:", leaked.length, "| redacted hits:", (logText.match(/已隐藏/g) || []).length);
  expect(leaked.length === 0, "诊断包不含凭据明文（哨兵值未出现）");
  expect(/不包含登录凭据明文|隐藏/.test(readme), "README 说明脱敏范围");
  await win.locator(".content").evaluate((el) => {
    el.scrollTop = Math.round(el.scrollHeight * 0.52);
  });
  await win.waitForTimeout(400);
  await win.screenshot({ path: shot("p3-09-settings-updater-diag.png") });
  await win.locator(".content").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await win.waitForTimeout(400);
  await win.screenshot({ path: shot("p3-10-settings-about.png") });

  /* ===== F. 播放历史行 ===== */
  const histRow = clean(await win.locator('.settings-row:has-text("播放历史") .settings-row-desc').innerText());
  log("F history row |", histRow);
  expect(/最近播放 \d+ 条/.test(histRow), "播放历史条数显示");

  expect(pageErrors.length === 0, `无渲染进程 pageerror（${pageErrors.length}）`);
  log("pageerrors:", pageErrors.length, "| failures:", failures.length);
} catch (e) {
  log("FAILED:", e?.stack || e);
  failures.push("exception: " + String(e?.message || e));
  try {
    if (win) await win.screenshot({ path: shot("99-p3-failure.png") });
  } catch {}
} finally {
  try {
    if (win) {
      if (hadSettingsFile)
        await win.evaluate(
        (orig) =>
          window.freetune.settings.set({
            activeSkin: "morning-fog",
            autoTheme: false,
            daySkinId: "morning-fog",
            nightSkinId: "ink-night",
            city: orig.city,
            locationConsent: orig.locationConsent,
          }),
        origSettings
      );
      await win.evaluate(() => window.freetune.skin.apply("morning-fog")).catch(() => {});
    }
  } catch {}
  await app.close().catch(() => {});
  fs.writeFileSync(credFile, origCredRaw);
  if (!hadSettingsFile) fs.rmSync(settingsFile, { force: true });
  fs.rmSync(tmpDiag, { recursive: true, force: true });
  log("DONE failures:", failures.length);
  if (failures.length) process.exitCode = 1;
}

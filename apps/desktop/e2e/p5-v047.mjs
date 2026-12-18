import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v047-weather]", ...a);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const LATIN_RE = /[A-Za-z]/;

const failures = [];
const expect = (cond, msg) => {
  if (cond) log("PASS", msg);
  else {
    log("FAIL", msg);
    failures.push(msg);
  }
};

const settingsFile = path.join(userData, "settings.json");
const weatherFile = path.join(userData, "weather-cache.json");
const origSettingsRaw = fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, "utf8") : null;
const origWeatherRaw = fs.existsSync(weatherFile) ? fs.readFileSync(weatherFile, "utf8") : null;

const baseSettings = origSettingsRaw ? JSON.parse(origSettingsRaw) : {};
const fakeWeather = (city, temp, updatedAt) => ({
  city,
  temperature: temp,
  apparent: temp - 1,
  code: 3,
  isDay: true,
  windSpeed: 4,
  high: temp + 2,
  low: temp - 2,
  precipProb: 10,
  sunrise: "2026-12-18T07:42",
  sunset: "2026-12-18T17:57",
  days: [],
  updatedAt,
});

const writeSettings = (city) => {
  fs.writeFileSync(
    settingsFile,
    JSON.stringify({ ...baseSettings, locationConsent: "denied", city }, null, 2),
    "utf8"
  );
};

const openApp = async () => {
  const app = await electron.launch({ args: [appRoot], cwd: appRoot });
  const win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => log("pageerror:", String(e).slice(0, 300)));
  await win.waitForSelector(".weather-line", { timeout: 30000 });
  await win.waitForFunction(() => /就绪|未安装音源/.test(document.querySelector(".side-foot")?.textContent || ""), null, {
    timeout: 30000,
  });
  return { app, win };
};

const closeApp = async (app) => {
  await app.close().catch(() => {});
};

let app = null;
try {
  /* ---- A. 旧英文城市迁移：Yuzhong / Chongqing Shi → 中文城市 ---- */
  const oldCity = {
    name: "Yuzhong",
    admin1: "Chongqing Shi",
    latitude: 29.5555987,
    longitude: 106.5653809,
    timezone: "Asia/Shanghai",
  };
  writeSettings(oldCity);
  // 旧缓存挂在默认城市坐标上且城市字段是英文
  fs.writeFileSync(
    weatherFile,
    JSON.stringify({
      "29.56,106.55": fakeWeather(oldCity, 77, Date.now()),
    }),
    "utf8"
  );

  let opened = await openApp();
  app = opened.app;
  let win = opened.win;
  const lineA = clean(await win.locator(".weather-line").innerText());
  log("A weather-line |", lineA);
  expect(lineA.includes("重庆市"), "旧英文城市迁移后天气行使用中文城市「重庆市」");
  expect(!LATIN_RE.test(lineA), "天气行不含英文 / 拼音");
  expect(!/Yuzhong|Chongqing/i.test(lineA), "天气行不再出现 Yuzhong / Chongqing");

  const migrated = await (async () => {
    const dl = Date.now() + 6000;
    let city = null;
    while (Date.now() < dl) {
      try {
        city = JSON.parse(fs.readFileSync(settingsFile, "utf8")).city;
      } catch {
        city = null;
      }
      if (city && /[\u4e00-\u9fff]/.test(city.name) && !LATIN_RE.test(city.name)) break;
      await win.waitForTimeout(150);
    }
    return city;
  })();
  log("A migrated city |", JSON.stringify(migrated));
  expect(Boolean(migrated && /[\u4e00-\u9fff]/.test(migrated.name) && !LATIN_RE.test(migrated.name)), "设置文件里的城市已迁移为中文");
  expect(Boolean(migrated?.admin1 && /[\u4e00-\u9fff]/.test(migrated.admin1) && !LATIN_RE.test(migrated.admin1)), "设置文件里的上级行政区已迁移为中文");

  await win.click('.side-item:has-text("设置")');
  await win.waitForSelector(".settings-page", { timeout: 8000 });
  await win.waitForTimeout(400);
  const cityDescA = clean(await win.locator('.settings-row:has-text("当前城市") .settings-row-desc').innerText());
  const cityNameA = cityDescA.split(" · 数据来自")[0].trim();
  log("A settings city |", cityDescA);
  expect(cityNameA === "重庆市", "设置页当前城市显示中文「重庆市」");
  expect(!LATIN_RE.test(cityNameA), "设置页当前城市描述不含英文 / 拼音");

  // 城市搜索结果也必须是中文
  await win.fill(".settings-city-form input", "成都");
  await win.click(".settings-city-form button[type=submit]");
  await win.waitForFunction(
    () => document.querySelector(".settings-page .city-list .city-item, .settings-page .form-hint, .settings-page .form-error") !== null,
    null,
    { timeout: 15000 }
  );
  const cityItems = (await win.locator(".settings-page .city-item").allInnerTexts()).map(clean);
  if (cityItems.length > 0) {
    log("A city results |", cityItems.slice(0, 4).join(" / "));
    expect(cityItems.every((t) => /[\u4e00-\u9fff]/.test(t) && !LATIN_RE.test(t)), "城市搜索结果全部为中文，无英文 / 拼音");
  } else {
    log("A city results | 当前网络不可用，跳过搜索结果文案校验");
  }
  await win.screenshot({ path: path.join(shots, "v04-p5-weather-cn.png") });

  await closeApp(app);
  app = null;

  /* ---- B. 区县城市展示：重庆市 · 渝中区 ---- */
  const yuzhong = {
    name: "渝中区",
    admin1: "重庆市",
    latitude: 29.5555987,
    longitude: 106.5653809,
    timezone: "Asia/Shanghai",
  };
  writeSettings(yuzhong);
  fs.writeFileSync(
    weatherFile,
    JSON.stringify({
      "29.56,106.57": fakeWeather(yuzhong, 88, Date.now()),
    }),
    "utf8"
  );

  opened = await openApp();
  app = opened.app;
  win = opened.win;
  const lineB = clean(await win.locator(".weather-line").innerText());
  log("B weather-line |", lineB);
  expect(lineB.includes("重庆市 · 渝中区"), "天气行按「重庆市 · 渝中区」展示");
  expect(lineB.includes("88°"), "中文城市命中本地新鲜天气缓存");
  expect(!LATIN_RE.test(lineB), "天气行无英文 / 拼音");

  await win.click(".weather-line");
  await win.waitForSelector(".weather-pop", { timeout: 5000 });
  const popCity = clean(await win.locator(".weather-pop-city").innerText());
  log("B popover city |", popCity);
  expect(popCity === "重庆市 · 渝中区", "天气详情弹层显示「重庆市 · 渝中区」");
  await win.click('.weather-pop button[aria-label="关闭天气详情"]');

  await win.click('.side-item:has-text("设置")');
  await win.waitForSelector(".settings-page", { timeout: 8000 });
  await win.waitForTimeout(300);
  const cityDescB = clean(await win.locator('.settings-row:has-text("当前城市") .settings-row-desc').innerText());
  const cityNameB = cityDescB.split(" · 数据来自")[0].trim();
  log("B settings city |", cityDescB);
  expect(cityNameB === "重庆市 · 渝中区" && !LATIN_RE.test(cityNameB), "设置页当前城市显示「重庆市 · 渝中区」且无英文");
  await win.screenshot({ path: path.join(shots, "v04-p5-weather-yuzhong.png") });
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  if (app) await closeApp(app);
  try {
    if (origSettingsRaw === null) fs.rmSync(settingsFile, { force: true });
    else fs.writeFileSync(settingsFile, origSettingsRaw, "utf8");
    if (origWeatherRaw === null) fs.rmSync(weatherFile, { force: true });
    else fs.writeFileSync(weatherFile, origWeatherRaw, "utf8");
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

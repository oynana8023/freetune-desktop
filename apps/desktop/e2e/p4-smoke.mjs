import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { appRoot, fixtures, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[p4]", ...a);
const shot = (name) => path.join(shots, name);
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(fixtures, { recursive: true });

const failures = [];
const expect = (cond, msg) => {
  log(cond ? `  ok  ${msg}` : `  FAIL ${msg}`);
  if (!cond) failures.push(msg);
};

/* ---------- 夹具：8 秒 16bit PCM WAV（440Hz 正弦）+ 一个不在音乐库里的 WAV ---------- */
function makeWav(file, seconds = 8, freq = 440) {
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
  return 44 + data.length;
}

const wavPath = path.join(fixtures, "p4-tone.wav");
const outsidePath = path.join(fixtures, "p4-outside.wav");
const wavSize = makeWav(wavPath, 8, 440);
makeWav(outsidePath, 1, 660);

// 媒体缓存每次从干净状态开始，保证「Range 透传不落缓存 → 完整拉取才写缓存」的断言有效
fs.rmSync(path.join(userData, "cache", "audio"), { recursive: true, force: true });
fs.rmSync(path.join(userData, "cache", "covers"), { recursive: true, force: true });

const localTrack = {
  id: wavPath,
  platform: "local",
  title: "p4-tone",
  artist: "本地文件",
  album: "本地音乐",
  duration: 0,
  path: wavPath,
};

/* ---------- 备份并写入测试状态 ---------- */
const libFile = path.join(userData, "library.json");
const origLibRaw = fs.existsSync(libFile) ? fs.readFileSync(libFile, "utf8") : null;
const baseLib = origLibRaw ? JSON.parse(origLibRaw) : {};
fs.writeFileSync(
  libFile,
  JSON.stringify(
    {
      favorites: baseLib.favorites ?? [],
      history: baseLib.history ?? [],
      playlists: [],
      localTracks: [localTrack],
    },
    null,
    2
  )
);

const settingsFile = path.join(userData, "settings.json");
const settings = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, "utf8")) : {};
const city = settings.city ?? { name: "重庆", latitude: 29.563, longitude: 106.5516, admin1: "重庆市", timezone: "Asia/Shanghai" };
const cityKey = `${city.latitude.toFixed(2)},${city.longitude.toFixed(2)}`;
const weatherFile = path.join(userData, "weather-cache.json");
const origWeatherRaw = fs.existsSync(weatherFile) ? fs.readFileSync(weatherFile, "utf8") : null;

const fakeWeather = (temp, updatedAt) => ({
  city,
  temperature: temp,
  apparent: temp,
  code: 1,
  isDay: true,
  windSpeed: 3,
  high: temp + 1,
  low: temp - 2,
  precipProb: 0,
  sunrise: "2026-12-17T07:30",
  sunset: "2026-12-17T17:50",
  days: [],
  updatedAt,
});

/* ---------- 启动 A：新鲜天气缓存命中 + 本地音乐 / 歌单 / 右键菜单 / 进度条 / 缓存协议 ---------- */
fs.writeFileSync(weatherFile, JSON.stringify({ [cityKey]: fakeWeather(99, Date.now()) }));
log("seeded | city:", city.name, cityKey, "| wav bytes:", wavSize);

let app = await electron.launch({ args: [appRoot], cwd: appRoot });
let win = null;
const pageErrors = [];
try {
  win = await app.firstWindow({ timeout: 30000 });
  win.on("pageerror", (e) => {
    pageErrors.push(String(e).slice(0, 300));
    log("pageerror:", String(e).slice(0, 300));
  });
  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) {
    await win.click(".modal .btn-quiet");
    await win.waitForSelector(".weather-line", { timeout: 20000 });
  }
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, {
    timeout: 30000,
  });

  /* ---- A. 天气：新鲜缓存命中（30 分钟内直接用缓存，不打网络） ---- */
  const lineA = clean(await win.locator(".weather-line").innerText());
  log("A weather-line:", lineA);
  expect(lineA.includes("99°"), `天气行命中本地缓存哨兵（99°）：${lineA}`);
  expect(fs.existsSync(weatherFile), "weather-cache.json 已落盘");
  await win.screenshot({ path: shot("p4-01-weather-cache.png") });

  /* ---- B. 设置 / 首屏资源 ---- */
  const info = await win.evaluate(() => window.freetune.app.info());
  const appInfo = info.ok ? info.data : null;
  log("B app.info | bootMs:", appInfo?.bootMs, "| memoryMB:", appInfo?.memoryMB, "| version:", appInfo?.version);
  expect(typeof appInfo?.bootMs === "number" && appInfo.bootMs >= 0, `冷启动耗时已采集 bootMs=${appInfo?.bootMs}`);
  expect(typeof appInfo?.memoryMB === "number" && appInfo.memoryMB > 0, `内存占用已采集 memoryMB=${appInfo?.memoryMB}`);

  /* ---- C. 本地音乐：列表 + 播放（ft-media://local）+ 进度微交互 ---- */
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 5000 });
  const tabs = (await win.locator(".lib-tab").allInnerTexts()).map(clean);
  log("C tabs:", tabs.join(" | "));
  expect(tabs.length === 5 && tabs.some((t) => t.includes("我的歌单")) && tabs.some((t) => t.includes("本地音乐")), "音乐库 5 个分类页签");
  await win.click('.lib-tab:has-text("本地音乐")');
  // 等行内容真正渲染出来再读文本（切页签瞬间可能先匹配到空行）
  await win.waitForFunction(() => (document.querySelector(".library-page .song-row")?.textContent || "").includes("p4-tone"), null, { timeout: 8000 });
  const localRow = win.locator(".library-page .song-row").first();
  // 行带 content-visibility:auto，未实际绘制时 innerText 为空；用 textContent 取文本
  const localText = clean(await localRow.textContent());
  log("C local row:", localText);
  expect(localText.includes("p4-tone"), "本地音乐列出预置的 WAV 曲目");

  await localRow.click();
  await win.waitForFunction(() => document.querySelector(".play-btn")?.getAttribute("aria-label") === "暂停", null, {
    timeout: 10000,
  });
  await win.waitForFunction(() => Number(document.querySelector(".player-progress")?.getAttribute("aria-valuenow") || 0) >= 1, null, {
    timeout: 8000,
  });
  const t1 = Number(await win.locator(".player-progress").getAttribute("aria-valuenow"));
  log("C local playing | aria-valuenow:", t1, "| mini title:", clean(await win.locator(".player-now").innerText()));
  expect(t1 >= 1, `本地 WAV 经 ft-media 协议播放且进度推进（${t1}s）`);
  await win.screenshot({ path: shot("p4-02-local-playing.png") });

  // 暂停后测试 hover 气泡 + 拖动定位
  await win.click(".play-btn");
  await win.waitForFunction(() => document.querySelector(".play-btn")?.getAttribute("aria-label") === "播放", null, { timeout: 5000 });
  const bar = await win.locator(".player-progress").boundingBox();
  expect(Boolean(bar), "进度条可见");
  await win.mouse.move(bar.x + bar.width * 0.25, bar.y + bar.height / 2);
  await win.waitForSelector(".seek-bubble", { timeout: 3000 });
  await win.waitForTimeout(250);
  const bubble = clean(await win.locator(".seek-bubble").innerText());
  log("C seek bubble @25%:", bubble);
  expect(/^0?0:0[12]$/.test(bubble), `hover 显示时间气泡（${bubble}）`);
  const thumbOpacity = await win.locator(".seek-thumb").evaluate((el) => getComputedStyle(el).opacity);
  expect(Number(thumbOpacity) > 0.9, `hover 显示进度圆点（opacity=${thumbOpacity}）`);
  await win.screenshot({ path: shot("p4-03-seek-hover.png") });

  // 指针拖动：按下 25% → 拖到 50% → 松开，应在 8s 曲目 ~4s 处
  await win.mouse.move(bar.x + bar.width * 0.25, bar.y + bar.height / 2);
  await win.mouse.down();
  await win.mouse.move(bar.x + bar.width * 0.5, bar.y + bar.height / 2, { steps: 5 });
  const dragClass = await win.locator(".player-progress").getAttribute("class");
  await win.mouse.up();
  await win.waitForFunction(
    () => {
      const v = Number(document.querySelector(".player-progress")?.getAttribute("aria-valuenow") || 0);
      return v >= 3 && v <= 5;
    },
    null,
    { timeout: 4000 }
  );
  const t2 = Number(await win.locator(".player-progress").getAttribute("aria-valuenow"));
  log("C drag -> aria-valuenow:", t2, "| class during drag:", dragClass);
  expect((dragClass || "").includes("is-drag"), "拖动中进度条带 is-drag 状态");
  expect(t2 >= 3 && t2 <= 5, `拖动到 50% 定位准确（${t2}s / 8s）`);
  await win.mouse.move(10, 300);

  /* ---- D. 右键 /「…」歌曲菜单（L5） ---- */
  await localRow.click({ button: "right" });
  await win.waitForSelector('.ctx-menu[role="menu"]', { timeout: 3000 });
  const menuItems = (await win.locator(".ctx-menu .ctx-item").allInnerTexts()).map(clean);
  log("D right-click menu:", menuItems.join(" | "));
  expect(menuItems.includes("播放") && menuItems.some((t) => t.includes("收藏")) && menuItems.some((t) => t.includes("添加到歌单")), "右键菜单含 播放 / 收藏 / 添加到歌单");
  await win.screenshot({ path: shot("p4-04-context-menu.png") });
  await win.keyboard.press("Escape");
  await win.waitForFunction(() => !document.querySelector(".ctx-menu"), null, { timeout: 3000 });
  expect(true, "Esc 关闭右键菜单");

  await localRow.hover();
  await localRow.locator(".song-more-btn").click();
  await win.waitForSelector('.ctx-menu[role="menu"]', { timeout: 3000 });
  await win.click(".ctx-item-sub");
  await win.waitForSelector(".ctx-sub", { timeout: 3000 });
  const subEmpty = clean(await win.locator(".ctx-sub").innerText());
  log("D submenu (no playlists):", subEmpty);
  expect(subEmpty.includes("还没有歌单"), "没有歌单时子菜单给出引导文案");
  await win.keyboard.press("Escape");
  await win.waitForFunction(() => !document.querySelector(".ctx-menu"), null, { timeout: 3000 });

  /* ---- E. 歌单：新建 → 添加 → 打开 → 移除 → 重命名 → 两次确认删除 ---- */
  const waitNoToast = () =>
    win.waitForFunction(() => !document.querySelector(".toast"), null, { timeout: 8000 }).catch(() => {});
  const toastHas = (kw) =>
    win.waitForFunction((k) => [...document.querySelectorAll(".toast")].some((t) => t.textContent.includes(k)), kw, {
      timeout: 5000,
    });

  await win.click('.lib-tab:has-text("我的歌单")');
  await win.waitForSelector(".playlists-view", { timeout: 5000 });
  await win.fill(".playlist-create input", "通勤路上");
  await win.click('.playlist-create button:has-text("新建歌单")');
  await win.waitForSelector(".playlist-item", { timeout: 5000 });
  await toastHas("已新建歌单");
  const plName1 = clean(await win.locator(".playlist-name").first().innerText());
  log("E created playlist:", plName1);
  expect(plName1 === "通勤路上", "新建歌单出现在列表");
  await win.screenshot({ path: shot("p4-05-playlist-created.png") });
  await waitNoToast();

  // 本地音乐 →「…」→ 添加到歌单 → 通勤路上
  await win.click('.lib-tab:has-text("本地音乐")');
  await win.waitForSelector(".library-page .song-row", { timeout: 5000 });
  const row2 = win.locator(".library-page .song-row").first();
  await row2.hover();
  await row2.locator(".song-more-btn").click();
  await win.waitForSelector(".ctx-menu", { timeout: 3000 });
  await win.click(".ctx-item-sub");
  await win.waitForSelector(".ctx-sub .ctx-item", { timeout: 3000 });
  await win.click('.ctx-sub .ctx-item:has-text("通勤路上")');
  await toastHas("已添加到歌单");
  await waitNoToast();
  let libNow = await win.evaluate(() => window.freetune.library.get());
  log("E after add | playlists:", JSON.stringify((libNow.ok ? libNow.data.playlists : []).map((p) => [p.name, p.items.length])));
  expect(libNow.ok && libNow.data.playlists[0]?.items?.length === 1, "歌曲已加入歌单（library 数据）");

  // 打开歌单 → 验证内容 → 从歌单移除
  await win.click('.lib-tab:has-text("我的歌单")');
  await win.waitForSelector(".playlist-open", { timeout: 5000 });
  await win.click(".playlist-open");
  await win.waitForSelector(".playlist-detail", { timeout: 5000 });
  expect((await win.locator(".playlist-detail .song-row").count()) === 1, "歌单详情显示 1 首歌");
  expect(clean(await win.locator(".playlist-detail-title").innerText()).includes("1 首"), "歌单详情计数 1 首");
  await win.screenshot({ path: shot("p4-06-playlist-detail.png") });

  const plRow = win.locator(".playlist-detail .song-row").first();
  await plRow.hover();
  await plRow.locator(".song-more-btn").click();
  await win.waitForSelector('.ctx-menu .ctx-item.is-danger:has-text("从歌单移除")', { timeout: 3000 });
  await win.click('.ctx-menu .ctx-item.is-danger:has-text("从歌单移除")');
  await toastHas("已从歌单移除");
  await win.waitForSelector(".playlist-detail .search-state", { timeout: 5000 });
  expect((await win.locator(".playlist-detail .song-row").count()) === 0, "从歌单移除后详情为空");
  await waitNoToast();

  // 返回 → 重命名 → 两次确认删除
  await win.click('.playlist-detail-head button:has-text("返回歌单")');
  await win.waitForSelector(".playlist-list", { timeout: 5000 });
  await win.click('.playlist-item-acts button:has-text("重命名")');
  await win.waitForSelector(".playlist-rename input", { timeout: 3000 });
  await win.fill(".playlist-rename input", "夜跑");
  await win.click('.playlist-rename button:has-text("保存")');
  await win.waitForFunction(() => document.querySelector(".playlist-name")?.textContent === "夜跑", null, { timeout: 5000 });
  expect(true, "重命名歌单生效（夜跑）");
  await win.screenshot({ path: shot("p4-07-playlist-renamed.png") });

  const delBtn = win.locator(".playlist-item-acts .settings-danger").first();
  await delBtn.click();
  await win.waitForFunction(() => document.querySelector(".playlist-item-acts .settings-danger")?.textContent.includes("再点一次确认"), null, { timeout: 3000 });
  await win.screenshot({ path: shot("p4-08-playlist-delete-confirm.png") });
  await delBtn.click();
  await win.waitForFunction(() => document.querySelectorAll(".playlist-item").length === 0, null, { timeout: 5000 });
  await toastHas("已删除歌单");
  expect(true, "两次确认删除歌单");
  libNow = await win.evaluate(() => window.freetune.library.get());
  expect(libNow.ok && libNow.data.playlists.length === 0, "library 中歌单已清空");
  const libFileNow = JSON.parse(fs.readFileSync(libFile, "utf8"));
  expect(libFileNow.playlists.length === 0, "library.json 已持久化删除结果");
  await waitNoToast();

  /* ---- F. 自定义协议：本地 Range 206 / 越权 403 / 在线音频与封面缓存 ---- */
  const proto = await win.evaluate(
    async ({ wav, outside }) => {
      const out = {};
      try {
        const local = "ft-media://local?p=" + encodeURIComponent(wav);
        const r1 = await fetch(local, { headers: { Range: "bytes=0-43" } });
        out.rangeStatus = r1.status;
        out.rangeHeader = r1.headers.get("content-range");
        out.rangeLen = (await r1.arrayBuffer()).byteLength;
        const r2 = await fetch(local);
        out.fullStatus = r2.status;
        out.fullLen = (await r2.arrayBuffer()).byteLength;
        const r3 = await fetch("ft-media://local?p=" + encodeURIComponent(outside));
        out.deniedStatus = r3.status;
        await r3.arrayBuffer().catch(() => {});
      } catch (e) {
        out.localError = String(e);
      }
      try {
        const boot = await window.freetune.plugins.bootstrap();
        const metas = boot.ok ? boot.data.metas : [];
        const meta = metas.find((m) => !m.failed && m.capabilities?.includes("search") && m.capabilities?.includes("play"));
        out.hasPlugin = Boolean(meta);
        if (meta) {
          const s = await window.freetune.plugins.search(meta.platform, "周杰伦", 1, "music");
          const list = s.ok ? (Array.isArray(s.data) ? s.data : s.data?.data ?? []) : [];
          const item = list[0];
          out.itemTitle = item?.title ?? null;
          if (item) {
            const src = await window.freetune.plugins.mediaSource(meta.platform, item, "high");
            const url = src.ok ? src.data?.url : null;
            out.url = url || null;
            out.artwork = item.artwork || null;
            if (url) {
              const a = await fetch("ft-media://audio?u=" + encodeURIComponent(url), {
                headers: { Range: "bytes=0-1023" },
                signal: AbortSignal.timeout(20000),
              });
              out.audioRangeStatus = a.status;
              await a.arrayBuffer();
            }
          }
        }
      } catch (e) {
        out.remoteError = String(e);
      }
      return out;
    },
    { wav: wavPath, outside: outsidePath }
  );
  log("F protocols:", JSON.stringify(proto));
  expect(proto.rangeStatus === 206 && proto.rangeHeader === `bytes 0-43/${wavSize}` && proto.rangeLen === 44, `本地音频 Range → 206 ${proto.rangeHeader}`);
  expect(proto.fullStatus === 200 && proto.fullLen === wavSize, "本地音频整段 → 200 且长度一致");
  expect(proto.deniedStatus === 403, "不在音乐库的本地路径被拒绝（403）");
  const audioCacheDir = path.join(userData, "cache", "audio");
  const coverCacheDir = path.join(userData, "cache", "covers");
  if (proto.hasPlugin && proto.url) {
    const key = crypto.createHash("sha1").update(proto.url, "utf8").digest("hex");
    const listCache = () =>
      fs.existsSync(audioCacheDir)
        ? fs.readdirSync(audioCacheDir).filter((n) => n.startsWith(key))
        : [];
    const afterRange = listCache();
    log("F audio cache files after Range:", afterRange.join(",") || "(none)");
    expect(proto.audioRangeStatus === 206 && afterRange.length === 0, "在线音频 Range 透传不落缓存");
    const full = await win.evaluate(
      async ({ url, artwork }) => {
        const out = {};
        const b = await fetch("ft-media://audio?u=" + encodeURIComponent(url), { signal: AbortSignal.timeout(60000) });
        out.audioFullStatus = b.status;
        out.audioBytes = (await b.arrayBuffer()).byteLength;
        if (artwork) {
          const c = await fetch("ft-cover://img?u=" + encodeURIComponent(artwork), { signal: AbortSignal.timeout(20000) });
          out.coverStatus = c.status;
          out.coverBytes = (await c.arrayBuffer()).byteLength;
        }
        return out;
      },
      { url: proto.url, artwork: proto.artwork }
    );
    log("F full fetch:", JSON.stringify(full));
    const afterFull = listCache();
    log("F audio cache files after full:", afterFull.join(",") || "(none)");
    expect(full.audioFullStatus === 200 && afterFull.some((n) => !n.endsWith(".json") && !n.endsWith(".part")), `完整拉取后写入音频缓存（${full.audioBytes} bytes）`);
    expect(full.coverStatus === 200 && (full.coverBytes || 0) > 0 && fs.existsSync(coverCacheDir) && fs.readdirSync(coverCacheDir).length > 0, `封面经 ft-cover 缓存（${full.coverBytes} bytes）`);
  } else {
    log("F skip remote cache checks | hasPlugin:", proto.hasPlugin, "| remoteError:", proto.remoteError || "(none)");
  }
  const stats = await win.evaluate(() => window.freetune.cache.stats());
  log("F cache.stats:", JSON.stringify(stats.ok ? stats.data : stats));
  expect(stats.ok && typeof stats.data?.audioMB === "number" && typeof stats.data?.coversMB === "number", "缓存统计 IPC 可用");

  /* ---- G. 托盘 / 全局快捷键 / 日志 ---- */
  const logFile = path.join(userData, "logs", "main.jsonl");
  const logText = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
  const hasTray = logText.includes('"scope":"tray"') && logText.includes("托盘已创建");
  const hasShortcut = logText.includes('"scope":"shortcut"') && logText.includes("全局快捷键已注册");
  const hasBoot = logText.includes('"scope":"boot"');
  log("G logs | tray:", hasTray, "| shortcut:", hasShortcut, "| boot:", hasBoot);
  expect(hasTray, "托盘创建成功（主日志）");
  expect(hasShortcut, "全局快捷键注册成功（主日志）");
  expect(hasBoot, "冷启动耗时写入主日志");
  expect(fs.statSync(logFile).size <= 2 * 1024 * 1024, "主日志单文件 ≤ 2MB（超过即轮转）");

  expect(pageErrors.length === 0, `无渲染进程 pageerror（${pageErrors.length}）`);
  log("pageerrors:", pageErrors.length, "| failures:", failures.length);
} catch (e) {
  log("FAILED:", e?.stack || e);
  failures.push("exception: " + String(e?.message || e));
  try {
    if (win) await win.screenshot({ path: shot("99-p4-failure.png") });
  } catch {}
} finally {
  await app.close().catch(() => {});
}

/* ---------- 启动 B：过期缓存 + 断网判定（有网则刷新缓存，无网则回退旧缓存并标 stale） ---------- */
try {
  const oldAt = Date.now() - 60 * 60 * 1000;
  fs.writeFileSync(weatherFile, JSON.stringify({ [cityKey]: fakeWeather(77, oldAt) }));
  app = await electron.launch({ args: [appRoot], cwd: appRoot });
  win = await app.firstWindow({ timeout: 30000 });
  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForSelector(".weather-line", { timeout: 20000 });
  await win.waitForTimeout(600);
  const lineB = clean(await win.locator(".weather-line").innerText());
  log("B(relaunch) weather-line:", lineB);
  if (lineB.includes("77°")) {
    await win.click(".weather-line");
    await win.waitForSelector(".weather-pop", { timeout: 3000 }).catch(() => {});
    const popText = clean(await win.locator(".weather-pop, .weather-popover, [role='dialog']").first().innerText().catch(() => ""));
    log("B(relaunch) offline popover:", popText.slice(0, 120));
    expect(popText.includes("离线缓存"), "网络不可用时回退过期缓存并标注「离线缓存」");
    await win.screenshot({ path: shot("p4-09-weather-stale.png") });
  } else {
    const cacheNow = JSON.parse(fs.readFileSync(weatherFile, "utf8"))[cityKey];
    log("B(relaunch) refreshed cache updatedAt newer:", cacheNow.updatedAt > oldAt, "| temp:", cacheNow.temperature);
    expect(cacheNow.updatedAt > oldAt && !cacheNow.stale, "过期缓存触发联网刷新并回写 weather-cache.json");
  }
} catch (e) {
  log("FAILED(B):", e?.stack || e);
  failures.push("exception(B): " + String(e?.message || e));
} finally {
  await app?.close().catch(() => {});
  if (origWeatherRaw === null) fs.rmSync(weatherFile, { force: true });
  else fs.writeFileSync(weatherFile, origWeatherRaw);
  if (origLibRaw === null) fs.rmSync(libFile, { force: true });
  else fs.writeFileSync(libFile, origLibRaw);
  log("DONE failures:", failures.length);
  if (failures.length) process.exitCode = 1;
}

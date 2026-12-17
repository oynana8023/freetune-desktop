import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import { appRoot, repo, shots } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[p2]", ...a);
const shot = (name) => path.join(shots, name);
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

const app = await electron.launch({ args: [appRoot], cwd: appRoot });
try {
  const win = await app.firstWindow({ timeout: 30000 });
  const pageErrors = [];
  win.on("pageerror", (e) => {
    pageErrors.push(String(e).slice(0, 300));
    log("pageerror:", String(e).slice(0, 300));
  });

  const toastsText = async () => (await win.locator(".toast").allInnerTexts()).map(clean);

  await win.waitForSelector(".modal, .weather-line", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });

  /* ================= A. 发现页：推荐歌单 + 排行榜 ================= */
  const REC = '.discover-sec[aria-label="推荐歌单"]';
  await win.waitForSelector(`${REC} .tag-chip`, { timeout: 45000 });
  await win.waitForSelector(`${REC} .media-card`, { timeout: 45000 });
  await win.waitForSelector(".rank-group .media-card", { timeout: 45000 });
  await win.waitForTimeout(1800);
  const tagCount = await win.locator(`${REC} .tag-chip`).count();
  const recCount = await win.locator(`${REC} .media-card`).count();
  log("A discover | tags:", tagCount, "| recommend cards:", recCount, "| sec-tag:", clean(await win.textContent(`${REC} .discover-sec-tag`)));
  log("A ranks | groups:", await win.locator(".rank-group").count(), "| subs:", (await win.locator(".discover-sub").allInnerTexts()).map(clean).join(" / "), "| cards:", await win.locator(".rank-group .media-card").count());
  await win.screenshot({ path: shot("p2-01-discover.png") });
  await win.locator(".content").evaluate((el) => { el.scrollTop = 380; });
  await win.waitForTimeout(900);
  await win.screenshot({ path: shot("p2-02-discover-grid.png") });

  // 切标签
  if (tagCount > 2) {
    await win.locator(`${REC} .tag-chip`).nth(2).click();
    await win.waitForTimeout(2200);
    log("A tag switch ->", clean(await win.textContent(`${REC} .discover-sec-tag`)), "| cards:", await win.locator(`${REC} .media-card`).count());
    await win.locator(`${REC} .tag-chip`).first().click();
    await win.waitForFunction(() => document.querySelectorAll('.discover-sec[aria-label="推荐歌单"] .media-card.is-sheet, .discover-sec[aria-label="推荐歌单"] .media-card.is-album').length >= 4, null, { timeout: 20000 });
    await win.waitForTimeout(600);
  }

  // 封面加载情况（抽查第一张卡片）
  const coverOk = await win.locator(".discover-sec .media-card img").first().evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false);
  log("A cover img loaded:", coverOk);

  /* ================= B. 歌单详情 ================= */
  const sheetCard = win.locator(".discover-sec .media-card.is-sheet").first();
  await sheetCard.scrollIntoViewIfNeeded();
  const sheetCardTitle = clean(await sheetCard.locator(".media-card-title").innerText());
  await sheetCard.click();
  await win.waitForSelector(".detail-page", { timeout: 8000 });
  await win.waitForFunction(() => {
    const d = document.querySelector(".detail-page");
    return Boolean(d && (d.querySelectorAll(".song-row").length > 0 || d.querySelector(".search-state.is-error")));
  }, null, { timeout: 30000 });
  const detTitle = clean(await win.textContent(".detail-title"));
  const detRows = await win.locator(".detail-page .song-row").count();
  log("B playlist detail | card:", sheetCardTitle, "| title:", detTitle, "| kicker:", clean(await win.textContent(".detail-kicker")), "| rows:", detRows, "| count:", clean(await win.locator(".detail-count").textContent().catch(() => "(none)")), "| cover:", await win.locator(".detail-cover img").count());
  if (detRows > 0) log("B first row:", clean(await win.locator(".detail-page .song-row").first().innerText()).slice(0, 70));
  await win.waitForTimeout(800);
  await win.screenshot({ path: shot("p2-03-detail-playlist.png") });
  await win.click(".detail-back");
  await win.waitForSelector(".detail-page", { state: "detached", timeout: 5000 });
  const restoredScroll = await win.locator(".content").evaluate((el) => el.scrollTop);
  log("B back -> scroll restored:", Math.round(restoredScroll), "| hidden view visible:", await win.locator(".content-view").isVisible());

  /* ================= C. 榜单详情 ================= */
  const rankCard = win.locator(".rank-group .media-card.is-rank").first();
  await rankCard.scrollIntoViewIfNeeded();
  const rankCardTitle = clean(await rankCard.locator(".media-card-title").innerText());
  await rankCard.click();
  await win.waitForSelector(".detail-page", { timeout: 8000 });
  await win.waitForFunction(() => {
    const d = document.querySelector(".detail-page");
    return Boolean(d && (d.querySelectorAll(".song-row").length > 0 || d.querySelector(".search-state")));
  }, null, { timeout: 30000 });
  log("C rank detail | card:", rankCardTitle, "| title:", clean(await win.textContent(".detail-title")), "| kicker:", clean(await win.textContent(".detail-kicker")), "| rows:", await win.locator(".detail-page .song-row").count(), "| state:", clean(await win.locator(".detail-page .search-state").textContent().catch(() => "")).slice(0, 60));
  await win.waitForTimeout(700);
  await win.screenshot({ path: shot("p2-04-detail-rank.png") });
  await win.click(".detail-back");
  await win.waitForSelector(".detail-page", { state: "detached", timeout: 5000 });

  /* ================= D. 链接导入 ================= */
  await win.locator(".content").evaluate((el) => { el.scrollTop = 0; });
  await win.click(".discover-import");
  await win.waitForSelector(".modal-wide", { timeout: 5000 });
  await win.waitForTimeout(300);
  await win.screenshot({ path: shot("p2-05-import-empty.png") });
  await win.fill(".import-input", "https://music.example.com/playlist/1");
  await win.click(".import-form .btn-primary");
  await win.waitForSelector(".import-result", { timeout: 15000 });
  const impRows = await win.locator(".import-row").count();
  log("D import | summary:", clean(await win.textContent(".import-summary")), "| rows:", impRows, "| first:", clean(await win.locator(".import-row").first().innerText()));
  await win.waitForTimeout(300);
  await win.screenshot({ path: shot("p2-06-import-result.png") });

  // 加入队列
  await win.click('.import-result .modal-actions .btn-quiet:has-text("加入队列")');
  await win.waitForSelector(".modal-wide", { state: "detached", timeout: 4000 });
  await win.waitForTimeout(400);
  log("D enqueue toasts:", JSON.stringify(await toastsText()));
  await win.waitForTimeout(3400);

  // 播放全部 → 开始播放
  await win.click(".discover-import");
  await win.waitForSelector(".modal-wide", { timeout: 5000 });
  await win.fill(".import-input", "https://music.example.com/song/2");
  await win.click(".import-form .btn-primary");
  await win.waitForSelector(".import-result", { timeout: 15000 });
  log("D single import summary:", clean(await win.textContent(".import-summary")), "| rows:", await win.locator(".import-row").count());
  await win.click('.import-result .modal-actions .btn-primary:has-text("播放")');
  await win.waitForSelector(".modal-wide", { state: "detached", timeout: 4000 });
  let importPlayed = false;
  {
    const deadline = Date.now() + 16000;
    while (Date.now() < deadline) {
      const label = await win.locator(".player .play-btn").getAttribute("aria-label");
      const ts = await toastsText();
      if (label === "暂停") { importPlayed = true; break; }
      if (ts.length) { log("D toast during play:", JSON.stringify(ts)); await win.waitForTimeout(3400); break; }
      await win.waitForTimeout(400);
    }
  }
  log("D import play started:", importPlayed, "| player:", clean(await win.textContent(".player-title")), "| toasts:", JSON.stringify(await toastsText()));
  await win.waitForTimeout(1500);
  await win.screenshot({ path: shot("p2-07-now-playing-import.png") });

  /* ================= E. 搜索页：类型标签 + 歌单/歌手/专辑/写真详情 ================= */
  await win.click('.side-item:has-text("搜索")');
  await win.waitForSelector(".search-page .search-bar", { timeout: 5000 });
  await win.waitForTimeout(500);
  const tabs0 = (await win.locator(".search-tabs .lib-tab").allInnerTexts()).map(clean);
  log("E search tabs (default):", tabs0.join(" / "), "| source:", await win.locator(".search-source").inputValue());
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForFunction(() => {
    const p = document.querySelector(".search-page");
    return Boolean(p && (p.querySelectorAll(".song-row").length > 0 || p.querySelector(".search-state.is-error") || (p.querySelector(".search-state") && !p.querySelector(".search-state[role=status]"))));
  }, null, { timeout: 30000 });
  await win.waitForTimeout(800);
  log("E music | count:", clean(await win.locator(".search-count").textContent().catch(() => "(none)")), "| rows:", await win.locator(".search-page .song-row").count(), "| mv badges:", await win.locator(".search-page .song-mv-btn").count());
  await win.screenshot({ path: shot("p2-08-search-music.png") });

  // 歌词
  await win.click('.search-tabs .lib-tab:has-text("歌词")');
  await win.waitForSelector(".search-page .song-match", { timeout: 20000 }).catch(() => {});
  await win.waitForTimeout(600);
  log("E lyric | matches:", await win.locator(".search-page .song-match").count(), "| first:", clean(await win.locator(".search-page .song-match").first().textContent().catch(() => "(none)")).slice(0, 50));

  // 歌单
  await win.click('.search-tabs .lib-tab:has-text("歌单")');
  await win.waitForSelector(".search-page .media-card.is-sheet", { timeout: 20000 });
  await win.waitForTimeout(700);
  const sheetN = await win.locator(".search-page .media-card.is-sheet").count();
  log("E sheet | cards:", sheetN, "| first:", clean(await win.locator(".search-page .media-card.is-sheet .media-card-title").first().innerText()));
  await win.screenshot({ path: shot("p2-09-search-sheet.png") });
  await win.locator(".search-page .media-card.is-sheet").first().click();
  await win.waitForSelector(".detail-page", { timeout: 8000 });
  await win.waitForFunction(() => {
    const d = document.querySelector(".detail-page");
    return Boolean(d && (d.querySelectorAll(".song-row").length > 0 || d.querySelector(".search-state")));
  }, null, { timeout: 30000 });
  await win.waitForTimeout(500);
  log("E search->detail | title:", clean(await win.textContent(".detail-title")), "| kicker:", clean(await win.textContent(".detail-kicker")), "| rows:", await win.locator(".detail-page .song-row").count());
  await win.screenshot({ path: shot("p2-10-detail-from-search.png") });
  await win.keyboard.press("Escape");
  await win.waitForSelector(".detail-page", { state: "detached", timeout: 5000 });
  await win.waitForTimeout(400);
  log("E back to search (Esc) | cards preserved:", await win.locator(".search-page .media-card.is-sheet").count(), "| active tab:", clean(await win.locator(".search-tabs .lib-tab.is-active").innerText()));

  // 切到网易云：歌手 → 作品/专辑/写真 → 嵌套专辑详情 → 逐级返回
  await win.selectOption(".search-source", "ne-source");
  await win.waitForTimeout(600);
  await win.click('.search-tabs .lib-tab:has-text("歌手")');
  await win.fill(".search-bar input", "周杰伦");
  await win.press(".search-bar input", "Enter");
  await win.waitForSelector(".search-page .media-card.is-artist", { timeout: 25000 });
  await win.waitForTimeout(800);
  log("E artist search | cards:", await win.locator(".search-page .media-card.is-artist").count(), "| first:", clean(await win.locator(".search-page .media-card.is-artist .media-card-title").first().innerText()), "| meta:", clean(await win.locator(".search-page .media-card.is-artist .media-card-meta").first().innerText().catch(() => "")));
  await win.screenshot({ path: shot("p2-11-search-artist.png") });
  await win.locator(".search-page .media-card.is-artist").first().click();
  await win.waitForSelector(".detail-page .detail-tabs", { timeout: 8000 });
  await win.waitForFunction(() => {
    const d = document.querySelector(".detail-page");
    return Boolean(d && (d.querySelectorAll(".song-row").length > 0 || d.querySelector(".search-state")));
  }, null, { timeout: 30000 });
  await win.waitForTimeout(900);
  const artistTitle = clean(await win.textContent(".detail-title"));
  log("E artist detail | title:", artistTitle, "| kicker:", clean(await win.textContent(".detail-kicker")), "| tabs:", (await win.locator(".detail-tabs .lib-tab").allInnerTexts()).map(clean).join("/"), "| rows:", await win.locator(".detail-page .song-row").count());
  await win.screenshot({ path: shot("p2-12-detail-artist.png") });

  await win.click('.detail-tabs .lib-tab:has-text("专辑")');
  await win.waitForFunction(() => {
    const d = document.querySelector(".detail-page");
    return Boolean(d && (d.querySelectorAll(".media-card.is-album").length > 0 || d.querySelector(".search-state")));
  }, null, { timeout: 25000 });
  await win.waitForTimeout(900);
  const albumN = await win.locator(".detail-page .media-card.is-album").count();
  log("E artist albums | cards:", albumN, "| state:", clean(await win.locator(".detail-page .search-state").textContent().catch(() => "")).slice(0, 50));
  await win.screenshot({ path: shot("p2-13-detail-artist-albums.png") });

  await win.click('.detail-tabs .lib-tab:has-text("写真")');
  await win.waitForFunction(() => {
    const d = document.querySelector(".detail-page");
    return Boolean(d && (d.querySelectorAll(".photo-card").length > 0 || d.querySelector(".search-state")));
  }, null, { timeout: 25000 });
  await win.waitForTimeout(1200);
  log("E artist photos | cards:", await win.locator(".detail-page .photo-card").count(), "| cap:", clean(await win.locator(".detail-page .photo-card figcaption").first().textContent().catch(() => "")));
  await win.screenshot({ path: shot("p2-14-detail-artist-photos.png") });

  if (albumN > 0) {
    await win.click('.detail-tabs .lib-tab:has-text("专辑")');
    await win.waitForSelector(".detail-page .media-card.is-album", { timeout: 15000 });
    await win.waitForTimeout(500);
    const albName = clean(await win.locator(".detail-page .media-card.is-album .media-card-title").first().innerText());
    await win.locator(".detail-page .media-card.is-album").first().click();
    await win.waitForFunction((_prev) => {
      const d = document.querySelector(".detail-page");
      return Boolean(d && d.querySelector(".detail-kicker")?.textContent?.includes("专辑"));
    }, albName, { timeout: 8000 });
    await win.waitForFunction(() => {
      const d = document.querySelector(".detail-page");
      return Boolean(d && (d.querySelectorAll(".song-row").length > 0 || d.querySelector(".search-state")));
    }, null, { timeout: 25000 });
    await win.waitForTimeout(600);
    log("E nested album | from:", albName, "| title:", clean(await win.textContent(".detail-title")), "| kicker:", clean(await win.textContent(".detail-kicker")), "| rows:", await win.locator(".detail-page .song-row").count());
    await win.screenshot({ path: shot("p2-15-detail-album.png") });
    await win.click(".detail-back");
    await win.waitForFunction((t) => document.querySelector(".detail-title")?.textContent === t, artistTitle, { timeout: 6000 });
    log("E nested back -> artist detail:", clean(await win.textContent(".detail-kicker")));
    await win.waitForFunction(() => {
      const d = document.querySelector(".detail-page");
      return Boolean(d && (d.querySelectorAll(".media-card.is-album").length > 0 || d.querySelector(".search-state")));
    }, null, { timeout: 20000 });
  }
  await win.click(".detail-back");
  await win.waitForSelector(".detail-page", { state: "detached", timeout: 5000 });
  await win.waitForTimeout(400);
  log("E outermost back -> search artist cards:", await win.locator(".search-page .media-card.is-artist").count());

  /* ================= F. MV 剧场 ================= */
  await win.click('.search-tabs .lib-tab:has-text("MV")');
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForSelector(".search-page .media-card.is-mv", { timeout: 25000 });
  await win.waitForTimeout(900);
  log("F mv search (ne) | cards:", await win.locator(".search-page .media-card.is-mv").count(), "| first:", clean(await win.locator(".search-page .media-card.is-mv .media-card-title").first().innerText()), "| meta:", clean(await win.locator(".search-page .media-card.is-mv .media-card-meta").first().innerText().catch(() => "")), "| dur:", clean(await win.locator(".search-page .media-card.is-mv .media-card-dur").first().innerText().catch(() => "")));
  await win.screenshot({ path: shot("p2-16-search-mv.png") });
  const audioBefore = await win.locator(".player .play-btn").getAttribute("aria-label");
  await win.locator(".search-page .media-card.is-mv").first().click();
  await win.waitForSelector(".mv-theater", { timeout: 8000 });
  await win.waitForFunction(() => {
    const t = document.querySelector(".mv-theater");
    return Boolean(t && (t.querySelector(".mv-video") || t.querySelector(".mv-state[role=alert]")));
  }, null, { timeout: 30000 });
  await win.waitForTimeout(2600);
  const mvReady = await win.locator(".mv-video").count();
  if (mvReady) {
    const vinfo = await win.locator(".mv-video").evaluate((v) => ({ ready: v.readyState, t: Math.round(v.currentTime * 10) / 10, paused: v.paused, w: v.videoWidth, h: v.videoHeight, err: v.error ? v.error.code : 0 })).catch((e) => ({ err: String(e).slice(0, 80) }));
    log("F mv video | before:", audioBefore, "| during:", await win.locator(".player .play-btn").getAttribute("aria-label"), "| video:", JSON.stringify(vinfo), "| title:", clean(await win.locator(".mv-title").innerText()).slice(0, 50));
    await win.mouse.move(640, 420);
    await win.waitForTimeout(350);
    await win.screenshot({ path: shot("p2-17-mv-theater.png") });
    // 暂停 → 大播放键出现；继续
    await win.click('.mv-ctrl-btn[aria-label="暂停 MV"]');
    await win.waitForSelector(".mv-big-play", { timeout: 3000 });
    log("F mv paused | big play shown:", await win.locator(".mv-big-play").count());
    await win.mouse.move(650, 430);
    await win.waitForTimeout(200);
    await win.screenshot({ path: shot("p2-18-mv-paused.png") });
    await win.click(".mv-big-play");
    await win.waitForTimeout(600);
    log("F mv resumed | big play gone:", (await win.locator(".mv-big-play").count()) === 0, "| paused:", await win.locator(".mv-video").evaluate((v) => v.paused));
  } else {
    log("F mv error state |", clean(await win.locator(".mv-state-title").innerText()), "|", clean(await win.locator(".mv-state-desc").innerText()).slice(0, 100));
    await win.screenshot({ path: shot("p2-17-mv-error.png") });
  }
  await win.keyboard.press("Escape");
  await win.waitForSelector(".mv-theater", { state: "detached", timeout: 5000 });
  // 关闭后续播
  if (audioBefore === "暂停") {
    await win.waitForFunction(() => document.querySelector(".player .play-btn")?.getAttribute("aria-label") === "暂停", null, { timeout: 8000 }).catch(() => {});
  }
  log("F after close | audio:", audioBefore, "->", await win.locator(".player .play-btn").getAttribute("aria-label"), "| toasts:", JSON.stringify(await toastsText()));

  // 歌曲行 MV 徽标（demo-full：本地模拟 MV 列表 + 公网示例视频）
  await win.selectOption(".search-source", "demo-full");
  await win.waitForTimeout(500);
  await win.click('.search-tabs .lib-tab:has-text("单曲")');
  await win.fill(".search-bar input", "晨光");
  await win.press(".search-bar input", "Enter");
  await win.waitForSelector(".search-page .song-mv-btn", { timeout: 15000 });
  await win.waitForTimeout(500);
  log("F demo search | rows:", await win.locator(".search-page .song-row").count(), "| mv badges:", await win.locator(".search-page .song-mv-btn").count());
  await win.click(".search-page .song-mv-btn");
  await win.waitForSelector(".mv-theater", { timeout: 8000 });
  await win.waitForFunction(() => {
    const t = document.querySelector(".mv-theater");
    return Boolean(t && (t.querySelector(".mv-video") || t.querySelector(".mv-state[role=alert]")));
  }, null, { timeout: 30000 });
  await win.waitForTimeout(2000);
  if (await win.locator(".mv-video").count()) {
    const v2 = await win.locator(".mv-video").evaluate((v) => ({ ready: v.readyState, t: Math.round(v.currentTime * 10) / 10, paused: v.paused, err: v.error ? v.error.code : 0 })).catch(() => ({}));
    log("F demo mv video |", JSON.stringify(v2), "| title:", clean(await win.locator(".mv-title").innerText()).slice(0, 50));
    await win.mouse.move(640, 420);
    await win.waitForTimeout(300);
    await win.screenshot({ path: shot("p2-19-mv-demo.png") });
    await win.click('.mv-close');
  } else {
    log("F demo mv state |", clean(await win.locator(".mv-state-title").innerText()), "|", clean(await win.locator(".mv-state-desc").innerText()).slice(0, 100), "| actions:", (await win.locator(".mv-state-actions .mv-btn").allInnerTexts()).map(clean).join("/"));
    await win.screenshot({ path: shot("p2-19-mv-demo-error.png") });
    await win.locator(".mv-state-actions .mv-btn").last().click();
  }
  await win.waitForSelector(".mv-theater", { state: "detached", timeout: 5000 });
  log("F demo mv closed | audio:", await win.locator(".player .play-btn").getAttribute("aria-label"));

  /* ================= G. 评论抽屉（kg-lite 真实） ================= */
  await win.selectOption(".search-source", "kg-lite");
  await win.waitForTimeout(500);
  await win.fill(".search-bar input", "晴天");
  await win.press(".search-bar input", "Enter");
  await win.waitForFunction(() => document.querySelectorAll(".search-page .song-row").length > 0, null, { timeout: 25000 });
  await win.waitForTimeout(600);
  let kgPlaying = false;
  {
    const rows = win.locator(".search-page .song-row");
    const n = Math.min(await rows.count(), 6);
    for (let i = 0; i < n && !kgPlaying; i += 1) {
      await rows.nth(i).click();
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const label = await win.locator(".player .play-btn").getAttribute("aria-label");
        const ts = await toastsText();
        if (label === "暂停" && !ts.length) { kgPlaying = true; break; }
        if (ts.length) { log("G row", i + 1, "toast:", JSON.stringify(ts)); await win.waitForTimeout(3400); break; }
        await win.waitForTimeout(350);
      }
    }
  }
  log("G kg-lite playing:", kgPlaying, "|", clean(await win.textContent(".player-title")).slice(0, 50));
  if (kgPlaying) {
    await win.click('.player-side .icon-btn[aria-label="评论"]');
    await win.waitForSelector(".drawer-comments.is-open", { timeout: 5000 });
    await win.waitForFunction(() => {
      const d = document.querySelector(".drawer-comments");
      return Boolean(d && (d.querySelectorAll(".comment").length > 0 || d.querySelector(".drawer-state")));
    }, null, { timeout: 25000 });
    await win.waitForTimeout(1000);
    const cN = await win.locator(".drawer-comments .comment-list > .comment").count();
    log("G comments | title:", clean(await win.locator(".drawer-comments .drawer-title").innerText()).slice(0, 40), "| top-level:", cN, "| first:", clean(await win.locator(".drawer-comments .comment-name").first().innerText().catch(() => "(none)")), "| time:", clean(await win.locator(".drawer-comments .comment-time").first().innerText().catch(() => "")), "| text:", clean(await win.locator(".drawer-comments .comment-text").first().innerText().catch(() => "")).slice(0, 40));
    await win.screenshot({ path: shot("p2-20-comments.png") });
    if (await win.locator('.drawer-comments .sec-more .btn-quiet').count()) {
      await win.click(".drawer-comments .sec-more .btn-quiet");
      await win.waitForTimeout(2200);
      log("G load more | top-level:", await win.locator(".drawer-comments .comment-list > .comment").count());
    }
    await win.click('.drawer-comments .icon-btn[aria-label="关闭评论"]');
    await win.waitForSelector(".drawer-comments.is-open", { state: "detached", timeout: 3000 }).catch(() => {});
    log("G closed | open:", await win.locator(".drawer-comments.is-open").count());

    // 舞台内的评论抽屉（抬升）
    await win.click('.player-side .icon-btn[aria-label="播放舞台"]');
    await win.waitForSelector(".stage", { timeout: 5000 });
    await win.waitForTimeout(900);
    await win.click('.stage .stage-imm-btn[aria-label="评论"]');
    await win.waitForSelector(".drawer-comments.is-open.is-elevated", { timeout: 4000 });
    await win.waitForFunction(() => document.querySelectorAll(".drawer-comments .comment").length > 0 || document.querySelector(".drawer-comments .drawer-state"), null, { timeout: 20000 }).catch(() => {});
    await win.waitForTimeout(700);
    log("G stage comments | elevated open:", await win.locator(".drawer-comments.is-open.is-elevated").count(), "| comments:", await win.locator(".drawer-comments .comment").count());
    await win.screenshot({ path: shot("p2-21-stage-comments.png") });
    await win.keyboard.press("Escape");
    await win.waitForTimeout(500);
    log("G esc #1 | comments open:", await win.locator(".drawer-comments.is-open").count(), "| stage still open:", await win.locator(".stage").count());
    await win.keyboard.press("Escape");
    await win.waitForTimeout(500);
    log("G esc #2 | stage open:", await win.locator(".stage").count());
    if (await win.locator(".stage").count()) {
      await win.click('.stage .icon-btn[aria-label="收起播放舞台"]');
      await win.waitForSelector(".stage", { state: "detached", timeout: 4000 });
    }
  } else {
    await win.screenshot({ path: shot("p2-20-comments-skipped.png") });
    log("G SKIPPED: no playable kg-lite row");
  }

  /* ================= H. 插件中心：能力徽章 / 检查更新 / 登录 ================= */
  await win.click('.side-item:has-text("插件中心")');
  await win.waitForSelector(".plugin-center .pc-card", { timeout: 8000 });
  await win.waitForTimeout(1500);
  const cards = await win.locator(".pc-card").count();
  log("H plugin center | cards:", cards, "| manifest:", clean(await win.locator(".pc-sub-meta").innerText()));
  for (let i = 0; i < cards; i += 1) {
    const c = win.locator(".pc-card").nth(i);
    log("H  -", clean(await c.locator(".pc-name").innerText()), clean(await c.locator(".pc-ver").innerText()), "|", clean(await c.locator(".pc-platform").innerText()), "|", clean(await c.locator(".pc-status").innerText()), "| caps:", (await c.locator(".pc-cap").allInnerTexts()).map(clean).join(","));
  }
  await win.screenshot({ path: shot("p2-22-plugin-center.png") });
  await win.locator(".content").evaluate((el) => { el.scrollTop = 420; });
  await win.waitForTimeout(500);
  await win.screenshot({ path: shot("p2-23-plugin-center-cards.png") });

  // 检查更新
  await win.locator(".content").evaluate((el) => { el.scrollTop = 0; });
  await win.waitForTimeout(300);
  await win.click(".pc-sub .btn-quiet");
  await win.waitForFunction(() => document.querySelectorAll(".toast").length > 0, null, { timeout: 15000 });
  await win.waitForTimeout(300);
  log("H refresh toast:", JSON.stringify(await toastsText()));
  await win.waitForTimeout(3400);

  // demo-full 模拟扫码登录（自动完成）
  await win.click('.pc-card:has-text("示例全能力音源") .pc-act:has-text("登录")');
  await win.waitForSelector(".modal-login", { timeout: 5000 });
  await win.waitForSelector(".modal-login .qr-box img", { timeout: 12000 });
  log("H demo login | qr src:", (await win.locator(".modal-login .qr-box img").getAttribute("src"))?.slice(0, 48), "| status:", clean(await win.locator(".login-status").innerText().catch(() => "")), "| hint:", clean(await win.locator(".login-hint").innerText()).slice(0, 40));
  await win.screenshot({ path: shot("p2-24-login-demo.png") });
  await win.waitForSelector(".modal-login", { state: "detached", timeout: 25000 });
  await win.waitForTimeout(600);
  log("H demo login done | toast:", JSON.stringify(await toastsText()), "| account:", clean(await win.locator('.pc-card:has-text("示例全能力音源") .pc-account-name').innerText()), "| meta:", clean(await win.locator('.pc-card:has-text("示例全能力音源") .pc-account-meta').innerText()));
  await win.screenshot({ path: shot("p2-25-plugin-logged.png") });
  await win.waitForTimeout(3400);
  await win.click('.pc-card:has-text("示例全能力音源") .pc-act.is-quiet:has-text("退出登录")');
  await win.waitForFunction(() => document.querySelector('.pc-card .pc-account-name')?.textContent === "未登录", null, { timeout: 8000 }).catch(() => {});
  await win.waitForTimeout(500);
  log("H demo logout | account:", clean(await win.locator('.pc-card:has-text("示例全能力音源") .pc-account-name').innerText()), "| toast:", JSON.stringify(await toastsText()));
  await win.waitForTimeout(3400);

  // kg-lite 登录弹窗：扫码 / 微信扫码 / Cookie 三种方式
  await win.click('.pc-card:has-text("酷狗概念版") .pc-act:has-text("登录")');
  await win.waitForSelector(".modal-login", { timeout: 5000 });
  log("H kg-lite login tabs:", (await win.locator(".login-tabs .lib-tab").allInnerTexts()).map(clean).join(" / "));
  await win.waitForSelector('.modal-login .qr-box img[src^="data:image"]', { timeout: 12000 });
  await win.waitForTimeout(400);
  log("H kg-lite qr | status:", clean(await win.locator(".login-status").innerText()), "| hint:", clean(await win.locator(".login-hint").innerText()).slice(0, 36));
  await win.screenshot({ path: shot("p2-26-login-kg-qr.png") });
  await win.click('.login-tabs .lib-tab:has-text("微信扫码")');
  await win.waitForSelector('.modal-login .qr-box img[src^="data:image"]', { timeout: 12000 });
  await win.waitForTimeout(500);
  log("H kg-lite wx | status:", clean(await win.locator(".login-status").innerText()), "| hint:", clean(await win.locator(".login-hint").innerText()).slice(0, 30));
  await win.screenshot({ path: shot("p2-27-login-kg-wx.png") });
  await win.click('.login-tabs .lib-tab:has-text("Cookie")');
  await win.waitForSelector(".login-textarea", { timeout: 4000 });
  log("H kg-lite cookie hint:", clean(await win.locator(".login-hint").innerText()).slice(0, 50));
  await win.click('.modal-login .icon-btn[aria-label="关闭登录"]');
  await win.waitForSelector(".modal-login", { state: "detached", timeout: 4000 });

  // qq-source：仅 Cookie
  await win.click('.pc-card:has-text("QQ音乐") .pc-act:has-text("登录")');
  await win.waitForSelector(".modal-login .login-textarea", { timeout: 5000 });
  log("H qq login | tabs:", await win.locator(".login-tabs").count(), "| hint:", clean(await win.locator(".login-hint").innerText()).slice(0, 40));
  await win.fill(".login-textarea", "uin=o000000; qm_keystream=smoke-test");
  await win.screenshot({ path: shot("p2-28-login-qq-cookie.png") });
  await win.click(".modal-login .btn-primary");
  await win.waitForSelector(".modal-login", { state: "detached", timeout: 10000 });
  await win.waitForFunction(() => {
    const cards = [...document.querySelectorAll(".pc-card")];
    const qq = cards.find((c) => c.textContent.includes("QQ音乐"));
    return Boolean(qq && qq.querySelector(".pc-account-name")?.textContent !== "未登录");
  }, null, { timeout: 10000 }).catch(() => {});
  await win.waitForTimeout(500);
  log("H qq cookie login | account:", clean(await win.locator('.pc-card:has-text("QQ音乐") .pc-account-name').innerText()), "| meta:", clean(await win.locator('.pc-card:has-text("QQ音乐") .pc-account-meta').innerText()), "| toast:", JSON.stringify(await toastsText()));
  await win.screenshot({ path: shot("p2-29-plugin-qq-logged.png") });
  await win.waitForTimeout(3400);
  await win.click('.pc-card:has-text("QQ音乐") .pc-act.is-quiet:has-text("退出登录")');
  await win.waitForFunction(() => {
    const cards = [...document.querySelectorAll(".pc-card")];
    const qq = cards.find((c) => c.textContent.includes("QQ音乐"));
    return Boolean(qq && qq.querySelector(".pc-account-name")?.textContent === "未登录");
  }, null, { timeout: 8000 });
  await win.waitForTimeout(400);
  log("H qq logout | account:", clean(await win.locator('.pc-card:has-text("QQ音乐") .pc-account-name').innerText()));

  const credFile = path.join(appRoot, ".userdata/credentials.json");
  log("H credentials.json after logout:", fs.existsSync(credFile) ? fs.readFileSync(credFile, "utf8").slice(0, 120) : "(not exists)");

  log("pageerrors:", pageErrors.length);
  log("DONE");
} catch (e) {
  log("FAILED:", e?.stack || e);
  try {
    const pages = app.windows();
    if (pages[0]) await pages[0].screenshot({ path: shot("99-p2-failure.png") });
  } catch {}
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
}

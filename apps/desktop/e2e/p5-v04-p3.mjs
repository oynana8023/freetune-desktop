import { createRequire } from "node:module";
import path from "node:path";

import { appRoot, repo, shots } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v04-p3]", ...a);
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
  await win.waitForSelector(".modal, .weather-line, .discover", { timeout: 20000 });
  if (await win.locator(".modal").count()) await win.click(".modal .btn-quiet");
  await win.waitForFunction(() => (document.querySelector(".side-foot")?.textContent || "").includes("就绪"), null, { timeout: 30000 });
  await win.waitForSelector(".discover .hero-card:not(.is-loading)", { timeout: 30000 }).catch(() => {});
  await win.waitForTimeout(600);

  /* ---- A. 页头 + 今日精选 ---- */
  const head = await win.evaluate(() => {
    const h = document.querySelector(".discover-head");
    const img = document.querySelector(".hero-cover img");
    return {
      greeting: (h?.querySelector(".discover-greeting")?.textContent || "").replace(/\s+/g, " ").trim(),
      weatherInline: Boolean(h?.querySelector(".weather-line")),
      weatherAny: Boolean(document.querySelector(".weather-line")),
      importInHead: Boolean(h?.querySelector(".discover-import")),
      hero: (() => {
        const el = document.querySelector(".hero-card");
        if (!el) return null;
        const cs = getComputedStyle(el);
        return {
          kicker: (el.querySelector(".hero-kicker")?.textContent || "").trim(),
          title: (el.querySelector(".hero-title")?.textContent || "").trim(),
          sub: (el.querySelector(".hero-sub")?.textContent || "").trim(),
          hasImg: Boolean(img && img.complete && img.naturalWidth > 0),
          play: Boolean(el.querySelector(".hero-play")),
          view: Boolean(el.querySelector(".hero-view")),
          border: cs.borderTopWidth,
          borderStyle: cs.borderTopStyle,
          radius: cs.borderTopLeftRadius,
          bgImage: cs.backgroundImage,
        };
      })(),
    };
  });
  log("A head |", JSON.stringify({ ...head, hero: head.hero && { ...head.hero } }));
  expect(head.greeting.length > 0 && head.importInHead, "页头：问候语在左、「从链接导入」在右");
  if (head.weatherAny) expect(head.weatherInline, "天气行与问候语同行内联");
  else log("A weather | 无天气数据，跳过内联校验");
  if (head.hero) {
    expect(head.hero.kicker === "今日精选" || head.hero.kicker === "继续听", "今日精选卡：kicker 正确");
    expect(head.hero.title.length > 0 && head.hero.sub.length > 0, "今日精选卡：标题 + 来源/曲目数说明");
    expect(head.hero.play, "今日精选卡：立即播放按钮");
    const heroBw = parseFloat(head.hero.border);
    expect(heroBw > 0.5 && heroBw <= 1.2 && head.hero.borderStyle === "solid" && head.hero.radius === "16px" && head.hero.bgImage === "none", "今日精选卡：1px 描边 + 16 圆角、无渐变");
  } else {
    log("A hero | 外网推荐数据不可用，跳过今日精选卡校验");
  }

  const discText = clean(await win.locator(".discover").innerText());
  expect(!discText.includes("音源说明"), "发现页不再出现「音源说明」");

  await win.waitForSelector('.discover-sec[aria-label="推荐歌单"] .chip-row .tag-chip', { timeout: 30000 }).catch(() => {});
  await win.waitForTimeout(700);
  const topScroll = await win.locator(".content").evaluate((el) => Math.round(el.scrollTop));
  log("A scroll | top:", topScroll, "| greeting visible:", await win.locator(".discover-greeting").isVisible());
  expect(topScroll === 0, "发现页加载后停留在顶部（分类条不会把页面滚走）");
  await win.screenshot({ path: path.join(shots, "v04-p3-discover-top.png") });

  // 查看 → 详情 → 返回
  if (head.hero && head.hero.view) {
    const heroTitle = head.hero.title;
    await win.click(".hero-view");
    await win.waitForSelector(".detail-page .detail-title", { timeout: 8000 });
    await win.waitForTimeout(600);
    const detTitle = clean(await win.textContent(".detail-title"));
    log("A hero view | hero:", heroTitle, "| detail:", detTitle, "| kicker:", clean(await win.textContent(".detail-kicker")));
    expect(detTitle.length > 0, "「查看」打开详情页");
    await win.click(".detail-back");
    await win.waitForSelector(".detail-page", { state: "detached", timeout: 5000 });
  }

  // 立即播放（外网推荐不可用时无卡可点，跳过）
  if (head.hero && head.hero.play) {
    await win.locator(".hero-play").click();
    let heroPlay = "none";
    const until = Date.now() + 25000;
    while (Date.now() < until) {
      const label = await win.locator(".play-btn").first().getAttribute("aria-label").catch(() => "");
      if (label === "暂停") {
        heroPlay = "playing";
        break;
      }
      if (await win.locator(".toast").count()) {
        heroPlay = "toast";
        break;
      }
      await win.waitForTimeout(300);
    }
    log("A hero play |", heroPlay, "| player:", clean(await win.locator(".player-title").innerText().catch(() => "")), "| toast:", clean(await win.locator(".toast").innerText().catch(() => "")));
    expect(heroPlay !== "none", "今日精选「立即播放」已发起播放");
    if (heroPlay === "toast") await win.waitForTimeout(3400);
  } else {
    log("A hero play | 无今日精选卡，跳过播放校验");
  }

  /* ---- B. 心情电台 4×2 + 多源聚合 + 换一批 ---- */
  const cards = win.locator(".mood-sec .mood-card");
  const cardCount = await cards.count();
  const moodLabels = (await win.locator(".mood-sec .mood-card-label").allInnerTexts()).map(clean);
  const moodBasis = (await win.locator(".mood-sec .mood-card-basis").allInnerTexts()).map(clean);
  const moodGrid = await win.evaluate(() => {
    const el = document.querySelector(".mood-sec .mood-grid");
    if (!el) return null;
    const cs = getComputedStyle(el);
    const boxes = [...el.querySelectorAll(".mood-card")].map((c) => c.getBoundingClientRect());
    const rows = new Set(boxes.map((b) => Math.round(b.top))).size;
    return { cols: cs.gridTemplateColumns.split(" ").length, rows, icons: el.querySelectorAll(".mood-card svg").length };
  });
  log("B moods | cards:", cardCount, "| grid:", JSON.stringify(moodGrid), "| labels:", moodLabels.join("/"), "| basis:", moodBasis.join(" / "));
  expect(cardCount === 8 && moodGrid && moodGrid.cols === 4 && moodGrid.rows === 2, "心情电台 4×2 八张卡");
  expect(moodGrid && moodGrid.icons >= 8, "每张心情卡带图标");
  expect(moodBasis.length === 8 && moodBasis.every((b) => b.length >= 2 && b.length <= 10), "每张心情卡带 2–4 字依据");
  expect(await win.locator(".mood-sec .mood-refresh").isDisabled(), "未选心情时「换一批」禁用");

  await win.locator('.mood-sec .mood-card:has-text("放松")').click();
  await win.waitForFunction(() => /已为你放上|没找到/.test(document.querySelector(".mood-status")?.textContent || ""), null, { timeout: 45000 });
  await win.waitForTimeout(600);
  const moodStatus = clean(await win.locator(".mood-status").innerText());
  const picksN = Number(/已为你放上\s*(\d+)\s*首/.exec(moodStatus)?.[1] ?? 0);
  const activeInfo = await win.evaluate(() => {
    const active = document.querySelector(".mood-card.is-active");
    const other = [...document.querySelectorAll(".mood-card")].find((el) => el !== active);
    return {
      label: (active?.querySelector(".mood-card-label")?.textContent || "").trim(),
      state: (active?.querySelector(".mood-card-state")?.textContent || "").trim(),
      pressed: active?.getAttribute("aria-pressed"),
      bg: active ? getComputedStyle(active).backgroundColor : "",
      otherBg: other ? getComputedStyle(other).backgroundColor : "",
    };
  });
  log("B active |", JSON.stringify(activeInfo), "| status:", moodStatus);
  expect(activeInfo.label === "放松" && activeInfo.pressed === "true", "被选中的心情卡高亮");
  expect(Boolean(activeInfo.bg) && activeInfo.bg !== activeInfo.otherBg, "选中卡用 accent-tint 底");
  if (picksN > 0) {
    expect(activeInfo.state.includes("正在播放"), "播放中卡片显示「正在播放」");
    expect(picksN >= 10 && picksN <= 30, `心情电台一批 10–30 首且不超过上限（实际 ${picksN}）`);
  } else {
    log("B status | 未取到歌：", moodStatus);
  }

  // 队列与去重
  const readQueue = async () => {
    await win.click('.player-side .icon-btn[aria-label="播放队列"]');
    await win.waitForSelector(".drawer-queue.is-open .queue-item", { timeout: 6000 });
    await win.waitForTimeout(400);
    const pairs = await win.locator(".drawer-queue .queue-item").evaluateAll((els) =>
      els.map((el) => `${el.querySelector(".queue-title")?.textContent || ""}|${el.querySelector(".queue-artist")?.textContent || ""}`)
    );
    await win.keyboard.press("Escape");
    await win.waitForTimeout(350);
    return pairs;
  };
  let queueSig1 = "";
  if (picksN > 0) {
    const pairs = await readQueue();
    queueSig1 = pairs.join("|");
    const norm = (s) => s.toLowerCase().replace(/[\s\-_·.,，。!！?？'"“”‘’()（）[\]【】]/g, "");
    const uniq = new Set(pairs.map((p) => norm(p)));
    log("B queue | items:", pairs.length, "| unique:", uniq.size, "| first:", pairs[0]);
    expect(pairs.length === picksN, "队列首屏 = 本批曲目数");
    expect(uniq.size === pairs.length, "本批曲目按 歌名+歌手 去重");
  }

  await win.locator(".content").evaluate((el) => { el.scrollTop = 300; });
  await win.waitForTimeout(400);
  await win.screenshot({ path: path.join(shots, "v04-p3-mood.png") });

  // 换一批
  expect(!(await win.locator(".mood-sec .mood-refresh").isDisabled()), "选过心情后「换一批」可用");
  const firstTitleBefore = (await win.locator(".player-title").innerText()).trim();
  await win.locator(".mood-sec .mood-refresh").click();
  // 新旧批次成功文案相同，必须等到进入加载态或当前曲目已变化，避免匹配到旧的「已为你放上」
  await win.waitForFunction(
    (prev) => {
      const st = document.querySelector(".mood-status")?.textContent || "";
      const title = (document.querySelector(".player-title")?.textContent || "").trim();
      return /正在为你找/.test(st) || Boolean(title && title !== prev);
    },
    firstTitleBefore,
    { timeout: 45000 }
  );
  await win.waitForFunction(() => /已为你放上|没找到/.test(document.querySelector(".mood-status")?.textContent || ""), null, { timeout: 45000 });
  // playAt 取流并起播成功后才提交新队列，等当前曲目切到新批次首曲再读队列
  if (/已为你放上/.test(await win.locator(".mood-status").innerText())) {
    await win.waitForFunction(
      (prev) => {
        const title = (document.querySelector(".player-title")?.textContent || "").trim();
        return Boolean(title && title !== prev);
      },
      firstTitleBefore,
      { timeout: 45000 }
    );
  }
  await win.waitForTimeout(400);
  const moodStatus2 = clean(await win.locator(".mood-status").innerText());
  let queueSig2 = "";
  if (/已为你放上/.test(moodStatus2)) {
    queueSig2 = (await readQueue()).join("|");
  }
  log("B refresh |", moodStatus, "->", moodStatus2, "| queue changed:", queueSig2 !== queueSig1);
  expect(/已为你放上/.test(moodStatus2) && queueSig2.length > 0 && queueSig2 !== queueSig1, "「换一批」重新出一批（队列内容变化）");

  /* ---- C. 推荐歌单：分类条 + 6 卡一行 + 更多分类弹层 ---- */
  const REC = '.discover-sec[aria-label="推荐歌单"]';
  await win.waitForSelector(`${REC} .media-card:not(.is-skeleton)`, { timeout: 45000 });
  await win.waitForTimeout(700);
  const recCards = await win.locator(`${REC} .media-card:not(.is-skeleton)`).count();
  const chipInfo = await win.evaluate((sel) => {
    const row = document.querySelector(`${sel} .chip-row`);
    const grid = document.querySelector(`${sel} .media-grid`);
    return {
      chips: row ? row.querySelectorAll(".tag-chip").length : 0,
      rowH: row ? Math.round(row.getBoundingClientRect().height) : 0,
      cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0,
      moreBtn: Boolean(document.querySelector(`${sel} .chip-more-btn`)),
    };
  }, REC);
  log("C recommend | cards:", recCards, "| chips:", JSON.stringify(chipInfo));
  expect(recCards === 6 && chipInfo.cols === 6, "推荐歌单预览一行 6 张");
  expect(chipInfo.chips >= 8 && chipInfo.rowH <= 40, "分类条单行排开（全部 + 多个分类）");
  expect(chipInfo.moreBtn, "分类条末尾有「更多分类」");

  await win.click(`${REC} .chip-more-btn`);
  await win.waitForSelector(`${REC} .chip-pop`, { timeout: 3000 });
  const pop = await win.evaluate((sel) => {
    const el = document.querySelector(`${sel} .chip-pop`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      width: Math.round(r.width),
      groups: [...el.querySelectorAll(".chip-pop-title")].map((x) => (x.textContent || "").trim()),
      items: el.querySelectorAll(".chip-pop-item").length,
      overflowY: getComputedStyle(el).overflowY,
    };
  }, REC);
  log("C popover |", JSON.stringify(pop));
  expect(pop && pop.width === 420, "更多分类弹层宽 420");
  expect(pop && pop.groups.length >= 2 && pop.items > 8, "弹层按组展示全部分类");
  await win.screenshot({ path: path.join(shots, "v04-p3-chip-popover.png") });
  await win.keyboard.press("Escape");
  await win.waitForTimeout(300);
  const escClosed = (await win.locator(`${REC} .chip-pop`).count()) === 0 && (await win.locator(".discover-head .discover-greeting").count()) === 1;
  expect(escClosed, "Esc 只关弹层，不离开发现页");

  await win.click(`${REC} .chip-more-btn`);
  await win.waitForSelector(`${REC} .chip-pop-item`, { timeout: 3000 });
  const pickLabel = clean(await win.locator(`${REC} .chip-pop-item`).nth(2).innerText());
  await win.locator(`${REC} .chip-pop-item`).nth(2).click();
  await win.waitForFunction((label) => (document.querySelector('.discover-sec[aria-label="推荐歌单"] .tag-chip.is-active')?.textContent || "").trim() === label, pickLabel, { timeout: 6000 });
  await win.waitForTimeout(1600);
  const afterPick = {
    active: clean(await win.textContent(`${REC} .tag-chip.is-active`)),
    popClosed: (await win.locator(`${REC} .chip-pop`).count()) === 0,
    cards: await win.locator(`${REC} .media-card:not(.is-skeleton)`).count(),
    state: clean(await win.locator(`${REC} .discover-sec-state`).innerText().catch(() => "")),
  };
  log("C pick from popover |", pickLabel, "->", JSON.stringify(afterPick));
  expect(afterPick.active === pickLabel && afterPick.popClosed, "弹层里选分类后生效并收起");
  await win.locator(`${REC} .chip-row .tag-chip`).first().click();
  await win.waitForFunction(() => document.querySelectorAll('.discover-sec[aria-label="推荐歌单"] .media-card.is-sheet, .discover-sec[aria-label="推荐歌单"] .media-card.is-album').length >= 4, null, { timeout: 20000 }).catch(() => {});

  /* ---- D. 全部歌单二级页 ---- */
  await win.locator(`${REC} .sec-link`).click();
  await win.waitForSelector(".subpage-head .page-title", { timeout: 5000 });
  const subTitle = clean(await win.textContent(".subpage-head .page-title"));
  await win.waitForSelector(".subpage .media-grid.is-dense .media-card:not(.is-skeleton)", { timeout: 45000 }).catch(() => {});
  await win.waitForTimeout(500);
  const dense0 = await win.locator(".subpage .media-card:not(.is-skeleton)").count();
  const subInfo = await win.evaluate(() => {
    const grid = document.querySelector(".subpage .media-grid");
    const back = document.querySelector(".subpage .detail-back");
    return {
      cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0,
      chips: document.querySelectorAll(".subpage .chip-row .tag-chip").length,
      more: Boolean(document.querySelector(".subpage .chip-more-btn")),
      back: Boolean(back),
      top: Math.round(document.querySelector(".content")?.scrollTop ?? -1),
    };
  });
  log("D all playlists | title:", subTitle, "| cards:", dense0, "|", JSON.stringify(subInfo));
  expect(subTitle === "全部歌单", "进入「全部歌单」二级页");
  expect(subInfo.cols >= 5 && subInfo.cols <= 6, "全部歌单 5–6 列网格");
  expect(subInfo.chips >= 8 && subInfo.more && subInfo.back, "二级页保留完整分类条与返回");
  await win.screenshot({ path: path.join(shots, "v04-p3-all-playlists.png") });

  // 触底加载更多
  const scrollBottom = () => win.locator(".content").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await scrollBottom();
  let denseN = dense0;
  let note = "";
  for (let i = 0; i < 18; i += 1) {
    await win.waitForTimeout(1000);
    await scrollBottom();
    denseN = await win.locator(".subpage .media-card:not(.is-skeleton)").count();
    note = clean(await win.locator(".subpage .discover-sec-note").innerText().catch(() => ""));
    if (denseN > dense0 || note.includes("到底")) break;
  }
  log("D load more |", dense0, "->", denseN, "| note:", note);
  expect(denseN > dense0 || note.includes("到底"), "触底加载更多（或已到底提示）");
  await win.screenshot({ path: path.join(shots, "v04-p3-all-playlists-more.png") });

  await win.click(".subpage .detail-back");
  await win.waitForSelector(".discover-head .discover-greeting", { timeout: 6000 });

  /* ---- E. 排行榜 3 卡 + 全部榜单 ---- */
  const RANK = '.discover-sec[aria-label="排行榜"]';
  await win.waitForSelector(`${RANK} .rank-card .rank-card-row:not(.is-skeleton)`, { timeout: 45000 });
  await win.waitForTimeout(500);
  const rankInfo = await win.evaluate((sel) => {
    const cards = [...document.querySelectorAll(`${sel} .rank-card`)];
    const wrap = document.querySelector(`${sel} .rank-cards`);
    return {
      n: cards.length,
      cols: wrap ? getComputedStyle(wrap).gridTemplateColumns.split(" ").length : 0,
      cards: cards.map((el) => ({
        title: (el.querySelector(".rank-card-title")?.textContent || "").trim(),
        sub: (el.querySelector(".rank-card-sub")?.textContent || "").trim(),
        rows: el.querySelectorAll(".rank-card-row:not(.is-skeleton)").length,
        play: Boolean(el.querySelector(".rank-play")),
        nested: el.querySelectorAll("button button").length,
      })),
    };
  }, RANK);
  log("E ranks |", JSON.stringify(rankInfo));
  expect(rankInfo.n === 3 && rankInfo.cols === 3, "排行榜 3 张卡一行");
  expect(rankInfo.cards.every((r) => r.title && r.rows === 3 && r.play), "每张榜单卡：榜名 + 前 3 首 + 播放");
  expect(rankInfo.cards.every((r) => r.sub.length > 0), "榜单卡显示更新频率");
  expect(rankInfo.cards.every((r) => r.nested === 0), "榜单卡无嵌套按钮");

  await win.locator(".content").evaluate((el) => { el.scrollTop = 520; });
  await win.waitForTimeout(400);
  await win.screenshot({ path: path.join(shots, "v04-p3-rank.png") });

  // 榜单卡内「播放」
  await win.locator(`${RANK} .rank-card-title`).first().scrollIntoViewIfNeeded();
  await win.locator(`${RANK} .rank-play`).first().click();
  let rankPlay = "none";
  {
    const until = Date.now() + 25000;
    while (Date.now() < until) {
      const label = await win.locator(".play-btn").first().getAttribute("aria-label").catch(() => "");
      if (label === "暂停") {
        rankPlay = "playing";
        break;
      }
      if (await win.locator(".toast").count()) {
        rankPlay = "toast";
        break;
      }
      await win.waitForTimeout(300);
    }
  }
  log("E rank play |", rankPlay, "| player:", clean(await win.locator(".player-title").innerText().catch(() => "")), "| toast:", clean(await win.locator(".toast").innerText().catch(() => "")));
  expect(rankPlay !== "none", "榜单卡「播放」已发起播放");
  if (rankPlay === "toast") await win.waitForTimeout(3400);

  // 全部榜单
  await win.locator(`${RANK} .rank-card-title`).first().scrollIntoViewIfNeeded();
  await win.locator(`${RANK} .sec-link`).click();
  await win.waitForSelector(".subpage-head .page-title", { timeout: 5000 });
  const ranksTitle = clean(await win.textContent(".subpage-head .page-title"));
  await win.waitForSelector(".subpage .rank-group .media-card.is-rank", { timeout: 45000 }).catch(() => {});
  await win.waitForTimeout(500);
  const allRank = {
    groups: await win.locator(".subpage .rank-group").count(),
    subs: (await win.locator(".subpage .discover-sub").allInnerTexts()).map(clean),
    cards: await win.locator(".subpage .rank-group .media-card.is-rank").count(),
  };
  log("E all ranks | title:", ranksTitle, "|", JSON.stringify(allRank));
  expect(ranksTitle === "全部榜单", "进入「全部榜单」二级页");
  expect(allRank.groups >= 1 && allRank.cards >= 3, "全部榜单按分组展示");
  await win.screenshot({ path: path.join(shots, "v04-p3-all-ranks.png") });
  await win.click(".subpage .detail-back");
  await win.waitForSelector(".discover-head .discover-greeting", { timeout: 6000 });

  /* ---- F. 最近常听横滑架 ---- */
  await win.click('.side-item:has-text("音乐库")');
  await win.waitForSelector(".library-page", { timeout: 8000 });
  await win.click('.side-item:has-text("发现")');
  await win.waitForSelector(".discover-head .discover-greeting", { timeout: 8000 });
  await win.waitForSelector('.discover-sec[aria-label="最近常听"] .shelf-card', { timeout: 20000 }).catch(() => {});
  const shelf = await win.evaluate(() => {
    const sec = document.querySelector('.discover-sec[aria-label="最近常听"]');
    if (!sec) return null;
    const cards = [...sec.querySelectorAll(".shelf-card")];
    const boxes = cards.map((c) => c.getBoundingClientRect());
    const el = sec.querySelector(".shelf");
    return {
      n: cards.length,
      titles: cards.slice(0, 3).map((c) => (c.querySelector(".shelf-title")?.textContent || "").trim()),
      overflowX: el ? getComputedStyle(el).overflowX : "",
      sameRow: boxes.length > 1 ? boxes.every((b) => Math.abs(b.top - boxes[0].top) < 2) : true,
      sw: el ? el.scrollWidth : 0,
      cw: el ? el.clientWidth : 0,
    };
  });
  log("F shelf |", JSON.stringify(shelf));
  expect(shelf && shelf.n >= 1 && shelf.n <= 8, "最近常听横滑架 1–8 张（有播放历史才出现）");
  expect(shelf && shelf.overflowX === "auto" && shelf.sameRow, "横滑架单行横排可滚动");

  await win.locator(".content").evaluate((el) => { el.scrollTop = 0; });
  await win.waitForSelector(".hero-card:not(.is-loading)", { timeout: 20000 }).catch(() => {});
  await win.waitForTimeout(1200);
  await win.screenshot({ path: path.join(shots, "v04-p3-discover-full.png") });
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

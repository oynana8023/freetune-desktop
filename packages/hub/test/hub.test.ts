import { describe, expect, it } from "vitest";
import {
  backoffMs,
  CapabilityRegistry,
  classifyError,
  decideAfterError,
  declareCapabilities,
  isSameSong,
  mergeCapabilities,
  mergeMusicInfo,
  normalizeText,
  pickBestMatch,
  probeCapabilities,
  splitArtists,
} from "../src/index";

describe("errors", () => {
  it("优先吃 error.type 契约", () => {
    const info = classifyError(Object.assign(new Error("whatever"), { type: "AUTH_REQUIRED" }));
    expect(info.code).toBe("AUTH_REQUIRED");
    expect(info.action).toBe("login");
  });

  it("兼容插件生态的 error.code", () => {
    const info = classifyError(Object.assign(new Error("x"), { code: "RATE_LIMITED" }));
    expect(info.code).toBe("RATE_LIMITED");
    expect(classifyError(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })).code).toBe("UNKNOWN");
  });

  it("无 type 时退回文案关键词，且 AUTH_EXPIRED 优先于 AUTH_REQUIRED", () => {
    expect(classifyError(new Error("登录态已失效，请重新扫码")).code).toBe("AUTH_EXPIRED");
    expect(classifyError(new Error("请先登录")).code).toBe("AUTH_REQUIRED");
    expect(classifyError(new Error("请求太频繁，请稍后再试")).code).toBe("RATE_LIMITED");
    expect(classifyError(new Error("这首歌不存在")).code).toBe("NOT_FOUND");
    expect(classifyError(new Error("boom")).code).toBe("UNKNOWN");
  });

  it("限流冷却默认 2s，指数退避封顶 30s", () => {
    expect(classifyError(new Error("too many requests")).cooldownMs).toBe(2000);
    expect(backoffMs(1)).toBe(2000);
    expect(backoffMs(3)).toBe(8000);
    expect(backoffMs(10)).toBe(30000);
  });
});

describe("identity", () => {
  it("全角/空白/括号后缀归一", () => {
    expect(normalizeText("  Ｈｅｌｌｏ　World ")).toBe("helloworld");
    expect(normalizeText("晴天 (Live)")).toBe("晴天");
    expect(normalizeText("九张机【伴奏】")).toBe("九张机");
  });

  it("同歌判定不拿时长做硬门槛", () => {
    const a = { title: "九张机", artist: "叶炫清", duration: 220 };
    const b = { title: "九张机（电视剧《双世宠妃》主题曲）", artist: "叶炫清", duration: 263 };
    expect(isSameSong(a, b)).toBe(true);
    expect(isSameSong({ title: "九张机", artist: "叶炫清" }, { title: "九张机", artist: "某人" })).toBe(false);
    expect(isSameSong({ title: "", artist: "叶炫清" }, { title: "九张机", artist: "叶炫清" })).toBe(false);
  });

  it("多歌手拆分 + 择近挑候选", () => {
    expect(splitArtists("周杰伦、费玉清")).toEqual(["周杰伦", "费玉清"]);
    const candidates = [
      { title: "晴天", artist: "周杰伦", duration: 200 },
      { title: "晴天", artist: "周杰伦", duration: 269 },
      { title: "晴天", artist: "翻唱歌手", duration: 269 },
    ];
    const hit = pickBestMatch({ title: "晴天", artist: "周杰伦", duration: 268 }, candidates);
    expect(hit?.duration).toBe(269);
    expect(pickBestMatch({ title: "不存在", artist: "周杰伦" }, candidates)).toBeNull();
  });
});

describe("capabilities", () => {
  const fullExport = {
    search: () => 1,
    getMediaSource: () => 1,
    getLyric: () => 1,
    getMusicComments: () => 1,
    getMusicMVs: () => 1,
    getTopLists: () => 1,
    getTopListDetail: () => 1,
    getPlaylistInfo: () => 1,
    getAlbumInfo: () => 1,
    getArtistWorks: () => 1,
    importMusicItem: () => 1,
    importMusicSheet: () => 1,
    importPlaylist: () => 1,
    loginQrCreate: () => 1,
    loginQrPoll: () => 1,
    getAuthStatus: () => 1,
    logout: () => 1,
    getAccountInfo: () => 1,
    checkIn: () => 1,
  };

  it("实测探测出全部能力", () => {
    expect(probeCapabilities(fullExport).sort()).toEqual(
      ["account", "album", "artist", "comment", "import", "login", "lyric", "mv", "play", "rank", "search", "sheet"].sort()
    );
  });

  it("Cookie 登录源与只导出单入口导入的源也能探测到 login / import", () => {
    const probed = probeCapabilities({ getAuthStatus: () => 1, logout: () => 1, importMusicItem: () => 1 });
    expect(probed.sort()).toEqual(["import", "login"]);
  });

  it("只声明没实现 / 只实现没声明 → 都不进 effective", () => {
    const declared = declareCapabilities(["搜索", "播放", "MV", "未知标签"]);
    const probed = probeCapabilities({ search: true, getLyric: true });
    expect(mergeCapabilities(declared, probed)).toEqual(["search"]);
  });

  it("注册表：recompute 后能力可撤销，version 递增，remove 可清理", () => {
    const reg = new CapabilityRegistry();
    reg.recompute("kg-lite", ["search", "play"], { search: true, getMediaSource: true });
    expect(reg.can("kg-lite", "play")).toBe(true);
    expect(reg.snapshot().version).toBe(1);

    reg.recompute("kg-lite", ["search", "play"], { search: true });
    expect(reg.can("kg-lite", "play")).toBe(false);
    expect(reg.snapshot().version).toBe(2);

    reg.remove("kg-lite");
    expect(reg.snapshot().entries["kg-lite"]).toBeUndefined();
    expect(reg.snapshot().version).toBe(3);
  });
});

describe("merge", () => {
  const base: Record<string, unknown> = {
    id: "kg-lite:1",
    platform: "kg-lite",
    title: "晴天",
    artist: "周杰伦",
    artwork: "https://img/a.jpg",
    duration: 269,
    url: "",
  };

  it("身份字段永不被覆盖", () => {
    const out = mergeMusicInfo(base, { id: "x", platform: "y", url: "https://evil", duration: 1 } as never);
    expect(out.id).toBe("kg-lite:1");
    expect(out.platform).toBe("kg-lite");
    expect(out.url).toBe("");
    expect(out.duration).toBe(269);
  });

  it("空值不覆盖，已有有效封面不被占位图替换", () => {
    const out = mergeMusicInfo(base, { title: "", artist: undefined, album: "叶惠美", artwork: "https://img/b.jpg" } as never);
    expect(out.title).toBe("晴天");
    expect(out.artist).toBe("周杰伦");
    expect(out.album).toBe("叶惠美");
    expect(out.artwork).toBe("https://img/a.jpg");
  });

  it("无效封面被拒，有效封面可补空", () => {
    expect(mergeMusicInfo(base, { artwork: "data:image/png;base64,xx" } as never).artwork).toBe("https://img/a.jpg");
    const noCover = { ...base, artwork: "" };
    expect(mergeMusicInfo(noCover, { artwork: "https://img/b.jpg" }).artwork).toBe("https://img/b.jpg");
  });
});

describe("resolve", () => {
  it("只依据错误码决策", () => {
    expect(decideAfterError({ code: "AUTH_REQUIRED", cooldownMs: 0 }).kind).toBe("stop");
    expect(decideAfterError({ code: "AUTH_EXPIRED", cooldownMs: 0 }).kind).toBe("stop");
    expect(decideAfterError({ code: "NOT_FOUND", cooldownMs: 0 }).kind).toBe("next");
    expect(decideAfterError({ code: "PLUGIN_ERROR", cooldownMs: 0 }).kind).toBe("next");
    expect(decideAfterError({ code: "RATE_LIMITED", cooldownMs: 4000 })).toEqual({ kind: "cooldown", waitMs: 4000 });
    expect(decideAfterError({ code: "RATE_LIMITED", cooldownMs: 0 })).toEqual({ kind: "cooldown", waitMs: 2000 });
  });
});

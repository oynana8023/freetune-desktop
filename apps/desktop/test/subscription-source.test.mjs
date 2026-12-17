import test from "node:test";
import assert from "node:assert/strict";
import { resolveSubscriptionSource } from "../src/shared/subscriptionSource.ts";

const manifest = JSON.stringify({
  schema: 2,
  version: "9.9.9",
  packages: [{ platform: "demo", name: "演示音源", version: "1.0.0", file: "demo.js" }],
});

function mockFetch(routes, calls = []) {
  return async (url) => {
    calls.push(url);
    const hit = Object.hasOwn(routes, url) ? routes[url] : undefined;
    if (typeof hit === "function") return hit(url);
    if (typeof hit === "string") return { status: 200, ok: true, text: hit };
    if (hit && typeof hit === "object") {
      const status = hit.status ?? 200;
      return { status, ok: status >= 200 && status < 300, text: hit.text ?? "" };
    }
    return { status: 404, ok: false, text: "not found" };
  };
}

test("订阅解析：Gitee 仓库首页地址自动识别到 plugins/manifest.json", async () => {
  const expected = "https://gitee.com/star_en/freetune-music-sources/raw/master/plugins/manifest.json";
  const calls = [];
  const res = await resolveSubscriptionSource("https://gitee.com/star_en/freetune-music-sources", {
    fetchText: mockFetch({ [expected]: manifest }, calls),
  });
  assert.equal(res.url, expected);
  assert.equal(res.text, manifest);
  assert.deepEqual(calls, [expected]);
});

test("订阅解析：Gitee 仓库链接支持无协议、.git 后缀、tree/ blob/raw 子路径", async () => {
  const expected = "https://gitee.com/star_en/freetune-music-sources/raw/master/plugins/manifest.json";
  for (const input of [
    "gitee.com/star_en/freetune-music-sources",
    "https://gitee.com/star_en/freetune-music-sources/",
    "https://gitee.com/star_en/freetune-music-sources.git",
    "https://gitee.com/star_en/freetune-music-sources/tree/master/plugins",
    "https://gitee.com/star_en/freetune-music-sources/blob/master/plugins/manifest.json",
    "https://gitee.com/star_en/freetune-music-sources/raw/master/plugins/manifest.json",
  ]) {
    const calls = [];
    const res = await resolveSubscriptionSource(input, { fetchText: mockFetch({ [expected]: manifest }, calls) });
    assert.equal(res.url, expected, input);
    assert.deepEqual(calls, [expected], input);
  }
});

test("订阅解析：GitHub 仓库首页走 raw.githubusercontent.com，main 404 时回退 master", async () => {
  const mainUrl = "https://raw.githubusercontent.com/owner/repo/main/plugins/manifest.json";
  const masterUrl = "https://raw.githubusercontent.com/owner/repo/master/plugins/manifest.json";
  const calls1 = [];
  const r1 = await resolveSubscriptionSource("https://github.com/owner/repo", {
    fetchText: mockFetch({ [mainUrl]: manifest }, calls1),
  });
  assert.equal(r1.url, mainUrl);
  assert.equal(calls1[0], mainUrl);

  const calls2 = [];
  const r2 = await resolveSubscriptionSource("https://github.com/owner/repo.git", {
    fetchText: mockFetch({ [masterUrl]: manifest }, calls2),
  });
  assert.equal(r2.url, masterUrl);
  assert.ok(calls2.includes(mainUrl));
  assert.ok(calls2.indexOf(masterUrl) > calls2.indexOf(mainUrl));
});

test("订阅解析：GitHub blob/raw/refs 链接与 raw.githubusercontent 直链", async () => {
  const expected = "https://raw.githubusercontent.com/owner/repo/dev/plugins/manifest.json";
  for (const input of [
    "https://github.com/owner/repo/blob/dev/plugins/manifest.json",
    "https://github.com/owner/repo/blob/refs/heads/dev/plugins/manifest.json",
    "https://raw.githubusercontent.com/owner/repo/dev/plugins/manifest.json",
  ]) {
    const calls = [];
    const res = await resolveSubscriptionSource(input, { fetchText: mockFetch({ [expected]: manifest }, calls) });
    assert.equal(res.url, expected, input);
    assert.deepEqual(calls, [expected], input);
  }
});

test("订阅解析：非 main/master 默认分支通过仓库 API 兜底", async () => {
  const trunkUrl = "https://raw.githubusercontent.com/owner/repo/trunk/plugins/manifest.json";
  const routes = {
    "https://api.github.com/repos/owner/repo": JSON.stringify({ default_branch: "trunk" }),
    [trunkUrl]: manifest,
  };
  const calls = [];
  const res = await resolveSubscriptionSource("https://github.com/owner/repo", {
    fetchText: mockFetch(routes, calls),
  });
  assert.equal(res.url, trunkUrl);
  assert.ok(calls.includes("https://api.github.com/repos/owner/repo"));
});

test("订阅解析：根目录 manifest.json 可作为仓库的次级布局", async () => {
  const rootUrl = "https://gitee.com/owner/repo/raw/master/manifest.json";
  const res = await resolveSubscriptionSource("https://gitee.com/owner/repo", {
    fetchText: mockFetch({ [rootUrl]: manifest }),
  });
  assert.equal(res.url, rootUrl);
});

test("订阅解析：普通基础地址依次探测 manifest.json 与 plugins/manifest.json", async () => {
  const calls = [];
  const res = await resolveSubscriptionSource("https://example.com/sub", {
    fetchText: mockFetch({ "https://example.com/sub/plugins/manifest.json": manifest }, calls),
  });
  assert.equal(res.url, "https://example.com/sub/plugins/manifest.json");
  assert.deepEqual(calls, ["https://example.com/sub/manifest.json", "https://example.com/sub/plugins/manifest.json"]);
});

test("订阅解析：无效/私有仓库给出明确提示", async () => {
  await assert.rejects(
    () => resolveSubscriptionSource("https://gitee.com/owner/missing", { fetchText: mockFetch({}) }),
    /未找到订阅清单.*Gitee/
  );
  await assert.rejects(
    () =>
      resolveSubscriptionSource("https://github.com/owner/repo", {
        fetchText: mockFetch({
          "https://raw.githubusercontent.com/owner/repo/main/plugins/manifest.json": { status: 403, text: "forbidden" },
        }),
      }),
    /无法访问仓库（HTTP 403）/
  );
  await assert.rejects(
    () =>
      resolveSubscriptionSource("https://example.com/sub", {
        fetchText: mockFetch({ "https://example.com/sub/manifest.json": { status: 200, text: "<html>login</html>" } }),
      }),
    /没有找到订阅清单/
  );
});

test("订阅解析：直链 404 / 网络失败 / 非法地址", async () => {
  await assert.rejects(
    () => resolveSubscriptionSource("https://example.com/missing.json", { fetchText: mockFetch({}) }),
    /订阅清单不存在（HTTP 404）/
  );
  await assert.rejects(
    () =>
      resolveSubscriptionSource("https://gitee.com/owner/repo", {
        fetchText: async () => {
          throw new Error("network timeout");
        },
      }),
    /无法访问订阅地址：network timeout/
  );
  await assert.rejects(() => resolveSubscriptionSource("ftp://example.com/manifest.json"), /订阅地址/);
  await assert.rejects(() => resolveSubscriptionSource("not a url"), /订阅地址/);
  await assert.rejects(() => resolveSubscriptionSource("   "), /订阅地址/);
});

test("订阅解析：探测时跳过内容不是清单的 JSON", async () => {
  const rootUrl = "https://gitee.com/owner/repo/raw/master/manifest.json";
  const pluginsUrl = "https://gitee.com/owner/repo/raw/master/plugins/manifest.json";
  const res = await resolveSubscriptionSource("https://gitee.com/owner/repo", {
    fetchText: mockFetch({
      [pluginsUrl]: JSON.stringify({ hello: "world" }),
      [rootUrl]: manifest,
    }),
  });
  assert.equal(res.url, rootUrl);
});

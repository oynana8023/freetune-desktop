import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

import { appRoot, fixtures, repo, shots, userData } from "./_paths.mjs";

const require = createRequire(path.join(repo, "package.json"));
const { _electron: electron } = require("playwright-core");
const log = (...a) => console.log("[v042]", ...a);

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

const pluginsDir = path.join(userData, "plugins");
const storePath = path.join(pluginsDir, "installed.json");
const storeBackup = fs.existsSync(storePath) ? fs.readFileSync(storePath, "utf8") : null;

const localPluginPath = path.join(fixtures, "v042-local-demo.js");
const localPluginCode = `module.exports = {
  platform: "local-demo",
  version: "1.0.0",
  appVersion: ">=1.0.0",
  name: "本地测试音源",
  author: "e2e",
  desc: "本地导入测试插件",
  supportedSearchType: ["music"],
  async search() { return { data: [] }; },
  async getMediaSource() { return null; },
};
`;
const invalidPluginPath = path.join(fixtures, "v042-invalid.js");
fs.writeFileSync(localPluginPath, localPluginCode, "utf8");
fs.writeFileSync(invalidPluginPath, 'module.exports = { name: "缺少 platform" };\n', "utf8");

/* 本地 HTTP 服务模拟订阅基础地址，验证「解析 → 导入所选 → 下载插件文件」全链路 */
const httpDemoCode = `module.exports = {
  platform: "http-demo",
  version: "2.3.4",
  appVersion: ">=1.0.0",
  name: "HTTP 音源",
  desc: "本地服务模拟订阅仓库",
  supportedSearchType: ["music"],
  async search() { return { data: [] }; },
  async getMediaSource() { return null; },
};
`;
const httpDemoSha = crypto.createHash("sha256").update(httpDemoCode, "utf8").digest("hex");
const mockServer = http.createServer((req, res) => {
  if (req.url === "/sub/manifest.json") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        schema: 2,
        version: "7.7.7",
        packages: [
          {
            platform: "http-demo",
            name: "HTTP 音源",
            version: "2.3.4",
            file: "http-demo.js",
            desc: "本地服务模拟订阅仓库",
            abilities: ["搜索", "播放"],
            sha256: httpDemoSha,
          },
        ],
      })
    );
    return;
  }
  if (req.url === "/sub/http-demo.js") {
    res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
    res.end(httpDemoCode);
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
});
await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
const mockPort = mockServer.address().port;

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
  await win.waitForSelector(".side-item", { timeout: 15000 });
  await win.waitForTimeout(600);

  await win.click('.side-item:has-text("插件")');
  await win.waitForSelector(".plugin-center", { timeout: 10000 });
  if (!(await win.locator(".pc-sub-input").count())) {
    await win.click('.pc-head .btn-quiet:has-text("添加订阅")');
    await win.waitForSelector(".pc-sub-input", { timeout: 5000 });
  }

  const head = await win.evaluate(() => ({
    placeholder: document.querySelector(".pc-sub-input")?.getAttribute("placeholder") || "",
    hasLocalBtn: Boolean(document.querySelector(".pc-sub-local")),
    localBtnText: (document.querySelector(".pc-sub-local")?.textContent || "").trim(),
  }));
  log("head |", JSON.stringify(head));
  expect(head.placeholder.includes("Gitee") && head.placeholder.includes("GitHub"), "订阅输入框提示 Gitee/GitHub 仓库或清单地址");
  expect(head.hasLocalBtn && head.localBtnText.includes("本地"), "提供导入本地插件按钮");

  /* ---- 1. Gitee 仓库首页链接自动识别并列出可选音源（无协议也接受） ---- */
  await setInput(win.locator(".pc-sub-input"), "gitee.com/star_en/freetune-music-sources");
  await win.click('.pc-sub-row button[type="submit"]');
  let dialogOpened = true;
  try {
    await win.waitForSelector(".pc-dialog", { timeout: 20000 });
  } catch {
    dialogOpened = false;
  }
  if (!dialogOpened) {
    const err = await win.evaluate(() => (document.querySelector(".pc-error")?.textContent || "").trim());
    log("gitee parse error |", err);
    expect(false, `Gitee 仓库链接解析失败：${err}`);
  } else {
    const dialog = await win.evaluate(() => ({
      count: document.querySelectorAll(".pc-pick-row").length,
      platforms: [...document.querySelectorAll(".pc-pick-row .pc-platform")].map((el) => (el.textContent || "").trim()),
      version: (document.querySelector(".pc-dialog-ver")?.textContent || "").trim(),
    }));
    log("gitee dialog |", JSON.stringify(dialog));
    expect(dialog.count >= 4, `Gitee 仓库链接解析出音源清单（${dialog.count} 项）`);
    expect(dialog.platforms.includes("kg-lite") && dialog.platforms.includes("ne-source"), "清单包含 kg-lite / ne-source 等音源");
    await win.click('.pc-dialog button[aria-label="关闭"]');
    await win.waitForSelector(".pc-dialog", { state: "detached", timeout: 5000 });
    expect(true, "可从仓库链接解析结果打开音源选择弹框");
  }

  /* ---- 1b. 基础订阅地址：解析 → 导入所选 → 下载并加载 ---- */
  await setInput(win.locator(".pc-sub-input"), `http://127.0.0.1:${mockPort}/sub`);
  await win.click('.pc-sub-row button[type="submit"]');
  await win.waitForSelector(".pc-dialog", { timeout: 15000 });
  const subDialog = await win.evaluate(() => ({
    count: document.querySelectorAll(".pc-pick-row").length,
    name: (document.querySelector(".pc-pick-row .pc-name")?.textContent || "").trim(),
    checked: document.querySelector(".pc-pick-row input[type=checkbox]")?.checked,
    ver: (document.querySelector(".pc-dialog-ver")?.textContent || "").trim(),
  }));
  log("http dialog |", JSON.stringify(subDialog));
  expect(subDialog.count === 1 && subDialog.name === "HTTP 音源" && subDialog.checked === true, "订阅地址解析出可导入音源并默认勾选");
  await win.click('.pc-dialog-foot .btn-primary:has-text("导入所选")');
  const confirmView = await win.evaluate(() => ({
    text: (document.querySelector(".pc-dialog")?.textContent || "").replace(/\s+/g, " ").trim(),
    confirmBtn: (document.querySelector(".pc-dialog-foot .btn-primary")?.textContent || "").trim(),
  }));
  log("confirm dialog |", JSON.stringify(confirmView));
  expect(
    confirmView.text.includes(`127.0.0.1:${mockPort}`) && confirmView.text.includes("HTTP 音源") && confirmView.confirmBtn.includes("确认安装"),
    "安装前确认步骤展示来源 host 与待安装插件"
  );
  await win.click('.pc-dialog-foot .btn-primary:has-text("确认安装")');
  await win.waitForSelector('.pc-card:has-text("HTTP 音源")', { timeout: 15000 });
  const httpCard = await win.evaluate(() => {
    const card = [...document.querySelectorAll(".pc-card")].find((el) => (el.textContent || "").includes("HTTP 音源"));
    return card
      ? {
          ver: (card.querySelector(".pc-ver")?.textContent || "").trim(),
          caps: [...card.querySelectorAll(".pc-cap")].map((el) => (el.textContent || "").trim()),
          failed: Boolean(card.querySelector(".is-error")),
        }
      : null;
  });
  log("http card |", JSON.stringify(httpCard));
  expect(Boolean(httpCard) && httpCard.ver === "v2.3.4" && !httpCard.failed, "从订阅地址导入后音源正常加载");
  const httpStored = JSON.parse(fs.readFileSync(storePath, "utf8"));
  const httpEntry = httpStored.packages.find((p) => p.platform === "http-demo");
  const httpFile = path.join(pluginsDir, "http-demo.js");
  expect(
    Boolean(httpEntry) && httpEntry.file === "http-demo.js" && fs.existsSync(httpFile) && fs.readFileSync(httpFile, "utf8") === httpDemoCode,
    "订阅插件代码下载到本地并写入 installed.json"
  );
  expect(Boolean(httpEntry) && httpEntry.sha256 === httpDemoSha, "下载插件 sha256 与清单一致");
  await win.click('.pc-card:has-text("HTTP 音源") .pc-act:has-text("卸载")');
  await win.click('.pc-card:has-text("HTTP 音源") .pc-act:has-text("再点一次确认")');
  await win.waitForFunction(
    () => ![...document.querySelectorAll(".pc-card")].some((el) => (el.textContent || "").includes("HTTP 音源")),
    null,
    { timeout: 10000 }
  );
  expect(!fs.existsSync(httpFile), "卸载订阅插件后清理下载文件");
  await win.waitForTimeout(300);

  /* ---- 2. 本地插件文件导入 ---- */
  if (!(await win.locator(".pc-sub-input").count())) {
    await win.click('.pc-head .btn-quiet:has-text("添加订阅")');
    await win.waitForSelector(".pc-sub-input", { timeout: 5000 });
  }
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files });
  }, [localPluginPath]);
  await win.click(".pc-sub-local");
  await win.waitForSelector('.pc-card:has-text("本地测试音源")', { timeout: 15000 });
  await win.waitForTimeout(300);
  const imported = await win.evaluate(() => {
    const card = [...document.querySelectorAll(".pc-card")].find((el) => (el.textContent || "").includes("本地测试音源"));
    return card
      ? {
          text: (card.textContent || "").replace(/\s+/g, " ").trim(),
          version: (card.querySelector(".pc-ver")?.textContent || "").trim(),
          platform: (card.querySelector(".pc-platform")?.textContent || "").trim(),
          switchOn: card.querySelector(".switch")?.getAttribute("aria-checked"),
          caps: [...card.querySelectorAll(".pc-cap")].map((el) => (el.textContent || "").trim()),
        }
      : null;
  });
  log("imported card |", JSON.stringify(imported));
  expect(Boolean(imported) && imported.platform === "local-demo" && imported.version === "v1.0.0", "本地插件导入后出现在已安装列表");
  expect(Boolean(imported) && imported.switchOn === "true", "本地插件默认启用");
  expect(Boolean(imported) && imported.caps.includes("搜索") && imported.caps.includes("播放"), "本地插件能力探测为 搜索/播放");

  const stored = JSON.parse(fs.readFileSync(storePath, "utf8"));
  const entry = stored.packages.find((p) => p.platform === "local-demo");
  const expectedSha = crypto.createHash("sha256").update(localPluginCode, "utf8").digest("hex");
  const copiedPath = entry ? path.join(pluginsDir, entry.file) : "";
  log("stored |", JSON.stringify(entry));
  expect(Boolean(entry) && entry.name === "本地测试音源" && entry.version === "1.0.0" && entry.enabled === true, "installed.json 记录本地插件");
  expect(Boolean(entry) && entry.sha256 === expectedSha, "installed.json 记录正确的 sha256");
  expect(Boolean(entry) && fs.existsSync(copiedPath) && fs.readFileSync(copiedPath, "utf8") === localPluginCode, "插件文件已复制到用户数据 plugins 目录");
  await win.screenshot({ path: path.join(shots, "v042-local-plugin.png") });

  /* ---- 3. 非法本地插件文件给出明确错误 ---- */
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files });
  }, [invalidPluginPath]);
  if (!(await win.locator(".pc-sub-input").count())) {
    await win.click('.pc-head .btn-quiet:has-text("添加订阅")');
    await win.waitForSelector(".pc-sub-input", { timeout: 5000 });
  }
  await win.click(".pc-sub-local");
  await win.waitForFunction(
    () => /缺少合法的 platform 声明/.test(document.querySelector(".pc-error")?.textContent || ""),
    null,
    { timeout: 10000 }
  );
  const badMsg = await win.evaluate(() => (document.querySelector(".pc-error")?.textContent || "").trim());
  log("invalid local |", badMsg);
  expect(badMsg.includes("v042-invalid.js") && badMsg.includes("platform"), "非法插件文件报错并指明文件");

  /* ---- 4. 卸载本地插件，清理文件与记录 ---- */
  await win.click('.pc-card:has-text("本地测试音源") .pc-act:has-text("卸载")');
  await win.click('.pc-card:has-text("本地测试音源") .pc-act:has-text("再点一次确认")');
  await win.waitForFunction(
    () => ![...document.querySelectorAll(".pc-card")].some((el) => (el.textContent || "").includes("本地测试音源")),
    null,
    { timeout: 10000 }
  );
  await win.waitForTimeout(300);
  const afterRemove = JSON.parse(fs.readFileSync(storePath, "utf8"));
  expect(!afterRemove.packages.some((p) => p.platform === "local-demo"), "卸载后 installed.json 移除本地插件");
  expect(!entry || !fs.existsSync(copiedPath), "卸载后清理插件代码文件");
} catch (e) {
  failures.push(`异常：${e?.message || e}`);
  log("ERROR", e?.stack || e);
} finally {
  try {
    if (localPluginPath) fs.rmSync(localPluginPath, { force: true });
    if (invalidPluginPath) fs.rmSync(invalidPluginPath, { force: true });
  } catch (e) {
    log("fixture cleanup warn:", e?.message || e);
  }
  if (!exited) await app.close().catch(() => {});
  await new Promise((resolve) => mockServer.close(resolve));
  try {
    fs.mkdirSync(pluginsDir, { recursive: true });
    if (storeBackup !== null) fs.writeFileSync(storePath, storeBackup, "utf8");
    else fs.rmSync(storePath, { force: true });
    for (const extra of ["v042-local-demo.js", "local-demo.js", "http-demo.js"]) {
      fs.rmSync(path.join(pluginsDir, extra), { force: true });
    }
  } catch (e) {
    log("store cleanup warn:", e?.message || e);
  }
}
if (failures.length) {
  log("FAILED:", failures.join(" ; "));
  process.exitCode = 1;
} else {
  log("DONE");
}

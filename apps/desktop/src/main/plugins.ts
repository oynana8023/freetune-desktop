import { app, dialog } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  declareCapabilities,
  mergeCapabilities,
  probeCapabilities,
  type Capability,
} from "@freetune/hub";
import { log } from "./logger";
import { getCredential } from "./credentials";
import { isAllowedSourceUrl, isAllowedSubscriptionRedirect, resolveSubscriptionSource } from "../shared/subscriptionSource";
import type { PluginInspect } from "./pluginManager";
import type { InstalledPlugin, PluginMeta, PluginSync, SubscriptionPackage } from "../shared/types";

const DEFAULT_MANIFEST_URL = "https://gitee.com/star_en/freetune-music-sources/raw/master/plugins/manifest.json";

interface ManifestPkg {
  platform: string;
  id?: string;
  name: string;
  version: string;
  file: string;
  desc?: string;
  abilities?: string[];
  sha256?: string;
  accountRoute?: string;
}

interface Manifest {
  schema: number;
  version?: string;
  packages: ManifestPkg[];
}

interface StoredPkg extends ManifestPkg {
  enabled: boolean;
}

interface InstalledStore {
  manifestUrl: string;
  manifestVersion: string;
  packages: StoredPkg[];
}

type PluginLoader = (
  platform: string,
  code: string,
  credential: string
) => Promise<{ methods: string[]; searchTypes: string[] }>;

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;
const SAFE_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}\.js$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const MAX_FETCH_REDIRECTS = 3;

let cache: PluginSync | null = null;
let inflight: { gen: number; promise: Promise<PluginSync> } | null = null;
let syncGen = 0;
let syncQueue: Promise<unknown> = Promise.resolve();
let updateHints = new Map<string, string>();

function pluginsDir(): string {
  const dir = path.join(app.getPath("userData"), "plugins");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function storeFile(): string {
  return path.join(pluginsDir(), "installed.json");
}

async function fetchText(url: string, timeoutMs = 20000): Promise<string> {
  if (!isAllowedSourceUrl(url)) {
    throw new Error("订阅源地址必须使用 https://（仅本地测试地址允许 http://localhost / http://127.0.0.1）");
  }
  const deadline = Date.now() + timeoutMs;
  let current = url;
  for (let hop = 0; ; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("请求订阅源超时");
    const res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(remaining),
      headers: { "User-Agent": "FreeTune-Desktop/0.1" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      try {
        await res.body?.cancel();
      } catch {
        // 忽略释放失败
      }
      if (!loc) throw new Error(`HTTP ${res.status}`);
      if (hop >= MAX_FETCH_REDIRECTS) throw new Error("订阅源重定向次数过多");
      let next: string;
      try {
        next = new URL(loc, current).toString();
      } catch {
        throw new Error("订阅源重定向地址不合法");
      }
      if (!isAllowedSubscriptionRedirect(current, next)) {
        throw new Error("订阅源重定向到不允许的来源，已拒绝");
      }
      current = next;
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }
}

const sha256 = (text: string): string => crypto.createHash("sha256").update(text, "utf8").digest("hex");

function baseUrlOf(manifestUrl: string): string {
  return manifestUrl.replace(/[^/]*$/, "");
}

function parseManifest(text: string): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("订阅内容不是有效的 JSON 清单");
  }
  const m = parsed as Partial<Manifest> | null;
  if (!m || typeof m !== "object" || !Array.isArray(m.packages)) throw new Error("订阅清单缺少 packages");
  const packages: ManifestPkg[] = [];
  for (const raw of m.packages) {
    const p = raw as Partial<ManifestPkg> | null;
    if (!p || typeof p !== "object") continue;
    const platform = String(p.platform ?? "").trim();
    const name = String(p.name ?? "").trim();
    const version = String(p.version ?? "").trim();
    const file = String(p.file ?? "").trim();
    if (!SAFE_ID_RE.test(platform) || !name || !version || !SAFE_FILE_RE.test(file)) {
      log("plugins", `忽略清单中不合法的条目：${platform || "(无 platform)"}`);
      continue;
    }
    packages.push({
      platform,
      name: name.slice(0, 40),
      version: version.slice(0, 32),
      file,
      desc: typeof p.desc === "string" ? p.desc.slice(0, 200) : undefined,
      abilities: Array.isArray(p.abilities) ? p.abilities.filter((x): x is string => typeof x === "string") : undefined,
      sha256: typeof p.sha256 === "string" ? p.sha256 : undefined,
      accountRoute: typeof p.accountRoute === "string" ? p.accountRoute : undefined,
    });
  }
  if (packages.length === 0) throw new Error("订阅清单里没有可用的音源");
  return { schema: typeof m.schema === "number" ? m.schema : 1, version: typeof m.version === "string" ? m.version : "", packages };
}

function readStore(): InstalledStore {
  const file = storeFile();
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<InstalledStore>;
      if (parsed && Array.isArray(parsed.packages)) {
        return {
          manifestUrl: typeof parsed.manifestUrl === "string" && parsed.manifestUrl ? parsed.manifestUrl : DEFAULT_MANIFEST_URL,
          manifestVersion: typeof parsed.manifestVersion === "string" ? parsed.manifestVersion : "",
          packages: parsed.packages
            .filter((p): p is StoredPkg => Boolean(p && SAFE_ID_RE.test(String(p.platform)) && SAFE_FILE_RE.test(String(p.file))))
            .map((p) => ({ ...p, enabled: p.enabled !== false })),
        };
      }
    } catch (e) {
      log("plugins", `installed.json 损坏，按空壳处理：${e instanceof Error ? e.message : e}`);
    }
  }
  // 兼容旧版自动同步留下的本地缓存：manifest.json + 已下载文件视为已安装
  const legacyFile = path.join(pluginsDir(), "manifest.json");
  if (fs.existsSync(legacyFile)) {
    try {
      const m = parseManifest(fs.readFileSync(legacyFile, "utf8"));
      const present = m.packages.filter((p) => fs.existsSync(path.join(pluginsDir(), p.file)));
      if (present.length > 0) {
        const store: InstalledStore = {
          manifestUrl: DEFAULT_MANIFEST_URL,
          manifestVersion: m.version ?? "",
          packages: present.map((p) => ({ ...p, enabled: true })),
        };
        writeStore(store);
        return store;
      }
    } catch {
      // 旧缓存不可用则忽略
    }
  }
  return { manifestUrl: DEFAULT_MANIFEST_URL, manifestVersion: "", packages: [] };
}

function writeStore(store: InstalledStore): void {
  const file = storeFile();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

async function ensurePluginFile(
  pkg: ManifestPkg,
  manifestUrl: string,
  onStep?: (step: "download" | "verify") => void
): Promise<string> {
  if (!SAFE_FILE_RE.test(pkg.file)) throw new Error("插件文件名不合法");
  const expected = typeof pkg.sha256 === "string" ? pkg.sha256.trim().toLowerCase() : "";
  const filePath = path.join(pluginsDir(), pkg.file);
  if (!SHA256_RE.test(expected)) {
    // 兼容旧版已安装的本地缓存（旧清单无 sha256）：已有文件允许继续加载，但不允许无校验下载
    if (fs.existsSync(filePath)) {
      log("plugins", `${pkg.file} 为旧版缓存（清单无 sha256），跳过校验加载`);
      return fs.readFileSync(filePath, "utf8");
    }
    throw new Error(`${pkg.name || pkg.platform} 缺少合法的 sha256 校验值，已拒绝安装`);
  }
  if (fs.existsSync(filePath)) {
    onStep?.("verify");
    const cached = fs.readFileSync(filePath, "utf8");
    if (sha256(cached) === expected) return cached;
    log("plugins", `${pkg.file} 校验不过，重新下载`);
  }
  onStep?.("download");
  const text = await fetchText(baseUrlOf(manifestUrl) + encodeURIComponent(pkg.file));
  onStep?.("verify");
  if (sha256(text) !== expected) throw new Error(`${pkg.file} sha256 不匹配，已拒绝安装`);
  fs.writeFileSync(filePath, text, "utf8");
  log("plugins", `已下载 ${pkg.file}`);
  return text;
}

function listInstalledFrom(store: InstalledStore): InstalledPlugin[] {
  return store.packages.map((p) => ({
    platform: p.platform,
    name: p.name,
    version: p.version,
    desc: p.desc,
    abilities: p.abilities,
    enabled: p.enabled,
    hasUpdate: updateHints.has(p.platform) && updateHints.get(p.platform) !== p.version,
    latestVersion: updateHints.get(p.platform),
  }));
}

export function invalidatePluginsCache(): void {
  cache = null;
  syncGen += 1;
  inflight = null;
}

async function syncOnce(load: PluginLoader): Promise<PluginSync> {
  const store = readStore();
  const metas: PluginMeta[] = [];
  for (const pkg of store.packages) {
    if (!pkg.enabled) continue;
    try {
      const code = await ensurePluginFile(pkg, store.manifestUrl);
      const loaded = await load(pkg.platform, code, getCredential(pkg.platform));
      const methods = loaded.methods;
      const declared = declareCapabilities(pkg.abilities ?? []) as Capability[];
      const probed = probeCapabilities(Object.fromEntries(methods.map((m) => [m, true])));
      const capabilities = mergeCapabilities(declared, probed);
      const has = (m: string) => methods.includes(m);
      metas.push({
        platform: pkg.platform,
        name: pkg.name,
        version: pkg.version,
        desc: pkg.desc,
        abilities: pkg.abilities,
        capabilities,
        searchTypes: loaded.searchTypes,
        supportsQr: has("loginQrCreate") && has("loginQrPoll"),
        supportsWx: has("loginWxCreate") && has("loginWxPoll") && has("loginByWx"),
        supportsImages: has("getArtistImages"),
        accountRoute: pkg.accountRoute,
      });
      log("plugins", `${pkg.platform}@${pkg.version} 就绪，能力 ${capabilities.join(",")}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      metas.push({
        platform: pkg.platform,
        name: pkg.name,
        version: pkg.version,
        desc: pkg.desc,
        abilities: pkg.abilities,
        capabilities: [],
        searchTypes: [],
        supportsQr: false,
        supportsWx: false,
        supportsImages: false,
        failed: true,
        error: message,
        accountRoute: pkg.accountRoute,
      });
      log("plugins", `加载 ${pkg.platform} 失败：${message}`);
    }
  }
  return { metas, manifestVersion: store.manifestVersion, installed: listInstalledFrom(store) };
}

/** 加载已安装且启用的插件（空壳状态返回空列表，不联网、不自动同步） */
export function syncPlugins(load: PluginLoader, force = false): Promise<PluginSync> {
  if (!force && cache) return Promise.resolve(cache);
  if (inflight && inflight.gen === syncGen) return inflight.promise;
  const gen = syncGen;
  // 串行执行同步：安装/更新触发的新一轮必须等旧一轮彻底结束后再重建插件，避免旧代码覆盖新代码
  const task = syncQueue.catch(() => undefined).then(() => syncOnce(load));
  syncQueue = task.catch(() => undefined);
  const promise = task
    .then((res) => {
      if (gen === syncGen) cache = res;
      return res;
    })
    .finally(() => {
      if (inflight && inflight.promise === promise) inflight = null;
    });
  inflight = { gen, promise };
  return promise;
}

export interface ParsedSubscription {
  url: string;
  version: string;
  packages: SubscriptionPackage[];
}

/** 解析订阅地址（清单 URL / Gitee / GitHub 仓库 / 基础地址）指向的清单，只读清单不下载插件代码 */
export async function parseSubscription(inputUrl: string): Promise<ParsedSubscription> {
  const source = await resolveSubscriptionSource(inputUrl);
  const m = parseManifest(source.text);
  const store = readStore();
  const installedMap = new Map(store.packages.map((p) => [p.platform, p.version]));
  return {
    url: source.url,
    version: m.version ?? "",
    packages: m.packages.map((p) => ({
      platform: p.platform,
      name: p.name,
      version: p.version,
      desc: p.desc,
      abilities: p.abilities,
      installed: installedMap.has(p.platform),
      installedVersion: installedMap.get(p.platform),
    })),
  };
}

export interface SubscriptionInstallProgress {
  phase: "download" | "verify" | "load" | "done" | "error";
  platform: string;
  name?: string;
  index: number;
  total: number;
  message?: string;
}

export type SubscriptionInstallProgressListener = (progress: SubscriptionInstallProgress) => void;

/** 从订阅导入所选音源：下载代码、写入已安装列表并加载 */
export async function installSubscription(
  load: PluginLoader,
  inputUrl: string,
  platforms: string[],
  onProgress?: SubscriptionInstallProgressListener
): Promise<PluginSync> {
  const wanted = new Set(Array.isArray(platforms) ? platforms.map(String) : []);
  if (wanted.size === 0) throw new Error("请先选择要导入的音源");
  const source = await resolveSubscriptionSource(inputUrl);
  const url = source.url;
  const m = parseManifest(source.text);
  const chosen = m.packages.filter((p) => wanted.has(p.platform));
  if (chosen.length === 0) throw new Error("所选音源不在订阅清单里");

  const total = chosen.length;
  const emit = (pkg: ManifestPkg, index: number, phase: SubscriptionInstallProgress["phase"], message?: string) => {
    try {
      onProgress?.({
        phase,
        platform: pkg.platform,
        name: pkg.name,
        index,
        total,
        ...(message === undefined ? {} : { message }),
      });
    } catch {
      // 进度回调失败不影响安装流程
    }
  };

  const store = readStore();
  for (let i = 0; i < chosen.length; i += 1) {
    const pkg = chosen[i];
    const index = i + 1;
    try {
      emit(pkg, index, "download");
      await ensurePluginFile(pkg, url, (step) => emit(pkg, index, step));
      const next: StoredPkg = { ...pkg, sha256: (pkg.sha256 ?? "").trim().toLowerCase(), enabled: true };
      const idx = store.packages.findIndex((p) => p.platform === pkg.platform);
      if (idx >= 0) store.packages[idx] = next;
      else store.packages.push(next);
      updateHints.delete(pkg.platform);
    } catch (e) {
      emit(pkg, index, "error", e instanceof Error ? e.message : String(e));
      throw e;
    }
  }
  store.manifestUrl = url;
  store.manifestVersion = m.version ?? "";
  writeStore(store);
  invalidatePluginsCache();
  log("plugins", `已从订阅导入 ${chosen.map((c) => c.platform).join(",")}（清单 v${m.version ?? "?"}）`);
  for (let i = 0; i < chosen.length; i += 1) emit(chosen[i], i + 1, "load");
  const sync = await syncPlugins(load, false);
  try {
    onProgress?.({ phase: "done", platform: "", index: total, total });
  } catch {
    // 进度回调失败不影响安装结果
  }
  return sync;
}

export interface UpdateCheckResult {
  sync: PluginSync;
  updates: { platform: string; name: string; from: string; to: string }[];
}

/** 检查更新：只检查已安装的音源；有新版本才下载替换 */
export async function checkPluginUpdates(load: PluginLoader): Promise<UpdateCheckResult> {
  const store = readStore();
  if (store.packages.length === 0) {
    updateHints = new Map();
    invalidatePluginsCache();
    const sync = await syncPlugins(load, false);
    return { sync, updates: [] };
  }
  const text = await fetchText(store.manifestUrl || DEFAULT_MANIFEST_URL);
  const m = parseManifest(text);
  const remote = new Map(m.packages.map((p) => [p.platform, p]));
  const updates: { platform: string; name: string; from: string; to: string }[] = [];
  for (const pkg of store.packages) {
    const r = remote.get(pkg.platform);
    if (!r) continue;
    if (r.version !== pkg.version) {
      await ensurePluginFile(r, store.manifestUrl || DEFAULT_MANIFEST_URL);
      updates.push({ platform: pkg.platform, name: pkg.name, from: pkg.version, to: r.version });
      Object.assign(pkg, r);
    }
  }
  store.manifestVersion = m.version ?? store.manifestVersion;
  writeStore(store);
  updateHints = new Map(store.packages.map((p) => [p.platform, remote.get(p.platform)?.version ?? p.version]));
  invalidatePluginsCache();
  log("plugins", `检查更新完成：${updates.length} 个音源有更新`);
  return { sync: await syncPlugins(load, false), updates };
}

export function setPluginEnabled(platform: string, enabled: boolean): InstalledPlugin[] {
  const store = readStore();
  const pkg = store.packages.find((p) => p.platform === platform);
  if (!pkg) throw new Error(`未安装音源：${platform}`);
  pkg.enabled = Boolean(enabled);
  writeStore(store);
  invalidatePluginsCache();
  return listInstalledFrom(store);
}

export function uninstallPlugin(platform: string): { file: string | null; installed: InstalledPlugin[] } {
  const store = readStore();
  const idx = store.packages.findIndex((p) => p.platform === platform);
  if (idx < 0) throw new Error(`未安装音源：${platform}`);
  const [removed] = store.packages.splice(idx, 1);
  writeStore(store);
  updateHints.delete(platform);
  invalidatePluginsCache();
  let file: string | null = null;
  if (removed.file && SAFE_FILE_RE.test(removed.file) && !store.packages.some((p) => p.file === removed.file)) {
    try {
      fs.rmSync(path.join(pluginsDir(), removed.file), { force: true });
      file = removed.file;
    } catch {
      // 删除文件失败不影响卸载状态
    }
  }
  log("plugins", `已卸载 ${platform}`);
  return { file, installed: listInstalledFrom(store) };
}

export type PluginInspector = (code: string) => Promise<PluginInspect>;

const LOCAL_PLUGIN_MAX_BYTES = 2 * 1024 * 1024;

export async function pickLocalPluginFiles(): Promise<string[]> {
  const res = await dialog.showOpenDialog({
    title: "导入本地插件",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "FreeTune 插件", extensions: ["js"] }],
  });
  return res.canceled ? [] : res.filePaths;
}

function uniqueLocalFileName(platform: string, sourcePath: string, store: InstalledStore): string {
  const base = path.basename(sourcePath);
  let candidate = SAFE_FILE_RE.test(base) ? base : `${platform}.js`;
  if (!SAFE_FILE_RE.test(candidate)) candidate = `${platform}-local.js`;
  const taken = (name: string) =>
    store.packages.some((p) => p.platform !== platform && p.file.toLowerCase() === name.toLowerCase());
  if (!taken(candidate)) return candidate;
  const stem = candidate.slice(0, -3).slice(0, 68);
  for (let i = 2; i < 100; i += 1) {
    const name = `${stem}-${i}.js`;
    if (SAFE_FILE_RE.test(name) && !taken(name)) return name;
  }
  return `${platform}-local.js`;
}

/** 导入本地 .js 插件文件：沙箱读取元数据 → 复制到插件目录 → 写入已安装列表并加载 */
export async function importLocalPluginFiles(
  load: PluginLoader,
  inspect: PluginInspector,
  filePaths: string[]
): Promise<PluginSync> {
  const files = (Array.isArray(filePaths) ? filePaths : []).filter((f) => typeof f === "string" && f.trim());
  if (files.length === 0) throw new Error("请选择要导入的本地插件文件");
  const store = readStore();
  const prepared: { pkg: ManifestPkg; code: string }[] = [];
  const seen = new Set<string>();
  for (const filePath of files) {
    const fileName = path.basename(filePath);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      throw new Error(`无法读取插件文件：${fileName}`);
    }
    if (!stat.isFile()) throw new Error(`不是有效的插件文件：${fileName}`);
    if (stat.size === 0) throw new Error(`插件文件为空：${fileName}`);
    if (stat.size > LOCAL_PLUGIN_MAX_BYTES) throw new Error(`插件文件过大：${fileName}`);
    const code = fs.readFileSync(filePath, "utf8");
    let info: PluginInspect;
    try {
      info = await inspect(code);
    } catch (e) {
      throw new Error(`${fileName} 加载失败：${e instanceof Error ? e.message : String(e)}`);
    }
    const platform = String(info.platform ?? "").trim();
    if (!SAFE_ID_RE.test(platform)) throw new Error(`${fileName} 缺少合法的 platform 声明`);
    const version = String(info.version ?? "").trim();
    if (!version) throw new Error(`${fileName} 缺少 version 声明`);
    if (seen.has(platform)) throw new Error(`所选插件包含重复的 platform：${platform}`);
    seen.add(platform);
    const rawAbilities = Array.isArray(info.abilities) ? info.abilities.filter((x): x is string => typeof x === "string") : [];
    prepared.push({
      pkg: {
        platform,
        name: (String(info.name ?? "").trim() || platform).slice(0, 40),
        version: version.slice(0, 32),
        file: uniqueLocalFileName(platform, filePath, store),
        desc: typeof info.desc === "string" && info.desc.trim() ? info.desc.trim().slice(0, 200) : undefined,
        abilities: rawAbilities.length ? rawAbilities.slice(0, 30) : undefined,
        sha256: sha256(code),
        accountRoute: typeof info.accountRoute === "string" && info.accountRoute ? info.accountRoute : undefined,
      },
      code,
    });
  }

  for (const { pkg, code } of prepared) {
    const target = path.join(pluginsDir(), pkg.file);
    if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== code) {
      fs.writeFileSync(target, code, "utf8");
    }
    const idx = store.packages.findIndex((p) => p.platform === pkg.platform);
    const oldFile = idx >= 0 ? store.packages[idx].file : null;
    const next: StoredPkg = { ...pkg, enabled: true };
    if (idx >= 0) store.packages[idx] = next;
    else store.packages.push(next);
    updateHints.delete(pkg.platform);
    if (
      oldFile &&
      oldFile !== pkg.file &&
      SAFE_FILE_RE.test(oldFile) &&
      !store.packages.some((p) => p.file.toLowerCase() === oldFile.toLowerCase())
    ) {
      try {
        fs.rmSync(path.join(pluginsDir(), oldFile), { force: true });
      } catch {
        // 旧文件清理失败不影响导入结果
      }
    }
    log("plugins", `已导入本地插件 ${pkg.platform}@${pkg.version}（${pkg.file}）`);
  }
  writeStore(store);
  invalidatePluginsCache();
  return syncPlugins(load, false);
}

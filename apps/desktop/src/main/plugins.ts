import { app } from "electron";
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
import type { PluginMeta, PluginSync } from "../shared/types";

const MANIFEST_URL = "https://gitee.com/star_en/freetune-music-sources/raw/master/plugins/manifest.json";
const BASE_URL = "https://gitee.com/star_en/freetune-music-sources/raw/master/plugins/";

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

type PluginLoader = (
  platform: string,
  code: string,
  credential: string
) => Promise<{ methods: string[]; searchTypes: string[] }>;

let cache: PluginSync | null = null;
let inflight: Promise<PluginSync> | null = null;

function pluginsDir(): string {
  const dir = path.join(app.getPath("userData"), "plugins");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function fetchText(url: string, timeoutMs = 20000): Promise<string> {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "User-Agent": "FreeTune-Desktop/0.1" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function loadManifest(): Promise<Manifest> {
  const cacheFile = path.join(pluginsDir(), "manifest.json");
  try {
    const text = await fetchText(MANIFEST_URL);
    const m = JSON.parse(text) as Manifest;
    if (!Array.isArray(m.packages)) throw new Error("manifest 缺少 packages");
    fs.writeFileSync(cacheFile, text, "utf8");
    log("plugins", `manifest 已更新 v${m.version ?? "?"}（${m.packages.length} 个包）`);
    return m;
  } catch (e) {
    log("plugins", `manifest 拉取失败，尝试本地缓存：${(e as Error).message}`);
    if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, "utf8")) as Manifest;
    throw e;
  }
}

const sha256 = (text: string): string => crypto.createHash("sha256").update(text, "utf8").digest("hex");

async function ensurePluginFile(pkg: ManifestPkg): Promise<string> {
  const filePath = path.join(pluginsDir(), pkg.file);
  if (fs.existsSync(filePath)) {
    const cached = fs.readFileSync(filePath, "utf8");
    if (!pkg.sha256 || sha256(cached) === pkg.sha256) return cached;
    log("plugins", `${pkg.file} 校验不过，重新下载`);
  }
  const text = await fetchText(BASE_URL + encodeURIComponent(pkg.file));
  if (pkg.sha256 && sha256(text) !== pkg.sha256) throw new Error(`${pkg.file} sha256 不匹配`);
  fs.writeFileSync(filePath, text, "utf8");
  log("plugins", `已下载 ${pkg.file}`);
  return text;
}

async function syncOnce(load: PluginLoader): Promise<PluginSync> {
  const manifest = await loadManifest();
  const metas: PluginMeta[] = [];
  for (const pkg of manifest.packages) {
    try {
      const code = await ensurePluginFile(pkg);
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
  if (!metas.some((m) => !m.failed)) throw new Error("没有可用的音源插件");
  return { metas, manifestVersion: manifest.version ?? "" };
}

/** 同步订阅清单并加载全部插件；force=true 时重新拉清单、重新校验文件并加载 */
export function syncPlugins(load: PluginLoader, force = false): Promise<PluginSync> {
  if (!force && cache) return Promise.resolve(cache);
  if (inflight) return inflight;
  inflight = syncOnce(load)
    .then((res) => {
      cache = res;
      return res;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

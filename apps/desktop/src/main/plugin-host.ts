import vm from "node:vm";
import axios from "axios";
import CryptoJS from "crypto-js";
import bigInteger from "big-integer";
import qs from "qs";

type AnyRecord = Record<string, unknown>;

const WHITELIST: Record<string, unknown> = {
  axios,
  "crypto-js": CryptoJS,
  "big-integer": bigInteger,
  qs,
};

/** 旧方法名 → 现行导出名（各源导出不齐，宿主统一兜底） */
const METHOD_ALIASES: Record<string, string> = {
  getPlaylistInfo: "getMusicSheetInfo",
  getRecommendPlaylistTags: "getRecommendSheetTags",
  getRecommendPlaylistsByTag: "getRecommendSheetsByTag",
};

interface ParentPortLike {
  on(ev: "message", cb: (e: { data: unknown }) => void): void;
  postMessage(msg: unknown): void;
}

const port = (process as unknown as { parentPort: ParentPortLike }).parentPort;
const plugins = new Map<string, AnyRecord>();
const credentials = new Map<string, string>();

function makeConsole(platform: string) {
  const write = (level: string) => (...args: unknown[]) => {
    console.error(`[plugin:${platform}:${level}]`, ...args);
  };
  return { log: write("log"), info: write("info"), warn: write("warn"), error: write("error"), debug: () => undefined };
}

/** 插件读 env.userVariables.cookie / env.getUserVariables() 拿登录凭据 */
function makeEnv(platform: string): AnyRecord {
  const vars = () => ({ cookie: credentials.get(platform) ?? "" });
  return {
    get userVariables() {
      return vars();
    },
    getUserVariables: vars,
  };
}

interface LoadedPlugin {
  methods: string[];
  searchTypes: string[];
}

function loadPlugin(platform: string, code: string): LoadedPlugin {
  const moduleObj: { exports: AnyRecord } = { exports: {} };
  const context = vm.createContext({
    module: moduleObj,
    exports: moduleObj.exports,
    require: (id: string) => {
      if (Object.prototype.hasOwnProperty.call(WHITELIST, id)) return WHITELIST[id];
      throw new Error(`[sandbox] require("${id}") 不在白名单内`);
    },
    console: makeConsole(platform),
    env: makeEnv(platform),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    Buffer,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
  });
  const wrapper = vm.runInContext(`(function (module, exports, require) {\n${code}\n})`, context, {
    filename: `${platform}.js`,
    timeout: 5000,
  });
  wrapper.call(moduleObj.exports, moduleObj, moduleObj.exports, context.require, context.env);
  const exported = moduleObj.exports as AnyRecord;
  plugins.set(platform, exported);
  const methods = Object.keys(exported).filter((k) => typeof exported[k] === "function");
  const rawTypes = Array.isArray(exported.supportedSearchType) ? (exported.supportedSearchType as unknown[]) : [];
  const searchTypes = rawTypes.filter((t): t is string => typeof t === "string");
  return { methods, searchTypes: searchTypes.length ? searchTypes : ["music"] };
}

function resolveMethod(exported: AnyRecord, name: string): unknown {
  if (typeof exported[name] === "function") return exported[name];
  const alias = METHOD_ALIASES[name];
  if (alias && typeof exported[alias] === "function") return exported[alias];
  return undefined;
}

function serializeError(e: unknown): { message: string; type?: string; code?: string } {
  if (e && typeof e === "object") {
    const err = e as { message?: unknown; type?: unknown; code?: unknown };
    return {
      message: String(err.message ?? e),
      type: err.type ? String(err.type) : undefined,
      code: err.code !== undefined ? String(err.code) : undefined,
    };
  }
  return { message: String(e) };
}

interface HostRequest {
  id: number;
  kind: string;
  platform?: string;
  code?: string;
  credential?: string;
  cookie?: string;
  method?: string;
  args?: unknown[];
}

port.on("message", async (event) => {
  const msg = event.data as HostRequest;
  if (!msg || typeof msg.id !== "number") return;
  const reply = (body: AnyRecord) => port.postMessage({ id: msg.id, ...body });
  try {
    if (msg.kind === "load") {
      const platform = String(msg.platform);
      credentials.set(platform, typeof msg.credential === "string" ? msg.credential : "");
      const loaded = loadPlugin(platform, String(msg.code ?? ""));
      reply({ ok: true, result: loaded });
      return;
    }
    if (msg.kind === "unload") {
      plugins.delete(String(msg.platform ?? ""));
      reply({ ok: true, result: true });
      return;
    }
    if (msg.kind === "credential") {
      credentials.set(String(msg.platform), String(msg.cookie ?? ""));
      reply({ ok: true, result: true });
      return;
    }
    if (msg.kind === "call") {
      const platform = String(msg.platform);
      const exported = plugins.get(platform);
      if (!exported) throw new Error(`插件未加载：${platform}`);
      const method = String(msg.method);
      const fn = resolveMethod(exported, method);
      if (typeof fn !== "function") throw new Error(`插件 ${platform} 没有方法 ${method}`);
      const result = await (fn as (...a: unknown[]) => unknown).apply(exported, msg.args ?? []);
      reply({ ok: true, result: result === undefined ? null : JSON.parse(JSON.stringify(result)) });
      return;
    }
    reply({ ok: false, error: { message: `未知指令：${msg.kind}` } });
  } catch (e) {
    reply({ ok: false, error: serializeError(e) });
  }
});

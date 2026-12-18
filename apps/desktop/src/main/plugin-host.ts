import vm from "node:vm";
import { inspect } from "node:util";
import axios from "axios";
import CryptoJS from "crypto-js";
import bigInteger from "big-integer";
import qs from "qs";
import { redactSecrets } from "../shared/redact";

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

const LOAD_TIMEOUT_MS = 5000;
const CALL_TIMEOUT_MS = 15000;

interface ParentPortLike {
  on(ev: "message", cb: (e: { data: unknown }) => void): void;
  postMessage(msg: unknown): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;
/** 兼容 utilityProcess.parentPort 与 child_process IPC 通道 */
const port: ParentPortLike = parentPort ?? {
  on: (_ev, cb) => {
    process.on("message", (data: unknown) => cb({ data }));
  },
  postMessage: (msg: unknown) => {
    if (typeof process.send === "function") process.send(msg);
  },
};
const plugins = new Map<string, LoadedSandbox>();

interface SandboxInstance {
  context: vm.Context;
  exported: AnyRecord;
  credCell: { value: string };
  dispose: () => void;
}

interface LoadedSandbox extends SandboxInstance {
  methods: string[];
  searchTypes: string[];
}

const ABILITY_METHODS: [string, string][] = [
  ["search", "搜索"],
  ["getMediaSource", "播放"],
  ["getLyric", "歌词"],
  ["getMusicComments", "评论"],
  ["getTopLists", "榜单"],
  ["getPlaylistInfo", "歌单"],
  ["getAlbumInfo", "专辑"],
  ["getArtistWorks", "歌手"],
  ["getMusicMVs", "MV"],
  ["getArtistImages", "写真"],
];

function deriveAbilities(exported: AnyRecord): string[] {
  const out: string[] = [];
  for (const [method, label] of ABILITY_METHODS) {
    if (typeof exported[method] === "function") out.push(label);
  }
  if (typeof exported.importMusicItem === "function" || typeof exported.importPlaylist === "function") out.push("链接导入");
  if (typeof exported.getAuthStatus === "function") out.push("登录");
  return out;
}

/**
 * 上下文内引导脚本：env / console / 定时器 / require 均由 vm 上下文内的函数实现，
 * 宿主只通过 __ftBridge 提供隐藏的原始值/回调闭包（启动后立即从全局删除），插件拿不到宿主函数对象。
 * Buffer / URL / URLSearchParams / TextEncoder / TextDecoder 不再注入（现有 4 个音源插件均未使用）。
 */
function bootstrapSource(platform: string): string {
  return `(function () {
  "use strict";
  var native = globalThis.__ftBridge;
  delete globalThis.__ftBridge;
  var ALIASES = ${JSON.stringify(METHOD_ALIASES)};
  var PLATFORM = ${JSON.stringify(platform)};

  var timerSeq = 0;
  var timers = Object.create(null);
  function schedule(kind, fn, ms, args) {
    if (typeof fn !== "function") throw new TypeError("回调必须是函数");
    var id = ++timerSeq;
    var delay = Number(ms);
    if (!isFinite(delay) || delay < 0) delay = 0;
    timers[id] = { fn: fn, argsJson: JSON.stringify(args || []) };
    native.setTimer(kind, id, delay);
    return id;
  }
  function clearTimer(id) {
    delete timers[id];
    native.clearTimer(id);
  }
  globalThis.setTimeout = function setTimeout(fn, ms) {
    return schedule("timeout", fn, ms, Array.prototype.slice.call(arguments, 2));
  };
  globalThis.setInterval = function setInterval(fn, ms) {
    return schedule("interval", fn, ms, Array.prototype.slice.call(arguments, 2));
  };
  globalThis.clearTimeout = function clearTimeout(id) { clearTimer(id); };
  globalThis.clearInterval = function clearInterval(id) { clearTimer(id); };
  globalThis.queueMicrotask = function queueMicrotask(fn) {
    if (typeof fn !== "function") throw new TypeError("回调必须是函数");
    Promise.resolve().then(function () { fn(); });
  };
  globalThis.__ftFire = function __ftFire(kind, id) {
    var t = timers[id];
    if (!t) return;
    if (kind === "timeout") delete timers[id];
    var args = t.argsJson ? JSON.parse(t.argsJson) : [];
    t.fn.apply(undefined, args);
  };

  var consoleObj = {};
  ["log", "info", "warn", "error", "debug"].forEach(function (level) {
    consoleObj[level] = level === "debug"
      ? function () {}
      : function () { native.log(level, Array.prototype.slice.call(arguments)); };
  });
  globalThis.console = consoleObj;

  function readVars() {
    var cookie = String(native.getCredential());
    return { cookie: cookie };
  }
  globalThis.env = {
    get userVariables() { return readVars(); },
    getUserVariables: function getUserVariables() { return readVars(); }
  };

  function requireModule(id) {
    var res = native.requireModule(String(id));
    if (res && res.ok) return res.module;
    throw new Error((res && res.error) || ('[sandbox] require("' + id + '") 不在白名单内'));
  }

  var current = null;
  globalThis.__ftLoad = function __ftLoad(factory) {
    var module = { exports: {} };
    var exports = module.exports;
    var require = function require(id) { return requireModule(id); };
    factory.call(module.exports, module, module.exports, require, globalThis.env);
    current = module.exports;
    return current;
  };

  function toJson(v) {
    if (v === undefined) return "null";
    var s;
    try {
      s = JSON.stringify(v);
    } catch (e) {
      throw new Error("插件返回值无法序列化（可能包含循环引用或非法值）");
    }
    return s === undefined ? "null" : s;
  }

  globalThis.__ftCall = function __ftCall(method, argsJson) {
    if (!current) throw new Error("插件尚未加载：" + PLATFORM);
    var fn = current[method];
    if (typeof fn !== "function") {
      var alias = ALIASES[method];
      if (alias && typeof current[alias] === "function") fn = current[alias];
    }
    if (typeof fn !== "function") throw new Error("插件 " + PLATFORM + " 没有方法 " + method);
    var args = argsJson ? JSON.parse(argsJson) : [];
    var result = fn.apply(current, args);
    if (result && typeof result.then === "function") {
      return Promise.resolve(result).then(toJson);
    }
    return toJson(result);
  };
})();`;
}

function inspectArg(v: unknown): string {
  try {
    return inspect(v, { depth: 3, breakLength: 120 });
  } catch {
    return String(v);
  }
}

function makeConsole(platform: string) {
  return (level: string, args: unknown) => {
    const parts: string[] = [];
    if (args && typeof args === "object" && typeof (args as ArrayLike<unknown>).length === "number") {
      const list = args as ArrayLike<unknown>;
      for (let i = 0; i < list.length; i += 1) {
        const a = list[i];
        parts.push(typeof a === "string" ? a : inspectArg(a));
      }
    } else if (args !== undefined) {
      parts.push(typeof args === "string" ? args : inspectArg(args));
    }
    // 插件日志统一脱敏后再输出，避免把 cookie/token 打进宿主日志
    console.error(`[plugin:${platform}:${level}]`, redactSecrets(parts.join(" ")));
  };
}

function createSandbox(platform: string, code: string, credential: string): SandboxInstance {
  const credCell = { value: credential };
  const sandbox: AnyRecord = {};
  const context = vm.createContext(sandbox, {
    name: `ft-plugin:${platform}`,
    codeGeneration: { strings: false, wasm: false },
  });
  const timerHandles = new Map<number, NodeJS.Timeout>();
  const clearAllTimers = () => {
    for (const h of timerHandles.values()) {
      clearTimeout(h);
      clearInterval(h);
    }
    timerHandles.clear();
  };
  const fireTimer = (kind: string, id: number) => {
    try {
      vm.runInContext(`globalThis.__ftFire(${JSON.stringify(kind)}, ${Number(id)})`, context, { timeout: LOAD_TIMEOUT_MS });
    } catch (e) {
      console.error(`[plugin:${platform}:timer]`, redactSecrets(e instanceof Error ? e.message : String(e)));
    }
  };
  const log = makeConsole(platform);
  sandbox.__ftBridge = {
    // 仅返回原始字符串；凭据按插件实例隔离，不提供跨平台读取入口
    getCredential: () => credCell.value,
    requireModule: (id: string) => {
      if (Object.prototype.hasOwnProperty.call(WHITELIST, id)) return { ok: true, module: WHITELIST[id] };
      return { ok: false, error: `[sandbox] require("${id}") 不在白名单内` };
    },
    setTimer: (kind: string, id: number, delay: number) => {
      if (kind === "interval") {
        timerHandles.set(id, setInterval(() => fireTimer("interval", id), delay));
      } else {
        timerHandles.set(id, setTimeout(() => {
          timerHandles.delete(id);
          fireTimer("timeout", id);
        }, delay));
      }
    },
    clearTimer: (id: number) => {
      const h = timerHandles.get(id);
      if (h) {
        clearTimeout(h);
        clearInterval(h);
        timerHandles.delete(id);
      }
    },
    log,
  };
  vm.runInContext(bootstrapSource(platform), context, { filename: "ft-bootstrap.js", timeout: 1000 });
  let exported: AnyRecord;
  try {
    exported = vm.runInContext(`globalThis.__ftLoad(function (module, exports, require, env) {\n${code}\n})`, context, {
      filename: `${platform}.js`,
      timeout: LOAD_TIMEOUT_MS,
    }) as AnyRecord;
  } catch (e) {
    clearAllTimers();
    throw e;
  }
  const dispose = () => {
    clearAllTimers();
    credCell.value = "";
  };
  return { context, exported, credCell, dispose };
}

function searchTypesOf(exported: AnyRecord): string[] {
  const rawTypes = Array.isArray(exported.supportedSearchType) ? (exported.supportedSearchType as unknown[]) : [];
  const searchTypes = rawTypes.filter((t): t is string => typeof t === "string");
  return searchTypes.length ? searchTypes : ["music"];
}

function loadPlugin(platform: string, code: string, credential: string): { methods: string[]; searchTypes: string[] } {
  const prev = plugins.get(platform);
  if (prev) {
    prev.dispose();
    plugins.delete(platform);
  }
  const sandbox = createSandbox(platform, code, credential);
  const methods = Object.keys(sandbox.exported).filter((k) => typeof sandbox.exported[k] === "function");
  const searchTypes = searchTypesOf(sandbox.exported);
  plugins.set(platform, { ...sandbox, methods, searchTypes });
  return { methods, searchTypes };
}

function inspectExported(exported: AnyRecord): {
  platform: string;
  name: string;
  version: string;
  desc: string;
  abilities: string[];
  accountRoute?: string;
  methods: string[];
  searchTypes: string[];
} {
  const methods = Object.keys(exported).filter((k) => typeof exported[k] === "function");
  const abilities = Array.isArray(exported.abilities)
    ? (exported.abilities as unknown[]).filter((x): x is string => typeof x === "string")
    : deriveAbilities(exported);
  const desc =
    typeof exported.desc === "string" ? exported.desc : typeof exported.description === "string" ? exported.description : "";
  return {
    platform: typeof exported.platform === "string" ? exported.platform.trim() : "",
    name: typeof exported.name === "string" ? exported.name.trim() : "",
    version: typeof exported.version === "string" ? exported.version.trim() : "",
    desc,
    abilities,
    accountRoute: typeof exported.accountRoute === "string" ? exported.accountRoute : undefined,
    methods,
    searchTypes: searchTypesOf(exported),
  };
}

function inspectPlugin(code: string): ReturnType<typeof inspectExported> {
  const sandbox = createSandbox("(inspect)", code, "");
  try {
    return inspectExported(sandbox.exported);
  } finally {
    sandbox.dispose();
  }
}

function serializeError(e: unknown): { message: string; type?: string; code?: string } {
  if (e && typeof e === "object") {
    const err = e as { message?: unknown; type?: unknown; code?: unknown };
    const code = err.code !== undefined ? String(err.code) : undefined;
    const message = String(err.message ?? e);
    return {
      message: code === "ERR_SCRIPT_EXECUTION_TIMEOUT" ? "插件执行超时，已终止本次执行" : message,
      type: err.type ? String(err.type) : undefined,
      code,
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
      const credential = typeof msg.credential === "string" ? msg.credential : "";
      const loaded = loadPlugin(platform, String(msg.code ?? ""), credential);
      reply({ ok: true, result: loaded });
      return;
    }
    if (msg.kind === "inspect") {
      reply({ ok: true, result: inspectPlugin(String(msg.code ?? "")) });
      return;
    }
    if (msg.kind === "unload") {
      const platform = String(msg.platform ?? "");
      const existing = plugins.get(platform);
      if (existing) {
        existing.dispose();
        plugins.delete(platform);
      }
      reply({ ok: true, result: true });
      return;
    }
    if (msg.kind === "credential") {
      // 仅更新该平台已加载实例自己的凭据单元（立即生效/清空）；不再维护全局凭据表
      const platform = String(msg.platform ?? "");
      const existing = plugins.get(platform);
      if (existing) existing.credCell.value = String(msg.cookie ?? "");
      reply({ ok: true, result: true });
      return;
    }
    if (msg.kind === "call") {
      const platform = String(msg.platform);
      const plugin = plugins.get(platform);
      if (!plugin) throw new Error(`插件未加载：${platform}`);
      const method = String(msg.method ?? "");
      let argsJson: string;
      try {
        argsJson = JSON.stringify(Array.isArray(msg.args) ? msg.args : []);
      } catch {
        throw new Error("插件调用参数无法序列化");
      }
      const script = `globalThis.__ftCall(${JSON.stringify(method)}, ${JSON.stringify(argsJson)})`;
      const raw = await vm.runInContext(script, plugin.context, { timeout: CALL_TIMEOUT_MS });
      if (raw === null || raw === undefined) {
        reply({ ok: true, result: null });
        return;
      }
      let parsed: unknown;
      try {
        parsed = typeof raw === "string" ? JSON.parse(raw) : null;
      } catch {
        throw new Error("插件返回值无法序列化（可能包含循环引用或非法值）");
      }
      reply({ ok: true, result: parsed });
      return;
    }
    reply({ ok: false, error: { message: `未知指令：${msg.kind}` } });
  } catch (e) {
    reply({ ok: false, error: serializeError(e) });
  }
});

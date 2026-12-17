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

interface ParentPortLike {
  on(ev: "message", cb: (e: { data: unknown }) => void): void;
  postMessage(msg: unknown): void;
}

const port = (process as unknown as { parentPort: ParentPortLike }).parentPort;
const plugins = new Map<string, AnyRecord>();

function makeConsole(platform: string) {
  const write = (level: string) => (...args: unknown[]) => {
    console.error(`[plugin:${platform}:${level}]`, ...args);
  };
  return { log: write("log"), info: write("info"), warn: write("warn"), error: write("error"), debug: () => undefined };
}

function loadPlugin(platform: string, code: string): string[] {
  const moduleObj: { exports: AnyRecord } = { exports: {} };
  const context = vm.createContext({
    module: moduleObj,
    exports: moduleObj.exports,
    require: (id: string) => {
      if (Object.prototype.hasOwnProperty.call(WHITELIST, id)) return WHITELIST[id];
      throw new Error(`[sandbox] require("${id}") 不在白名单内`);
    },
    console: makeConsole(platform),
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
  wrapper.call(moduleObj.exports, moduleObj, moduleObj.exports, context.require);
  const exported = moduleObj.exports as AnyRecord;
  plugins.set(platform, exported);
  return Object.keys(exported).filter((k) => typeof exported[k] === "function");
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
  method?: string;
  args?: unknown[];
}

port.on("message", async (event) => {
  const msg = event.data as HostRequest;
  if (!msg || typeof msg.id !== "number") return;
  const reply = (body: AnyRecord) => port.postMessage({ id: msg.id, ...body });
  try {
    if (msg.kind === "load") {
      const methods = loadPlugin(String(msg.platform), String(msg.code ?? ""));
      reply({ ok: true, result: methods });
      return;
    }
    if (msg.kind === "call") {
      const exported = plugins.get(String(msg.platform));
      if (!exported) throw new Error(`插件未加载：${msg.platform}`);
      const fn = exported[String(msg.method)];
      if (typeof fn !== "function") throw new Error(`插件 ${msg.platform} 没有方法 ${msg.method}`);
      const result = await (fn as (...a: unknown[]) => unknown).apply(exported, msg.args ?? []);
      reply({ ok: true, result: result === undefined ? null : JSON.parse(JSON.stringify(result)) });
      return;
    }
    reply({ ok: false, error: { message: `未知指令：${msg.kind}` } });
  } catch (e) {
    reply({ ok: false, error: serializeError(e) });
  }
});

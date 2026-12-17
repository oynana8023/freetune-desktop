import { utilityProcess, type UtilityProcess } from "electron";
import path from "node:path";
import { log } from "./logger";

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

interface HostMessage {
  id?: number;
  ok?: boolean;
  result?: unknown;
  error?: { message?: string; type?: string; code?: string };
}

interface PluginDef {
  code: string;
  credential: string;
}

export interface LoadedPlugin {
  methods: string[];
  searchTypes: string[];
}

export interface PluginInspect {
  platform: string;
  name: string;
  version: string;
  desc: string;
  abilities: string[];
  accountRoute?: string;
  methods: string[];
  searchTypes: string[];
}

/** 插件宿主：utilityProcess + vm 沙箱，协议为 { id, kind, ... } 请求 / { id, ok, result|error } 响应 */
export class PluginManager {
  private child: UtilityProcess | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private defs = new Map<string, PluginDef>();
  private reloading: Promise<void> | null = null;

  private ensureHost(): UtilityProcess {
    if (this.child) return this.child;
    const entry = path.join(__dirname, "plugin-host.js");
    const child = utilityProcess.fork(entry, [], { serviceName: "freetune-plugin-host" });
    child.on("message", (msg: HostMessage) => {
      if (typeof msg?.id !== "number") return;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) {
        p.resolve(msg.result);
      } else {
        const err = new Error(msg.error?.message || "插件调用失败") as Error & { type?: string; code?: string };
        if (msg.error?.type) err.type = msg.error.type;
        if (msg.error?.code) err.code = msg.error.code;
        p.reject(err);
      }
    });
    child.on("exit", (code) => {
      log("plugin-host", `退出 code=${code}，下次调用自动重启并恢复已加载插件`);
      this.child = null;
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error("插件宿主进程已退出"));
      }
      this.pending.clear();
    });
    this.child = child;
    log("plugin-host", "已启动");
    return child;
  }

  private rpc<T>(payload: Record<string, unknown>, timeoutMs = 30000): Promise<T> {
    const host = this.ensureHost();
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("插件调用超时"));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      host.postMessage({ id, ...payload });
    });
  }

  /** 宿主崩溃重启后把已加载的插件与凭据重新送进去 */
  private reloadDefs(): Promise<void> {
    if (!this.reloading) {
      this.reloading = (async () => {
        for (const [platform, def] of this.defs) {
          await this.rpc({ kind: "load", platform, code: def.code, credential: def.credential }, 60000);
        }
      })().finally(() => {
        this.reloading = null;
      });
    }
    return this.reloading;
  }

  async load(platform: string, code: string, credential = ""): Promise<LoadedPlugin> {
    const prev = this.defs.get(platform);
    this.defs.set(platform, { code, credential });
    try {
      return await this.rpc<LoadedPlugin>({ kind: "load", platform, code, credential }, 60000);
    } catch (e) {
      if (prev) this.defs.set(platform, prev);
      else this.defs.delete(platform);
      throw e;
    }
  }

  /** 在沙箱中执行插件顶层代码，只取元数据（不注册为已加载插件） */
  async inspect(code: string): Promise<PluginInspect> {
    return this.rpc<PluginInspect>({ kind: "inspect", code }, 20000);
  }

  async setCredential(platform: string, cookie: string): Promise<void> {
    const def = this.defs.get(platform);
    if (def) def.credential = cookie;
    if (this.child) await this.rpc({ kind: "credential", platform, cookie }, 10000);
  }

  async unload(platform: string): Promise<void> {
    this.defs.delete(platform);
    if (this.child) {
      await this.rpc({ kind: "unload", platform }, 10000).catch(() => undefined);
    }
  }

  async call<T>(platform: string, method: string, args: unknown[]): Promise<T> {
    if (!this.child && this.defs.size) {
      try {
        await this.reloadDefs();
      } catch (e) {
        log("plugin-host", `恢复插件失败：${(e as Error).message}`);
      }
    }
    return this.rpc<T>({ kind: "call", platform, method, args });
  }
}

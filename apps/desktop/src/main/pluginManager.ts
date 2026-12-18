import { app } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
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

interface HostProc {
  key: string;
  child: ChildProcess;
  seq: number;
  pending: Map<number, Pending>;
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

/** 插件方法调用：宿主侧 RPC 超时（略大于虚机内 15s 同步执行上限，且覆盖插件自身最长 15s 网络超时） */
const CALL_TIMEOUT_MS = 20000;
const INSPECT_HOST = "(inspect)";

/**
 * 插件宿主：每个平台独立一个子进程（ELECTRON_RUN_AS_NODE + Node 权限模型）+ vm 沙箱，
 * 协议为 { id, kind, ... } 请求 / { id, ok, result|error } 响应。
 *
 * 每个平台独享宿主进程：即使某个插件逃出 vm，也拿不到其他平台的凭据或 IPC 报文。
 * Electron 38.8.6 实测：utilityProcess.fork 不认 execArgv 的权限参数；改用 child_process.spawn
 * 让 Electron 以纯 Node 模式运行，`--permission --allow-fs-read=<应用目录>` 生效：即使插件逃出 vm，
 * 也无法读写用户数据目录（凭据）、写文件、拉起子进程或 worker。仅作为纵深防御，不宣称绝对隔离。
 */
export class PluginManager {
  private hosts = new Map<string, HostProc>();
  private defs = new Map<string, PluginDef>();
  private reloading = new Map<string, Promise<void>>();

  private rejectPending(host: HostProc, message: string): void {
    for (const [, p] of host.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(message));
    }
    host.pending.clear();
  }

  /** 超时/异常时真正终止宿主进程，下次调用自动重建并恢复该平台插件 */
  private killHost(host: HostProc, reason: string): void {
    if (this.hosts.get(host.key) !== host) return;
    this.hosts.delete(host.key);
    log("plugin-host", `终止宿主 [${host.key}]：${reason}`);
    this.rejectPending(host, "插件宿主已重置，请重试");
    try {
      host.child.kill();
    } catch {
      // 进程可能已经退出
    }
  }

  private hostArgs(entry: string): string[] {
    const allowed = new Set<string>();
    const add = (p: string) => allowed.add(path.resolve(p).replace(/\\/g, "/"));
    add(__dirname);
    try {
      const appPath = app.getAppPath();
      add(appPath);
      // 打包态 appPath 是 resources/app.asar；Node 权限模型下 CJS 解析 asar 内 node_modules 需要放行其父目录
      if (appPath.toLowerCase().endsWith(".asar")) add(path.dirname(appPath));
      // 开发态依赖在 monorepo 根 node_modules，向上收集可见的 node_modules 供 require 读取
      let dir = path.dirname(appPath);
      for (let i = 0; i < 6; i += 1) {
        const nm = path.join(dir, "node_modules");
        if (fs.existsSync(nm)) add(nm);
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    } catch {
      add(path.dirname(entry));
    }
    return ["--permission", ...Array.from(allowed, (p) => `--allow-fs-read=${p}`), entry];
  }

  private ensureHost(key: string): HostProc {
    const existing = this.hosts.get(key);
    if (existing) return existing;
    const entry = path.join(__dirname, "plugin-host.js");
    const child = spawn(process.execPath, this.hostArgs(entry), {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      windowsHide: true,
    });
    const host: HostProc = { key, child, seq: 0, pending: new Map() };
    child.on("message", (msg: HostMessage) => {
      if (typeof msg?.id !== "number") return;
      const p = host.pending.get(msg.id);
      if (!p) return;
      host.pending.delete(msg.id);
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
    child.on("error", (e) => {
      log("plugin-host", `[${key}] 启动失败：${e.message}`);
      if (this.hosts.get(key) === host) {
        this.hosts.delete(key);
        this.rejectPending(host, "插件宿主启动失败");
      }
    });
    child.on("exit", (code) => {
      if (this.hosts.get(key) !== host) {
        log("plugin-host", `旧宿主 [${key}] 已退出 code=${code}`);
        return;
      }
      log("plugin-host", `[${key}] 退出 code=${code}，下次调用自动重启并恢复已加载插件`);
      this.hosts.delete(key);
      this.rejectPending(host, "插件宿主进程已退出");
    });
    this.hosts.set(key, host);
    log("plugin-host", `已启动 [${key}]`);
    return host;
  }

  private rpc<T>(
    host: HostProc,
    payload: Record<string, unknown>,
    timeoutMs = 30000,
    opts?: { killOnTimeout?: boolean; timeoutMessage?: string },
  ): Promise<T> {
    const id = ++host.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!host.pending.has(id)) return;
        host.pending.delete(id);
        if (opts?.killOnTimeout) {
          this.killHost(host, `请求 kind=${String(payload.kind)} 超时 ${timeoutMs}ms`);
          reject(new Error(opts.timeoutMessage ?? "插件调用超时，已终止插件宿主并重置，请重试"));
          return;
        }
        reject(new Error(opts?.timeoutMessage ?? "插件调用超时"));
      }, timeoutMs);
      host.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      if (!host.child.connected) {
        clearTimeout(timer);
        host.pending.delete(id);
        reject(new Error("插件宿主通道已关闭"));
        return;
      }
      host.child.send({ id, ...payload });
    });
  }

  /** 宿主崩溃重启后把该平台的插件与凭据重新送进去（每个平台独立进程，互不可见） */
  private reloadOne(platform: string): Promise<void> {
    const running = this.reloading.get(platform);
    if (running) return running;
    const task = (async () => {
      const def = this.defs.get(platform);
      if (!def) return;
      const host = this.ensureHost(platform);
      try {
        await this.rpc(host, { kind: "load", platform, code: def.code, credential: def.credential }, 60000);
      } catch (e) {
        this.killHost(host, `恢复插件失败：${(e as Error).message}`);
        throw e;
      }
    })().finally(() => {
      this.reloading.delete(platform);
    });
    this.reloading.set(platform, task);
    return task;
  }

  async load(platform: string, code: string, credential = ""): Promise<LoadedPlugin> {
    const prev = this.defs.get(platform);
    this.defs.set(platform, { code, credential });
    try {
      return await this.rpc<LoadedPlugin>(this.ensureHost(platform), { kind: "load", platform, code, credential }, 60000);
    } catch (e) {
      if (prev) this.defs.set(platform, prev);
      else this.defs.delete(platform);
      throw e;
    }
  }

  /** 在沙箱中执行插件顶层代码，只取元数据（不注册为已加载插件；独立宿主进程不持有任何凭据） */
  async inspect(code: string): Promise<PluginInspect> {
    return this.rpc<PluginInspect>(this.ensureHost(INSPECT_HOST), { kind: "inspect", code }, 20000);
  }

  async setCredential(platform: string, cookie: string): Promise<void> {
    const def = this.defs.get(platform);
    if (def) def.credential = cookie;
    const host = this.hosts.get(platform);
    if (host) await this.rpc(host, { kind: "credential", platform, cookie }, 10000);
  }

  async unload(platform: string): Promise<void> {
    this.defs.delete(platform);
    const host = this.hosts.get(platform);
    if (host) {
      await this.rpc(host, { kind: "unload", platform }, 10000).catch(() => undefined);
      this.killHost(host, "插件已卸载");
    }
  }

  async call<T>(platform: string, method: string, args: unknown[]): Promise<T> {
    if (!this.hosts.has(platform) && this.defs.has(platform)) {
      try {
        await this.reloadOne(platform);
      } catch (e) {
        log("plugin-host", `[${platform}] 恢复插件失败：${(e as Error).message}`);
      }
    }
    // 凭据只在 load / credential 时下发到该平台专属宿主进程，调用报文不携带 cookie
    const payload: Record<string, unknown> = {
      kind: "call",
      platform,
      method,
      args,
    };
    return this.rpc<T>(this.ensureHost(platform), payload, CALL_TIMEOUT_MS, {
      killOnTimeout: true,
      timeoutMessage: "插件调用超时，已终止插件宿主并重置，请重试",
    });
  }
}

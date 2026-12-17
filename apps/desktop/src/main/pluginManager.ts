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

/** 插件宿主：utilityProcess + vm 沙箱，协议为 { id, kind, ... } 请求 / { id, ok, result|error } 响应 */
export class PluginManager {
  private child: UtilityProcess | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();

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
      log("plugin-host", `退出 code=${code}，下次调用自动重启`);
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

  load(platform: string, code: string): Promise<string[]> {
    return this.rpc<string[]>({ kind: "load", platform, code }, 60000);
  }

  call<T>(platform: string, method: string, args: unknown[]): Promise<T> {
    return this.rpc<T>({ kind: "call", platform, method, args });
  }
}

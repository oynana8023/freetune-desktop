import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";

/* 远端媒体/封面 URL 的 SSRF 防护：仅允许公网 http/https 目标；解析域名的全部地址，
 * 任一位于私网 / 回环 / 链路本地 / 未指定 / 组播 / CGNAT / 保留段即拒绝。
 * 解析得到的地址会钉入实际连接（自定义 lookup），杜绝校验后二次解析的 DNS rebinding。 */

export class RemoteAccessError extends Error {
  readonly status: number;
  readonly publicMessage: string;

  constructor(status: number, publicMessage: string) {
    super(publicMessage);
    this.name = "RemoteAccessError";
    this.status = status;
    this.publicMessage = publicMessage;
  }
}

function parseIPv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

export function isPublicIPv4(octets: number[]): boolean {
  const [a, b, c] = octets;
  if (a === 0) return false; // 0.0.0.0/8 未指定
  if (a === 10) return false; // 10.0.0.0/8 私网
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
  if (a === 127) return false; // 127.0.0.0/8 回环
  if (a === 169 && b === 254) return false; // 169.254.0.0/16 链路本地 / 云元数据
  if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12 私网
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24 IETF 保留
  if (a === 192 && b === 0 && c === 2) return false; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return false; // 192.168.0.0/16 私网
  if (a === 198 && (b === 18 || b === 19)) return false; // 198.18.0.0/15 基准测试
  if (a === 198 && b === 51 && c === 100) return false; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return false; // 224.0.0.0/4 组播 + 240.0.0.0/4 保留（含广播）
  return true;
}

function parseIPv6Groups(addr: string): number[] | null {
  let s = addr.toLowerCase();
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  if (!s.includes(":")) return null;
  if (s.includes(".")) {
    const idx = s.lastIndexOf(":");
    if (idx < 0) return null;
    const v4 = parseIPv4(s.slice(idx + 1));
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    s = `${s.slice(0, idx + 1)}${hi}:${lo}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1) {
    if (head.length !== 8) return null;
  } else if (head.length + tail.length >= 8) {
    return null;
  }
  const parseGroups = (arr: string[]): number[] | null => {
    const out: number[] = [];
    for (const g of arr) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const h = parseGroups(head);
  const t = parseGroups(tail);
  if (!h || !t) return null;
  const fill = halves.length === 2 ? 8 - h.length - t.length : 0;
  if (fill < 0) return null;
  return [...h, ...new Array<number>(fill).fill(0), ...t];
}

function embeddedIPv4(groups: number[], offset: number): number[] {
  return [groups[offset] >> 8, groups[offset] & 0xff, groups[offset + 1] >> 8, groups[offset + 1] & 0xff];
}

export function isPublicIPv6Groups(groups: number[]): boolean {
  const headZero = (n: number) => groups.slice(0, n).every((g) => g === 0);
  // ::（未指定）与 ::1（环回）
  if (headZero(7) && (groups[7] === 0 || groups[7] === 1)) return false;
  // IPv4-mapped ::ffff:a.b.c.d / IPv4-compatible ::a.b.c.d 解出 IPv4 判断
  if (headZero(5) && (groups[5] === 0xffff || groups[5] === 0)) return isPublicIPv4(embeddedIPv4(groups, 6));
  // NAT64 64:ff9b::/96
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
    return isPublicIPv4(embeddedIPv4(groups, 6));
  }
  if ((groups[0] & 0xfe00) === 0xfc00) return false; // fc00::/7 唯一本地
  if ((groups[0] & 0xffc0) === 0xfe80) return false; // fe80::/10 链路本地
  if ((groups[0] & 0xffc0) === 0xfec0) return false; // fec0::/10 站点本地（已废弃）
  if ((groups[0] & 0xff00) === 0xff00) return false; // ff00::/8 组播
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return false; // 2001:db8::/32 文档
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return false; // 100::/64 丢弃
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.+$/, "");
  if (!h) return true;
  if (h === "localhost" || h === "localhost.localdomain" || h.endsWith(".localhost")) return true;
  if (h.endsWith(".local") || h.endsWith(".localdomain") || h.endsWith(".internal")) return true;
  return false;
}

interface PinnedTarget {
  url: URL;
  /** 域名目标钉住的首个已校验地址；字面量 IP 无需 lookup */
  pinned?: { address: string; family: 4 | 6 };
}

async function resolvePublicTarget(rawUrl: string): Promise<PinnedTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new RemoteAccessError(400, "bad url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new RemoteAccessError(400, "bad url");
  if (!url.hostname) throw new RemoteAccessError(400, "bad url");
  if (url.username || url.password) throw new RemoteAccessError(400, "bad url");
  if (url.port && (!/^\d+$/.test(url.port) || Number(url.port) <= 0 || Number(url.port) > 65535)) {
    throw new RemoteAccessError(400, "bad url");
  }
  const host = url.hostname.toLowerCase();
  if (isBlockedHostname(host)) throw new RemoteAccessError(403, "forbidden");
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  const literalFamily = net.isIP(bare);
  if (literalFamily === 4) {
    const octets = parseIPv4(bare);
    if (!octets || !isPublicIPv4(octets)) throw new RemoteAccessError(403, "forbidden");
    return { url };
  }
  if (literalFamily === 6 || bare.includes(":")) {
    const groups = parseIPv6Groups(bare);
    if (!groups || !isPublicIPv6Groups(groups)) throw new RemoteAccessError(403, "forbidden");
    return { url };
  }
  let addrs: { address: string; family?: number }[];
  try {
    addrs = await dns.promises.lookup(bare, { all: true, verbatim: true });
  } catch {
    throw new RemoteAccessError(400, "bad url");
  }
  if (!addrs.length) throw new RemoteAccessError(400, "bad url");
  for (const { address } of addrs) {
    const family = net.isIP(address);
    if (family === 4) {
      const octets = parseIPv4(address);
      if (!octets || !isPublicIPv4(octets)) throw new RemoteAccessError(403, "forbidden");
    } else if (family === 6) {
      const groups = parseIPv6Groups(address);
      if (!groups || !isPublicIPv6Groups(groups)) throw new RemoteAccessError(403, "forbidden");
    } else {
      throw new RemoteAccessError(403, "forbidden");
    }
  }
  const first = addrs[0];
  const fam = net.isIP(first.address);
  return { url, pinned: { address: first.address, family: fam === 6 ? 6 : 4 } };
}

/** 校验远端 URL 为公网可访问目标；不合法抛 RemoteAccessError（status/文案可直接回给渲染层） */
export async function assertPublicRemote(rawUrl: string): Promise<URL> {
  const target = await resolvePublicTarget(rawUrl);
  return target.url;
}

export const MAX_REMOTE_REDIRECTS = 4;
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** 手动逐跳跟随重定向：每一跳都重新校验并把已校验 IP 钉入连接；总超时预算覆盖全部跳数 */
export async function fetchPublicRemote(
  rawUrl: string,
  opts: { headers?: Record<string, string>; timeoutMs: number }
): Promise<Response> {
  let current = await resolvePublicTarget(rawUrl);
  const deadline = Date.now() + opts.timeoutMs;
  for (let hop = 0; ; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new RemoteAccessError(502, "upstream unreachable");
    const target = current;
    const client = target.url.protocol === "https:" ? https : http;
    let raw: http.IncomingMessage;
    try {
      raw = await new Promise<http.IncomingMessage>((resolve, reject) => {
        const req = client.request(
          target.url,
          {
            method: "GET",
            headers: opts.headers,
            signal: AbortSignal.timeout(Math.max(1, remaining)),
            ...(target.pinned
              ? {
                  lookup: (
                    _hostname: string,
                    options: { all?: boolean },
                    cb: (
                      err: NodeJS.ErrnoException | null,
                      address: string | { address: string; family: number }[],
                      family?: number
                    ) => void
                  ) => {
                    const pinned = target.pinned!;
                    // autoSelectFamily 默认开启时 Node 以 { all: true } 调用 lookup，要求返回地址数组
                    if (options?.all) cb(null, [{ address: pinned.address, family: pinned.family }]);
                    else cb(null, pinned.address, pinned.family);
                  },
                }
              : {}),
          },
          (res) => resolve(res)
        );
        req.on("error", reject);
        req.end();
      });
    } catch {
      throw new RemoteAccessError(502, "upstream unreachable");
    }
    const status = raw.statusCode ?? 502;
    if (REDIRECT_STATUS.has(status)) {
      const loc = raw.headers.location;
      raw.resume();
      if (!loc) throw new RemoteAccessError(502, "upstream unreachable");
      if (hop >= MAX_REMOTE_REDIRECTS) throw new RemoteAccessError(400, "bad url");
      let next: string;
      try {
        next = new URL(loc, target.url).toString();
      } catch {
        throw new RemoteAccessError(400, "bad url");
      }
      current = await resolvePublicTarget(next);
      continue;
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(raw.headers)) {
      if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
      else if (value !== undefined) headers.set(key, value);
    }
    if (status === 204 || status === 205 || status === 304) {
      raw.resume();
      return new Response(null, { status, statusText: raw.statusMessage ?? "", headers });
    }
    const body = Readable.toWeb(raw) as unknown as ConstructorParameters<typeof Response>[0];
    return new Response(body, { status, statusText: raw.statusMessage ?? "", headers });
  }
}

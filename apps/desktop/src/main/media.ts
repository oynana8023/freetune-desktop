import { app, protocol } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { log } from "./logger";
import { getLibrary, getLocalCoverDir, LOCAL_AUDIO_EXTS } from "./library";
import { assertPublicRemote, fetchPublicRemote, RemoteAccessError } from "./remoteGuard";

type ResponseBody = ConstructorParameters<typeof Response>[0];

/* ft-media：本地音频（Range）与在线音频的透传缓存；ft-cover：封面缓存 */

const AUDIO_CAP = 512 * 1024 * 1024;
const COVER_CAP = 128 * 1024 * 1024;
const MAX_COVER_BYTES = 8 * 1024 * 1024;

const AUDIO_MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".webm": "audio/webm",
  ".bin": "application/octet-stream",
};

const COVER_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".img": "application/octet-stream",
};

export function registerMediaSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: "ft-media",
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true },
    },
    {
      scheme: "ft-cover",
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true },
    },
  ]);
}

function audioDir(): string {
  return path.join(app.getPath("userData"), "cache", "audio");
}

function coverDir(): string {
  return path.join(app.getPath("userData"), "cache", "covers");
}

function sha1(text: string): string {
  return crypto.createHash("sha1").update(text, "utf8").digest("hex");
}

function safeExt(url: string): string {
  try {
    const m = /\.([a-z0-9]{2,5})$/i.exec(new URL(url).pathname);
    return m ? `.${m[1].toLowerCase()}` : "";
  } catch {
    return "";
  }
}

function readMeta(file: string): { contentType?: string } | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as { contentType?: string };
  } catch {
    return null;
  }
}

function parseRange(header: string | null, total: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  let start: number;
  let end: number;
  if (m[1] === "" && m[2] !== "") {
    start = Math.max(0, total - Number(m[2]));
    end = total - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? total - 1 : Math.min(Number(m[2]), total - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) return "invalid";
  return { start, end };
}

function serveFile(file: string, contentType: string, rangeHeader: string | null): Response {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return new Response("not found", { status: 404 });
  }
  const total = stat.size;
  const range = parseRange(rangeHeader, total);
  const headers: Record<string, string> = { "Content-Type": contentType, "Accept-Ranges": "bytes" };
  if (range === "invalid") {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
  }
  if (range) {
    const stream = fs.createReadStream(file, { start: range.start, end: range.end });
    return new Response(Readable.toWeb(stream) as unknown as ResponseBody, {
      status: 206,
      headers: {
        ...headers,
        "Content-Length": String(range.end - range.start + 1),
        "Content-Range": `bytes ${range.start}-${range.end}/${total}`,
      },
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)) as unknown as ResponseBody, {
    status: 200,
    headers: { ...headers, "Content-Length": String(total) },
  });
}

function pruneDir(dir: string, cap: number): void {
  try {
    const names = fs.readdirSync(dir).filter((n) => !n.endsWith(".part") && !n.endsWith(".json"));
    const entries = names
      .map((n) => {
        try {
          const s = fs.statSync(path.join(dir, n));
          return { n, size: s.size, mtime: s.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter((e): e is { n: string; size: number; mtime: number } => Boolean(e))
      .sort((a, b) => a.mtime - b.mtime);
    let total = entries.reduce((sum, e) => sum + e.size, 0);
    for (const e of entries) {
      if (total <= cap) break;
      const full = path.join(dir, e.n);
      const base = e.n.replace(/\.[^.]+$/, "");
      fs.rmSync(full, { force: true });
      fs.rmSync(path.join(dir, `${base}.json`), { force: true });
      total -= e.size;
    }
  } catch {
    // 清理失败不影响读取
  }
}

function handleLocal(req: Request): Response {
  const url = new URL(req.url);
  const p = url.searchParams.get("p") ?? "";
  if (!p || !path.isAbsolute(p)) return new Response("bad path", { status: 400 });
  const ext = path.extname(p).toLowerCase();
  if (!LOCAL_AUDIO_EXTS.includes(ext)) return new Response("unsupported", { status: 415 });
  if (!getLibrary().localTracks.some((t) => t.id === p)) return new Response("not in library", { status: 403 });
  return serveFile(p, AUDIO_MIME[ext] || "application/octet-stream", req.headers.get("range"));
}

function remoteErrorResponse(e: unknown): Response {
  if (e instanceof RemoteAccessError) return new Response(e.publicMessage, { status: e.status });
  return new Response("upstream unreachable", { status: 502 });
}

async function handleAudio(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const remote = url.searchParams.get("u") ?? "";
  if (!/^https?:\/\//i.test(remote)) return new Response("bad url", { status: 400 });
  const dir = audioDir();
  const ext = safeExt(remote) || ".bin";
  const key = sha1(remote);
  const file = path.join(dir, key + ext);
  const metaFile = path.join(dir, key + ".json");
  const rangeHeader = req.headers.get("range");

  if (fs.existsSync(file)) {
    const ct = readMeta(metaFile)?.contentType || AUDIO_MIME[ext] || "application/octet-stream";
    return serveFile(file, ct, rangeHeader);
  }
  try {
    await assertPublicRemote(remote);
  } catch (e) {
    return remoteErrorResponse(e);
  }

  const headers: Record<string, string> = {};
  if (rangeHeader) headers.Range = rangeHeader;
  let res: Response;
  try {
    res = await fetchPublicRemote(remote, { headers, timeoutMs: 30000 });
  } catch (e) {
    return remoteErrorResponse(e);
  }
  if (res.status === 416) {
    return new Response(null, { status: 416, headers: { "Content-Range": res.headers.get("content-range") ?? "bytes */*" } });
  }
  if (!res.ok) {
    return new Response(await res.arrayBuffer().catch(() => new ArrayBuffer(0)), { status: 502 });
  }
  const ct = res.headers.get("content-type") || AUDIO_MIME[ext] || "application/octet-stream";
  if (res.status === 206 || rangeHeader) {
    const h: Record<string, string> = { "Content-Type": ct, "Accept-Ranges": "bytes" };
    const cr = res.headers.get("content-range");
    if (cr) h["Content-Range"] = cr;
    const cl = res.headers.get("content-length");
    if (cl) h["Content-Length"] = cl;
    return new Response(res.body as unknown as ResponseBody, { status: res.status, headers: h });
  }
  if (!res.body) {
    const buf = await res.arrayBuffer();
    return new Response(buf, { status: 200, headers: { "Content-Type": ct, "Content-Length": String(buf.byteLength) } });
  }

  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.part`;
  let fd: fs.promises.FileHandle | null = null;
  try {
    fd = await fs.promises.open(tmp, "w");
  } catch {
    fd = null;
  }
  const total = res.headers.get("content-length");
  const reader = res.body.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          if (fd) {
            const h = fd;
            fd = null;
            await h.close().catch(() => undefined);
          }
          try {
            fs.renameSync(tmp, file);
            fs.writeFileSync(metaFile, JSON.stringify({ contentType: ct, size: total ? Number(total) : -1 }), "utf8");
            pruneDir(dir, AUDIO_CAP);
          } catch {
            // 落盘失败只影响下次缓存命中
          }
          controller.close();
          return;
        }
        if (value) {
          if (fd) await fd.write(value).catch(() => undefined);
          controller.enqueue(value);
        }
      } catch (e) {
        if (fd) {
          const h = fd;
          fd = null;
          await h.close().catch(() => undefined);
        }
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          // 忽略
        }
        controller.error(e);
      }
    },
    cancel(reason) {
      void reader.cancel(reason).catch(() => undefined);
      if (fd) {
        const h = fd;
        fd = null;
        void h.close().catch(() => undefined);
      }
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // 忽略
      }
    },
  });
  const h: Record<string, string> = { "Content-Type": ct, "Accept-Ranges": "bytes" };
  if (total) h["Content-Length"] = total;
  return new Response(stream as unknown as ResponseBody, { status: 200, headers: h });
}

type CoverResult = { ok: true } | { ok: false; error?: RemoteAccessError };

const inflightCover = new Map<string, Promise<CoverResult>>();

async function downloadCover(remote: string, file: string, metaFile: string, dir: string, ctGuess: string): Promise<CoverResult> {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const res = await fetchPublicRemote(remote, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
      timeoutMs: 15000,
    });
    if (!res.ok) return { ok: false };
    const ct = res.headers.get("content-type") || ctGuess;
    if (!/^image\//i.test(ct)) {
      try {
        await res.body?.cancel();
      } catch {
        // 忽略释放失败
      }
      return { ok: false };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_COVER_BYTES) return { ok: false };
    const tmp = `${file}.${process.pid}.${Date.now()}.part`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, file);
    fs.writeFileSync(metaFile, JSON.stringify({ contentType: ct }), "utf8");
    pruneDir(dir, COVER_CAP);
    return { ok: true };
  } catch (e) {
    if (e instanceof RemoteAccessError) return { ok: false, error: e };
    return { ok: false };
  }
}

function handleLocalCover(req: Request): Response {
  const url = new URL(req.url);
  const p = url.searchParams.get("p") ?? "";
  if (!p || !path.isAbsolute(p)) return new Response("bad path", { status: 400 });
  const resolved = path.resolve(p);
  const dir = path.resolve(getLocalCoverDir());
  const rel = path.relative(dir, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return new Response("forbidden", { status: 403 });
  const ct = COVER_MIME[path.extname(resolved).toLowerCase()];
  if (!ct) return new Response("unsupported", { status: 415 });
  return serveFile(resolved, ct, req.headers.get("range"));
}

async function handleCover(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (url.host === "local") return handleLocalCover(req);
  const remote = url.searchParams.get("u") ?? "";
  if (!/^https?:\/\//i.test(remote)) return new Response("bad url", { status: 400 });
  const dir = coverDir();
  const ext = safeExt(remote) || ".img";
  const key = sha1(remote);
  const file = path.join(dir, key + ext);
  const metaFile = path.join(dir, key + ".json");
  if (fs.existsSync(file)) {
    const ct = readMeta(metaFile)?.contentType || COVER_MIME[ext] || "application/octet-stream";
    return serveFile(file, ct, null);
  }
  try {
    await assertPublicRemote(remote);
  } catch (e) {
    return remoteErrorResponse(e);
  }
  let pending = inflightCover.get(key);
  if (!pending) {
    pending = downloadCover(remote, file, metaFile, dir, COVER_MIME[ext] || "application/octet-stream");
    inflightCover.set(key, pending);
    void pending.finally(() => inflightCover.delete(key));
  }
  const result = await pending;
  if (!result.ok) {
    if (result.error) return remoteErrorResponse(result.error);
    return new Response("cover unavailable", { status: 502 });
  }
  const ct = readMeta(metaFile)?.contentType || COVER_MIME[ext] || "application/octet-stream";
  return serveFile(file, ct, null);
}

export function setupMediaProtocols(): void {
  protocol.handle("ft-media", async (req) => {
    const host = new URL(req.url).host;
    if (host === "local") return handleLocal(req);
    if (host === "audio") return handleAudio(req);
    return new Response("not found", { status: 404 });
  });
  protocol.handle("ft-cover", async (req) => handleCover(req));
  log("media", "本地媒体与缓存协议已注册");
}

export function localMediaUrl(filePath: string): string {
  return `ft-media://local?p=${encodeURIComponent(filePath)}`;
}

export function getCacheStats(): { audioMB: number; coversMB: number } {
  const sizeOf = (dir: string): number => {
    try {
      return fs
        .readdirSync(dir)
        .filter((n) => !n.endsWith(".json") && !n.endsWith(".part"))
        .reduce((sum, n) => {
          try {
            return sum + fs.statSync(path.join(dir, n)).size;
          } catch {
            return sum;
          }
        }, 0);
    } catch {
      return 0;
    }
  };
  const mb = (n: number): number => Math.round((n / (1024 * 1024)) * 10) / 10;
  return { audioMB: mb(sizeOf(audioDir())), coversMB: mb(sizeOf(coverDir())) };
}

/** 清空音频与封面缓存文件；正在占用/写入失败的文件跳过，返回清理后的统计 */
export function clearCache(): { audioMB: number; coversMB: number } {
  for (const dir of [audioDir(), coverDir()]) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      try {
        fs.rmSync(path.join(dir, name), { recursive: true, force: true });
      } catch {
        // 文件被占用时保留，下次再清理
      }
    }
  }
  log("media", "已清理媒体缓存");
  return getCacheStats();
}

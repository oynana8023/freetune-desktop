import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { redactSecrets, redactValue } from "../shared/redact";

/* 结构化 JSONL 日志：单文件超过 2MB 轮转，保留最近 3 份历史 */

const MAX_BYTES = 2 * 1024 * 1024;
const KEEP = 3;
let stream: fs.WriteStream | null = null;
let bytes = 0;

function logDir(): string {
  return path.join(app.getPath("userData"), "logs");
}

function logFile(): string {
  return path.join(logDir(), "main.jsonl");
}

function open(): void {
  try {
    fs.mkdirSync(logDir(), { recursive: true });
    // createWriteStream 是异步打开文件；先同步建好文件，否则全新环境下紧随其后的 statSync 会抛 ENOENT
    if (!fs.existsSync(logFile())) fs.writeFileSync(logFile(), "");
    stream = fs.createWriteStream(logFile(), { flags: "a" });
    bytes = fs.statSync(logFile()).size;
  } catch {
    stream = null;
    bytes = 0;
  }
}

function rotate(): void {
  try {
    if (stream) {
      stream.end();
      stream = null;
    }
  } catch {
    // 忽略关闭失败
  }
  const file = logFile();
  for (let i = KEEP; i >= 1; i -= 1) {
    const from = i === 1 ? file : `${file}.${i - 1}`;
    const to = `${file}.${i}`;
    try {
      if (!fs.existsSync(from)) continue;
      if (i === KEEP) fs.rmSync(to, { force: true });
      fs.renameSync(from, to);
    } catch {
      // 单个历史文件轮转失败不影响继续写
    }
  }
  bytes = 0;
  open();
}

export function initLogger(): void {
  open();
  try {
    if (fs.statSync(logFile()).size > MAX_BYTES) rotate();
  } catch {
    // 文件不存在则从零开始
  }
  // 启动时清理超出保留份数的历史日志（例如手动复制的文件）
  try {
    const dir = logDir();
    const olds = fs
      .readdirSync(dir)
      .filter((n) => /^main\.jsonl\.\d+$/.test(n))
      .sort((a, b) => Number(a.split(".").pop()) - Number(b.split(".").pop()));
    while (olds.length > KEEP) {
      const n = olds.shift();
      if (n) fs.rmSync(path.join(dir, n), { force: true });
    }
  } catch {
    // 忽略清理失败
  }
}

export function log(scope: string, msg: string, extra?: unknown): void {
  // 写入前统一脱敏：凭据/令牌（cookie、token、MUSIC_U、Authorization、uin=…）不落盘明文
  const safeMsg = redactSecrets(String(msg));
  const safeExtra = extra === undefined ? undefined : redactValue(extra);
  const raw = JSON.stringify({ t: new Date().toISOString(), scope, msg: safeMsg, ...(safeExtra === undefined ? {} : { extra: safeExtra }) });
  const line = redactSecrets(raw);
  const text = `${line}\n`;
  stream?.write(text);
  console.log(`[${scope}] ${safeMsg}`);
  bytes += Buffer.byteLength(text, "utf8");
  if (bytes > MAX_BYTES) rotate();
}

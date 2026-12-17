import { app } from "electron";
import fs from "node:fs";
import path from "node:path";

let stream: fs.WriteStream | null = null;

export function initLogger(): void {
  try {
    const dir = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(dir, { recursive: true });
    stream = fs.createWriteStream(path.join(dir, "main.jsonl"), { flags: "a" });
  } catch {
    stream = null;
  }
}

export function log(scope: string, msg: string, extra?: unknown): void {
  const line = JSON.stringify({ t: new Date().toISOString(), scope, msg, ...(extra === undefined ? {} : { extra }) });
  stream?.write(`${line}\n`);
  console.log(`[${scope}] ${msg}`);
}

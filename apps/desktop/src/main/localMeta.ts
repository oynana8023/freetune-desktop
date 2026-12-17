import fs from "node:fs";
import path from "node:path";

/* 本地音频元数据：纯 JS 解析常见容器的标题/歌手/专辑/时长/内嵌封面（MP3 ID3v2、FLAC、WAV、M4A 基础） */

export interface AudioMeta {
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  cover?: { data: Buffer; mime: string };
}

const MAX_COVER = 6 * 1024 * 1024;

function decodeText(buf: Buffer, encoding: number): string {
  let text = "";
  try {
    if (encoding === 0) text = buf.toString("latin1");
    else if (encoding === 3) text = buf.toString("utf8");
    else if (encoding === 2) {
      const swapped = Buffer.from(buf);
      for (let i = 0; i + 1 < swapped.length; i += 2) {
        const t = swapped[i];
        swapped[i] = swapped[i + 1];
        swapped[i + 1] = t;
      }
      text = swapped.toString("utf16le");
    } else {
      if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
        const swapped = Buffer.from(buf.subarray(2));
        for (let i = 0; i + 1 < swapped.length; i += 2) {
          const t = swapped[i];
          swapped[i] = swapped[i + 1];
          swapped[i + 1] = t;
        }
        text = swapped.toString("utf16le");
      } else {
        text = buf.subarray(buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe ? 2 : 0).toString("utf16le");
      }
    }
  } catch {
    text = "";
  }
  return text.split("\u0000").join("").trim();
}

function syncsafe(buf: Buffer, offset: number): number {
  return ((buf[offset] & 0x7f) << 21) | ((buf[offset + 1] & 0x7f) << 14) | ((buf[offset + 2] & 0x7f) << 7) | (buf[offset + 3] & 0x7f);
}

function parseId3(buf: Buffer): AudioMeta | null {
  if (buf.length < 10 || buf.toString("ascii", 0, 3) !== "ID3") return null;
  const major = buf[3];
  const flags = buf[5];
  const size = syncsafe(buf, 6);
  const end = Math.min(buf.length, 10 + size);
  let pos = 10;
  if (flags & 0x40) {
    if (pos + 4 > end) return {};
    const extSize = major === 4 ? syncsafe(buf, pos) : buf.readUInt32BE(pos);
    pos += major === 4 ? extSize : 4 + extSize;
  }
  const meta: AudioMeta = {};
  while (pos < end) {
    if (major === 2) {
      if (pos + 6 > end || buf[pos] === 0) break;
      const id = buf.toString("ascii", pos, pos + 3);
      const frameSize = (buf[pos + 3] << 16) | (buf[pos + 4] << 8) | buf[pos + 5];
      const dataStart = pos + 6;
      if (frameSize <= 0 || dataStart + frameSize > end) break;
      handleId3Frame(meta, id, buf.subarray(dataStart, dataStart + frameSize));
      pos = dataStart + frameSize;
      continue;
    }
    if (pos + 10 > end || buf[pos] === 0) break;
    const id = buf.toString("ascii", pos, pos + 4);
    const frameSize = major === 4 ? syncsafe(buf, pos + 4) : buf.readUInt32BE(pos + 4);
    const dataStart = pos + 10;
    if (frameSize <= 0 || dataStart + frameSize > end) break;
    handleId3Frame(meta, id, buf.subarray(dataStart, dataStart + frameSize));
    pos = dataStart + frameSize;
  }
  return meta;
}

function handleId3Frame(meta: AudioMeta, id: string, data: Buffer): void {
  if (!data.length) return;
  const enc = data[0];
  if (id === "TIT2" || id === "TT2") meta.title = decodeText(data.subarray(1), enc);
  else if (id === "TPE1" || id === "TP1") meta.artist = decodeText(data.subarray(1), enc);
  else if (id === "TALB" || id === "TAL") meta.album = decodeText(data.subarray(1), enc);
  else if (id === "APIC" || id === "PIC") {
    let p = 1;
    if (id === "PIC") {
      if (p + 3 > data.length) return;
      const fmt = data.toString("ascii", p, p + 3).toUpperCase();
      p += 3;
      const start = p;
      while (p < data.length && data[p] !== 0) p += 1;
      p += 1;
      p += 1;
      const raw = data.subarray(p);
      if (raw.length > 0 && raw.length <= MAX_COVER) {
        meta.cover = { data: Buffer.from(raw), mime: fmt === "PNG" ? "image/png" : "image/jpeg" };
      }
      void start;
      return;
    }
    let mimeEnd = p;
    while (mimeEnd < data.length && data[mimeEnd] !== 0) mimeEnd += 1;
    const mime = data.toString("latin1", p, mimeEnd);
    p = mimeEnd + 1;
    p += 1; // picture type
    if (enc === 1 || enc === 2) {
      while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2;
      p += 2;
    } else {
      while (p < data.length && data[p] !== 0) p += 1;
      p += 1;
    }
    const raw = data.subarray(p);
    if (raw.length > 0 && raw.length <= MAX_COVER && /^image\//i.test(mime)) {
      meta.cover = { data: Buffer.from(raw), mime };
    }
  }
}

function parseWav(buf: Buffer): AudioMeta | null {
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  const meta: AudioMeta = {};
  let pos = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === "fmt " && pos + 16 <= buf.length && size >= 16) {
      byteRate = buf.readUInt32LE(pos + 16);
    } else if (id === "data") {
      dataSize = Math.min(size, buf.length - pos - 8);
    } else if (id === "LIST" && pos + 12 <= buf.length && buf.toString("ascii", pos + 8, pos + 12) === "INFO") {
      let p = pos + 12;
      const end = Math.min(buf.length, pos + 8 + size);
      while (p + 8 <= end) {
        const sub = buf.toString("ascii", p, p + 4);
        const subSize = buf.readUInt32LE(p + 4);
        const val = decodeText(buf.subarray(p + 8, Math.min(end, p + 8 + subSize)), 3);
        if (sub === "INAM" && val) meta.title = val;
        else if (sub === "IART" && val) meta.artist = val;
        else if (sub === "IPRD" && val) meta.album = val;
        p += 8 + subSize + (subSize % 2);
      }
    }
    pos += 8 + size + (size % 2);
  }
  if (byteRate > 0 && dataSize > 0) meta.duration = dataSize / byteRate;
  return meta;
}

function parseVorbisComments(data: Buffer, meta: AudioMeta): void {
  let p = 0;
  if (p + 4 > data.length) return;
  const vendorLen = data.readUInt32LE(p);
  p += 4 + vendorLen;
  if (p + 4 > data.length) return;
  const count = data.readUInt32LE(p);
  p += 4;
  for (let i = 0; i < count && p + 4 <= data.length; i += 1) {
    const len = data.readUInt32LE(p);
    p += 4;
    if (p + len > data.length) break;
    const line = data.toString("utf8", p, p + len);
    p += len;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).toUpperCase();
    const val = line.slice(eq + 1).trim();
    if (!val) continue;
    if (key === "TITLE" && !meta.title) meta.title = val;
    else if (key === "ARTIST" && !meta.artist) meta.artist = val;
    else if (key === "ALBUM" && !meta.album) meta.album = val;
  }
}

function parseFlacPicture(data: Buffer, meta: AudioMeta): void {
  if (meta.cover) return;
  let p = 4; // picture type
  if (p + 4 > data.length) return;
  const mimeLen = data.readUInt32BE(p);
  p += 4;
  if (p + mimeLen > data.length) return;
  const mime = data.toString("latin1", p, p + mimeLen);
  p += mimeLen;
  if (p + 4 > data.length) return;
  const descLen = data.readUInt32BE(p);
  p += 4 + descLen;
  if (p + 20 > data.length) return;
  p += 16;
  const len = data.readUInt32BE(p);
  p += 4;
  if (len <= 0 || len > MAX_COVER || p + len > data.length) return;
  if (!/^image\//i.test(mime)) return;
  meta.cover = { data: Buffer.from(data.subarray(p, p + len)), mime };
}

function parseFlac(buf: Buffer): AudioMeta | null {
  if (buf.length < 4 || buf.toString("ascii", 0, 4) !== "fLaC") return null;
  const meta: AudioMeta = {};
  let pos = 4;
  while (pos + 4 <= buf.length) {
    const header = buf[pos];
    const last = Boolean(header & 0x80);
    const type = header & 0x7f;
    const len = (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3];
    const start = pos + 4;
    if (start + len > buf.length) break;
    if (type === 0 && len >= 18) {
      const b = buf.subarray(start);
      const sampleRate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
      const totalSamples = ((b[13] & 0x0f) * 0x100000000) + b.readUInt32BE(14);
      if (sampleRate > 0 && totalSamples > 0) meta.duration = totalSamples / sampleRate;
    } else if (type === 4) {
      parseVorbisComments(buf.subarray(start, start + len), meta);
    } else if (type === 6) {
      parseFlacPicture(buf.subarray(start, start + len), meta);
    }
    pos = start + len;
    if (last) break;
  }
  return meta;
}

function findAtom(buf: Buffer, start: number, end: number, name: string): { start: number; end: number } | null {
  let pos = start;
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos);
    let header = 8;
    if (size === 1 && pos + 16 <= end) {
      size = Number(buf.readBigUInt64BE(pos + 8));
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header || pos + size > end) break;
    const id = buf.toString("latin1", pos + 4, pos + 8);
    if (id === name) return { start: pos + header, end: pos + size };
    pos += size;
  }
  return null;
}

function parseMp4Data(buf: Buffer, start: number, end: number): string {
  const container = findAtom(buf, start, end, "data");
  if (!container) return "";
  const data = buf.subarray(container.start + 8, container.end);
  return decodeText(data, 3) || data.toString("utf8").trim();
}

function parseMp4(buf: Buffer): AudioMeta | null {
  const ftyp = buf.toString("latin1", 4, 8);
  if (ftyp !== "ftyp") return null;
  const meta: AudioMeta = {};
  const moov = findAtom(buf, 0, buf.length, "moov");
  if (!moov) return meta;
  const mvhd = findAtom(buf, moov.start, moov.end, "mvhd");
  if (mvhd) {
    const version = buf[mvhd.start];
    if (version === 1 && mvhd.start + 32 <= mvhd.end) {
      const timescale = buf.readUInt32BE(mvhd.start + 20);
      const duration = Number(buf.readBigUInt64BE(mvhd.start + 24));
      if (timescale > 0 && duration > 0) meta.duration = duration / timescale;
    } else if (mvhd.start + 20 <= mvhd.end) {
      const timescale = buf.readUInt32BE(mvhd.start + 12);
      const duration = buf.readUInt32BE(mvhd.start + 16);
      if (timescale > 0 && duration > 0) meta.duration = duration / timescale;
    }
  }
  const ilst = findAtom(buf, moov.start, moov.end, "ilst");
  if (ilst) {
    let pos = ilst.start;
    while (pos + 8 <= ilst.end) {
      const size = buf.readUInt32BE(pos);
      if (size < 8 || pos + size > ilst.end) break;
      const id = buf.toString("latin1", pos + 4, pos + 8);
      const boxStart = pos + 8;
      const boxEnd = pos + size;
      if (id === "©nam") meta.title = parseMp4Data(buf, boxStart, boxEnd) || meta.title;
      else if (id === "©ART") meta.artist = parseMp4Data(buf, boxStart, boxEnd) || meta.artist;
      else if (id === "©alb") meta.album = parseMp4Data(buf, boxStart, boxEnd) || meta.album;
      else if (id === "covr") {
        const dataBox = findAtom(buf, boxStart, boxEnd, "data");
        if (dataBox) {
          const kind = buf.readUInt32BE(dataBox.start) & 0xffffff;
          const raw = buf.subarray(dataBox.start + 8, dataBox.end);
          if (raw.length > 0 && raw.length <= MAX_COVER) {
            meta.cover = { data: Buffer.from(raw), mime: kind === 14 ? "image/png" : "image/jpeg" };
          }
        }
      }
      pos = boxEnd;
    }
  }
  return meta;
}

/** 最多读取头部 2MB，足够覆盖 ID3 标签与各类元数据块 */
export function probeAudioFile(filePath: string): AudioMeta {
  let buf: Buffer;
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const size = fs.fstatSync(fd).size;
      const want = Math.min(size, 2 * 1024 * 1024);
      buf = Buffer.alloc(want);
      fs.readSync(fd, buf, 0, want, 0);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return {};
  }
  try {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === ".mp3") return parseId3(buf) ?? {};
    if (ext === ".flac") return parseFlac(buf) ?? {};
    if (ext === ".wav") return parseWav(buf) ?? {};
    if (ext === ".m4a" || ext === ".aac") return (parseMp4(buf) ?? (buf.toString("ascii", 0, 3) === "ID3" ? parseId3(buf) : null)) ?? {};
    if (buf.toString("ascii", 0, 3) === "ID3") return parseId3(buf) ?? {};
    return {};
  } catch {
    return {};
  }
}

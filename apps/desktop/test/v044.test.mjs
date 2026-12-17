import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fmtMinutes } from "../src/shared/format.ts";
import { probeAudioFile } from "../src/main/localMeta.ts";
import { parsePlaylistContent, playlistToJson, playlistToM3u } from "../src/main/playlistFiles.ts";

test("fmtMinutes：分档与取整", () => {
  assert.equal(fmtMinutes(0), "0 分钟");
  assert.equal(fmtMinutes(20), "不到 1 分钟");
  assert.equal(fmtMinutes(-10), "0 分钟");
  assert.equal(fmtMinutes(59.4), "不到 1 分钟");
  assert.equal(fmtMinutes(60), "1 分钟");
  assert.equal(fmtMinutes(90), "2 分钟");
  assert.equal(fmtMinutes(3599), "1 小时");
  assert.equal(fmtMinutes(3660), "1 小时 1 分");
  assert.equal(fmtMinutes(7200), "2 小时");
});

function id3Frame(id, payload) {
  const head = Buffer.alloc(10);
  head.write(id, 0, "ascii");
  head.writeUInt32BE(payload.length, 4);
  return Buffer.concat([head, payload]);
}

function makeMp3Buf() {
  const text = (s) => Buffer.concat([Buffer.from([3]), Buffer.from(s, "utf8")]);
  const frames = Buffer.concat([
    id3Frame("TIT2", text("测试标题")),
    id3Frame("TPE1", text("测试歌手")),
    id3Frame("TALB", text("测试专辑")),
  ]);
  const header = Buffer.alloc(10);
  header.write("ID3", 0, "ascii");
  header[3] = 3;
  header[4] = 0;
  header[5] = 0;
  header.writeUInt32BE(frames.length, 6); // 小尺寸下同步安全整数 = 普通大端
  const audio = Buffer.alloc(512);
  return Buffer.concat([header, frames, audio]);
}

function makeFlacBuf() {
  const block = Buffer.alloc(34);
  block.writeUInt16BE(4096, 0);
  block.writeUInt16BE(4096, 2);
  // 20bit sampleRate=44100, 3bit channels-1=1, 5bit bps-1=15, 36bit totalSamples=88200
  const sr = 44100n;
  const total = 88200n;
  const packed = (sr << 44n) | (1n << 41n) | (15n << 36n) | total;
  for (let i = 0; i < 8; i += 1) block[10 + i] = Number((packed >> BigInt((7 - i) * 8)) & 0xffn);
  const head = Buffer.alloc(4 + 4);
  head.write("fLaC", 0, "ascii");
  head[4] = 0x80; // last block, STREAMINFO
  head[7] = 34;
  return Buffer.concat([head, block, Buffer.alloc(64)]);
}

function makeWavBuf() {
  const fmt = Buffer.alloc(8 + 16);
  fmt.write("fmt ", 0, "ascii");
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(1, 8);
  fmt.writeUInt16LE(1, 10);
  fmt.writeUInt32LE(8000, 12);
  fmt.writeUInt32LE(16000, 16);
  fmt.writeUInt16LE(2, 20);
  fmt.writeUInt16LE(16, 22);
  const dataLen = 32000;
  const dataHead = Buffer.alloc(8);
  dataHead.write("data", 0, "ascii");
  dataHead.writeUInt32LE(dataLen, 4);
  const riffHead = Buffer.alloc(12);
  riffHead.write("RIFF", 0, "ascii");
  riffHead.writeUInt32LE(4 + fmt.length + 8 + dataLen, 4);
  riffHead.write("WAVE", 8, "ascii");
  return Buffer.concat([riffHead, fmt, dataHead, Buffer.alloc(dataLen)]);
}

test("localMeta：MP3 ID3v2 / FLAC / WAV 解析标题歌手与时长", () => {
  const dir = fs.mkdtempSync(path.join(process.cwd(), ".test-tmp-"));
  try {
    const mp3 = path.join(dir, "song.mp3");
    fs.writeFileSync(mp3, makeMp3Buf());
    const meta = probeAudioFile(mp3);
    assert.equal(meta?.title, "测试标题");
    assert.equal(meta?.artist, "测试歌手");
    assert.equal(meta?.album, "测试专辑");

    const flac = path.join(dir, "song.flac");
    fs.writeFileSync(flac, makeFlacBuf());
    const fm = probeAudioFile(flac);
    assert.equal(fm?.duration, 2);

    const wav = path.join(dir, "song.wav");
    fs.writeFileSync(wav, makeWavBuf());
    const wm = probeAudioFile(wav);
    assert.equal(wm?.duration, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("歌单导出导入：M3U 本地曲目只写路径不重复，JSON 往返保留条目", () => {
  const pl = {
    id: "pl1",
    name: "我的测试歌单",
    createdAt: 1700000000000,
    items: [
      { id: "a1", platform: "kg-lite", title: "晴天", artist: "周杰伦", duration: 269 },
      { id: "E:\\Music\\local.wav", platform: "local", title: "本地曲", artist: "本地歌手", duration: 12, path: "E:\\Music\\local.wav" },
    ],
  };
  const m3u = playlistToM3u(pl);
  assert.ok(m3u.startsWith("#EXTM3U"));
  assert.ok(m3u.includes("#PLAYLIST:我的测试歌单"));
  assert.equal((m3u.match(/#FTITEM:/g) || []).length, 1);
  const parsedM3u = parsePlaylistContent(m3u, "fallback.m3u", (p) => p === "E:\\Music\\local.wav");
  assert.equal(parsedM3u.name, "我的测试歌单");
  assert.equal(parsedM3u.items.length, 2);
  assert.equal(parsedM3u.items[0].title, "晴天");
  assert.equal(parsedM3u.items[0].platform, "kg-lite");
  assert.equal(parsedM3u.items[1].platform, "local");
  assert.equal(parsedM3u.items[1].title, "本地曲");
  assert.equal(parsedM3u.items[1].artist, "本地歌手");
  assert.equal(parsedM3u.items[1].duration, 12);
  assert.deepEqual(parsedM3u.localPaths, ["E:\\Music\\local.wav"]);

  const json = playlistToJson(pl);
  const parsedJson = parsePlaylistContent(json, "fallback.json");
  assert.equal(parsedJson.name, "我的测试歌单");
  assert.deepEqual(
    parsedJson.items.map((x) => `${x.platform}:${x.id}`),
    ["kg-lite:a1", "local:E:\\Music\\local.wav"]
  );
});

test("歌单导入：普通 M3U 本地路径按存在性过滤，损坏 JSON 报错", () => {
  const content = [
    "#EXTM3U",
    "#EXTINF:200,歌手A - 歌曲A",
    "E:\\Music\\exists.mp3",
    "#EXTINF:30,歌手B - 歌曲B",
    "E:\\Music\\missing.mp3",
    "#EXTINF:10,歌手C - 歌曲C",
    "E:\\Music\\exists.flac",
  ].join("\n");
  const parsed = parsePlaylistContent(content, "mix.m3u", (p) => !p.includes("missing"));
  assert.equal(parsed.name, "mix");
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].platform, "local");
  assert.equal(parsed.items[0].title, "歌曲A");
  assert.equal(parsed.items[0].artist, "歌手A");
  assert.equal(parsed.items[0].duration, 200);
  assert.deepEqual(parsed.localPaths, ["E:\\Music\\exists.mp3", "E:\\Music\\exists.flac"]);

  assert.throws(() => parsePlaylistContent("{bad json", "x.json"), /解析失败/);
  assert.throws(() => parsePlaylistContent("{\"foo\":1}", "x.json"), /没有可导入/);
});

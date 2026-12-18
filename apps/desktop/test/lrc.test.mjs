import test from "node:test";
import assert from "node:assert/strict";
import { alignTranslations, normalizeLyric, parseLrc } from "../src/renderer/src/lrc.ts";

test("parseLrc：多时间戳行展开并按时间排序", () => {
  const lines = parseLrc("[00:12.50][01:02.5]副歌\n[00:05.00]主歌\n[00:03.00]");
  assert.deepEqual(lines, [
    { time: 5, text: "主歌" },
    { time: 12.5, text: "副歌" },
    { time: 62.5, text: "副歌" },
  ]);
});

test("alignTranslations：0.8s 内取最近一条，超过则 null", () => {
  const lines = parseLrc("[00:05.00]hello\n[00:10.00]world\n[00:20.00]bye");
  const trans = parseLrc("[00:05.30]你好\n[00:10.70]世界");
  const aligned = alignTranslations(lines, trans);
  assert.equal(aligned[0]?.text, "你好");
  assert.equal(aligned[1]?.text, "世界");
  assert.equal(aligned[2], null);
});

test("alignTranslations：无译文时全部为 null", () => {
  const lines = parseLrc("[00:01.00]a\n[00:02.00]b");
  assert.deepEqual(alignTranslations(lines, []), [null, null]);
});

test("normalizeLyric：纯音乐单句替换为占位，不带译文", () => {
  const r = normalizeLyric("[00:00.00]纯音乐，请欣赏", "[00:00.00]Pure music");
  assert.deepEqual(r.lines, [{ time: 0, text: "纯音乐，请欣赏" }]);
  assert.deepEqual(r.trans, []);
});

test("normalizeLyric：常规歌词 + 译文分别解析", () => {
  const r = normalizeLyric("[00:05.00]hello\n[00:09.00]world", "[00:05.20]你好\n[00:09.10]世界");
  assert.equal(r.lines.length, 2);
  assert.equal(r.trans.length, 2);
  assert.equal(r.trans[0].text, "你好");
});

test("normalizeLyric：带时间戳的演职员行不混入歌词正文", () => {
  const raw = [
    "[00:00.00]作词 : 方文山",
    "[00:00.50]作曲：周杰伦",
    "[00:01.00]编曲: 钟兴民",
    "[00:05.00]故事的小黄花",
    "[00:09.00]从出生那年就飘着",
    "[00:13.00]为你翘课的那一天：我说",
  ].join("\n");
  const r = normalizeLyric(raw);
  assert.deepEqual(
    r.lines.map((l) => l.text),
    ["故事的小黄花", "从出生那年就飘着", "为你翘课的那一天：我说"]
  );
});

test("normalizeLyric：纯音乐判断在过滤演职员之前", () => {
  const r = normalizeLyric("[00:00.00]作词：某人\n[00:01.00]纯音乐，请欣赏");
  assert.deepEqual(r.lines, [{ time: 0, text: "纯音乐，请欣赏" }]);
});

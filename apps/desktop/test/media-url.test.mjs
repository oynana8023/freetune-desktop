import test from "node:test";
import assert from "node:assert/strict";
import { cacheAudioUrl } from "../src/renderer/src/media.ts";

test("cacheAudioUrl：http/https 远端音频都走 ft-media 缓存协议，避免被 CSP media-src 拦截", () => {
  const http = "http://fs.youthandroid2.kugou.com/20261218/abc/yp/full/test.mp3";
  assert.equal(cacheAudioUrl(http), `ft-media://audio?u=${encodeURIComponent(http)}`);
  const https = "https://m701.music.126.net/20261218/abc/test.mp3";
  assert.equal(cacheAudioUrl(https), `ft-media://audio?u=${encodeURIComponent(https)}`);
});

test("cacheAudioUrl：本地与空值原样返回", () => {
  assert.equal(cacheAudioUrl("ft-media://local?p=E%3A%5Cmusic%5Ca.mp3"), "ft-media://local?p=E%3A%5Cmusic%5Ca.mp3");
  assert.equal(cacheAudioUrl(""), "");
});

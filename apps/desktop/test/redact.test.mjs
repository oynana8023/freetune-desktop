import test from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "../src/shared/redact.ts";

test("脱敏：JSON 字段里的 token / cookie / uin / session 隐藏，普通字段保留", () => {
  const input = '{"token":"abc123","cookie":"sid=1; x=2","uin":"12345678","session":"sess-xyz","title":"晴天"}';
  const out = redactSecrets(input);
  assert.ok(!out.includes("abc123"));
  assert.ok(!out.includes("sid=1"));
  assert.ok(!out.includes("12345678"));
  assert.ok(!out.includes("sess-xyz"));
  assert.ok(out.includes('"token":"[已隐藏]"'));
  assert.ok(out.includes('"title":"晴天"'));
});

test("脱敏：key=value 串里的 token / skey / session 隐藏，普通参数保留", () => {
  const out = redactSecrets("url?access_token=abc123&skey=xyz789&page=1&session=SENTINEL-COOKIE-abcdef1234567890");
  assert.ok(!out.includes("abc123"));
  assert.ok(!out.includes("xyz789"));
  assert.ok(!out.includes("SENTINEL-COOKIE"));
  assert.ok(out.includes("access_token=[已隐藏]"));
  assert.ok(out.includes("page=1"));
});

test("脱敏：Authorization / Cookie 头整段隐藏", () => {
  const out = redactSecrets("Cookie: a=b; c=d\nAuthorization: Bearer zzz999");
  assert.ok(!out.includes("a=b"));
  assert.ok(!out.includes("Bearer zzz999"));
  assert.ok(out.includes("Cookie:[已隐藏]") || out.includes("Cookie: [已隐藏]"));
  assert.ok(out.includes("Authorization:[已隐藏]") || out.includes("Authorization: [已隐藏]"));
});

test("脱敏：不含敏感词的普通日志原样保留", () => {
  const plain = '{"t":1765961000000,"lvl":"info","mod":"plugins","msg":"kg-lite 搜索完成 30 条"}';
  assert.equal(redactSecrets(plain), plain);
});

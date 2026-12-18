import test from "node:test";
import assert from "node:assert/strict";
import {
  cityFromIpWho,
  cityLabel,
  citySubLabel,
  isChineseCity,
  normalizeCity,
  toSimplifiedChinese,
} from "../src/shared/city.ts";

test("地名繁体转简体：渝中區 → 渝中区", () => {
  assert.equal(toSimplifiedChinese("渝中區"), "渝中区");
  assert.equal(toSimplifiedChinese("重慶"), "重庆");
  assert.equal(toSimplifiedChinese("內蒙古自治區"), "内蒙古自治区");
  assert.equal(toSimplifiedChinese("重慶市 · 渝中區"), "重庆市 · 渝中区");
});

test("cityFromIpWho：zh-CN 繁体响应规范成简体中文", () => {
  const city = cityFromIpWho({
    success: true,
    city: "渝中區",
    region: "重庆市",
    country: "中国",
    latitude: 29.5555987,
    longitude: 106.5653809,
    timezone: { id: "Asia/Shanghai" },
  });
  assert.deepEqual(city, {
    name: "渝中区",
    admin1: "重庆市",
    latitude: 29.5555987,
    longitude: 106.5653809,
    timezone: "Asia/Shanghai",
  });
  assert.equal(cityLabel(city), "重庆市 · 渝中区");
});

test("cityFromIpWho：英文/拼音响应直接拒绝", () => {
  assert.equal(
    cityFromIpWho({
      success: true,
      city: "Yuzhong",
      region: "Chongqing Shi",
      country: "China",
      latitude: 29.55,
      longitude: 106.56,
      timezone: { id: "Asia/Shanghai" },
    }),
    null
  );
});

test("cityLabel：省市去重与完整省级后缀", () => {
  const chongqing = { name: "重庆", latitude: 29.563, longitude: 106.5516, admin1: "重庆市" };
  assert.equal(cityLabel(chongqing), "重庆市");
  assert.equal(cityLabel({ name: "重庆市", latitude: 29.563, longitude: 106.5516, admin1: "重庆市" }), "重庆市");
  assert.equal(
    cityLabel({ name: "杭州", latitude: 30.29, longitude: 120.16, admin1: "浙江" }),
    "浙江省 · 杭州"
  );
  assert.equal(cityLabel({ name: "裕众", latitude: 34.3, longitude: 119.0, admin1: "江苏" }), "江苏省 · 裕众");
  assert.equal(citySubLabel({ name: "杭州", latitude: 30.29, longitude: 120.16, admin1: "浙江" }), "浙江省");
  assert.equal(citySubLabel(chongqing), "重庆市");
});

test("isChineseCity / normalizeCity：拦截英文拼音并规范化", () => {
  assert.equal(isChineseCity({ name: "Yuzhong", admin1: "Chongqing Shi", latitude: 0, longitude: 0 }), false);
  assert.equal(isChineseCity({ name: "渝中区", admin1: "Chongqing Shi", latitude: 0, longitude: 0 }), false);
  assert.equal(isChineseCity(normalizeCity({ name: " 渝中區 ", admin1: " 重慶市 ", latitude: 0, longitude: 0 })), true);
  assert.equal(normalizeCity({ name: " 渝中區 ", admin1: " 重慶市 ", latitude: 0, longitude: 0 }).name, "渝中区");
});

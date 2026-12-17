import test from "node:test";
import assert from "node:assert/strict";
import {
  GREETING_MEMORY_DAYS,
  GREETING_POOL_SIZES,
  GREETING_STORAGE_KEY,
  dayKey,
  defaultGreeting,
  loadGreetingHistory,
  pickGreeting,
  pruneHistory,
  rainyFirst,
  recordGreeting,
  saveGreetingHistory,
  timeSlotOf,
  weatherGroupOf,
  weatherLabel,
} from "../src/shared/greeting.ts";

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

test("语句池：每组 ≥24 句、每时段 ≥8 句，≤22 字、无感叹号", () => {
  const groups = Object.entries(GREETING_POOL_SIZES.linesPerGroup);
  assert.equal(groups.length, 10);
  for (const [group, n] of groups) {
    assert.ok(n >= 24, `${group} 只有 ${n} 句`);
  }
  const slots = Object.entries(GREETING_POOL_SIZES.greetingsPerSlot);
  assert.equal(slots.length, 6);
  for (const [slot, n] of slots) {
    assert.ok(n >= 8, `${slot} 只有 ${n} 条问候`);
  }
  for (const s of [...GREETING_POOL_SIZES.allGreetings, ...GREETING_POOL_SIZES.allLines]) {
    assert.ok(s.length > 0, "空文案");
    assert.ok(s.length <= 22, `超长（${s.length}）：${s}`);
    assert.ok(!/[！!]/.test(s), `含感叹号：${s}`);
  }
  // 同一组内不重复
  for (const [group, pool] of Object.entries(GREETING_POOL_SIZES.pools)) {
    assert.equal(new Set(pool).size, pool.length, `${group} 有重复句`);
  }
  for (const [slot, list] of Object.entries(GREETING_POOL_SIZES.greetings)) {
    assert.equal(new Set(list).size, list.length, `${slot} 有重复问候`);
  }
});

test("时段与天气分组映射", () => {
  const at = (h) => new Date(2026, 11, 17, h, 30);
  assert.equal(timeSlotOf(at(5)), "dawn");
  assert.equal(timeSlotOf(at(7)), "dawn");
  assert.equal(timeSlotOf(at(8)), "morning");
  assert.equal(timeSlotOf(at(11)), "noon");
  assert.equal(timeSlotOf(at(14)), "afternoon");
  assert.equal(timeSlotOf(at(18)), "evening");
  assert.equal(timeSlotOf(at(21)), "lateNight");
  assert.equal(timeSlotOf(at(2)), "lateNight");

  assert.equal(weatherGroupOf(0, 20), "clear");
  assert.equal(weatherGroupOf(2, 20), "cloudy");
  assert.equal(weatherGroupOf(3, 20), "overcast");
  assert.equal(weatherGroupOf(53, 20), "drizzle");
  assert.equal(weatherGroupOf(63, 20), "rain");
  assert.equal(weatherGroupOf(95, 20), "storm");
  assert.equal(weatherGroupOf(73, 0), "snow");
  assert.equal(weatherGroupOf(45, 20), "fog");
  assert.equal(weatherGroupOf(0, 35), "hot");
  assert.equal(weatherGroupOf(0, 2), "cold");
  assert.equal(weatherLabel(0), "晴");
  assert.equal(weatherLabel(63), "雨");
  assert.equal(weatherLabel(95), "雷雨");
});

test("同一天同一时段稳定：记下后再取还是同一句", () => {
  const now = new Date(2026, 11, 17, 9, 15);
  const a = pickGreeting(now, "重庆", "clear");
  const b = pickGreeting(new Date(2026, 11, 17, 10, 59), "重庆", "clear");
  assert.equal(a.greeting, b.greeting);
  assert.equal(a.line, b.line);
  const history = recordGreeting([], a.record, now);
  const c = pickGreeting(new Date(2026, 11, 17, 10, 59), "重庆", "clear", history);
  assert.equal(c.gi, a.gi);
  assert.equal(c.li, a.li);
  assert.equal(c.line, a.line);
});

test("跨天换句：60 天窗口内同一时段不重复同一组 (问候, 句子)", () => {
  let history = [];
  const seenPairs = [];
  const base = new Date(2026, 0, 1, 15, 0);
  for (let i = 0; i < 200; i += 1) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, 15, 0);
    const pick = pickGreeting(d, "重庆", "clear", history);
    history = recordGreeting(history, pick.record, d);
    const pair = `${pick.slot}:${pick.gi}:${pick.li}`;
    // 回看过去 59 天（60 天窗口含今天）
    const window = seenPairs.slice(-(GREETING_MEMORY_DAYS - 1));
    assert.ok(!window.includes(pair), `第 ${i} 天（${dayKey(d)}）重复了 ${pair}`);
    seenPairs.push(pair);
    // 记录不会无限增长
    assert.ok(history.length <= GREETING_MEMORY_DAYS);
    assert.ok(history.every((r) => r.day <= dayKey(d)));
  }
  // 相邻两天不会完全相同
  for (let i = 1; i < seenPairs.length; i += 1) {
    assert.notEqual(seenPairs[i], seenPairs[i - 1]);
  }
});

test("多时段同一天：各时段各记一条，同一天记录数不超过 6", () => {
  let history = [];
  const d = new Date(2026, 5, 1, 6, 0);
  for (const h of [6, 9, 12, 15, 19, 23]) {
    const pick = pickGreeting(new Date(2026, 5, 1, h, 0), "杭州", "rain", history);
    history = recordGreeting(history, pick.record, d);
  }
  assert.equal(history.length, 6);
  const again = pickGreeting(new Date(2026, 5, 1, 15, 30), "杭州", "rain", history);
  assert.equal(history.find((r) => r.slot === "afternoon").gi, again.gi);
});

test("历史清理：超过 60 天的记录被丢弃", () => {
  const now = new Date(2026, 3, 1, 10, 0);
  const history = [
    { day: "2026-01-30", city: "重庆", slot: "morning", group: "clear", gi: 0, li: 0 },
    { day: "2026-02-01", city: "重庆", slot: "morning", group: "clear", gi: 1, li: 1 },
    { day: "2026-03-31", city: "重庆", slot: "morning", group: "clear", gi: 2, li: 2 },
  ];
  const pruned = pruneHistory(history, now);
  assert.deepEqual(pruned.map((r) => r.day), ["2026-02-01", "2026-03-31"]);
});

test("本地存储读写：坏数据回退为空数组", () => {
  const storage = fakeStorage();
  const rec = { day: "2026-12-17", city: "重庆", slot: "morning", group: "clear", gi: 2, li: 5 };
  saveGreetingHistory([rec], storage);
  assert.equal(typeof storage.getItem(GREETING_STORAGE_KEY), "string");
  assert.deepEqual(loadGreetingHistory(storage), [rec]);
  storage.setItem(GREETING_STORAGE_KEY, "{not json");
  assert.deepEqual(loadGreetingHistory(storage), []);
  storage.setItem(GREETING_STORAGE_KEY, JSON.stringify([{ day: "x" }, null, 3]));
  assert.deepEqual(loadGreetingHistory(storage), []);
  assert.deepEqual(loadGreetingHistory(null), []);
});

test("无天气时给默认问候", () => {
  assert.equal(defaultGreeting(new Date(2026, 11, 17, 9, 0)), "早上好。");
  assert.equal(defaultGreeting(new Date(2026, 11, 17, 23, 0)), "夜深了。");
});

test("心情电台：雨天/毛毛雨/雷阵雨把「雨天」置前，其余天气保持原序", () => {
  const moods = ["happy", "relax", "focus", "sport", "latenight", "nostalgia", "heal", "rainy"].map((id) => ({ id }));
  const ids = (list) => list.map((m) => m.id);
  for (const g of ["rain", "drizzle", "storm"]) {
    assert.deepEqual(ids(rainyFirst(moods, g)), ["rainy", "happy", "relax", "focus", "sport", "latenight", "nostalgia", "heal"]);
  }
  for (const g of ["clear", "cloudy", "overcast", "snow", "fog", "hot", "cold", null, undefined]) {
    assert.deepEqual(ids(rainyFirst(moods, g)), ids(moods));
  }
  assert.equal(moods[7].id, "rainy", "不修改原数组");
});

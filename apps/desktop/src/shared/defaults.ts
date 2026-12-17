import type { City } from "./types";

/** 用户拒绝定位时的默认城市：重庆 */
export const DEFAULT_CITY: City = {
  name: "重庆",
  latitude: 29.563,
  longitude: 106.5516,
  admin1: "重庆市",
  timezone: "Asia/Shanghai",
};

/** 内置皮肤：白天默认「晨雾」，夜间默认「墨夜」 */
export const DEFAULT_DAY_SKIN = "morning-fog";
export const DEFAULT_NIGHT_SKIN = "ink-night";


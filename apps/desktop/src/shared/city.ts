import type { City } from "./types";

/* 行政区地名常见繁体字 → 简体字（IP 定位服务在 zh-CN 下偶尔返回繁体） */
const TRAD_TO_SIMP_PAIRS =
  "區区縣县鎮镇鄉乡東东門门陽阳陰阴寧宁廣广臺台臺台灣湾龍龙鳳凤岡冈峽峡嶺岭濱滨滬沪貴贵雲云陝陕遼辽瓊琼肅肃隴陇銀银吳吴華华級级慶庆蘇苏錫锡連连錦锦鐵铁撫抚順顺義义烏乌魯鲁齊齐贛赣粵粤閩闽莊庄園园場场島岛嶼屿灘滩溝沟橋桥瀋沈濰潍煙烟營营盤盘鹽盐監监盧卢濟济灤滦澤泽潯浔應应興兴會会豐丰臨临蘭兰鄭郑韓韩鄧邓陳陈劉刘張张楊杨趙赵黃黄孫孙馬马蕭萧羅罗賀贺謝谢鍾钟譚谭內内壩坝銅铜榮荣開开墊垫節节雙双壽寿長长萬万薩萨爾尔蕪芜綿绵樂乐賓宾瀘泸達达資资涼凉亞亚國国約约倫伦紐纽";

const TRAD_TO_SIMP: Record<string, string> = {};
for (let i = 0; i + 1 < TRAD_TO_SIMP_PAIRS.length; i += 2) {
  TRAD_TO_SIMP[TRAD_TO_SIMP_PAIRS[i]] = TRAD_TO_SIMP_PAIRS[i + 1];
}

export function toSimplifiedChinese(text: string): string {
  return String(text ?? "").replace(/[\u4e00-\u9fff]/g, (ch) => TRAD_TO_SIMP[ch] ?? ch);
}

export function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(String(text ?? ""));
}

export function normalizeCity(city: City): City {
  const name = toSimplifiedChinese(String(city.name ?? "").trim());
  const rawAdmin = String(city.admin1 ?? "").trim();
  return {
    ...city,
    name,
    admin1: rawAdmin ? toSimplifiedChinese(rawAdmin) : undefined,
  };
}

export function isChineseCity(city: City | null | undefined): boolean {
  if (!city) return false;
  const nameOk = hasChinese(city.name);
  const adminOk = !city.admin1 || hasChinese(city.admin1);
  return nameOk && adminOk;
}

const PROVINCE_FULL: Record<string, string> = {
  北京: "北京市",
  天津: "天津市",
  上海: "上海市",
  重庆: "重庆市",
  内蒙古: "内蒙古自治区",
  广西: "广西壮族自治区",
  西藏: "西藏自治区",
  宁夏: "宁夏回族自治区",
  新疆: "新疆维吾尔自治区",
  香港: "香港特别行政区",
  澳门: "澳门特别行政区",
  台湾: "台湾省",
};

const ADMIN_SUFFIX_RE = /(省|市|自治区|特别行政区)$/;

function formatAdmin1(admin1: string | undefined): string {
  const a = toSimplifiedChinese(String(admin1 ?? "").trim());
  if (!a) return "";
  if (ADMIN_SUFFIX_RE.test(a)) return a;
  return PROVINCE_FULL[a] ?? `${a}省`;
}

/** 展示用完整地名：`重庆市 · 渝中区`；与上级同名时去重（重庆 / 重庆市 → 重庆市） */
export function cityLabel(city: City): string {
  const name = toSimplifiedChinese(String(city.name ?? "").trim());
  const admin1 = formatAdmin1(city.admin1);
  if (!name) return admin1;
  if (!admin1 || admin1 === name) return name;
  if (admin1.includes(name)) return admin1;
  if (name.includes(admin1)) return name;
  return `${admin1} · ${name}`;
}

/** 搜索结果副标题：上级行政区（规范为完整省/市名） */
export function citySubLabel(city: City): string {
  const name = toSimplifiedChinese(String(city.name ?? "").trim());
  const admin1 = formatAdmin1(city.admin1);
  if (!admin1 || admin1 === name) return "";
  return admin1;
}

export interface IpWhoLocation {
  success?: boolean;
  city?: string;
  region?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  timezone?: { id?: string } | string;
}

/** 解析 ipwho.is 响应；仅接受含中文的地名，英文/拼音结果返回 null 由调用方回退 */
export function cityFromIpWho(data: IpWhoLocation): City | null {
  if (data.success === false) return null;
  if (typeof data.latitude !== "number" || typeof data.longitude !== "number") return null;
  const rawName = String(data.city || data.region || "").trim();
  const name = toSimplifiedChinese(rawName);
  if (!hasChinese(name)) return null;
  const rawRegion = String(data.region || "").trim();
  const admin1 = hasChinese(rawRegion) ? toSimplifiedChinese(rawRegion) : undefined;
  const timezone =
    typeof data.timezone === "string" ? data.timezone : data.timezone?.id ? data.timezone.id : undefined;
  return normalizeCity({
    name,
    latitude: data.latitude,
    longitude: data.longitude,
    admin1,
    timezone,
  });
}

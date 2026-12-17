/**
 * 每日问候引擎（P3 温度）
 * 时段 6 档 × 天气组 10 类；每组 24 句、每时段 8 句问候语（两两组合 192 种）。
 * 规则：seed 洗牌 + 本地记录，同一时段 60 天内不重复同一组 (问候, 句子)；
 * 文案 ≤22 字、人话、无感叹号、带具体动作或场景。主进程/渲染进程/测试共用。
 */

export type WeatherGroup =
  | "clear"
  | "cloudy"
  | "overcast"
  | "drizzle"
  | "rain"
  | "storm"
  | "snow"
  | "fog"
  | "hot"
  | "cold";

export type TimeSlot = "dawn" | "morning" | "noon" | "afternoon" | "evening" | "lateNight";

export const TIME_SLOT_LABELS: Record<TimeSlot, string> = {
  dawn: "清晨",
  morning: "上午",
  noon: "中午",
  afternoon: "下午",
  evening: "傍晚",
  lateNight: "深夜",
};

export function timeSlotOf(date: Date): TimeSlot {
  const h = date.getHours();
  if (h >= 5 && h < 8) return "dawn";
  if (h >= 8 && h < 11) return "morning";
  if (h >= 11 && h < 14) return "noon";
  if (h >= 14 && h < 18) return "afternoon";
  if (h >= 18 && h < 21) return "evening";
  return "lateNight";
}

/** WMO 天气码 → 10 组天气 + 高温/低温覆盖 */
export function weatherGroupOf(code: number, high: number): WeatherGroup {
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if (code >= 51 && code <= 57) return "drizzle";
  if (code === 45 || code === 48) return "fog";
  if (high >= 33) return "hot";
  if (high <= 5) return "cold";
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "cloudy";
  return "overcast";
}

/** Open-Meteo weather_code → 中文标签 */
export function weatherLabel(code: number): string {
  if (code === 0) return "晴";
  if (code === 1) return "晴间多云";
  if (code === 2) return "多云";
  if (code === 3) return "阴";
  if (code === 45 || code === 48) return "雾";
  if (code >= 51 && code <= 57) return "毛毛雨";
  if (code >= 61 && code <= 65) return "雨";
  if (code === 66 || code === 67) return "冻雨";
  if (code >= 71 && code <= 77) return "雪";
  if (code >= 80 && code <= 82) return "阵雨";
  if (code === 85 || code === 86) return "阵雪";
  if (code >= 95) return "雷雨";
  return "";
}

const GREETINGS: Record<TimeSlot, string[]> = {
  dawn: [
    "清晨好。",
    "起得挺早。",
    "天刚亮，早。",
    "早上好，慢慢醒。",
    "这么早呀。",
    "早安，先喝口水。",
    "清晨好，开窗透透气。",
    "起得早，先伸个懒腰。",
  ],
  morning: [
    "早上好。",
    "上午好。",
    "早上好，今天也慢慢来。",
    "上午好，先把手头理顺。",
    "早上好，吃早饭了吗。",
    "上午好，忙里偷个闲。",
    "早上好，今天想听点什么。",
    "上午好，阳光刚好。",
  ],
  noon: [
    "中午好。",
    "到饭点了。",
    "中午好，记得好好吃饭。",
    "饭点到了，别凑合。",
    "中午好，歇一会儿再忙。",
    "中午好，吃完走两步。",
    "中午了，先放下手头的事。",
    "中午好，吃饱了再听歌。",
  ],
  afternoon: [
    "下午好。",
    "午后了。",
    "下午好，来杯水提提神。",
    "下午好，别一直坐着。",
    "午后犯困，放首轻快的。",
    "下午好，事情一件件来。",
    "下午好，窗外光线正好。",
    "下午好，给自己留点空。",
  ],
  evening: [
    "晚上好。",
    "入夜了。",
    "晚上好，今天辛苦了。",
    "晚上好，晚饭吃了吗。",
    "下班了吧，先把肩膀放松。",
    "晚上好，开盏暖一点的灯。",
    "天黑了，慢下来正好。",
    "晚上好，给今天收个尾。",
  ],
  lateNight: [
    "夜深了。",
    "还没睡呀。",
    "夜深了，音量放轻一点。",
    "这么晚，明天还要早起吗。",
    "夜深了，灯光调暗一点。",
    "还没睡，听首安静的。",
    "夜挺深了，别熬太久。",
    "深夜好，手边有杯热水吗。",
  ],
};

/** 每句 ≤22 字、人话、无感叹号、给一个具体动作或场景 */
const POOLS: Record<WeatherGroup, string[]> = {
  clear: [
    "天不错，适合把窗帘拉开。",
    "晴，心情也跟着亮了一格。",
    "阳光刚好，出门走两步。",
    "大晴天，晒晒被子正合适。",
    "晴，戴顶帽子再出门。",
    "天蓝得干脆，适合散步。",
    "太阳很好，把窗开一条缝。",
    "晴，洗好的衣服很快会干。",
    "阳光落在桌上，人也松了点。",
    "天晴，出门带瓶水。",
    "晴，绕远一点回家吧。",
    "太阳当空，午后少晒一会儿。",
    "晴天适合骑车，风也正好。",
    "窗外很亮，抬头看一眼。",
    "晴，适合给花晒晒太阳。",
    "天好，把想做的事排上日程。",
    "晴，影子都清清楚楚的。",
    "日头足，出门涂点防晒。",
    "晴，傍晚的天空应该很好看。",
    "天晴，把窗台上的灰擦一擦。",
    "晴，适合和老朋友见个面。",
    "太阳出来了，心情也晒一晒。",
    "晴，水杯放手边，多喝几口。",
    "今天晴，出门的脚步都轻。",
  ],
  cloudy: [
    "多云，不晒也不闷。",
    "云有点多，风还不错。",
    "天阴晴不定，带件薄外套。",
    "云在走，太阳偶尔露个脸。",
    "多云，正适合出门办点事。",
    "云层薄薄的，光线很柔和。",
    "多云天，走路不冷不热。",
    "云挺好看，抬头拍一张吧。",
    "天有点云，晒衣服也够用。",
    "多云，带把伞有备无患。",
    "风把云吹开了，天要亮了。",
    "云来云去，心情别跟着晃。",
    "多云，适合开窗透透气。",
    "天不燥，把拖了很久的事做掉。",
    "云朵散着，适合慢慢走。",
    "多云，晾杯茶在窗边正好。",
    "云有点厚，光线刚刚好。",
    "天边有云，耳机先戴上。",
    "多云，出门不用撑伞。",
    "云层漏下一点光，挺舒服。",
    "云飘来飘去，心放稳一点。",
    "多云，给绿植挪到窗边吧。",
    "天色柔和，适合听点轻的。",
    "云不多不少，日子也是。",
  ],
  overcast: [
    "阴天，适合窝着听歌。",
    "天灰灰的，开盏灯吧。",
    "阴着也不耽误听歌。",
    "天色有点沉，把灯开亮些。",
    "阴天，适合整理一下桌面。",
    "云压得低，出门带把伞。",
    "天阴，屋里开盏暖灯正好。",
    "阴天，晒不干被子就先不晒。",
    "灰蒙蒙的，穿件亮色衣服吧。",
    "阴天，泡杯热茶暖一暖。",
    "天阴着，心情自己调亮。",
    "阴天，适合翻翻旧相册。",
    "云厚，出门前看一眼温度。",
    "阴天，把待办清单理一理。",
    "天色不好看，歌可以挑好听的。",
    "阴着，走路慢一点也舒服。",
    "阴天，屋里那盆花该浇水了。",
    "天的颜色淡了，灯光补一补。",
    "阴天，适合写点随手记。",
    "云把太阳藏起来了，别着凉。",
    "阴天，热水比平时多喝几杯。",
    "天灰，耳机里的颜色自己定。",
    "阴天，把窗关小一格就行。",
    "云散不散不要紧，先听首歌。",
  ],
  drizzle: [
    "飘小雨了，伞放门口。",
    "毛毛雨，路上慢一点。",
    "细雨刚好，配一首慢歌。",
    "雨丝很细，带上帽子就行。",
    "下小雨了，鞋别穿太浅。",
    "细雨绵绵，出门多留十分钟。",
    "小雨点着地，雨伞顺手拿上。",
    "雨不大，别让风把雨吹进来。",
    "毛毛细雨，骑车慢一点。",
    "雨声沙沙的，适合看会儿书。",
    "飘雨了，衣服先收进屋。",
    "细雨洒窗台，窗关小一点。",
    "小雨天，路面会滑，慢着走。",
    "雨丝落下来，空气清爽多了。",
    "下小毛毛雨，外套别忘带。",
    "细雨不大，撑把伞图个安心。",
    "雨点稀疏，走路不慌不忙。",
    "小雨里走一段，也挺好。",
    "天在飘雨，出门前检查下伞。",
    "雨蒙蒙的，远路改天再走吧。",
    "细雨落着，屋里开盏暖灯。",
    "小雨敲窗，配首轻音乐吧。",
    "有雨，晾在外面的衣物记得收。",
    "雨丝细细的，脚步轻一点。",
  ],
  rain: [
    "下雨了，出门记得带伞。",
    "雨声刚好，配一首慢歌。",
    "路上滑，慢点走。",
    "雨不小，能坐车就别走路。",
    "雨一直下，鞋袜多备一双。",
    "今天有雨，把伞放进包里。",
    "雨挺大，到家先喝口热水。",
    "下雨天，骑车记得慢一点。",
    "雨在下，窗边的衣服该收了。",
    "雨点密，出门多留点时间。",
    "雨天路滑，台阶看清楚再踩。",
    "雨下得实，出门带把大点的伞。",
    "雨声哗哗的，适合在屋里待着。",
    "雨没停，晚饭煮点热乎的。",
    "雨天，开车灯光记得打开。",
    "雨打窗台，今天适合听慢歌。",
    "雨大，伞容易被吹翻，抓稳了。",
    "下雨，路口积水绕着走。",
    "雨势不小，能晚点出门就晚点。",
    "雨还在下，地垫放门口吧。",
    "雨天，进门把伞撑开晾一会儿。",
    "雨密密地下，杯子续点热的。",
    "有雨，鞋子挑双不怕水的。",
    "下雨的下午，放首安静的歌。",
  ],
  storm: [
    "打雷了，待在屋里最稳。",
    "雷雨交加，记得拔掉阳台插头。",
    "雨大，别急着出门。",
    "在打雷，先别站在窗边。",
    "雷声很响，关好窗户。",
    "雷雨天，手机先充满电。",
    "大雨来了，路上的先找地方躲。",
    "雷阵雨，尽量别在树下走。",
    "电闪雷鸣，屋里灯开着吧。",
    "暴雨天，出门的事能推就推。",
    "雷声滚过来，把窗关严实。",
    "雷雨大，阳台的花盆搬进屋。",
    "雨砸得很响，今天在家待着吧。",
    "打雷时别戴有线耳机，先摘下来。",
    "雷雨天气，骑车的事缓一缓。",
    "雨太大，等这阵过去了再走。",
    "雷声近，电器用完就拔掉。",
    "暴雨在路上了，伞都不太顶用。",
    "雷雨交加，待在室内别出去。",
    "雨点砸窗，收好阳台的东西。",
    "这雨带雷，低洼路段绕开走。",
    "打雷了，把晾的衣服先收进来。",
    "雷阵雨说下就下，伞放包里吧。",
    "雨大雷响，安心在屋里听歌。",
  ],
  snow: [
    "下雪了，手别冻着。",
    "雪天路滑，脚下留神。",
    "看雪的时候，放首暖的歌。",
    "下雪了，出门戴好手套。",
    "雪在飘，鞋底防滑最要紧。",
    "天降雪，围巾和帽子都带上。",
    "雪天，走路小步慢行。",
    "下雪了，热饮装进保温杯。",
    "外面落雪，窗缝记得关严。",
    "雪天开车，慢一点再慢一点。",
    "雪落了一地，回来先暖暖手。",
    "下雪了，晾在外面的衣服收了吧。",
    "雪天，给家里的老人打个电话。",
    "雪落在肩上，进屋先拍一拍。",
    "有雪，出门把袖口扎紧。",
    "下雪了，今天适合喝碗热汤。",
    "雪天路滑，楼梯扶手扶稳了。",
    "雪停了再出门也不迟。",
    "落雪天，屋檐下别久站。",
    "雪厚厚的，踩上去慢着点。",
    "下雪，车窗的雪清干净再开。",
    "雪天，口袋里揣个暖手宝。",
    "窗外落雪，歌单换成暖一点的。",
    "下雪的天气，脚步慢一点。",
  ],
  fog: [
    "起雾了，今晚别开窗。",
    "雾蒙蒙的，出门看路。",
    "能见度不高，开车慢点。",
    "雾大，出门把灯打开。",
    "起雾了，口罩戴上再出门。",
    "雾重，过马路多看一眼。",
    "雾气大，窗户关好再出门。",
    "有雾，骑车就慢一点吧。",
    "雾蒙蒙的，远的地方今天别去。",
    "起雾了，开车把雾灯打开。",
    "雾气沉沉的，回头把窗关小。",
    "雾天，衣服别晾在外面。",
    "能见度低，路上的车多留个心。",
    "起雾了，出门戴个口罩舒服些。",
    "雾大，步行的人靠边走。",
    "雾气重，屋里开盏灯吧。",
    "雾天走高速，先查查通不通。",
    "起雾了，晨练改到屋里吧。",
    "有雾，眼镜片擦干净再出门。",
    "雾天，呼吸慢一点，别跑太快。",
    "雾气大，窗户留一条小缝就够。",
    "雾蒙蒙的天气，早点回家吧。",
    "起雾了，车灯开近光别开远光。",
    "雾天，热汤面比凉菜合适。",
  ],
  hot: [
    "今天很热，少在外面晒。",
    "热，空调调高一度也很好。",
    "高温天，多补点水。",
    "正午最晒，能不出门就别出。",
    "高温天，帽子带好，水杯灌满。",
    "热，出门走阴凉的一侧。",
    "天太热，冰饮浅尝几口就好。",
    "高温，胃口淡就吃点清淡的。",
    "大太阳底下，别走太久。",
    "热得发闷，空调滤网清洗一下。",
    "高温天，室内的风扇也转起来。",
    "热，衣服挑透气的穿。",
    "出门五分钟，先涂防晒再走。",
    "天热，饭菜尽快吃完别久放。",
    "高温，傍晚日头落了再散步。",
    "热，回家先洗把脸降温。",
    "天热，车里别放打火机和瓶子。",
    "高温天，多给家里的花浇点水。",
    "热，给爸妈发消息问问喝水没。",
    "天太热，午饭来点清爽的。",
    "高温，出门带把伞挡挡太阳。",
    "热，运动改到晚上去。",
    "天热，隔夜的饭别心疼。",
    "高温闷热，屋里通通风再睡。",
  ],
  cold: [
    "降温了，多穿一件。",
    "冷，杯子换成热水吧。",
    "天冷，听点热的。",
    "气温低，围巾手套都带上。",
    "冷，出门前喝口热水。",
    "天寒，袜子挑厚一点的。",
    "降温了，被子换厚一床。",
    "冷，关节注意保暖。",
    "天冷，热汤热粥正当时。",
    "低温天，屋里的窗别久开。",
    "冷，手机放口袋里，别冻关机。",
    "降温，早起别急，缓一缓再出门。",
    "天冷，开车的先热一会儿车。",
    "冷，耳朵也要护住。",
    "气温低，给家人打个电话。",
    "天冷，热水袋灌上吧。",
    "寒风里，领口竖起来。",
    "低温，门窗缝可以贴条挡风。",
    "冷，手边放杯热茶。",
    "降温了，出门脚步快一点。",
    "天冷，室内做做拉伸也暖。",
    "冷，晚上泡个脚再睡。",
    "天寒，热乎的饭别吃太快。",
    "天冷，记得添一件厚外套。",
  ],
};

/* ---------- 选句 + 60 天记忆 ---------- */

export const GREETING_STORAGE_KEY = "freetune.greeting.v1";
export const GREETING_MEMORY_DAYS = 60;
const MAX_RECORDS = 480;

export interface GreetingRecord {
  day: string;
  city: string;
  slot: TimeSlot;
  group: WeatherGroup;
  gi: number;
  li: number;
}

export interface GreetingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface GreetingPick {
  greeting: string;
  line: string;
  gi: number;
  li: number;
  slot: TimeSlot;
  group: WeatherGroup;
  day: string;
  record: GreetingRecord;
}

export function dayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

function dayNumber(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    [x, y] = [y, x % y];
  }
  return x || 1;
}

export function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 只保留最近 60 天（含今天）的记录 */
export function pruneHistory(history: GreetingRecord[], now: Date): GreetingRecord[] {
  const today = dayNumber(dayKey(now));
  const kept = history.filter((r) => {
    const n = dayNumber(r.day);
    return Number.isFinite(n) && today - n >= 0 && today - n < GREETING_MEMORY_DAYS;
  });
  return kept.length > MAX_RECORDS ? kept.slice(kept.length - MAX_RECORDS) : kept;
}

export function pickGreeting(
  now: Date,
  cityName: string,
  group: WeatherGroup,
  history: GreetingRecord[] = []
): GreetingPick {
  const slot = timeSlotOf(now);
  const day = dayKey(now);
  const g = GREETINGS[slot];
  const p = POOLS[group] ?? POOLS.clear;
  const G = g.length;
  const L = p.length;
  const total = G * L;

  const same = history.find(
    (r) =>
      r.day === day &&
      r.city === cityName &&
      r.slot === slot &&
      r.group === group &&
      Number.isInteger(r.gi) &&
      Number.isInteger(r.li) &&
      r.gi >= 0 &&
      r.gi < G &&
      r.li >= 0 &&
      r.li < L
  );

  let gi: number;
  let li: number;
  if (same) {
    gi = same.gi;
    li = same.li;
  } else {
    const dayNum = Number.isFinite(dayNumber(day)) ? dayNumber(day) : 0;
    const recent = pruneHistory(history, now);
    const used = new Set<string>();
    for (const r of recent) {
      if (r.day === day) continue;
      if (r.slot === slot) used.add(`${r.gi}:${r.li}`);
    }
    const seed = hash(`${day}|${cityName}|${slot}|${group}`);
    const start = dayNum * 37 + (seed % total);
    let stride = 7;
    while (gcd(stride, total) !== 1) stride += 1;
    gi = start % G;
    li = Math.floor(start / G) % L;
    for (let k = 0; k < total; k += 1) {
      const idx = (((start + k * stride) % total) + total) % total;
      const cgi = idx % G;
      const cli = Math.floor(idx / G) % L;
      if (!used.has(`${cgi}:${cli}`)) {
        gi = cgi;
        li = cli;
        break;
      }
    }
  }

  const record: GreetingRecord = { day, city: cityName, slot, group, gi, li };
  return { greeting: g[gi], line: p[li], gi, li, slot, group, day, record };
}

/** 记录今天这次展示（同一天同城市同时段只留一条），并顺手清理超过 60 天的旧记录 */
export function recordGreeting(history: GreetingRecord[], record: GreetingRecord, now: Date): GreetingRecord[] {
  const rest = history.filter(
    (r) => !(r.day === record.day && r.city === record.city && r.slot === record.slot)
  );
  return pruneHistory([...rest, record], now);
}

export function loadGreetingHistory(storage: GreetingStorage | null | undefined): GreetingRecord[] {
  if (!storage) return [];
  try {
    const raw = JSON.parse(storage.getItem(GREETING_STORAGE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    const out: GreetingRecord[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      if (
        typeof r.day !== "string" ||
        typeof r.city !== "string" ||
        typeof r.slot !== "string" ||
        typeof r.group !== "string" ||
        typeof r.gi !== "number" ||
        typeof r.li !== "number"
      ) {
        continue;
      }
      out.push({
        day: r.day,
        city: r.city,
        slot: r.slot as TimeSlot,
        group: r.group as WeatherGroup,
        gi: Math.trunc(r.gi),
        li: Math.trunc(r.li),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function saveGreetingHistory(history: GreetingRecord[], storage: GreetingStorage | null | undefined): void {
  if (!storage) return;
  try {
    storage.setItem(GREETING_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // 存储被禁用或写满时静默跳过：只是少一层跨天去重记忆
  }
}

export function defaultGreeting(now: Date): string {
  return GREETINGS[timeSlotOf(now)][0];
}

const RAINY_GROUPS: ReadonlySet<WeatherGroup> = new Set(["rain", "drizzle", "storm"]);

/** 雨天 / 毛毛雨 / 雷阵雨时把「雨天」心情置前 */
export function rainyFirst<T extends { id: string }>(
  moods: readonly T[],
  weatherGroup: WeatherGroup | null | undefined
): readonly T[] {
  if (!weatherGroup || !RAINY_GROUPS.has(weatherGroup)) return moods;
  const rain = moods.find((m) => m.id === "rainy");
  if (!rain || moods[0] === rain) return moods;
  return [rain, ...moods.filter((m) => m.id !== "rainy")];
}

export const GREETING_POOL_SIZES = {
  greetingsPerSlot: Object.fromEntries(Object.entries(GREETINGS).map(([k, v]) => [k, v.length])) as Record<TimeSlot, number>,
  linesPerGroup: Object.fromEntries(Object.entries(POOLS).map(([k, v]) => [k, v.length])) as Record<WeatherGroup, number>,
  greetings: GREETINGS,
  pools: POOLS,
  allLines: Object.values(POOLS).flat(),
  allGreetings: Object.values(GREETINGS).flat(),
};

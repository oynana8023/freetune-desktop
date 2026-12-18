import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, "../../..");
export const appRoot = path.join(repo, "apps/desktop");
/** 运行期临时目录（截图、夹具）：可用 FT_E2E_DIR 覆盖，默认仓库内 .e2e-tmp（已 gitignore） */
export const work = process.env.FT_E2E_DIR ? path.resolve(process.env.FT_E2E_DIR) : path.join(repo, ".e2e-tmp");
export const shots = process.env.FT_E2E_SHOTS ? path.resolve(process.env.FT_E2E_SHOTS) : path.join(work, "shots");
export const fixtures = path.join(work, "fixtures");
const baseUserData = path.join(appRoot, ".userdata");
const runName = path
  .basename(process.argv[1] || "run")
  .replace(/\.[^.]+$/, "")
  .replace(/[^\w.-]+/g, "_");
/** 每次 e2e 进程独立一份 userData（从基线 .userdata 克隆插件/皮肤等种子数据），避免用例互相污染 */
export const userData = path.join(work, "userdata", runName);

fs.mkdirSync(shots, { recursive: true });
fs.mkdirSync(fixtures, { recursive: true });
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(userData, { recursive: true });
for (const item of ["settings.json", "credentials.json", "library.json", "plugins", "skins", "fonts", "local-covers"]) {
  const src = path.join(baseUserData, item);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, path.join(userData, item), { recursive: true });
}
// 隔离副本不继承上次运行留下的窗口位置与桌面歌词工具栏偏好，保证用例起点稳定
const seedSettingsFile = path.join(userData, "settings.json");
if (fs.existsSync(seedSettingsFile)) {
  try {
    const seed = JSON.parse(fs.readFileSync(seedSettingsFile, "utf8"));
    delete seed.windowBounds;
    delete seed.windowMaximized;
    seed.desktopLyrics = {
      open: false,
      locked: false,
      fontSize: 28,
      opacity: 0.85,
      bounds: null,
      align: "center",
      showTranslation: true,
      fontWeight: "bold",
    };
    fs.writeFileSync(seedSettingsFile, JSON.stringify(seed, null, 2));
  } catch {
    /* 种子设置损坏时交给应用按默认值重建 */
  }
}
process.env.FREETUNE_DATA_DIR = userData;
